"""Daily, weekly, and monthly parent reports."""

from __future__ import annotations

import json
import uuid
from datetime import date, timedelta
from typing import Any

from progress.db import get_child, init_db, transaction

PERIODS = {
    "daily": 1,
    "weekly": 7,
    "monthly": 30,
}


def period_window(kind: str, end: date | None = None) -> tuple[date, date]:
    """Inclusive start and end. Weekly is 7 days, monthly is 30 days."""
    if kind not in PERIODS:
        raise ValueError("Report type must be daily, weekly, or monthly.")
    end = end or date.today()
    start = end - timedelta(days=PERIODS[kind] - 1)
    return start, end


def _sessions_between(child_id: str, start: date, end: date) -> list[dict[str, Any]]:
    init_db()
    with transaction() as conn:
        rows = conn.execute(
            """
            SELECT * FROM game_sessions
            WHERE child_id = ? AND completed = 1
              AND substr(played_at, 1, 10) >= ?
              AND substr(played_at, 1, 10) <= ?
            ORDER BY played_at
            """,
            (child_id, start.isoformat(), end.isoformat()),
        ).fetchall()
    return [dict(row) for row in rows]


def _streaks(child_id: str) -> list[dict[str, Any]]:
    init_db()
    with transaction() as conn:
        rows = conn.execute(
            "SELECT * FROM streaks WHERE child_id = ? ORDER BY value",
            (child_id,),
        ).fetchall()
    return [dict(row) for row in rows]


def _average(rows: list[dict[str, Any]]) -> float | None:
    if not rows:
        return None
    return round(sum(float(row["score"]) for row in rows) / len(rows), 1)


def _by_value(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        grouped.setdefault(str(row["value"]), []).append(row)
    out: dict[str, dict[str, Any]] = {}
    for value, items in grouped.items():
        out[value] = {"sessions": len(items), "average_score": _average(items)}
    return out


def build_stats(child_id: str, kind: str, end: date | None = None) -> dict[str, Any]:
    """Aggregate this period and the previous period of the same length."""
    start, end_day = period_window(kind, end)
    length = PERIODS[kind]
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=length - 1)
    current_rows = _sessions_between(child_id, start, end_day)
    previous_rows = _sessions_between(child_id, prev_start, prev_end)
    current_avg = _average(current_rows)
    previous_avg = _average(previous_rows)
    improvement = None
    if current_avg is not None and previous_avg is not None:
        improvement = round(current_avg - previous_avg, 1)
    per_value = _by_value(current_rows)
    prev_by_value = _by_value(previous_rows)
    for value, stats in per_value.items():
        before = (prev_by_value.get(value) or {}).get("average_score")
        if stats["average_score"] is not None and before is not None:
            stats["improvement"] = round(float(stats["average_score"]) - float(before), 1)
        else:
            stats["improvement"] = None
    return {
        "type": kind,
        "period_start": start.isoformat(),
        "period_end": end_day.isoformat(),
        "session_count": len(current_rows),
        "average_score": current_avg,
        "previous_average_score": previous_avg,
        "improvement": improvement,
        "by_value": per_value,
        "streaks": [
            {
                "value": row["value"],
                "current_streak": int(row["current_streak"]),
                "best_streak": int(row["best_streak"]),
            }
            for row in _streaks(child_id)
        ],
    }


def _template_report(name: str, stats: dict[str, Any]) -> dict[str, Any]:
    """Friendly report used when the LLM is unavailable."""
    by_value = stats.get("by_value") or {}
    if by_value:
        ranked = sorted(
            by_value.items(),
            key=lambda item: float(item[1].get("average_score") or 0),
            reverse=True,
        )
        best_value, best_stats = ranked[0]
        weak_value, weak_stats = ranked[-1]
        improved = (
            f"{name} practised {best_value} the most strongly "
            f"(about {best_stats.get('average_score')} out of 100)."
        )
        needs = (
            f"{weak_value} still needs gentle practice "
            f"(about {weak_stats.get('average_score')} out of 100)."
            if weak_value != best_value
            else f"Keep going with {best_value}. A short practice each day helps it stick."
        )
    else:
        improved = f"{name} did not finish a game in this period."
        needs = "A short game most days will start a streak."
        best_value = "kindness"
    tips = [
        f"At dinner, ask {name} one question about {best_value}.",
        "Praise the effort, not only the score.",
        "Try the same value once at home tomorrow, for just a few minutes.",
    ]
    summary = f"{improved} {needs}"
    return {
        "summary": summary,
        "improved": improved,
        "needs_work": needs,
        "tips": tips,
        "urdu": f"آج {name} نے اچھی عادت کی مشق کی۔",
        "source": "template",
    }


