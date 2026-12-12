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


def short_child_profile(profile: dict[str, Any] | None) -> dict[str, Any]:
    """Tiny child card for prompts — never dump the whole memory file."""
    if not isinstance(profile, dict):
        return {}
    return {
        k: profile.get(k)
        for k in (
            "name",
            "age",
            "hero",
            "value",
            "weak_values",
            "strong_values",
            "goals",
            "recent_choices",
            "interests",
        )
        if profile.get(k) not in (None, "", [], {})
    }


def world_slice(
    place: str | None,
    *,
    zone_id: str | None = None,
    max_objects: int = 6,
) -> dict[str, Any]:
    """Compact bible for prompts: one place (optionally one zone) — never the whole index."""
    index = load_world_index()
    entry = place_entry(place, index)
    resolved = resolve_place(place) or place
    chars = characters_for_place(place)
    if not entry:
        return {
            "place": resolved,
            "spots": [],
            "objects": [],
            "characters": [{"id": c.get("id")} for c in chars[:8]],
            "note": "Place not found in world_index — use only menu-ready places.",
        }

    zones = [z for z in (entry.get("activity_zones") or []) if isinstance(z, dict)]
    zone = None
    if zone_id:
        zone = next((z for z in zones if z.get("id") == zone_id), None)
    if zone is None and zones:
        zone = zones[0]

    zone_spots = set((zone or {}).get("spots") or [])
    zone_objs = set((zone or {}).get("object_ids") or [])
    type_actions = index.get("type_actions") or {}

    objects = []
    for o in entry.get("objects") or []:
        if not isinstance(o, dict) or not o.get("id"):
            continue
        oid = str(o["id"])
        if zone_objs and oid not in zone_objs:
            # Keep a few extras only if zone list is tiny
            if len(zone_objs) >= 4:
                continue
        actions = o.get("actions") or type_actions.get(o.get("type") or "", [])
        # Drop look-only clutter
        actions = [a for a in actions if a and a != "look"][:4]
        objects.append(
            {
                "id": oid,
                "type": o.get("type"),
                "spot": o.get("spot"),
                "actions": actions,
            }
        )
        if len(objects) >= max_objects:
            break

    spots = list(zone_spots) if zone_spots else list((entry.get("spots") or {}).keys())[:10]
    return {
        "place": entry.get("id"),
        "name": entry.get("name"),
        "activity_zone": {
            "id": (zone or {}).get("id"),
            "label": (zone or {}).get("label"),
            "radius": (zone or {}).get("radius"),
            "hint": (zone or {}).get("hint"),
        }
        if zone
        else None,
        "spots": spots,
        "objects": objects,
        "characters": [
            {
                "id": c.get("id"),
                "normally_in": c.get("normally_in"),
                "may_visit": c.get("may_visit"),
            }
            for c in chars[:8]
        ],
    }


def world_slice_text(place: str | None, *, zone_id: str | None = None) -> str:
    data = world_slice(place, zone_id=zone_id)
    # Compact JSON (no indent) — fewer prompt tokens
    return (
        "REAL WORLD (use ONLY these spots/objects/actions/characters; stay in the zone):\n"
        + json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    )


HANDS_ON_STEP_TYPES = frozenset(
    {
        "pick_up",
        "put_down",
        "place",
        "give_item",
        "give",
        "clean",
        "sit",
        "stand_up",
        "stand",
        "jump",
        "wave",
        "open",
        "wash_hands",
        "help_up",
        "walk_to",
        "collect",
        "sort",
        "follow",
        "activity",
    }
)

FIND_OR_SPOT = frozenset({"spot_the_problem", "find", "inspect"})

