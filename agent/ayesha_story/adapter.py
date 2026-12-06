"""Connects Ayesha's Story agent to Gamist (tests + daily pipeline)."""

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
    """Pipeline: parent listener → story needs + draft idea for Story Designer."""
    profile = context.get("child_profile") or context.get("test_profile") or {}
    coach = context.get("coach") or {}
    name = profile.get("name") or profile.get("child_name") or context.get("child_id") or "Omar"
    age = profile.get("age") or 7
    hero = context.get("hero") or profile.get("hero") or "Yusuf"
    value = coach.get("value_focus") or context.get("value") or "kindness"
    goals = profile.get("goals") or profile.get("parent_goals") or []
    advice = profile.get("parent_advice") or context.get("parent_advice")
    place_hint = context.get("place")

    if isinstance(advice, dict):
        parent_line = advice.get("text") or advice.get("message") or json.dumps(advice)
    elif advice:
        parent_line = str(advice)
    elif goals:
        parent_line = f"Please help with: {', '.join(str(g) for g in goals[:3])}."
    else:
        parent_line = (
            f"Please practise {str(value).replace('_', ' ')} today with a gentle neighbourhood story."
        )

    message = (
        f"Child: {name}, age {age}. Hero: {hero}. "
        f"Coach value focus: {value}. Difficulty hint: {coach.get('difficulty') or 'medium'}. "
        f"Parent wrote: {parent_line}"
    )
    if place_hint:
        message += f"\n\n{world_slice_text(place_hint)}"
    else:
        # Offer a short multi-place cast so Ayesha stays grounded
        message += (
            "\n\nUse ONLY characters and places from the game world "
            "(home, school, park/city, mosque, outdoor yard, kitchen, bedroom). "
            "Objects and actions must exist there."
        )
    if fix_errors:
        message += "\n\nFix these world/recipe errors:\n" + "\n".join(f"- {e}" for e in fix_errors[:8])

    if os.getenv("STUDENT_DETERMINISTIC", "").strip() in ("1", "true", "yes"):
        result = {"_self_check_problems": ["deterministic mode"]}
    else:
        try:
            result = run(message)
        except Exception as exc:
            result = {"_self_check_problems": [str(exc)]}

    story = result.get("story") if isinstance(result.get("story"), dict) else None
    if not story or result.get("_self_check_problems"):
        blob = " ".join(
            [
                parent_line,
                " ".join(str(g) for g in goals),
                " ".join(str(x) for x in (profile.get("interests") or [])),
                str(value),
            ]
        ).lower()
        if place_hint:
            place = place_hint
        elif any(w in blob for w in ("park", "litter", "zara", "bench")):
            place = "city"
        elif any(w in blob for w in ("school", "teacher", "shamma", "homework", "chalk")):
            place = "school"
        elif any(w in blob for w in ("calf", "yard", "animal", "dogi", "hen", "gate")):
            place = "outdoor"
        elif any(w in blob for w in ("kitchen", "plate", "biscuit", "water")):
            place = "kitchen"
        elif any(w in blob for w in ("billu", "bedroom", "bookcase", "shelf")):
            place = "bedroom"
        elif any(w in blob for w in ("masjid", "mosque", "dada", "pray")):
            place = "mosque"
        else:
            place = "home"
        slice_data = world_slice(place)
        chars = [c.get("id") for c in slice_data.get("characters") or [] if c.get("id")][:3]
        objs = [o for o in slice_data.get("objects") or [] if o.get("id")]
        # Prefer objects with real actions for Areeba/Aneeqa
        rich = [o["id"] for o in objs if o.get("actions")][:3] or [o["id"] for o in objs][:3]
        title_place = slice_data.get("name") or place
        story = {
            "title": f"{hero} helps in the {title_place}",
            "value": value,
            "world": place,
            "characters": chars or ["Ammi", "Bilal"],
            "objects": rich,
            "problem": parent_line[:160],
            "good_path": "The hero chooses kindly and helps.",
            "gentle_wrong_path": "The easy path leaves someone waiting.",
            "moral_in_one_line": f"{str(value).replace('_', ' ')} grows with small kind acts.",
        }
        result = {
            "concerns": parent_line[:120],
            "value_tags": [value],
            "language": "en",
            "needs_human": False,
            "can_make_game": True,
            "story": story,
            "_deterministic_fallback": True,
        }
    place = (story or {}).get("world") or place_hint or "home"
    slice_data = world_slice(place)
    result["_pipeline"] = {
        "agent": "ayesha_story",
        "owner": "Ayesha",
        "role": "Parent listener and story needs",
        "place": place,
        "world_object_ids": [o.get("id") for o in (slice_data.get("objects") or []) if o.get("id")],
    }
    result["_recipe_hints"] = {
        "concerns": result.get("concerns"),
        "value_tags": result.get("value_tags"),
        "needs_human": result.get("needs_human"),
        "can_make_game": result.get("can_make_game"),
        "story": story,
        "place": place,
        "characters_allowed": [c.get("id") for c in slice_data.get("characters") or []],
    }
    return result
