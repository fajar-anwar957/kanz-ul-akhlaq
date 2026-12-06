"""Connects Aneeqa's Spot agent to Gamist (tests + daily pipeline)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from .agent import run  # noqa: E402
from shared.world_context import world_slice, world_slice_text  # noqa: E402


def respond(message: str) -> str:
    """Gamist calls this function. Return your agent's answer as JSON text."""
    result = run(message)
    return json.dumps(result, ensure_ascii=False)


def contribute(context: dict[str, Any], *, fix_errors: list[str] | None = None) -> dict[str, Any]:
    """Pipeline: one 'notice what is wrong' moment grounded in the real place."""
    place = (
        context.get("place")
        or (context.get("story") or {}).get("place")
        or (context.get("quest") or {}).get("world")
        or "home"
    )
    difficulty = str(context.get("difficulty") or "medium")
    value = str(context.get("value") or context.get("value_focus") or "kindness")
    story = context.get("story") or {}
    ayesha = context.get("ayesha") or {}
    action = context.get("action") or {}
    premise = (
        (ayesha.get("story") or {}).get("problem")
        if isinstance(ayesha.get("story"), dict)
        else None
    ) or story.get("dilemma") or story.get("premise") or action.get("situation_text") or "Something is out of place."

    message = (
        f"Difficulty: {difficulty}. Value: {value}. World: {place}.\n"
        f"Story: {premise}\n"
        f"Title: {story.get('title') or (ayesha.get('story') or {}).get('title') or 'Notice and help'}.\n\n"
        f"{world_slice_text(place)}\n\n"
        "Add exactly one clear 'spot the problem' moment the child can notice in this scene "
        "(examples: litter near the park bin, Billu stuck on the bookcase, garden gate left open). "
        "Problems and fixes must use ONLY listed objects, spots, characters and actions.\n"
        "Reply with your normal Spot JSON."
    )
    if fix_errors:
        message += "\n\nFix these world/recipe errors:\n" + "\n".join(f"- {e}" for e in fix_errors[:8])

    if os.getenv("STUDENT_DETERMINISTIC", "").strip() in ("1", "true", "yes"):
        result = {"problems": [], "_self_check_problems": ["deterministic mode"]}
    else:
        try:
            result = run(message)
        except Exception as exc:
            result = {"_self_check_problems": [str(exc)], "problems": []}

    slice_data = context.get("world_slice") or world_slice(place)
    problems = [p for p in (result.get("problems") or []) if isinstance(p, dict)]
    if not problems or result.get("_self_check_problems"):
        objs = [o for o in (slice_data.get("objects") or []) if o.get("id")]
        target = (objs[0]["id"] if objs else "litter")
        fix = (objs[0].get("actions") or ["clean"])[0] if objs else "clean"
        problems = [
            {
                "target": target,
                "what_is_wrong": f"{target} looks out of place",
                "fix_action": fix,
                "hint_text": f"Look near the {target}",
                "why_line": "Noticing small problems helps everyone.",
                "points": 5,
            }
        ]
        result["problems"] = problems
        result["summary"] = result.get("summary") or f"Notice what is wrong in {place}."
        result["_deterministic_fallback"] = True
    first = problems[0] if problems else {}
    result["_pipeline"] = {
        "agent": "aneeqa_spot",
        "owner": "Aneeqa",
        "role": "Spot the problem — notice what is wrong",
        "place": place,
        "world_object_ids": [o.get("id") for o in (slice_data.get("objects") or []) if o.get("id")],
    }
    result["_recipe_hints"] = {
        "spot_the_problem": {
            "target": first.get("target"),
            "what_is_wrong": first.get("what_is_wrong"),
            "fix_action": first.get("fix_action"),
            "hint_text": first.get("hint_text"),
            "why_line": first.get("why_line"),
            "points": first.get("points"),
        },
        "all_problems": problems,
        "red_herrings": result.get("red_herrings") or [],
        "summary": result.get("summary"),
        "characters": result.get("characters") or [],
        "objects": result.get("objects") or [],
    }
    return result