# Place-grounded spot moments — never generic "X looks out of place"
_PLACE_SPOT_TEMPLATES: dict[str, tuple[str, str, str, str]] = {
    # target_hint, what_is_wrong, fix_action, hint_text
    "city": (
        "litter",
        "Litter is scattered on the grass near the park bench.",
        "pick_up",
        "Look near the park bench for wrappers and litter.",
    ),
    "outdoor": (
        "water_bowl",
        "The yard water bowl is tipped over and empty.",
        "clean",
        "Check the bowl by the garden path.",
    ),
    "home": (
        "Billu",
        "Billu the cat is stuck up on the bookcase and cannot get down.",
        "help_up",
        "Listen for Billu meowing near the bookcase.",
    ),
    "kitchen": (
        "fruit_basket",
        "The fruit basket sits heavy on the wrong counter and Ammi cannot lift it alone.",
        "pick_up",
        "Look at the basket that does not belong on that counter.",
    ),
    "school": (
        "pencil",
        "Someone's pencil has rolled under a desk and Bilal looks worried.",
        "pick_up",
        "Follow the pencil shavings under the desk.",
    ),
    "mosque": (
        "prayer_cap",
        "A prayer cap was left on the shoe rack instead of with its owner.",
        "pick_up",
        "Check the shoe rack carefully.",
    ),
    "bedroom": (
        "book",
        "A library book is open with a torn page that needs honest care.",
        "pick_up",
        "Look at the open book on the shelf.",
    ),
}


def meaningful_spot_problem(
    place: str | None,
    slice_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """One story-belonging spot moment using real zone objects when possible."""
    resolved = resolve_place(place) or (place or "home")
    data = slice_data or world_slice(resolved)
    objs = [o for o in (data.get("objects") or []) if isinstance(o, dict) and o.get("id")]
    obj_ids = {str(o["id"]) for o in objs}
    spots = list(data.get("spots") or [])

    template_key = resolved if resolved in _PLACE_SPOT_TEMPLATES else (
        "home" if resolved in {"kitchen", "bedroom", "home_rooms"} else resolved
    )
    if template_key not in _PLACE_SPOT_TEMPLATES:
        template_key = "home"
    hint_id, wrong, fix, hint = _PLACE_SPOT_TEMPLATES[template_key]

    # Prefer a real object id from the zone that matches the story beat
    target = hint_id if hint_id in obj_ids else None
    if not target:
        for cand in (hint_id, "litter", "trash", "book", "pencil", "gift", "flower"):
            if cand in obj_ids:
                target = cand
                break
    if not target and objs:
        target = str(objs[0]["id"])
        # Rewrite wrong-line to name the real object when template target missing
        if "looks out of place" not in wrong.lower():
            pass
        else:
            wrong = f"{target} needs a careful look before someone trips."
    if not target:
        target = hint_id

    # Bound fix_action to what the object allows
    obj = next((o for o in objs if o.get("id") == target), None)
    actions = list((obj or {}).get("actions") or [])
    if actions and fix not in actions:
        fix = actions[0]

    spot_id = spots[0] if spots else "centre"
    for s in spots:
        sl = str(s).lower()
        if any(k in sl for k in ("bench", "shelf", "book", "park", "rack", "desk", "bowl")):
            spot_id = s
            break

    return {
        "target": target,
        "what_is_wrong": wrong,
        "fix_action": fix,
        "hint_text": hint,
        "why_line": "Noticing a real problem in this place helps everyone.",
        "points": 5,
        "spot": spot_id,
    }


def spot_text_is_generic(text: str | None) -> bool:
    blob = (text or "").lower()
    if not blob.strip():
        return True
    bad = (
        "looks out of place",
        "out of place",
        "something is wrong",
        "something is out of place",
        "door out of place",
        "needs attention",
        "look carefully",
        "clues appear if you look slowly",
        "any gift of kindness",
        "watch for the gift",
    )
    return any(b in blob for b in bad)


def episode_requirement_problems(recipe: dict[str, Any]) -> list[str]:
    """Every episode needs ≥2 hands-on steps, 1 find/inspect/spot, 1 branching choice, ≥2 cast."""
    problems: list[str] = []
    scenes = recipe.get("scenes") or []
    hands = 0
    spots = 0
    talks = 0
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
            if st in FIND_OR_SPOT:
                spots += 1
            if st == "talk":
                talks += 1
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
        problems.append("need at least 1 find/inspect/spot_the_problem moment")
    if talks < 1 and int(recipe.get("version") or 1) >= 3:
        problems.append("need at least 1 talk/conversation step")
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
