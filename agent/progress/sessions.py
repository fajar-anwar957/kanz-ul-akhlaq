"""Save a finished game and update that value's streak."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from progress.db import get_child, init_db, transaction
from progress.streaks import next_streak
from progress.value_map import to_game_value


def _today() -> date:
    return date.today()


def _parse_day(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def least_played_target(child_id: str, targets: list[str], *, today: date | None = None) -> str:
    """Pick the target practised least often in the last 14 days."""
    today = today or _today()
    start = (today - timedelta(days=13)).isoformat()
    counts = {value: 0 for value in targets}
    init_db()
    with transaction() as conn:
        rows = conn.execute(
            """
            SELECT value, COUNT(*) AS n
            FROM game_sessions
            WHERE child_id = ? AND completed = 1 AND substr(played_at, 1, 10) >= ?
            GROUP BY value
            """,
            (child_id, start),
        ).fetchall()
    for row in rows:
        if row["value"] in counts:
            counts[row["value"]] = int(row["n"])
    return sorted(targets, key=lambda value: (counts[value], targets.index(value)))[0]


def progress_value_for_game(child: dict[str, Any], game_value: str) -> str:
    """Turn a menu value back into one of this child's target values."""
    targets = list(child.get("target_values") or [])
    matches = [value for value in targets if to_game_value(value) == game_value or value == game_value]
    if not matches:
        return str(game_value or "kindness")
    if len(matches) == 1:
        return matches[0]
    return least_played_target(str(child["id"]), matches)


def _upsert_streak(conn: Any, child_id: str, value: str, played_on: date) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM streaks WHERE child_id = ? AND value = ?",
        (child_id, value),
    ).fetchone()
    if row is None:
        current, best, last, _changed = next_streak(0, 0, None, played_on)
        streak_id = f"s_{uuid.uuid4().hex[:10]}"
        conn.execute(
            """
            INSERT INTO streaks (id, child_id, value, current_streak, best_streak, last_active_date)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (streak_id, child_id, value, current, best, last.isoformat() if last else None),
        )
    else:
        current, best, last, _changed = next_streak(
            int(row["current_streak"]),
            int(row["best_streak"]),
            _parse_day(row["last_active_date"]),
            played_on,
        )
        streak_id = row["id"]
        conn.execute(
            """
            UPDATE streaks
            SET current_streak = ?, best_streak = ?, last_active_date = ?
            WHERE id = ?
            """,
            (current, best, last.isoformat() if last else None, streak_id),
        )
    return {
        "id": streak_id,
        "child_id": child_id,
        "value": value,
        "current_streak": current,
        "best_streak": best,
        "last_active_date": last.isoformat() if last else None,
    }


def record_completed_session(
    child_id: str,
    value: str,
    game_id: str,
    score: float,
    *,
    played_on: date | None = None,
    completed: bool = True,
) -> dict[str, Any] | None:
    """Insert a session. Streaks move only when the game was completed."""
    child = get_child(child_id)
    if child is None:
        return None
    played_on = played_on or _today()
    played_at = datetime.combine(played_on, datetime.now().time(), tzinfo=timezone.utc).isoformat()
    # Keep the clock stable for historical seed days (noon UTC).
    if played_on != _today():
        played_at = f"{played_on.isoformat()}T12:00:00+00:00"
    session_id = f"g_{uuid.uuid4().hex[:10]}"
    score_n = max(0.0, min(100.0, float(score)))
    init_db()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO game_sessions (id, child_id, value, game_id, score, completed, played_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (session_id, child_id, value, game_id, score_n, 1 if completed else 0, played_at),
        )
        streak = None
        if completed:
            streak = _upsert_streak(conn, child_id, value, played_on)
    return {"id": session_id, "streak": streak}


def record_game_if_tracked(session: dict[str, Any]) -> dict[str, Any] | None:
    """Record a game-engine session when its child_id was onboarded. Otherwise do nothing."""
    child_id = str(session.get("child_id") or "")
    child = get_child(child_id)
    if child is None or not session.get("ended"):
        return None
    game_value = str(session.get("value") or "")
    value = progress_value_for_game(child, game_value)
    points = float(session.get("points") or 0)
    # Game points are usually out of 10. Store a 0–100 score.
    score = points * 10 if points <= 10 else points
    return record_completed_session(
        child_id,
        value,
        str(session.get("recipe_id") or "game"),
        score,
        completed=True,
    )
