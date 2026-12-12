"""
Child profile reader for story agents.

Profiles are written by the Parent Interview Agent under
agent/data/profiles/<child_id>.json.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
PROFILES_DIR = ROOT / "data" / "profiles"


def _safe(child_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (child_id or "").strip())
    return cleaned[:64] or "child"


def get_child_profile(child_id: str) -> dict[str, Any] | None:
    """
    Return the structured child profile for story agents, or None if missing.

    Expected keys (when present):
      child_id, name, age, hero, family_members,
      goals, weak_values, interests, avoid, struggles, routine,
      interview_complete, profile_confirmed, photo_tasks_enabled,
      yesterday_task_done (title, thank_you_line, value, asked_by, date, …)
    """
    path = PROFILES_DIR / f"{_safe(child_id)}.json"
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    if not isinstance(data, dict):
        return None
    return data
