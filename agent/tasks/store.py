"""Persist daily tasks and photo proof under agent/data/."""

from __future__ import annotations

import json
import re
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
TASKS_DIR = DATA_DIR / "tasks"
PHOTOS_DIR = DATA_DIR / "photos"
PHOTO_META_DIR = DATA_DIR / "photo_meta"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", (name or "").strip())
    return cleaned[:64] or "x"


def ensure_dirs() -> None:
    for d in (TASKS_DIR, PHOTOS_DIR, PHOTO_META_DIR):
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


def task_day_path(child_id: str, day: str) -> Path:
    return TASKS_DIR / _safe(child_id) / f"{day}.json"


def get_task_for_day(child_id: str, day: str | None = None) -> dict[str, Any] | None:
    day = day or date.today().isoformat()
    data = _read(task_day_path(child_id, day), None)
    return data if isinstance(data, dict) else None


def save_task(task: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    task = dict(task)
    task["updated_at"] = _now()
    path = task_day_path(str(task["child_id"]), str(task["date"]))
    _write(path, task)
    return task


def get_task(task_id: str) -> dict[str, Any] | None:
    ensure_dirs()
    for path in TASKS_DIR.rglob("*.json"):
        data = _read(path, None)
        if isinstance(data, dict) and data.get("task_id") == task_id:
            return data
    return None


def save_photo_bytes(
    *,
    child_id: str,
    task_id: str,
    raw: bytes,
    content_type: str = "image/jpeg",
) -> dict[str, Any]:
    ensure_dirs()
    photo_id = f"ph_{uuid.uuid4().hex[:12]}"
    ext = ".jpg"
    if "png" in content_type:
        ext = ".png"
    elif "webp" in content_type:
        ext = ".webp"
    filename = f"{photo_id}{ext}"
    path = PHOTOS_DIR / filename
    path.write_bytes(raw)
    meta = {
        "photo_id": photo_id,
        "child_id": child_id,
        "task_id": task_id,
        "filename": filename,
        "content_type": content_type,
        "path": str(path.relative_to(DATA_DIR)).replace("\\", "/"),
        "bytes": len(raw),
        "created_at": _now(),
    }
    _write(PHOTO_META_DIR / f"{photo_id}.json", meta)
    return meta


def get_photo_meta(photo_id: str) -> dict[str, Any] | None:
    data = _read(PHOTO_META_DIR / f"{_safe(photo_id)}.json", None)
    return data if isinstance(data, dict) else None


def photo_file_path(meta: dict[str, Any]) -> Path:
    return PHOTOS_DIR / str(meta.get("filename") or "")


def list_photos_for_child(child_id: str) -> list[dict[str, Any]]:
    ensure_dirs()
    out: list[dict[str, Any]] = []
    for path in PHOTO_META_DIR.glob("*.json"):
        data = _read(path, None)
        if isinstance(data, dict) and data.get("child_id") == child_id:
            out.append(data)
    out.sort(key=lambda m: str(m.get("created_at") or ""), reverse=True)
    return out


def delete_photo(photo_id: str) -> bool:
    meta = get_photo_meta(photo_id)
    if meta is None:
        return False
    path = photo_file_path(meta)
    if path.exists():
        path.unlink()
    meta_path = PHOTO_META_DIR / f"{_safe(photo_id)}.json"
    if meta_path.exists():
        meta_path.unlink()
    # Clear photo refs on task
    task_id = meta.get("task_id")
    if task_id:
        task = get_task(str(task_id))
        if task and task.get("photo_id") == photo_id:
            task["photo_id"] = None
            task["photo_deleted"] = True
            save_task(task)
    return True
