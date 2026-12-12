"""Close the loop when a real-life task is accepted as done."""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any

from parent.constants import DELTA_GOOD, VALUE_KEYS, VALUE_LABELS
from parent.store import (
    add_notification,
    ensure_value_state,
    get_child,
    load_day_events,
    save_child,
    save_day_events,
    save_value_state,
)
from tasks.store import get_task, save_task

# Real-life missions count more than an in-game choice.
DELTA_REAL_LIFE = max(15, DELTA_GOOD + 7)


def _apply_value_boost(child_id: str, value: str, reason: str, task_id: str) -> dict[str, Any] | None:
    if value not in VALUE_KEYS:
        value = "helping"
    state = ensure_value_state(child_id)
    scores = state.setdefault("scores", {})
    before = int(scores.get(value, 50))
    after = max(0, min(100, before + DELTA_REAL_LIFE))
    scores[value] = after
    entry = {
        "at": datetime.now(timezone.utc).isoformat(),
        "value": value,
        "label": VALUE_LABELS.get(value, value),
        "before": before,
        "after": after,
        "delta": after - before,
        "reason": reason,
        "task_id": task_id,
        "event_type": "real_life_task",
        "weight": "real_life",
    }
    state.setdefault("history", []).append(entry)
    if len(state["history"]) > 500:
        state["history"] = state["history"][-500:]
    save_value_state(state)
    return entry


def _thank_you_line(task: dict[str, Any]) -> str:
    asker = task.get("asked_by") or "Ammi"
    title = str(task.get("title") or "").lower()
    instruction = str(task.get("instruction") or "").lower()
    if "share" in title:
        return f"{asker} says thank you for sharing yesterday!"
    if "salam" in instruction or "sit" in title:
        return f"{asker} says thank you for sitting with them yesterday!"
    if "water" in title or "plant" in title:
        return f"{asker} says thank you for watering the plants yesterday!"
    if "bird" in title or "pet" in title:
        return f"{asker} says thank you for being kind to animals yesterday!"
    if "table" in title:
        return f"{asker} says thank you for helping yesterday!"
    return f"{asker} says thank you for helping yesterday!"


def mark_task_done(
    task_id: str,
    *,
    via: str = "photo",
    photo_id: str | None = None,
    description: str | None = None,
    check_result: str = "done",
) -> dict[str, Any]:
    task = get_task(task_id)
    if task is None:
        return {"ok": False, "error": "task not found"}
    child = get_child(str(task["child_id"]))
    if child is None:
        return {"ok": False, "error": "child not found"}

    name = child.get("name") or "Your child"
    title = task.get("title") or "today's mission"
    asker = task.get("asked_by") or "Ammi"
    value = str(task.get("value") or "helping")
    pid = photo_id or task.get("photo_id")

    task["status"] = "done" if check_result == "done" else check_result
    if pid:
        task["photo_id"] = pid
    if description:
        task["photo_description"] = description
    task["completed_via"] = via
    save_task(task)

    if check_result == "probably_done":
        if child.get("parent_id"):
            add_notification(
                str(child["parent_id"]),
                kind="task_confirm",
                title="Please confirm a mission photo",
                body=f"{name} sent a photo for “{title}”. Does it look done?",
                child_id=str(child["child_id"]),
                photo_id=pid,
                task_id=task_id,
                description=description,
            )
        return {"ok": True, "task": task, "closed": False}

    if check_result != "done":
        return {"ok": True, "task": task, "closed": False}

    day = str(task.get("date") or date.today().isoformat())
    bundle = load_day_events(str(child["child_id"]), day)
    bundle.setdefault("real_life_tasks", []).append(
        {
            "task": title,
            "instruction": task.get("instruction"),
            "done": True,
            "task_id": task_id,
            "photo_id": pid,
            "description": description,
            "value": value,
            "at": day,
        }
    )
    save_day_events(bundle)

    change = _apply_value_boost(
        str(child["child_id"]),
        value,
        f"Real-life mission done: {title} (counts more than an in-game choice).",
        task_id,
    )

    thank = _thank_you_line(task)
    child["yesterday_task_done"] = {
        "task_id": task_id,
        "template_id": task.get("template_id"),
        "title": title,
        "instruction": task.get("instruction"),
        "value": value,
        "asked_by": asker,
        "date": day,
        "thank_you_line": thank,
        "photo_id": pid,
        "description": description,
    }
    save_child(child)

    if child.get("parent_id"):
        if "table" in str(title).lower():
            body = f"{name} helped {asker} set the table today"
        else:
            body = f"{name} completed “{title}” today"
        if description:
            body = f"{body} — {description}"
        add_notification(
            str(child["parent_id"]),
            kind="real_life_task",
            title="Real-life mission done",
            body=body,
            child_id=str(child["child_id"]),
            photo_id=pid,
            task_id=task_id,
            description=description,
        )

    return {
        "ok": True,
        "task": task,
        "closed": True,
        "value_change": change,
        "yesterday_task_done": child.get("yesterday_task_done"),
    }


def parent_confirm_task(task_id: str, *, approved: bool) -> dict[str, Any]:
    """Parent can confirm after probably_done or unclear photo review."""
    task = get_task(task_id)
    if task is None:
        return {"ok": False, "error": "task not found"}
    if approved:
        desc = task.get("photo_description") or "Parent confirmed the mission."
        return mark_task_done(
            task_id,
            via="parent_confirm",
            photo_id=task.get("photo_id"),
            description=str(desc),
            check_result="done",
        )
    task["status"] = "unclear"
    task["check_result"] = {
        "result": "unclear",
        "description": "Parent asked for another photo.",
        "child_message": "Let's try one more photo when you are ready — no rush.",
    }
    save_task(task)
    return {"ok": True, "task": task, "closed": False}
