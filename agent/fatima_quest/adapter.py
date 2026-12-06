"""Connects Fatima's Quest agent to Gamist (tests + daily pipeline)."""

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
    """Pipeline: main goal as a chain of steps + one moral choice + repair."""
    place = (
        context.get("place")
        or (context.get("story") or {}).get("place")
        or "home"
    )
    difficulty = str(context.get("difficulty") or "medium")
    value = str(context.get("value") or context.get("value_focus") or "kindness")
    story = context.get("story") or {}
    ayesha = context.get("ayesha") or {}
    a_story = ayesha.get("story") if isinstance(ayesha.get("story"), dict) else {}
    title = a_story.get("title") or story.get("title") or "Today's quest"
    chars = a_story.get("characters") or [
        c.get("name") if isinstance(c, dict) else c for c in (story.get("cast") or [])
    ]
    objects = a_story.get("objects") or []
    problem = a_story.get("problem") or story.get("dilemma") or story.get("premise") or ""

    message = (
        f"Difficulty: {difficulty}. Story: {title}. World: {place}. "
        f"Characters: {', '.join(str(c) for c in chars) if chars else 'hero'}. "
        f"Objects: {', '.join(str(o) for o in objects) if objects else 'see world list'}. "
        f"{problem} Value: {value}.\n\n"
        f"{world_slice_text(place)}\n\n"
        "Build a 3–5 step quest using ONLY real places, spots, objects, actions and characters above. "
        "Include one big moral choice with different consequences and a repair step.\n"
        "Reply with your normal Quest JSON."
    )
    if fix_errors:
        message += "\n\nFix these world/recipe errors:\n" + "\n".join(f"- {e}" for e in fix_errors[:8])

    if os.getenv("STUDENT_DETERMINISTIC", "").strip() in ("1", "true", "yes"):
        result = {"steps": [], "_self_check_problems": ["deterministic mode"]}
    else:
        try:
            result = run(message)
        except Exception as exc:
            result = {"_self_check_problems": [str(exc)], "steps": []}

    slice_data = context.get("world_slice") or world_slice(place)
    steps = [s for s in (result.get("steps") or []) if isinstance(s, dict)]
    if len(steps) < 3 or result.get("_self_check_problems"):
        spots = list(slice_data.get("spots") or []) or ["centre", "front", "left"]
        objs = [o for o in (slice_data.get("objects") or []) if o.get("id")]
        chars = [c.get("id") for c in (slice_data.get("characters") or []) if c.get("id")]
        target_obj = objs[0]["id"] if objs else "item"
        target_char = chars[0] if chars else "Ammi"
        act = (objs[0].get("actions") or ["pick_up"])[0] if objs else "pick_up"
        steps = [
            {"step_no": 1, "goal_text": f"Go to {spots[0]}", "action": "go_to", "target": spots[0]},
            {
                "step_no": 2,
                "goal_text": f"Choose kindly with {target_char}",
                "action": act,
                "target": target_obj,
            },
            {
                "step_no": 3,
                "goal_text": f"Say thank you to {target_char}",
                "action": "wave",
                "target": target_char,
            },
        ]
        result.update(
            {
                "quest_title": result.get("quest_title") or f"Kind steps in {place}",
                "steps": steps,
                "choice_point": {
                    "step_no": 2,
                    "kind_choice": {"action": act, "target": target_obj},
                    "unkind_choice": {"action": "look", "target": target_obj},
                },
                "repair_step": {"action": "say_sorry", "target": target_char},
                "endings": {
                    "kind": f"{target_char} smiles.",
                    "unkind": f"{target_char} looks worried. You can still say sorry.",
                },
                "summary": result.get("summary") or f"A short quest in {place} with one big choice.",
                "world": place,
                "_deterministic_fallback": True,
            }
        )
    result["_pipeline"] = {
        "agent": "fatima_quest",
        "owner": "Fatima",
        "role": "Quest — multi-step goals with one moral choice",
        "place": place,
        "world_object_ids": [o.get("id") for o in (slice_data.get("objects") or []) if o.get("id")],
    }
    result["_recipe_hints"] = {
        "quest_title": result.get("quest_title"),
        "steps": result.get("steps") or [],
        "choice_point": result.get("choice_point"),
        "repair_step": result.get("repair_step"),
        "endings": result.get("endings"),
        "characters": result.get("characters") or [],
        "objects": result.get("objects") or [],
        "summary": result.get("summary"),
        "world": result.get("world") or place,
    }
    return result
