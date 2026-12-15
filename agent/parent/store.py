"""JSON file persistence under agent/data/."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from parent.constants import DEFAULT_VALUE_SCORE, VALUE_KEYS

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PARENTS_DIR = DATA_DIR / "parents"
PROFILES_DIR = DATA_DIR / "profiles"
EVENTS_DIR = DATA_DIR / "events"
VALUES_DIR = DATA_DIR / "values"
NOTIFS_DIR = DATA_DIR / "notifications"
REPORTS_DIR = DATA_DIR / "reports"
INTERVIEWS_DIR = DATA_DIR / "interviews"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (name or "").strip())
    return cleaned[:64] or "x"


def ensure_dirs() -> None:
    for d in (
        PARENTS_DIR,
        PROFILES_DIR,
        EVENTS_DIR,
        VALUES_DIR,
        NOTIFS_DIR,
        REPORTS_DIR,
        INTERVIEWS_DIR,
    ):
        d.mkdir(parents=True, exist_ok=True)


def _read(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return default


def _write(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


# —— Parents ——


def parent_path(parent_id: str) -> Path:
    return PARENTS_DIR / f"{_safe(parent_id)}.json"


def list_parents() -> list[dict[str, Any]]:
    ensure_dirs()
    out: list[dict[str, Any]] = []
    for path in PARENTS_DIR.glob("*.json"):
        data = _read(path, None)
        if isinstance(data, dict):
            out.append(data)
    return out


def find_parent_by_name(name: str) -> dict[str, Any] | None:
    needle = (name or "").strip().lower()
    for p in list_parents():
        if str(p.get("name", "")).strip().lower() == needle:
            return p
    return None


def get_parent(parent_id: str) -> dict[str, Any] | None:
    data = _read(parent_path(parent_id), None)
    return data if isinstance(data, dict) else None


def save_parent(parent: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    parent = dict(parent)
    parent["updated_at"] = _now()
    _write(parent_path(str(parent["parent_id"])), parent)
    return parent


def hash_pin(pin: str) -> str:
    """Store a PIN only as a salted PBKDF2 hash, never as plain text."""
    salt = os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac("sha256", str(pin).strip().encode(), bytes.fromhex(salt), 200_000).hex()
    return f"pbkdf2${salt}${digest}"


def check_pin(stored: str, pin: str) -> bool:
    """Compare a typed PIN with the stored hash (older plain entries still work once)."""
    stored = str(stored or "")
    if not stored.startswith("pbkdf2$"):
        return hmac.compare_digest(stored, str(pin).strip())
    _, salt, digest = stored.split("$", 2)
    test = hashlib.pbkdf2_hmac("sha256", str(pin).strip().encode(), bytes.fromhex(salt), 200_000).hex()
    return hmac.compare_digest(test, digest)


def create_parent(name: str, pin: str) -> dict[str, Any]:
    ensure_dirs()
    parent_id = f"p_{uuid.uuid4().hex[:10]}"
    parent = {
        "parent_id": parent_id,
        "name": (name or "").strip(),
        "pin": hash_pin(pin),
        "child_ids": [],
        "created_at": _now(),
        "updated_at": _now(),
    }
    return save_parent(parent)


# —— Children / profiles ——


def profile_path(child_id: str) -> Path:
    return PROFILES_DIR / f"{_safe(child_id)}.json"


def get_child(child_id: str) -> dict[str, Any] | None:
    data = _read(profile_path(child_id), None)
    return data if isinstance(data, dict) else None


def save_child(child: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    child = dict(child)
    child["updated_at"] = _now()
    _write(profile_path(str(child["child_id"])), child)
    return child


def create_child(
    parent_id: str,
    *,
    name: str,
    age: int,
    hero: str,
    family_members: list[str] | None = None,
) -> dict[str, Any]:
    ensure_dirs()
    child_id = f"c_{uuid.uuid4().hex[:10]}"
    hero_n = (hero or "Yusuf").strip().title()
    if hero_n not in ("Yusuf", "Mariyam"):
        hero_n = "Yusuf"
    child = {
        "child_id": child_id,
        "parent_id": parent_id,
        "name": (name or "").strip(),
        "age": int(age),
        "hero": hero_n,
        "family_members": list(family_members or []),
        "goals": [],
        "weak_values": [],
        "interests": [],
        "avoid": [],
        "struggles": [],
        "routine": "",
        "interview_complete": False,
        "last_interview_at": None,
        "profile_confirmed": False,
        "photo_tasks_enabled": False,
        "yesterday_task_done": None,
        "created_at": _now(),
        "updated_at": _now(),
    }
    save_child(child)
    parent = get_parent(parent_id)
    if parent is not None:
        ids = list(parent.get("child_ids") or [])
        if child_id not in ids:
            ids.append(child_id)
        parent["child_ids"] = ids
        save_parent(parent)
    # Seed value scores
    ensure_value_state(child_id)
    return child


def latest_play_child_id() -> str | None:
    """Most recently confirmed parent profile, so the game can follow that child."""
    ensure_dirs()
    best_id: str | None = None
    best_rank = ""
    for path in PROFILES_DIR.glob("*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            continue
        if not isinstance(data, dict):
            continue
        if not (data.get("profile_confirmed") or data.get("weak_values") or data.get("goals")):
            continue
        rank = ("1" if data.get("profile_confirmed") else "0") + str(data.get("updated_at") or "")
        if rank >= best_rank:
            best_rank = rank
            best_id = str(data.get("child_id") or path.stem)
    return best_id


def list_children_for_parent(parent_id: str) -> list[dict[str, Any]]:
    parent = get_parent(parent_id)
    if not parent:
        return []
    out: list[dict[str, Any]] = []
    for cid in parent.get("child_ids") or []:
        child = get_child(str(cid))
        if child:
            out.append(child)
    return out


# —— Value scores ——


def values_path(child_id: str) -> Path:
    return VALUES_DIR / f"{_safe(child_id)}.json"


def default_value_state(child_id: str) -> dict[str, Any]:
    return {
        "child_id": child_id,
        "scores": {k: DEFAULT_VALUE_SCORE for k in VALUE_KEYS},
        "history": [],
        "updated_at": _now(),
    }


def ensure_value_state(child_id: str) -> dict[str, Any]:
    ensure_dirs()
    path = values_path(child_id)
    data = _read(path, None)
    if not isinstance(data, dict):
        data = default_value_state(child_id)
        _write(path, data)
        return data
    scores = dict(data.get("scores") or {})
    for k in VALUE_KEYS:
        scores.setdefault(k, DEFAULT_VALUE_SCORE)
    data["scores"] = scores
    data.setdefault("history", [])
    return data


def save_value_state(state: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    state = dict(state)
    state["updated_at"] = _now()
    _write(values_path(str(state["child_id"])), state)
    return state


# —— Events ——


def events_day_path(child_id: str, day: str) -> Path:
    return EVENTS_DIR / _safe(child_id) / f"{day}.json"


def load_day_events(child_id: str, day: str) -> dict[str, Any]:
    ensure_dirs()
    path = events_day_path(child_id, day)
    data = _read(path, None)
    if isinstance(data, dict):
        return data
    return {
        "child_id": child_id,
        "date": day,
        "events": [],
        "sessions": [],
        "real_life_tasks": [],
    }


def save_day_events(bundle: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    path = events_day_path(str(bundle["child_id"]), str(bundle["date"]))
    _write(path, bundle)
    return bundle


def append_events(
    child_id: str,
    events: list[Any],
    *,
    recipe_id: str | None = None,
    day: str | None = None,
) -> dict[str, Any]:
    day = day or datetime.now().date().isoformat()
    bundle = load_day_events(child_id, day)
    stamped: list[dict[str, Any]] = []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        row = dict(ev)
        row.setdefault("received_at", _now())
        if recipe_id:
            row.setdefault("recipe_id", recipe_id)
        stamped.append(row)
    bundle.setdefault("events", []).extend(stamped)
    return save_day_events(bundle)


def list_event_days(child_id: str) -> list[str]:
    folder = EVENTS_DIR / _safe(child_id)
    if not folder.exists():
        return []
    days = sorted(p.stem for p in folder.glob("*.json"))
    return days


# —— Notifications ——


def notifs_path(parent_id: str) -> Path:
    return NOTIFS_DIR / f"{_safe(parent_id)}.json"


def list_notifications(parent_id: str) -> list[dict[str, Any]]:
    data = _read(notifs_path(parent_id), {"items": []})
    items = data.get("items") if isinstance(data, dict) else []
    return list(items or [])


def add_notification(
    parent_id: str,
    *,
    kind: str,
    title: str,
    body: str,
    child_id: str | None = None,
    photo_id: str | None = None,
    task_id: str | None = None,
    description: str | None = None,
) -> dict[str, Any]:
    ensure_dirs()
    items = list_notifications(parent_id)
    note = {
        "id": f"n_{uuid.uuid4().hex[:10]}",
        "kind": kind,
        "title": title,
        "body": body,
        "child_id": child_id,
        "photo_id": photo_id,
        "task_id": task_id,
        "description": description,
        "read": False,
        "created_at": _now(),
    }
    items.insert(0, note)
    _write(notifs_path(parent_id), {"parent_id": parent_id, "items": items[:100]})
    return note


def mark_notification_read(parent_id: str, note_id: str) -> dict[str, Any] | None:
    items = list_notifications(parent_id)
    found = None
    for item in items:
        if item.get("id") == note_id:
            item["read"] = True
            found = item
            break
    _write(notifs_path(parent_id), {"parent_id": parent_id, "items": items})
    return found


# —— Interviews ——


def interview_path(child_id: str) -> Path:
    return INTERVIEWS_DIR / f"{_safe(child_id)}.json"


def load_interview(child_id: str) -> dict[str, Any]:
    data = _read(interview_path(child_id), None)
    if isinstance(data, dict):
        return data
    return {
        "child_id": child_id,
        "mode": "first",
        "messages": [],
        "draft_profile": None,
        "complete": False,
        "updated_at": _now(),
    }


def save_interview(state: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    state = dict(state)
    state["updated_at"] = _now()
    _write(interview_path(str(state["child_id"])), state)
    return state


# —— Reports cache ——


def report_path(child_id: str, kind: str, key: str) -> Path:
    return REPORTS_DIR / _safe(child_id) / f"{kind}_{_safe(key)}.json"


def save_report(child_id: str, kind: str, key: str, report: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    path = report_path(child_id, kind, key)
    _write(path, report)
    return report


def load_report(child_id: str, kind: str, key: str) -> dict[str, Any] | None:
    data = _read(report_path(child_id, kind, key), None)
    return data if isinstance(data, dict) else None
