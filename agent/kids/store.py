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
    child["memory"] = _normalize_memory(child.get("memory"))
    child.setdefault("score_history", [])
    if not isinstance(child.get("score_history"), list):
        child["score_history"] = []
    child["score_history"] = child["score_history"][-MAX_DAYS:]
    whatsapp = child.get("whatsapp")
    if not isinstance(whatsapp, dict):
        whatsapp = {}
    whatsapp.setdefault("number", "")
    whatsapp.setdefault("consent", False)
    whatsapp.setdefault("stopped", False)
    whatsapp.setdefault("timezone", "Asia/Karachi")
    child["whatsapp"] = whatsapp
    telegram = child.get("telegram")
    if not isinstance(telegram, dict):
        telegram = {}
    telegram.setdefault("chat_id", "")
    telegram.setdefault("consent", False)
    telegram.setdefault("stopped", False)
    telegram.setdefault("timezone", str(whatsapp.get("timezone") or "Asia/Karachi"))
    telegram.setdefault("link_code", "")
    telegram.setdefault("link_expires", "")
    child["telegram"] = telegram
    if child.get("channel") not in {"telegram", "whatsapp", "email"}:
        child["channel"] = ""
    email = child.get("email")
    if not isinstance(email, dict):
        email = {}
    email.setdefault("address", "")
    email.setdefault("consent", False)
    email.setdefault("stopped", False)
    email.setdefault("timezone", str(whatsapp.get("timezone") or "Asia/Karachi"))
    email.setdefault("last_daily", "")
    child["email"] = email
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


def empty_memory() -> dict[str, Any]:
    return {
        "likes": {"characters": [], "places": [], "activities": []},
        "worked": [],
        "did_not_work": [],
        "adapt": {},
    }


def _unique_texts(items: Any, limit: int = 24) -> list[str]:
    out: list[str] = []
    if not isinstance(items, list):
        return out
    for item in items:
        text = str(item or "").strip()[:48]
        if text and text not in out:
            out.append(text)
    return out[:limit]


def _normalize_memory(raw: Any) -> dict[str, Any]:
    base = empty_memory()
    if not isinstance(raw, dict):
        return base
    likes = raw.get("likes") if isinstance(raw.get("likes"), dict) else {}
    base["likes"] = {
        "characters": _unique_texts(likes.get("characters")),
        "places": _unique_texts(likes.get("places")),
        "activities": _unique_texts(likes.get("activities")),
    }
    worked: list[dict[str, Any]] = []
    for item in raw.get("worked") or []:
        if not isinstance(item, dict):
            continue
        value = str(item.get("value") or "").replace(" ", "_")
        method = str(item.get("method") or "practice")[:32]
        if value:
            worked.append({"value": value, "method": method, "at": str(item.get("at") or "")[:32]})
    missed: list[dict[str, Any]] = []
    for item in raw.get("did_not_work") or []:
        if not isinstance(item, dict):
            continue
        value = str(item.get("value") or "").replace(" ", "_")
        reason = str(item.get("reason") or "skipped")
        if reason not in {"skipped", "swapped"}:
            reason = "skipped"
        if value:
            missed.append(
                {
                    "value": value,
                    "reason": reason,
                    "mission_id": str(item.get("mission_id") or "")[:80],
                    "at": str(item.get("at") or "")[:32],
                }
            )
    base["worked"] = worked[-80:]
    base["did_not_work"] = missed[-80:]
    adapt = raw.get("adapt") if isinstance(raw.get("adapt"), dict) else {}
    clean_adapt: dict[str, Any] = {}
    for key, item in adapt.items():
        if isinstance(item, dict):
            clean_adapt[str(key)] = {
                "method": str(item.get("method") or "normal")[:16],
                "date": str(item.get("date") or "")[:10],
            }
    base["adapt"] = clean_adapt
    return base


