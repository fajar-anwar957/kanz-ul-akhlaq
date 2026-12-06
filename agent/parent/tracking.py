"""Mirror /session/events and /session/end into the parent data store."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any, Callable

from parent.store import (
    add_notification,
    append_events,
    get_child,
    load_day_events,
    save_day_events,
)
from parent.value_tracker import recent_dishonest_streak, score_events, score_session_end

ROOT = Path(__file__).resolve().parent.parent
SESSIONS_DIR = ROOT / "output" / "sessions"


def _load_game_session(recipe_id: str) -> dict[str, Any] | None:
    safe = "".join(c for c in recipe_id if c.isalnum() or c in ("-", "_")) or "session"
    path = SESSIONS_DIR / f"{safe}.json"
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    return data if isinstance(data, dict) else None


def _resolve_child_id(recipe_id: str, body: dict[str, Any]) -> str | None:
    if body.get("child_id"):
        return str(body["child_id"])
    session = _load_game_session(recipe_id)
    if session and session.get("child_id"):
        return str(session["child_id"])
    return None


def ingest_events(recipe_id: str, events: list[Any], *, child_id: str | None = None) -> dict[str, Any]:
    session = _load_game_session(recipe_id)
    cid = child_id or (str(session["child_id"]) if session and session.get("child_id") else None)
    if not cid:
        return {"ok": False, "error": "no child_id for recipe"}
    child = get_child(cid)
    # Still store events even if child was created only on game side
    append_events(cid, events, recipe_id=recipe_id)
    recipe = (session or {}).get("recipe") or {}
    recipe_value = (session or {}).get("value") or recipe.get("value")
    changes = score_events(
        cid,
        events,
        recipe_id=recipe_id,
        recipe_value=str(recipe_value) if recipe_value else None,
    )

    # Concern: repeated dishonest choices
    if child and child.get("parent_id"):
        streak = recent_dishonest_streak(cid)
        if streak >= 3:
            add_notification(
                str(child["parent_id"]),
                kind="concern",
                title="Honesty check-in",
                body=f"{child.get('name') or 'Your child'} has picked several less-honest options lately.",
                child_id=cid,
            )
    return {"ok": True, "child_id": cid, "changes": changes}


def ingest_session_end(
    recipe_id: str,
    *,
    child_id: str | None = None,
    abandoned: bool = False,
) -> dict[str, Any]:
    session = _load_game_session(recipe_id)
    cid = child_id or (str(session["child_id"]) if session and session.get("child_id") else None)
    if not cid:
        return {"ok": False, "error": "no child_id for recipe"}
    recipe = (session or {}).get("recipe") or {}
    title = recipe.get("title") or recipe_id
    value = (session or {}).get("value") or recipe.get("value")
    finished = not abandoned and bool((session or {}).get("ended") or True)

    day = date.today().isoformat()
    bundle = load_day_events(cid, day)
    sessions = list(bundle.get("sessions") or [])
    sessions.append(
        {
            "recipe_id": recipe_id,
            "title": title,
            "value": value,
            "finished": finished and not abandoned,
            "abandoned": abandoned,
            "points": (session or {}).get("points"),
        }
    )
    bundle["sessions"] = sessions
    # Also copy raw session events if present
    raw = [e for e in ((session or {}).get("events") or []) if isinstance(e, dict)]
    if raw:
        existing_ids = {
            (e.get("t"), e.get("type"), e.get("choice_id"))
            for e in bundle.get("events") or []
            if isinstance(e, dict)
        }
        for e in raw:
            key = (e.get("t"), e.get("type"), e.get("choice_id"))
            if key not in existing_ids:
                row = dict(e)
                row.setdefault("recipe_id", recipe_id)
                bundle.setdefault("events", []).append(row)
    save_day_events(bundle)

    changes = score_session_end(
        cid,
        recipe_id=recipe_id,
        recipe_value=str(value) if value else None,
        finished=finished and not abandoned,
        abandoned=abandoned,
        title=str(title),
    )

    child = get_child(cid)
    if child and child.get("parent_id"):
        kind = "abandoned" if abandoned else "story_finished"
        add_notification(
            str(child["parent_id"]),
            kind=kind if kind != "abandoned" else "concern",
            title="Story finished" if not abandoned else "Story left early",
            body=(
                f"{child.get('name') or 'Your child'} finished “{title}”."
                if not abandoned
                else f"{child.get('name') or 'Your child'} left “{title}” early."
            ),
            child_id=cid,
        )
    return {"ok": True, "child_id": cid, "changes": changes}


def record_real_life_task(child_id: str, task: str, *, done: bool = True) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    day = date.today().isoformat()
    bundle = load_day_events(child_id, day)
    bundle.setdefault("real_life_tasks", []).append(
        {"task": task, "done": done, "at": date.today().isoformat()}
    )
    save_day_events(bundle)
    if done and child.get("parent_id"):
        add_notification(
            str(child["parent_id"]),
            kind="real_life_task",
            title="Real-life task done",
            body=f"{child.get('name') or 'Your child'} completed: {task}",
            child_id=child_id,
        )
    return {"ok": True, "day": day}


def install_session_middleware(app: Any) -> None:
    """
    Attach HTTP middleware that mirrors session traffic into parent storage
    without editing the existing /session/* route handlers.
    """
    from starlette.requests import Request

    @app.middleware("http")
    async def parent_session_mirror(request: Request, call_next: Callable):
        path = request.url.path
        if request.method == "POST" and path in ("/session/events", "/session/end"):
            body_bytes = await request.body()

            async def receive() -> dict[str, Any]:
                return {"type": "http.request", "body": body_bytes, "more_body": False}

            request = Request(request.scope, receive)
            response = await call_next(request)
            try:
                data = json.loads(body_bytes.decode("utf-8") or "{}")
            except (json.JSONDecodeError, UnicodeDecodeError):
                data = {}
            try:
                if path == "/session/events":
                    ingest_events(
                        str(data.get("recipe_id") or ""),
                        list(data.get("events") or []),
                        child_id=str(data["child_id"]) if data.get("child_id") else None,
                    )
                else:
                    ingest_session_end(
                        str(data.get("recipe_id") or ""),
                        child_id=str(data["child_id"]) if data.get("child_id") else None,
                        abandoned=bool(data.get("abandoned")),
                    )
            except Exception:
                # Never break the game API if parent mirroring fails
                pass
            return response
        return await call_next(request)
