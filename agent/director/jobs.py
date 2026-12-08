"""Background writers'-room jobs so the parent page can poll thinking live."""

from __future__ import annotations

import re
import threading
import uuid
from typing import Any

_lock = threading.Lock()
_jobs: dict[str, dict[str, Any]] = {}


def start_job(child_id: str, hero: str, parent_message: str) -> str:
    job_id = uuid.uuid4().hex
    with _lock:
        _jobs[job_id] = {
            "stage": "starting",
            "thinking": [],
            "done": False,
            "episode_id": None,
        }
    thread = threading.Thread(
        target=_run,
        args=(job_id, child_id, hero, parent_message),
        name=f"director-{job_id[:8]}",
        daemon=True,
    )
    thread.start()
    return job_id


def job_status(job_id: str) -> dict[str, Any] | None:
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return None
        return {
            "stage": job["stage"],
            "thinking": list(job["thinking"]),
            "done": bool(job["done"]),
            "episode_id": job.get("episode_id"),
        }


def _note(job_id: str, stage: str, line: str | None) -> None:
    with _lock:
        job = _jobs.get(job_id)
        if job is None or job["done"]:
            return
        job["stage"] = stage
        if line:
            job["thinking"].append(line)


def _finish(job_id: str, episode_id: str | None, *, stage: str) -> None:
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return
        job["stage"] = stage
        job["done"] = True
        job["episode_id"] = episode_id


def _safe(exc: BaseException) -> str:
    text = str(exc).replace("\n", " ")
    text = re.sub(r"sk-[A-Za-z0-9_\-]+", "sk-…", text)
    text = re.sub(r"Bearer\s+\S+", "Bearer …", text)
    return text[:400]


def _run(job_id: str, child_id: str, hero: str, parent_message: str) -> None:
    from director.pipeline import run_writers_room
    from orchestrator import _normalize_hero

    def on_progress(stage: str, line: str | None = None) -> None:
        _note(job_id, stage, line)

    try:
        result = run_writers_room(
            child_id=str(child_id).strip(),
            hero=_normalize_hero(hero),
            parent_message=str(parent_message or "").strip(),
            on_progress=on_progress,
        )
        episode = result.get("episode") if isinstance(result, dict) else None
        episode_id = None
        if isinstance(episode, dict):
            episode_id = episode.get("episode_id") or episode.get("recipe_id")
        _finish(job_id, episode_id, stage="done")
    except Exception as exc:
        _note(job_id, "error", f"Director: {_safe(exc)}")
        _finish(job_id, None, stage="error")
