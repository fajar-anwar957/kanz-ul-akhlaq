"""SQLite storage and pattern analysis for child progress."""

from __future__ import annotations

import json
import logging
import sqlite3
from collections import Counter
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger(__name__)

DEFAULT_DB_PATH = Path(__file__).resolve().parent / "data" / "memory.db"


class MemoryStore:
    """Persistent session and report storage with pattern helpers."""

    def __init__(self, db_path: str | Path | None = None) -> None:
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    child_id TEXT NOT NULL,
                    date TEXT NOT NULL,
                    game_id TEXT NOT NULL,
                    points INTEGER NOT NULL,
                    max_points INTEGER NOT NULL,
                    good_actions_done TEXT NOT NULL,
                    missed TEXT NOT NULL,
                    wrong_actions TEXT NOT NULL,
                    random_tapping INTEGER NOT NULL,
                    notes TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS reports (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    child_id TEXT NOT NULL,
                    week_start TEXT NOT NULL,
                    week_end TEXT NOT NULL,
                    report TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def save_session(
        self,
        child_id: str,
        date: str,
        game_id: str,
        points: int,
        max_points: int,
        good_actions_done: list[str],
        missed: list[str],
        wrong_actions: list[str],
        random_tapping: bool,
        notes: str,
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO sessions (
                    child_id, date, game_id, points, max_points,
                    good_actions_done, missed, wrong_actions, random_tapping, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    child_id,
                    date,
                    game_id,
                    points,
                    max_points,
                    json.dumps(good_actions_done),
                    json.dumps(missed),
                    json.dumps(wrong_actions),
                    1 if random_tapping else 0,
                    notes,
                ),
            )
            conn.commit()
        logger.info("Saved session for child=%s date=%s game=%s", child_id, date, game_id)

    def get_sessions(
        self,
        child_id: str,
        start: str,
        end: str,
    ) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM sessions
                WHERE child_id = ? AND date >= ? AND date <= ?
                ORDER BY date ASC, id ASC
                """,
                (child_id, start, end),
            ).fetchall()
        return [self._row_to_session(r) for r in rows]

    def get_recent(self, child_id: str, n: int = 10) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT * FROM sessions
                WHERE child_id = ?
                ORDER BY date DESC, id DESC
                LIMIT ?
                """,
                (child_id, n),
            ).fetchall()
        sessions = [self._row_to_session(r) for r in rows]
        sessions.reverse()
        return sessions

    def save_report(
        self,
        child_id: str,
        week_start: str,
        week_end: str,
        report: dict[str, Any],
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO reports (child_id, week_start, week_end, report)
                VALUES (?, ?, ?, ?)
                """,
                (child_id, week_start, week_end, json.dumps(report)),
            )
            conn.commit()
        logger.info("Saved report for child=%s week=%s..%s", child_id, week_start, week_end)

    @staticmethod
    def _row_to_session(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "child_id": row["child_id"],
            "date": row["date"],
            "game_id": row["game_id"],
            "points": row["points"],
            "max_points": row["max_points"],
            "good_actions_done": json.loads(row["good_actions_done"]),
            "missed": json.loads(row["missed"]),
            "wrong_actions": json.loads(row["wrong_actions"]),
            "random_tapping": bool(row["random_tapping"]),
            "notes": row["notes"],
        }


def analyze_patterns(sessions: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute learning patterns in code (not LLM).

    Random-tapping sessions are excluded from learning stats but counted separately.
    """
    learning = [s for s in sessions if not s.get("random_tapping")]
    random_count = sum(1 for s in sessions if s.get("random_tapping"))

    done_counter: Counter[str] = Counter()
    missed_counter: Counter[str] = Counter()
    wrong_counter: Counter[str] = Counter()
    action_attempts: Counter[str] = Counter()

    for s in learning:
        for a in s.get("good_actions_done") or []:
            done_counter[a] += 1
            action_attempts[a] += 1
        for a in s.get("missed") or []:
            missed_counter[a] += 1
            action_attempts[a] += 1
        for a in s.get("wrong_actions") or []:
            wrong_counter[a] += 1

    success_rates: dict[str, float] = {}
    for action, attempts in action_attempts.items():
        success_rates[action] = round(done_counter[action] / attempts, 3) if attempts else 0.0

    most_missed = missed_counter.most_common(1)[0][0] if missed_counter else None
    most_wrong = wrong_counter.most_common(1)[0][0] if wrong_counter else None

    # Trend: first half vs second half average score ratio
    trend = "steady"
    if len(learning) >= 2:
        mid = len(learning) // 2
        first = learning[:mid] or learning[:1]
        second = learning[mid:] or learning[-1:]
        first_avg = _avg_ratio(first)
        second_avg = _avg_ratio(second)
        if second_avg - first_avg >= 0.1:
            trend = "improving"
        elif first_avg - second_avg >= 0.1:
            trend = "declining"
        else:
            trend = "steady"

    games_played = len(learning)
    totals = {
        "learning_games": games_played,
        "random_tapping_sessions": random_count,
        "total_sessions": len(sessions),
    }

    # Convenience: for an action, how often done across learning games
    action_presence: dict[str, dict[str, int]] = {}
    for action in set(list(done_counter) + list(missed_counter)):
        action_presence[action] = {
            "done": done_counter[action],
            "missed": missed_counter[action],
            "attempts": action_attempts[action],
        }

    return {
        "totals": totals,
        "success_rates": success_rates,
        "action_presence": action_presence,
        "most_frequently_missed": most_missed,
        "most_frequent_wrong": most_wrong,
        "trend": trend,
        "random_tapping_count": random_count,
        "score_ratios": [_ratio(s) for s in learning],
    }


def get_coach_hints(
    child_id: str,
    store: Optional[MemoryStore] = None,
    recent_n: int = 20,
) -> list[str]:
    """Return top 1-2 focus areas for the Coach agent."""
    store = store or MemoryStore()
    sessions = store.get_recent(child_id, recent_n)
    if not sessions:
        return ["build foundational kindness habits"]

    patterns = analyze_patterns(sessions)
    hints: list[str] = []

    missed = patterns.get("most_frequently_missed")
    wrong = patterns.get("most_frequent_wrong")
    if missed:
        hints.append(f"practice {missed.replace('_', ' ')}")
    if wrong and len(hints) < 2:
        hints.append(f"avoid rushing into {wrong.replace('_', ' ')}")
    if patterns.get("trend") == "declining" and len(hints) < 2:
        hints.append("reinforce recent values with easier games")
    if not hints:
        hints.append("continue current kindness focus")
    return hints[:2]


def _ratio(session: dict[str, Any]) -> float:
    max_p = session.get("max_points") or 0
    if max_p <= 0:
        return 0.0
    return float(session.get("points") or 0) / float(max_p)


def _avg_ratio(sessions: list[dict[str, Any]]) -> float:
    if not sessions:
        return 0.0
    return sum(_ratio(s) for s in sessions) / len(sessions)
