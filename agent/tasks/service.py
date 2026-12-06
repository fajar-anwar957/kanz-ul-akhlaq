"""HTTP-facing helpers for daily tasks + photo upload."""

from __future__ import annotations

import base64
from typing import Any

from parent.store import get_child, save_child
from tasks.complete import mark_task_done, parent_confirm_task
from tasks.daily import get_today_task
from tasks.photo_check import check_photo
from tasks.store import (
    delete_photo,
    get_photo_meta,
    get_task,
    list_photos_for_child,
    photo_file_path,
    save_photo_bytes,
    save_task,
)


def set_photo_tasks_enabled(child_id: str, enabled: bool) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    child["photo_tasks_enabled"] = bool(enabled)
    save_child(child)
    return {"ok": True, "child": child}


def upload_and_check(
    task_id: str,
    raw: bytes,
    *,
    content_type: str = "image/jpeg",
    force: bool = False,
) -> dict[str, Any]:
    task = get_task(task_id)
    if task is None:
        return {"ok": False, "error": "task not found"}
    child = get_child(str(task["child_id"]))
    if child is None:
        return {"ok": False, "error": "child not found"}

    photos_on = bool(child.get("photo_tasks_enabled"))
    if not photos_on and not force:
        return {
            "ok": False,
            "error": "photo_tasks_disabled",
            "message": "Photo proof is off. A parent can switch it on in the parent desk.",
        }

    if not raw:
        return {"ok": False, "error": "empty photo"}

    # Cap ~8MB
    if len(raw) > 8 * 1024 * 1024:
        return {"ok": False, "error": "photo too large (max 8MB)"}

    meta = save_photo_bytes(
        child_id=str(task["child_id"]),
        task_id=task_id,
        raw=raw,
        content_type=content_type,
    )
    result = check_photo(task, raw, content_type=content_type)
    task["photo_id"] = meta["photo_id"]
    task["check_result"] = result
    task["status"] = str(result.get("result") or "unclear")
    task["photo_description"] = result.get("description")
    save_task(task)

    closed = None
    outcome = str(result.get("result") or "unclear")
    if outcome in ("done", "probably_done"):
        closed = mark_task_done(
            task_id,
            via="photo",
            photo_id=meta["photo_id"],
            description=result.get("description"),
            check_result=outcome,
        )
    elif outcome == "unclear" and child.get("parent_id"):
        # Soft ping so the parent can confirm or coach another photo
        from parent.store import add_notification

        add_notification(
            str(child["parent_id"]),
            kind="task_confirm",
            title="Mission photo needs a look",
            body=(
                f"{child.get('name') or 'Your child'} sent a photo for "
                f"“{task.get('title')}”. The helper wasn't sure — confirm if it looks done."
            ),
            child_id=str(child["child_id"]),
            photo_id=meta["photo_id"],
            task_id=task_id,
            description=result.get("description"),
        )

    return {
        "ok": True,
        "task_id": task_id,
        "photo": meta,
        "check": result,
        "task": get_task(task_id),
        "loop": closed,
        "child_message": result.get("child_message"),
    }


def decode_data_url(data_url: str) -> tuple[bytes, str]:
    text = (data_url or "").strip()
    content_type = "image/jpeg"
    if text.startswith("data:") and "," in text:
        header, b64 = text.split(",", 1)
        if ";" in header:
            content_type = header[5:].split(";")[0] or content_type
        raw = base64.b64decode(b64)
        return raw, content_type
    return base64.b64decode(text), content_type


def photos_for_child(child_id: str) -> dict[str, Any]:
    if get_child(child_id) is None:
        return {"ok": False, "error": "child not found"}
    return {"ok": True, "photos": list_photos_for_child(child_id)}


def remove_photo(photo_id: str, *, parent_id: str | None = None) -> dict[str, Any]:
    meta = get_photo_meta(photo_id)
    if meta is None:
        return {"ok": False, "error": "photo not found"}
    if parent_id:
        child = get_child(str(meta.get("child_id")))
        if child is None or child.get("parent_id") != parent_id:
            return {"ok": False, "error": "not allowed"}
    ok = delete_photo(photo_id)
    return {"ok": ok}


def read_photo_bytes(photo_id: str) -> tuple[bytes, str] | None:
    meta = get_photo_meta(photo_id)
    if meta is None:
        return None
    path = photo_file_path(meta)
    if not path.exists():
        return None
    return path.read_bytes(), str(meta.get("content_type") or "image/jpeg")


# Re-exports for API convenience
__all__ = [
    "get_today_task",
    "upload_and_check",
    "set_photo_tasks_enabled",
    "parent_confirm_task",
    "photos_for_child",
    "remove_photo",
    "read_photo_bytes",
    "decode_data_url",
    "get_task",
]
