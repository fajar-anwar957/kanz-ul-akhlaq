"""SQLite tables for children, sessions, streaks, and reports.

The database file lives under agent/data/, which is gitignored.
Only name, age, class, an optional concern, and play scores are stored.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data" / "progress.sqlite"

_init_lock = threading.Lock()
_ready = False


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def connect() -> sqlite3.Connection:
    """Open a connection. Prefer transaction(), which also closes it."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


@contextmanager
def transaction() -> Iterator[sqlite3.Connection]:
    """Commit on success, roll back on error, and always close."""
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create tables once per process."""
    global _ready
    if _ready:
        return
    with _init_lock:
        if _ready:
            return
        with transaction() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS parents (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS children (
                    id TEXT PRIMARY KEY,
                    parent_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    age INTEGER NOT NULL,
                    school_class TEXT NOT NULL,
                    concern TEXT,
                    target_values TEXT NOT NULL,
                    value_reasoning TEXT,
                    consent INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS game_sessions (
                    id TEXT PRIMARY KEY,
                    child_id TEXT NOT NULL,
                    value TEXT NOT NULL,
                    game_id TEXT NOT NULL,
                    score REAL NOT NULL,
                    completed INTEGER NOT NULL,
                    played_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS streaks (
                    id TEXT PRIMARY KEY,
                    child_id TEXT NOT NULL,
                    value TEXT NOT NULL,
                    current_streak INTEGER NOT NULL,
                    best_streak INTEGER NOT NULL,
                    last_active_date TEXT,
                    UNIQUE(child_id, value)
                );
                CREATE TABLE IF NOT EXISTS reports (
                    id TEXT PRIMARY KEY,
                    child_id TEXT NOT NULL,
                    type TEXT NOT NULL,
                    period_start TEXT NOT NULL,
                    period_end TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_sessions_child
                    ON game_sessions(child_id, played_at);
                CREATE INDEX IF NOT EXISTS idx_reports_child
                    ON reports(child_id, type, period_end);
                """
            )
        _ready = True


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def child_row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    """Public child shape. `class` is the school class; the column is school_class."""
    values = json.loads(row["target_values"] or "[]")
    return {
        "id": row["id"],
        "parent_id": row["parent_id"],
        "name": row["name"],
        "age": int(row["age"]),
        "class": row["school_class"],
        "concern": row["concern"] or "",
        "target_values": values,
        "reasoning": row["value_reasoning"] or "",
        "created_at": row["created_at"],
    }


def create_parent(name: str) -> dict[str, Any]:
    init_db()
    parent_id = new_id("p")
    created = _now()
    with transaction() as conn:
        conn.execute(
            "INSERT INTO parents (id, name, created_at) VALUES (?, ?, ?)",
            (parent_id, name.strip() or "Parent", created),
        )
    return {"id": parent_id, "name": name.strip() or "Parent", "created_at": created}


def get_parent(parent_id: str) -> dict[str, Any] | None:
    init_db()
    with transaction() as conn:
        row = conn.execute("SELECT * FROM parents WHERE id = ?", (parent_id,)).fetchone()
    if row is None:
        return None
    return {"id": row["id"], "name": row["name"], "created_at": row["created_at"]}


def insert_child(child: dict[str, Any]) -> dict[str, Any]:
    init_db()
    with transaction() as conn:
        conn.execute(
            """
            INSERT INTO children (
                id, parent_id, name, age, school_class, concern,
                target_values, value_reasoning, consent, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                child["id"],
                child["parent_id"],
                child["name"],
                int(child["age"]),
                child["class"],
                child.get("concern") or "",
                json.dumps(child["target_values"]),
                child.get("reasoning") or "",
                1 if child.get("consent") else 0,
                child["created_at"],
            ),
        )
    return get_child(child["id"]) or child


def get_child(child_id: str) -> dict[str, Any] | None:
    init_db()
    with transaction() as conn:
        row = conn.execute("SELECT * FROM children WHERE id = ?", (child_id,)).fetchone()
    return child_row_to_dict(row) if row else None


def list_children(parent_id: str) -> list[dict[str, Any]]:
    init_db()
    with transaction() as conn:
        rows = conn.execute(
            "SELECT * FROM children WHERE parent_id = ? ORDER BY created_at",
            (parent_id,),
        ).fetchall()
    return [child_row_to_dict(row) for row in rows]


def list_all_children() -> list[dict[str, Any]]:
    init_db()
    with transaction() as conn:
        rows = conn.execute("SELECT * FROM children ORDER BY created_at").fetchall()
    return [child_row_to_dict(row) for row in rows]
