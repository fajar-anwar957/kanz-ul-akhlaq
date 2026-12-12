"""
adapter.py: connects Areeba's Action agent to the router and the daily orchestrator.

respond(message) — used by test_agent.py / router (unchanged contract).
contribute(context) — pipeline entry: hands-on activities grounded in world_index.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

try:
    from .agent import run
except ImportError:
    from agent import run

from shared.world_context import world_slice, world_slice_text  # noqa: E402


def _difficulty_from(message: str, default: str = "easy") -> str:
    lower = message.lower()
    for level in ("easy", "medium", "hard"):
        if re.search(rf"\b{level}\b", lower):
            return level
    return default


def _hero_id_from(message: str, hero: str | None = None) -> str:
    blob = f"{message} {hero or ''}".lower()
    if "mariyam" in blob:
        return "hero_mariyam"
    return "hero_yusuf"


def respond(message: str) -> str:
    """Takes one message, returns your agent's answer as JSON text."""
    difficulty = _difficulty_from(message)
    hero_id = _hero_id_from(message)
    result = run(message, difficulty, hero_id)
    # Keep _self_check_problems so test_agent.py can flag failures.
    return json.dumps(result, ensure_ascii=False, indent=2)


def _story_blob(context: dict[str, Any]) -> str:
    story = context.get("story") or {}
    ayesha = context.get("ayesha") or {}
    quest = context.get("quest") or {}
    bits = []
    if isinstance(ayesha, dict) and isinstance(ayesha.get("story"), dict):
        s = ayesha["story"]
        bits.append(
            f"Title: {s.get('title')}. Value: {s.get('value')}. "
            f"World: {s.get('world')}. Problem: {s.get('problem')}. "
            f"Good path: {s.get('good_path')}."
        )
    if isinstance(story, dict):
        bits.append(
            f"Designer title: {story.get('title')}. Premise: {story.get('premise') or story.get('dilemma')}. "
            f"Place: {story.get('place')}. Cast: {story.get('cast')}."
        )
    if isinstance(quest, dict) and quest.get("steps"):
        bits.append(f"Quest steps to fill with real actions: {json.dumps(quest.get('steps'), ensure_ascii=False)}")
    return " ".join(bits) or str(context.get("message") or "Help at home with kind hands.")


def contribute(context: dict[str, Any], *, fix_errors: list[str] | None = None) -> dict[str, Any]:
    """Pipeline: invent ≥2 real hands-on activities for this place only."""
    place = (
        context.get("place")
        or (context.get("story") or {}).get("place")
        or (context.get("quest") or {}).get("world")
        or "home"
    )
    difficulty = str(context.get("difficulty") or "medium")
    hero = str(context.get("hero") or "Yusuf")
    value = str(context.get("value") or context.get("value_focus") or "kindness")
    slice_data = context.get("world_slice") or world_slice(place)
    message = (
        f"Difficulty: {difficulty}. Hero: {hero}. Value: {value}. Place: {place}.\n"
        f"Story: {_story_blob(context)}\n\n"
        f"{world_slice_text(place)}\n\n"
        "Fill the quest with at least 2 hands-on good_actions the child can really do "
        "using ONLY the objects and actions listed above "
        "(examples: sit on sofa with Dada Jan, pick up litter and put in bin, "
        "give water to calf, open gate, carry plate to table, find Billu, talk to Uncle Saeed).\n"
        "tempting_wrong_actions must also use real objects/actions.\n"
        "Reply with your normal Action JSON."
    )
    if fix_errors:
        message += "\n\nFix these world/recipe errors:\n" + "\n".join(f"- {e}" for e in fix_errors[:8])

    if os.getenv("STUDENT_DETERMINISTIC", "").strip() in ("1", "true", "yes"):
        result = {"good_actions": [], "_self_check_problems": ["deterministic mode"]}
    else:
        try:
            result = run(message, difficulty, _hero_id_from(message, hero))
        except Exception as exc:
            result = {"_self_check_problems": [str(exc)], "good_actions": []}

    # Deterministic world-grounded activities if the LLM failed
    goods = [g for g in (result.get("good_actions") or []) if isinstance(g, dict)]
    if len(goods) < 2 or result.get("_self_check_problems"):
        objs = [o for o in (slice_data.get("objects") or []) if o.get("id") and o.get("actions")]
        goods = []
        for o in objs[:4]:
            act = (o.get("actions") or ["look"])[0]
            goods.append({"action": act, "target": o["id"], "points": 5})
            if len(goods) >= 2:
                break
        if len(goods) < 2:
            goods = [
                {"action": "sit", "target": "sofa", "points": 5},
                {"action": "pick_up", "target": "litter", "points": 5},
            ]
        result["good_actions"] = goods
        result["summary"] = result.get("summary") or f"Do kind hands-on jobs in {place}."
        result["_deterministic_fallback"] = True

    result["_pipeline"] = {
        "agent": "areeba_action",
        "owner": "Areeba",
        "role": "Action challenges — hands-on activities",
        "place": place,
        "world_object_ids": [o.get("id") for o in (slice_data.get("objects") or []) if o.get("id")],
    }
    result["_recipe_hints"] = {
        "hands_on_activities": [
            {
                "action": g.get("action"),
                "target": g.get("target"),
                "points": g.get("points"),
                "hint": f"{g.get('action')} {g.get('target')}".strip(),
            }
            for g in goods
            if isinstance(g, dict)
        ],
        "tempting_wrong_actions": result.get("tempting_wrong_actions") or [],
        "characters": result.get("characters") or [],
        "objects": result.get("objects") or [],
        "summary": result.get("summary"),
        "situation_text": result.get("situation_text"),
        "min_hands_on": 2,
    }
    return result
