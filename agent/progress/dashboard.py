"""Numbers the parent dashboard draws: radar, weekly lines, streaks, reports."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from progress.db import get_child, init_db, list_children, transaction
from progress.reports import latest_report

MILESTONES = (3, 7, 14, 30)


def _badges(best: int) -> list[str]:
    return [f"{days}-day" for days in MILESTONES if best >= days]


def _avg_for_value(child_id: str, value: str, start: date, end: date) -> float | None:
    init_db()
    with transaction() as conn:
        row = conn.execute(
            """
            SELECT AVG(score) AS avg_score, COUNT(*) AS n
            FROM game_sessions
            WHERE child_id = ? AND value = ? AND completed = 1
              AND substr(played_at, 1, 10) >= ?
              AND substr(played_at, 1, 10) <= ?
            """,
            (child_id, value, start.isoformat(), end.isoformat()),
        ).fetchone()
    if row is None or not row["n"]:
        return None
    return round(float(row["avg_score"]), 1)


def dashboard(child_id: str, *, today: date | None = None) -> dict[str, Any]:
    """One child's dashboard payload, including siblings for the selector."""
    child = get_child(child_id)
    if child is None:
        raise ValueError("Child not found.")
    today = today or date.today()
    values = list(child.get("target_values") or [])
    week_start = today - timedelta(days=6)
    radar = []
    for value in values:
        recent = _avg_for_value(child_id, value, week_start, today)
        if recent is None:
            recent = _avg_for_value(child_id, value, date(2000, 1, 1), today)
        radar.append({"value": value, "score": 0 if recent is None else recent})

    weekly = []
    for index in range(3, -1, -1):
        end = today - timedelta(days=index * 7)
        start = end - timedelta(days=6)
        scores = {value: _avg_for_value(child_id, value, start, end) or 0 for value in values}
        weekly.append({"week_start": start.isoformat(), "week_end": end.isoformat(), "scores": scores})

    init_db()
    with transaction() as conn:
        rows = conn.execute(
            "SELECT * FROM streaks WHERE child_id = ? ORDER BY value",
            (child_id,),
        ).fetchall()
    by_value = {row["value"]: row for row in rows}
    streaks = []
    for value in values:
        row = by_value.get(value)
        current = int(row["current_streak"]) if row else 0
        best = int(row["best_streak"]) if row else 0
        streaks.append(
            {
                "value": value,
                "current_streak": current,
                "best_streak": best,
                "badges": _badges(best),
            }
        )

    siblings = [
        {"id": item["id"], "name": item["name"]}
        for item in list_children(str(child["parent_id"]))
    ]
    return {
        "child": child,
        "children": siblings,
        "radar": radar,
        "weekly": weekly,
        "streaks": streaks,
        "reports": {
            "daily": latest_report(child_id, "daily"),
            "weekly": latest_report(child_id, "weekly"),
            "monthly": latest_report(child_id, "monthly"),
        },
    }
