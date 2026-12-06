"""Daily and weekly parent reports."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from parent.constants import VALUE_KEYS, VALUE_LABELS
from parent.pdf_util import lines_to_pdf
from parent.store import (
    add_notification,
    ensure_value_state,
    get_child,
    load_day_events,
    save_report,
)


def _parse_day(day: str) -> date:
    return date.fromisoformat(day)


def _choice_line(ev: dict[str, Any]) -> str | None:
    etype = str(ev.get("type") or "").lower()
    if etype not in ("choice_made", "choice", "option"):
        return None
    label = (
        ev.get("choice_id")
        or ev.get("choice")
        or ev.get("text")
        or ev.get("option")
        or ev.get("label")
        or ev.get("detail")
        or "a choice"
    )
    return f"Chose: {str(label).strip()}"


def build_daily_report(child_id: str, day: str | None = None) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    day = day or date.today().isoformat()
    bundle = load_day_events(child_id, day)
    events = [e for e in (bundle.get("events") or []) if isinstance(e, dict)]
    sessions = list(bundle.get("sessions") or [])
    tasks = list(bundle.get("real_life_tasks") or [])

    played = []
    for s in sessions:
        title = s.get("title") or s.get("recipe_id") or "Story"
        status = "finished" if s.get("finished") else ("abandoned" if s.get("abandoned") else "played")
        played.append(f"{title} ({status})")

    # Infer played from events if no session rows
    if not played:
        recipes = sorted(
            {
                str(e.get("recipe_id"))
                for e in events
                if e.get("recipe_id")
            }
        )
        played = [f"Story {r}" for r in recipes] or ["No stories played today."]

    choices = []
    for e in events:
        line = _choice_line(e)
        if line:
            choices.append(line)

    state = ensure_value_state(child_id)
    value_changes = []
    for h in state.get("history") or []:
        at = str(h.get("at") or "")
        if at.startswith(day):
            arrow = "up" if int(h.get("delta") or 0) > 0 else "down"
            value_changes.append(
                {
                    "value": h.get("value"),
                    "label": h.get("label") or VALUE_LABELS.get(str(h.get("value")), ""),
                    "direction": arrow,
                    "delta": h.get("delta"),
                    "reason": h.get("reason"),
                }
            )

    name = child.get("name") or "your child"
    hero = child.get("hero") or "Yusuf"
    focus = (child.get("goals") or ["kindness"])[0]
    focus_label = VALUE_LABELS.get(str(focus), str(focus).replace("_", " "))
    story_hint = "the honesty story" if "honest" in focus_label.lower() else f"the {focus_label.lower()} story"
    if sessions:
        story_hint = f"“{sessions[-1].get('title') or 'today’s story'}”"
    suggestion = f"Ask {name} about {story_hint} at dinner — what would {hero} do next time?"

    report = {
        "ok": True,
        "kind": "daily",
        "child_id": child_id,
        "child_name": name,
        "date": day,
        "played": played,
        "choices": choices,
        "value_changes": value_changes,
        "real_life_tasks": tasks,
        "suggestion": suggestion,
    }
    save_report(child_id, "daily", day, report)
    return report


def _history_for_range(child_id: str, start: date, end: date) -> list[dict[str, Any]]:
    state = ensure_value_state(child_id)
    out = []
    for h in state.get("history") or []:
        at = str(h.get("at") or "")[:10]
        try:
            d = date.fromisoformat(at)
        except ValueError:
            continue
        if start <= d <= end:
            out.append(h)
    return out


def _chart_series(child_id: str, start: date, end: date) -> dict[str, list[dict[str, Any]]]:
    """Per-value daily score estimates across the week."""
    state = ensure_value_state(child_id)
    # Replay history chronologically to reconstruct daily end scores
    scores = {k: 50 for k in VALUE_KEYS}
    # Apply all history before start
    for h in state.get("history") or []:
        at = str(h.get("at") or "")[:10]
        try:
            d = date.fromisoformat(at)
        except ValueError:
            continue
        val = h.get("value")
        if val in scores and d < start:
            scores[val] = int(h.get("after", scores[val]))

    series: dict[str, list[dict[str, Any]]] = {k: [] for k in VALUE_KEYS}
    hist_by_day: dict[str, list[dict[str, Any]]] = {}
    for h in state.get("history") or []:
        at = str(h.get("at") or "")[:10]
        try:
            d = date.fromisoformat(at)
        except ValueError:
            continue
        if start <= d <= end:
            hist_by_day.setdefault(at, []).append(h)

    cur = start
    while cur <= end:
        key = cur.isoformat()
        for h in hist_by_day.get(key, []):
            val = h.get("value")
            if val in scores:
                scores[val] = int(h.get("after", scores[val]))
        for k in VALUE_KEYS:
            series[k].append({"date": key, "score": scores[k]})
        cur += timedelta(days=1)
    return series


def build_weekly_report(child_id: str, week_end: str | None = None) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    end = _parse_day(week_end) if week_end else date.today()
    start = end - timedelta(days=6)

    chart = _chart_series(child_id, start, end)
    end_scores = {k: (chart[k][-1]["score"] if chart[k] else 50) for k in VALUE_KEYS}
    ranked = sorted(end_scores.items(), key=lambda kv: kv[1], reverse=True)
    strongest = [{"value": v, "label": VALUE_LABELS[v], "score": s} for v, s in ranked[:3]]
    weakest = [{"value": v, "label": VALUE_LABELS[v], "score": s} for v, s in ranked[-3:][::-1]]

    # Sessions across the week
    played_titles: list[str] = []
    task_count = 0
    for i in range(7):
        d = (start + timedelta(days=i)).isoformat()
        bundle = load_day_events(child_id, d)
        for s in bundle.get("sessions") or []:
            played_titles.append(str(s.get("title") or s.get("recipe_id") or "story"))
        task_count += len(bundle.get("real_life_tasks") or [])

    name = child.get("name") or "your child"
    goals = list(child.get("goals") or [])
    goal_progress = []
    for g in goals:
        key = str(g).strip().lower().replace(" ", "_")
        if key not in VALUE_KEYS:
            # fuzzy
            for vk in VALUE_KEYS:
                if key in vk or vk in key:
                    key = vk
                    break
        score = end_scores.get(key, None)
        goal_progress.append(
            {
                "goal": g,
                "value": key if key in VALUE_KEYS else g,
                "score": score,
                "note": (
                    f"{VALUE_LABELS.get(key, g)} is at {score}/100."
                    if score is not None
                    else f"Keep practising {g}."
                ),
            }
        )

    summary = (
        f"This week {name} played {len(played_titles)} stor"
        f"{'y' if len(played_titles) == 1 else 'ies'}. "
        f"Strongest area: {strongest[0]['label']} ({strongest[0]['score']}). "
        f"Needs gentle practice: {weakest[0]['label']} ({weakest[0]['score']})."
    )
    if task_count:
        summary += f" Real-life tasks done: {task_count}."

    next_plan = {
        "focus_values": [w["value"] for w in weakest[:2]],
        "suggestion": (
            f"Next week, play one short story about {weakest[0]['label'].lower()} "
            f"and praise {name} when they practise it at home."
        ),
        "home_tip": (
            f"At dinner, ask {name} to teach you one kind choice from the game."
        ),
    }

    report = {
        "ok": True,
        "kind": "weekly",
        "child_id": child_id,
        "child_name": name,
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        "chart": chart,
        "end_scores": end_scores,
        "strongest": strongest,
        "weakest": weakest,
        "summary": summary,
        "goal_progress": goal_progress,
        "stories_played": played_titles,
        "real_life_task_count": task_count,
        "next_week_plan": next_plan,
    }
    save_report(child_id, "weekly", f"{start.isoformat()}_{end.isoformat()}", report)

    # Notify parent if we can
    parent_id = child.get("parent_id")
    if parent_id:
        add_notification(
            str(parent_id),
            kind="weekly_report",
            title="Weekly report ready",
            body=f"{name}'s weekly report is ready to read.",
            child_id=child_id,
        )
    return report


def weekly_report_pdf(report: dict[str, Any]) -> bytes:
    name = report.get("child_name") or "Child"
    lines = [
        f"Week: {report.get('week_start')} → {report.get('week_end')}",
        "",
        "Summary",
        str(report.get("summary") or ""),
        "",
        "Strongest values",
    ]
    for s in report.get("strongest") or []:
        lines.append(f"  - {s.get('label')}: {s.get('score')}/100")
    lines.append("")
    lines.append("Needs practice")
    for w in report.get("weakest") or []:
        lines.append(f"  - {w.get('label')}: {w.get('score')}/100")
    lines.append("")
    lines.append("Parent goals")
    for g in report.get("goal_progress") or []:
        lines.append(f"  - {g.get('note')}")
    lines.append("")
    plan = report.get("next_week_plan") or {}
    lines.append("Next week's plan")
    lines.append(f"  {plan.get('suggestion', '')}")
    lines.append(f"  {plan.get('home_tip', '')}")
    lines.append("")
    lines.append("Daily value scores (end of day)")
    chart = report.get("chart") or {}
    # Compact table header
    days = []
    if VALUE_KEYS and chart.get(VALUE_KEYS[0]):
        days = [p["date"][5:] for p in chart[VALUE_KEYS[0]]]  # MM-DD
    lines.append("  Value                " + " ".join(f"{d:>5}" for d in days))
    for vk in VALUE_KEYS:
        label = (VALUE_LABELS.get(vk, vk) + " " * 20)[:20]
        pts = chart.get(vk) or []
        nums = " ".join(f"{int(p['score']):>5}" for p in pts)
        lines.append(f"  {label}{nums}")
    return lines_to_pdf(f"Kanz ul Akhlaq — Weekly report for {name}", lines)


def seed_week_history(child_id: str, *, days: int = 6) -> dict[str, Any]:
    """Generate synthetic value history + light events for the past N days (for demos/tests)."""
    from parent.store import append_events, save_day_events, save_value_state

    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}

    state = ensure_value_state(child_id)
    # Clear only demo-tagged history? Keep and append dated entries
    today = date.today()
    demo_stories = [
        ("The lost wallet", "honesty", True),
        ("Sharing the swing", "sharing", True),
        ("Helping Ammi", "helping", True),
        ("Salaam for Dada Jan", "respect_for_elders", True),
        ("Billu needs water", "kindness_to_animals", False),
        ("Waiting for the bus", "patience", True),
    ]
    created = []
    for i in range(days, 0, -1):
        d = today - timedelta(days=i)
        day_s = d.isoformat()
        title, value, finished = demo_stories[(days - i) % len(demo_stories)]
        # Value movement
        delta = 6 if finished else -4
        scores = state.setdefault("scores", {})
        before = int(scores.get(value, 50))
        after = max(0, min(100, before + delta))
        scores[value] = after
        # Slight drift on a second value
        other = VALUE_KEYS[(VALUE_KEYS.index(value) + 3) % len(VALUE_KEYS)]
        b2 = int(scores.get(other, 50))
        a2 = max(0, min(100, b2 + (3 if finished else -2)))
        scores[other] = a2
        ts = datetime.combine(d, datetime.min.time()).isoformat() + "Z"
        state.setdefault("history", []).append(
            {
                "at": ts,
                "value": value,
                "label": VALUE_LABELS[value],
                "before": before,
                "after": after,
                "delta": after - before,
                "reason": f"Demo: practised {VALUE_LABELS[value]} in “{title}”.",
                "recipe_id": f"demo-{day_s}",
                "event_type": "finished" if finished else "abandoned",
                "demo": True,
            }
        )
        state["history"].append(
            {
                "at": ts,
                "value": other,
                "label": VALUE_LABELS[other],
                "before": b2,
                "after": a2,
                "delta": a2 - b2,
                "reason": f"Demo side effect on {VALUE_LABELS[other]}.",
                "recipe_id": f"demo-{day_s}",
                "event_type": "choice_made",
                "demo": True,
            }
        )
        bundle = load_day_events(child_id, day_s)
        bundle["sessions"] = [
            {
                "recipe_id": f"demo-{day_s}",
                "title": title,
                "value": value,
                "finished": finished,
                "abandoned": not finished,
            }
        ]
        bundle["events"] = [
            {
                "type": "choice_made",
                "choice_id": "good_choice" if finished else "weak_choice",
                "recipe_id": f"demo-{day_s}",
                "received_at": ts,
            }
        ]
        if i % 2 == 0:
            bundle["real_life_tasks"] = [
                {"task": f"Practise {VALUE_LABELS[value].lower()} at home", "done": True}
            ]
        save_day_events(bundle)
        created.append(day_s)

    save_value_state(state)
    return {"ok": True, "days": created, "child_id": child_id}