def _memory(child: dict[str, Any]) -> dict[str, Any]:
    child["memory"] = _normalize_memory(child.get("memory"))
    return child["memory"]


def remember_like(child: dict[str, Any], kind: str, text: str) -> bool:
    """Add a favourite character, place, or activity. Returns True if it is new."""
    bucket = {"characters": "characters", "places": "places", "activities": "activities"}.get(kind)
    if not bucket:
        return False
    label = str(text or "").strip()[:48]
    if not label:
        return False
    memory = _memory(child)
    likes = memory["likes"][bucket]
    if label in likes:
        return False
    likes.append(label)
    memory["likes"][bucket] = likes[-24:]
    return True


def remember_worked(child: dict[str, Any], value: str, method: str) -> None:
    key = str(value or "").replace(" ", "_")
    if not key:
        return
    memory = _memory(child)
    memory["worked"] = list(memory.get("worked") or [])
    memory["worked"].append({"value": key, "method": str(method or "practice")[:32], "at": _now_iso()})
    memory["worked"] = memory["worked"][-80:]
    append_log(child, "Memory", f"Remembered that {key.replace('_', ' ')} worked with {method or 'practice'}.")


def remember_miss(child: dict[str, Any], value: str, reason: str, mission_id: str = "") -> None:
    key = str(value or "").replace(" ", "_")
    if not key:
        return
    why = "swapped" if reason == "swapped" else "skipped"
    memory = _memory(child)
    memory["did_not_work"] = list(memory.get("did_not_work") or [])
    memory["did_not_work"].append(
        {"value": key, "reason": why, "mission_id": str(mission_id or "")[:80], "at": _now_iso()}
    )
    memory["did_not_work"] = memory["did_not_work"][-80:]
    append_log(child, "Memory", f"Remembered a {why} {key.replace('_', ' ')} mission.")


def seed_likes_from_profile(child: dict[str, Any]) -> None:
    """Quiet hints from the home the parent already described."""
    animals = {str(a).strip().lower() for a in (child.get("animals") or [])}
    if "cat" in animals:
        remember_like(child, "characters", "Billu")
    hero = str(child.get("hero") or "").strip()
    if hero:
        remember_like(child, "characters", hero[:1].upper() + hero[1:])
    for member in child.get("family") or []:
        label = str(member).strip()
        if label:
            remember_like(child, "characters", label[:1].upper() + label[1:])


def favourite_character(child: dict[str, Any]) -> str | None:
    seed_likes_from_profile(child)
    names = list((_memory(child).get("likes") or {}).get("characters") or [])
    for name in names:
        if str(name).lower() == "billu":
            return "Billu"
    return str(names[0]) if names else None


def methods_that_worked(child: dict[str, Any], value: str) -> list[str]:
    key = str(value or "").replace(" ", "_")
    found: list[str] = []
    for item in _memory(child).get("worked") or []:
        if isinstance(item, dict) and item.get("value") == key:
            method = str(item.get("method") or "")
            if method and method not in found:
                found.append(method)
    return found


def snapshot_scores(child: dict[str, Any], day: str) -> None:
    """Keep one score row per day so the weekly chart can compare then and now."""
    scores = child.get("value_scores") or {}
    row = {
        "date": str(day)[:10],
        "scores": {key: round(float(scores.get(key, 0.5)), 3) for key in FOCUS_VALUES},
    }
    hist = [item for item in (child.get("score_history") or []) if isinstance(item, dict) and item.get("date") != row["date"]]
    hist.append(row)
    child["score_history"] = hist[-MAX_DAYS:]


def trim_old_days_inplace(child: dict[str, Any], today: date | None = None) -> None:
    """Keep only the last MAX_DAYS calendar days ending at today."""
    today = today or date.today()
    cutoff = (today - timedelta(days=MAX_DAYS - 1)).isoformat()
    days = child.get("days") or {}
    child["days"] = {k: v for k, v in days.items() if isinstance(k, str) and k >= cutoff}
