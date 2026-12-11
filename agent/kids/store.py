"""Child profile persistence under agent/output/kids/ with atomic writes."""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from shared.atomic_json import atomic_write_json, load_json_file

ROOT = Path(__file__).resolve().parent.parent
OUTPUT_DIR = ROOT / "output" / "kids"

FOCUS_VALUES = [
    "honesty",
    "kindness",
    "patience",
    "respect_for_elders",
    "helping",
    "sharing",
    "cleanliness",
    "gratitude",
    "keeping_promises",
    "kindness_to_animals",
]

MAX_DAYS = 60
MAX_LOG = 300

_SAFE_RE = re.compile(r"[^a-zA-Z0-9_-]+")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_id(child_id: str) -> str:
    cleaned = _SAFE_RE.sub("_", (child_id or "").strip())
    return cleaned[:80] or "child"


def ensure_dirs() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


def child_path(child_id: str) -> Path:
    return OUTPUT_DIR / f"{_safe_id(child_id)}.json"


def default_record(child_id: str, **overrides: Any) -> dict[str, Any]:
    """Create a default child JSON record."""
    base: dict[str, Any] = {
        "child_id": child_id,
        "name": "Friend",
        "hero": "yusuf",
        "age_group": "7-8",
        "family": [],
        "animals": [],
        "goal_minutes": 10,
        "focus_values": ["kindness", "honesty", "helping"],
        "language": "en",
        "days": {},
        "value_scores": {v: 0.5 for v in FOCUS_VALUES},
        "parent_messages": [],
        "log": [],
        "created_at": _now_iso(),
        "updated_at": _now_iso(),
    }
    base.update(overrides)
    base["child_id"] = child_id
    if not isinstance(base.get("value_scores"), dict):
        base["value_scores"] = {v: 0.5 for v in FOCUS_VALUES}
    for v in FOCUS_VALUES:
        base["value_scores"].setdefault(v, 0.5)
    return base


def _trim_days(days: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(days, dict) or len(days) <= MAX_DAYS:
        return days if isinstance(days, dict) else {}
    keys = sorted(k for k in days.keys() if isinstance(k, str))
    keep = set(keys[-MAX_DAYS:])
    return {k: days[k] for k in keys if k in keep}


def _trim_log(log: list[Any]) -> list[Any]:
    if not isinstance(log, list):
        return []
    if len(log) <= MAX_LOG:
        return log
    return log[-MAX_LOG:]


def normalize_child(data: dict[str, Any]) -> dict[str, Any]:
    child = dict(data)
    child.setdefault("child_id", "child")
    child.setdefault("name", "Friend")
    child.setdefault("hero", "yusuf")
    child.setdefault("age_group", "7-8")
    child.setdefault("family", [])
    child.setdefault("animals", [])
    child.setdefault("goal_minutes", 10)
    child.setdefault("focus_values", ["kindness", "honesty", "helping"])
    child.setdefault("language", "en")
    child.setdefault("days", {})
    scores = child.get("value_scores")
    if not isinstance(scores, dict):
        scores = {}
    for v in FOCUS_VALUES:
        scores.setdefault(v, 0.5)
    child["value_scores"] = scores
    child.setdefault("parent_messages", [])
    child["days"] = _trim_days(child.get("days") or {})
    child["log"] = _trim_log(child.get("log") or [])
    return child


def load_child(child_id: str) -> dict[str, Any] | None:
    ensure_dirs()
    path = child_path(child_id)
    data = load_json_file(path, default=None)
    if not isinstance(data, dict):
        return None
    return normalize_child(data)


def save_child(child: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    child = normalize_child(dict(child))
    child["updated_at"] = _now_iso()
    child["days"] = _trim_days(child.get("days") or {})
    child["log"] = _trim_log(child.get("log") or [])
    atomic_write_json(child_path(str(child["child_id"])), child)
    return child


def get_or_create(child_id: str, **overrides: Any) -> dict[str, Any]:
    existing = load_child(child_id)
    if existing is not None:
        return existing
    record = default_record(child_id, **overrides)
    return save_child(record)


def append_log(child: dict[str, Any], role: str, text: str) -> dict[str, Any]:
    log = list(child.get("log") or [])
    log.append({"at": _now_iso(), "role": role, "text": text})
    child["log"] = _trim_log(log)
    return child


def day_key(d: date | str | None = None) -> str:
    if isinstance(d, str) and d.strip():
        return d.strip()[:10]
    if isinstance(d, date):
        return d.isoformat()
    return date.today().isoformat()


def get_day(child: dict[str, Any], d: date | str | None = None) -> dict[str, Any] | None:
    days = child.get("days") or {}
    return days.get(day_key(d))


def ensure_day(child: dict[str, Any], d: date | str | None = None) -> dict[str, Any]:
    key = day_key(d)
    days = dict(child.get("days") or {})
    day = days.get(key)
    if not isinstance(day, dict):
        day = {
            "missions": [],
            "done": [],
            "swapped": [],
            "moods": {},
            "story_id": "",
            "story_done": False,
            "games": [],
            "prayers": [],
            "together_done": False,
        }
        days[key] = day
        child["days"] = days
    return day


def recent_days(child: dict[str, Any], n: int = 7, before: str | None = None) -> list[tuple[str, dict[str, Any]]]:
    """Return up to n day entries before `before` (exclusive), newest last."""
    days = child.get("days") or {}
    keys = sorted(k for k in days.keys() if isinstance(k, str))
    if before:
        keys = [k for k in keys if k < before]
    keys = keys[-n:]
    return [(k, days[k]) for k in keys if isinstance(days.get(k), dict)]


def parse_date(raw: str | None) -> date:
    if raw:
        try:
            return date.fromisoformat(raw.strip()[:10])
        except ValueError:
            pass
    return date.today()


def trim_old_days_inplace(child: dict[str, Any], today: date | None = None) -> None:
    """Keep only the last MAX_DAYS calendar days ending at today."""
    today = today or date.today()
    cutoff = (today - timedelta(days=MAX_DAYS - 1)).isoformat()
    days = child.get("days") or {}
    child["days"] = {k: v for k, v in days.items() if isinstance(k, str) and k >= cutoff}