def _ask_llm(name: str, stats: dict[str, Any]) -> dict[str, Any] | None:
    from shared.llm import ask_llm

    system = (
        "You write a short parent report about a child's behaviour games. "
        "Use simple English. No shame. Reply with STRICT JSON only: "
        '{"summary":"","improved":"","needs_work":"","tips":["","",""],"urdu":""}. '
        "tips must have 2 or 3 practical ideas for home. "
        "urdu is one optional short supportive sentence, or an empty string."
    )
    text = ask_llm(
        system,
        json.dumps({"child_name": name, "stats": stats}, ensure_ascii=False),
        json_mode=True,
        max_tokens=450,
        temperature=0.4,
        agent_name="progress_report",
    )
    start = (text or "").find("{")
    end = (text or "").rfind("}")
    if start < 0 or end <= start:
        return None
    data = json.loads(text[start : end + 1])
    tips = data.get("tips")
    if not isinstance(data.get("improved"), str) or not isinstance(data.get("needs_work"), str):
        return None
    if not isinstance(tips, list) or len(tips) < 2:
        return None
    clean_tips = [str(tip).strip() for tip in tips if str(tip).strip()][:3]
    if len(clean_tips) < 2:
        return None
    return {
        "summary": str(data.get("summary") or data["improved"]).strip(),
        "improved": data["improved"].strip(),
        "needs_work": data["needs_work"].strip(),
        "tips": clean_tips,
        "urdu": str(data.get("urdu") or "").strip(),
        "source": "llm",
    }


def save_report(child_id: str, stats: dict[str, Any], content: dict[str, Any]) -> dict[str, Any]:
    """Store one report row and return it."""
    init_db()
    report_id = f"r_{uuid.uuid4().hex[:10]}"
    from datetime import datetime, timezone

    created = datetime.now(timezone.utc).isoformat()
    payload = {**content, "stats": stats}
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO reports (id, child_id, type, period_start, period_end, content, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                report_id,
                child_id,
                stats["type"],
                stats["period_start"],
                stats["period_end"],
                json.dumps(payload, ensure_ascii=False),
                created,
            ),
        )
    return {
        "id": report_id,
        "child_id": child_id,
        "type": stats["type"],
        "period_start": stats["period_start"],
        "period_end": stats["period_end"],
        "content": payload,
        "created_at": created,
    }


def latest_report(child_id: str, kind: str) -> dict[str, Any] | None:
    init_db()
    with transaction() as conn:
        row = conn.execute(
            """
            SELECT * FROM reports
            WHERE child_id = ? AND type = ?
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (child_id, kind),
        ).fetchone()
    if row is None:
        return None
    return {
        "id": row["id"],
        "child_id": row["child_id"],
        "type": row["type"],
        "period_start": row["period_start"],
        "period_end": row["period_end"],
        "content": json.loads(row["content"]),
        "created_at": row["created_at"],
    }


def report_exists(child_id: str, kind: str, period_end: str) -> bool:
    init_db()
    with transaction() as conn:
        row = conn.execute(
            """
            SELECT id FROM reports
            WHERE child_id = ? AND type = ? AND period_end = ?
            LIMIT 1
            """,
            (child_id, kind, period_end),
        ).fetchone()
    return row is not None


def generate_report(
    child_id: str,
    kind: str,
    *,
    end: date | None = None,
    use_llm: bool = True,
) -> dict[str, Any]:
    """Build one report and store it. LLM failure uses a simple written fallback."""
    child = get_child(child_id)
    if child is None:
        raise ValueError("Child not found.")
    stats = build_stats(child_id, kind, end)
    content = None
    if use_llm:
        try:
            content = _ask_llm(str(child["name"]), stats)
        except Exception as exc:
            print(f"[progress] report LLM failed: {exc}")
            content = None
    if content is None:
        content = _template_report(str(child["name"]), stats)
    return save_report(child_id, stats, content)
