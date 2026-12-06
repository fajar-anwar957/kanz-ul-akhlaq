"""Daily Task Agent — pick one safe real-life mission for today."""

from __future__ import annotations

import hashlib
import uuid
from datetime import date
from typing import Any

from parent.store import get_child
from tasks.catalog import TASK_TEMPLATES
from tasks.store import get_task_for_day, save_task


def _hero(child: dict[str, Any]) -> str:
    h = str(child.get("hero") or "Yusuf").strip().title()
    return h if h in ("Yusuf", "Mariyam") else "Yusuf"


def _focus_values(child: dict[str, Any]) -> list[str]:
    goals = [str(g).strip().lower().replace(" ", "_") for g in (child.get("goals") or [])]
    weak = [str(g).strip().lower().replace(" ", "_") for g in (child.get("weak_values") or [])]
    struggles = " ".join(str(s).lower() for s in (child.get("struggles") or []))
    out: list[str] = []
    for g in goals + weak:
        if g and g not in out:
            out.append(g)
    if "truth" in struggles or "honest" in struggles:
        if "honesty" not in out:
            out.append("honesty")
    if "shar" in struggles:
        if "sharing" not in out:
            out.append("sharing")
    if "help" in struggles and "helping" not in out:
        out.append("helping")
    return out or ["helping", "kindness"]


def _score_template(tpl: dict[str, Any], child: dict[str, Any], story_value: str | None) -> int:
    hero = _hero(child)
    if hero not in (tpl.get("heroes") or ["Yusuf", "Mariyam"]):
        return -100
    family = {str(x) for x in (child.get("family_members") or [])}
    need = set(tpl.get("family_need") or [])
    if need and not need.issubset(family):
        # Soft penalty — still allowed with a generic asker
        score = 0
    else:
        score = 10

    value = str(tpl.get("value") or "")
    focus = _focus_values(child)
    if story_value and value == story_value:
        score += 40
    if value in focus:
        score += 25
    if focus and value == focus[0]:
        score += 10

    interests = [str(i).lower() for i in (child.get("interests") or [])]
    for tag in tpl.get("interests") or []:
        if any(tag in interest or interest in tag for interest in interests):
            score += 15
            break

    # Prefer not repeating yesterday's template
    yest = child.get("yesterday_task_done") or {}
    if isinstance(yest, dict) and yest.get("template_id") == tpl.get("id"):
        score -= 30
    return score


def _pick_template(child: dict[str, Any], story_value: str | None, day: str) -> dict[str, Any]:
    ranked = sorted(
        TASK_TEMPLATES,
        key=lambda t: (_score_template(t, child, story_value), t["id"]),
        reverse=True,
    )
    # Stable daily variety among top matches
    top = [t for t in ranked if _score_template(t, child, story_value) >= 10] or ranked
    digest = hashlib.sha256(f"{child.get('child_id')}:{day}".encode()).hexdigest()
    idx = int(digest[:8], 16) % len(top)
    # Bias toward best score: pick among top 3 using digest
    best = top[: min(3, len(top))]
    return best[idx % len(best)]


def get_today_task(
    child_id: str,
    *,
    story_value: str | None = None,
    day: str | None = None,
) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}

    day = day or date.today().isoformat()
    existing = get_task_for_day(child_id, day)
    if existing:
        return {"ok": True, "task": existing, "created": False}

    hero = _hero(child)
    tpl = _pick_template(child, story_value, day)
    family = {str(x) for x in (child.get("family_members") or [])}
    asker_map = tpl.get("askers") or {}
    asker = asker_map.get(hero) or "Ammi"
    need = set(tpl.get("family_need") or [])
    if need and not need.issubset(family):
        # Fall back to a family member they have, or Ammi/Abbu textually
        if "Ammi" in family:
            asker = "Ammi"
        elif "Abbu" in family:
            asker = "Abbu"
        elif family:
            asker = sorted(family)[0]

    task = {
        "task_id": f"t_{uuid.uuid4().hex[:12]}",
        "template_id": tpl["id"],
        "child_id": child_id,
        "date": day,
        "title": tpl["title"],
        "instruction": tpl["instruction"],
        "asked_by": asker,
        "picture_keyword": tpl["picture_keyword"],
        "value": tpl["value"],
        "hero": hero,
        "story_value": story_value,
        "status": "assigned",  # assigned | awaiting_photo | done | probably_done | unclear
        "photo_id": None,
        "check_result": None,
        "photo_tasks_required": bool(child.get("photo_tasks_enabled")),
        "created_at": None,
    }
    saved = save_task(task)
    return {"ok": True, "task": saved, "created": True}
