"""
Persistent store for generated recipes under agent/output/recipes/.

Each file holds the playable recipe plus review metadata and agent trail.
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from shared.atomic_json import atomic_write_json, load_json_file

ROOT = Path(__file__).resolve().parent.parent
RECIPES_DIR = ROOT / "output" / "recipes"


def review_mode_enabled() -> bool:
    raw = (os.getenv("REVIEW_MODE") or "").strip().lower()
    return raw in ("1", "true", "yes", "on")


def _ensure() -> None:
    RECIPES_DIR.mkdir(parents=True, exist_ok=True)


def _safe_id(recipe_id: str) -> str:
    return "".join(c for c in recipe_id if c.isalnum() or c in ("-", "_")) or "recipe"


def recipe_path(recipe_id: str) -> Path:
    return RECIPES_DIR / f"{_safe_id(recipe_id)}.json"


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def build_record(
    recipe: dict[str, Any],
    *,
    child_id: str,
    hero: str,
    agent_outputs: Optional[dict[str, Any]] = None,
    status: str = "new",
    reasoning: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Wrap a pipeline recipe with review metadata."""
    rid = str(recipe.get("recipe_id") or f"recipe-{int(time.time())}")
    return {
        "recipe_id": rid,
        "status": status,  # new | approved | rejected
        "created_at": now_iso(),
        "updated_at": now_iso(),
        "date": datetime.now().date().isoformat(),
        "child_id": child_id,
        "hero": hero,
        "value": recipe.get("value"),
        "title": recipe.get("title") or recipe.get("summary") or rid,
        "agents_ran": list(recipe.get("agents_ran") or []),
        "groq_calls": int(recipe.get("groq_calls") or 0),
        "timings_ms": dict(recipe.get("timings_ms") or {}),
        "pipeline_ms": int(recipe.get("pipeline_ms") or 0),
        "fallback_used": bool(recipe.get("fallback_used")),
        "fallback_reason": recipe.get("fallback_reason"),
        # director = written live by the writers' room, library = hand-written backup
        "source": story_source(recipe),
        "critic_score": recipe.get("critic_score"),
        "critic_notes": recipe.get("critic_notes") or {},
        "reasoning": reasoning or recipe.get("reasoning") or {},
        "agent_outputs": agent_outputs
        or recipe.get("agent_outputs")
        or {
            "story": None,
            "mechanics": None,
            "dialogue": None,
        },
        "review_note": None,
        "reviewed_at": None,
        "recipe": recipe,
    }


def story_source(recipe: dict[str, Any], record: Optional[dict[str, Any]] = None) -> str:
    """Where a story came from: director, library, fallback or agent (older pipeline)."""
    src = str(recipe.get("source") or "").lower()
    ran = list((record or {}).get("agents_ran") or recipe.get("agents_ran") or [])
    if src == "director":
        return "director"
    if src == "library" or "library_pick" in ran:
        return "library"
    if recipe.get("fallback_used") or (record or {}).get("fallback_used"):
        return "fallback"
    return "agent"


def save_record(record: dict[str, Any]) -> dict[str, Any]:
    _ensure()
    rid = str(record.get("recipe_id") or "")
    if not rid:
        raise ValueError("recipe_id required")
    record["updated_at"] = now_iso()
    path = recipe_path(rid)
    atomic_write_json(path, record)
    return record


def save_generated_recipe(
    recipe: dict[str, Any],
    *,
    child_id: str,
    hero: str,
    agent_outputs: Optional[dict[str, Any]] = None,
    reasoning: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    record = build_record(
        recipe,
        child_id=child_id,
        hero=hero,
        agent_outputs=agent_outputs,
        reasoning=reasoning or recipe.get("reasoning"),
    )
    return save_record(record)


def load_record(recipe_id: str) -> Optional[dict[str, Any]]:
    path = recipe_path(recipe_id)
    if not path.exists():
        return None
    data = load_json_file(path, default=None, recover=True)
    return data if isinstance(data, dict) else None


def list_records() -> list[dict[str, Any]]:
    _ensure()
    rows: list[dict[str, Any]] = []
    for path in RECIPES_DIR.glob("*.json"):
        data = load_json_file(path, default=None, recover=True)
        if not isinstance(data, dict):
            continue
        rows.append(data)
    rows.sort(key=lambda r: str(r.get("created_at") or r.get("date") or ""), reverse=True)
    return rows


def list_summaries() -> list[dict[str, Any]]:
    out = []
    for r in list_records():
        out.append(
            {
                "recipe_id": r.get("recipe_id"),
                "title": r.get("title"),
                "value": r.get("value"),
                "hero": r.get("hero"),
                "date": r.get("date"),
                "created_at": r.get("created_at"),
                "status": r.get("status") or "new",
                "critic_score": r.get("critic_score"),
                "fallback_used": bool(r.get("fallback_used")),
                "fallback_reason": r.get("fallback_reason"),
                "source": r.get("source") or story_source(r.get("recipe") or {}, r),
                "groq_calls": r.get("groq_calls"),
                "pipeline_ms": r.get("pipeline_ms"),
                "has_reasoning": bool(r.get("reasoning")),
            }
        )
    return out


def set_status(recipe_id: str, status: str, note: str | None = None) -> dict[str, Any]:
    record = load_record(recipe_id)
    if record is None:
        raise KeyError(recipe_id)
    record["status"] = status
    record["review_note"] = note
    record["reviewed_at"] = now_iso()
    return save_record(record)


def pick_approved(
    *,
    hero: str | None = None,
    value: str | None = None,
) -> Optional[dict[str, Any]]:
    """Newest approved recipe, optionally filtered by hero/value."""
    hero_n = (hero or "").strip().title() or None
    # Prefer non-fallback approved recipes, then any approved (human-signed) recipe.
    approved = [r for r in list_records() if (r.get("status") or "") == "approved"]
    ordered = [r for r in approved if not r.get("fallback_used")] + [
        r for r in approved if r.get("fallback_used")
    ]
    for r in ordered:
        if hero_n and str(r.get("hero") or "").title() != hero_n:
            # Still allow if hero missing on older records
            if r.get("hero"):
                continue
        if value and r.get("value") and r.get("value") != value:
            continue
        recipe = r.get("recipe")
        if isinstance(recipe, dict) and recipe.get("recipe_id"):
            return recipe
    return None
