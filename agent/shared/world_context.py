"""Slice world_index + characters for student agents (real places/objects only)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from shared.validate_world import load_characters, load_world_index, resolve_place

ROOT = Path(__file__).resolve().parent


def place_entry(place: str | None, index: dict[str, Any] | None = None) -> dict[str, Any] | None:
    index = index or load_world_index()
    resolved = resolve_place(place) or place
    for p in index.get("places") or []:
        if isinstance(p, dict) and p.get("id") == resolved:
            return p
    return None


def characters_for_place(place: str | None, bible: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    bible = bible or load_characters()
    resolved = resolve_place(place) or place or ""
    out: list[dict[str, Any]] = []
    for c in bible.get("characters") or []:
        if not isinstance(c, dict) or not c.get("id"):
            continue
        never = set(c.get("never_in") or [])
        if resolved in never:
            continue
        normally = set(c.get("normally_in") or [])
        may = set(c.get("may_visit") or [])
        if not normally and not may:
            out.append(c)
            continue
        if resolved in normally or resolved in may:
            out.append(c)
    return out


def world_slice(place: str | None) -> dict[str, Any]:
    """Compact bible for prompts: one place's spots, objects, actions + who may be there."""
    index = load_world_index()
    entry = place_entry(place, index)
    resolved = resolve_place(place) or place
    chars = characters_for_place(place)
    if not entry:
        return {
            "place": resolved,
            "spots": {},
            "objects": [],
            "type_actions": index.get("type_actions") or {},
            "characters": [
                {
                    "id": c.get("id"),
                    "normally_in": c.get("normally_in"),
                    "may_visit": c.get("may_visit"),
                }
                for c in chars
            ],
            "note": "Place not found in world_index — use only menu-ready places.",
        }
    objects = []
    for o in entry.get("objects") or []:
        if not isinstance(o, dict):
            continue
        objects.append(
            {
                "id": o.get("id"),
                "type": o.get("type"),
                "spot": o.get("spot") or o.get("place"),
                "actions": o.get("actions")
                or (index.get("type_actions") or {}).get(o.get("type") or "", []),
            }
        )
    return {
        "place": entry.get("id"),
        "name": entry.get("name"),
        "spots": list((entry.get("spots") or {}).keys()),
        "objects": objects,
        "type_actions": index.get("type_actions") or {},
        "characters": [
            {
                "id": c.get("id"),
                "role": c.get("role"),
                "normally_in": c.get("normally_in"),
                "may_visit": c.get("may_visit"),
                "never_in": c.get("never_in"),
            }
            for c in chars
        ],
    }


def world_slice_text(place: str | None) -> str:
    data = world_slice(place)
    return (
        "REAL WORLD (use ONLY these places, spots, objects, actions, characters):\n"
        + json.dumps(data, ensure_ascii=False, indent=2)
    )


HANDS_ON_STEP_TYPES = frozenset(
    {
        "pick_up",
        "put_down",
        "give_item",
        "clean",
        "sit",
        "stand_up",
        "open",
        "wash_hands",
        "help_up",
        "walk_to",
        "go_to",
        "collect",
        "sort",
        "follow",
    }
)


def episode_requirement_problems(recipe: dict[str, Any]) -> list[str]:
    """Every episode needs ≥2 hands-on steps, 1 spot, 1 branching choice, ≥2 cast."""
    problems: list[str] = []
    scenes = recipe.get("scenes") or []
    hands = 0
    spots = 0
    choices_ok = 0
    names: set[str] = set()

    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        for ch in scene.get("characters") or []:
            if isinstance(ch, dict):
                n = ch.get("name") or ch.get("id")
                if n and str(n).lower() not in ("hero", "yusuf", "mariyam"):
                    names.add(str(n))
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            st = str(step.get("type") or "")
            if st in HANDS_ON_STEP_TYPES:
                hands += 1
            if st == "spot_the_problem":
                spots += 1
            if st == "choice":
                opts = step.get("options") or []
                nexts = {o.get("next") for o in opts if isinstance(o, dict)}
                if len(opts) >= 2 and len(nexts) >= 2:
                    choices_ok += 1

    for c in recipe.get("cast") or recipe.get("characters") or []:
        if isinstance(c, dict):
            n = c.get("name") or c.get("id")
            if n and str(n).lower() not in ("hero", "yusuf", "mariyam"):
                names.add(str(n))

    if hands < 2:
        problems.append(
            f"need at least 2 hands-on activity steps from Action agent (found {hands})"
        )
    if spots < 1:
        problems.append("need at least 1 spot_the_problem moment from Spot agent")
    if choices_ok < 1:
        problems.append("need at least 1 moral choice with different consequences")
    if len(names) < 2:
        problems.append(
            f"need at least 2 named characters really in the place (found {sorted(names)})"
        )
    return problems


def attribute_world_error(error: str) -> str:
    """Guess which student specialist should fix a world/episode error."""
    lower = error.lower()
    if "spot_the_problem" in lower or "spot" in lower and "problem" in lower:
        return "aneeqa_spot"
    if any(
        k in lower
        for k in (
            "hands-on",
            "pick_up",
            "put_down",
            "give_item",
            "activity",
            "object",
            "action",
        )
    ):
        return "areeba_action"
    if any(k in lower for k in ("quest", "step", "goal", "choice", "repair")):
        return "fatima_quest"
    if any(k in lower for k in ("character", "cast", "never_in", "normally_in")):
        return "ayesha_story"
    if any(k in lower for k in ("place", "world", "spot ")):
        return "story_designer"
    return "game_mechanic_designer"
