"""Strict world grounding validator for story recipes.

Rejects any recipe that uses an object, spot, or action that does not exist
in world_index.json for that place. Also checks character place rules from
characters.json when available.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent
WORLD_INDEX_PATH = ROOT / "world_index.json"
CHARACTERS_PATH = ROOT / "characters.json"
MENU_PATH = ROOT / "menu.json"

PLACE_ALIASES = {
    "home_outside": "home",
    "home_exterior": "home",
    "home_inside": "home",
    "home_interior": "home",
    "living_room": "home",
    # Game loads home_interior for sofa scenes; bible still treats as home.
    "classroom": "school",
    "school_yard": "school",
    "school_interior": "school",
    "park": "city",
    "street": "city",
    "baqala": "city",
    "market": "city",
    "masjid": "mosque",
    "masjid_outside": "mosque",
    "masjid_inside": "mosque",
    "yard": "outdoor",
    "garden": "outdoor",
    "sunny_yard": "outdoor",
}


def load_world_index() -> dict[str, Any]:
    if not WORLD_INDEX_PATH.exists():
        return {"places": [], "objects": [], "type_actions": {}}
    return json.loads(WORLD_INDEX_PATH.read_text(encoding="utf-8"))


def load_characters() -> dict[str, Any]:
    if not CHARACTERS_PATH.exists():
        return {"characters": []}
    return json.loads(CHARACTERS_PATH.read_text(encoding="utf-8"))


def resolve_place(place: str | None) -> str | None:
    if not place:
        return place
    return PLACE_ALIASES.get(place, place)


def _place_maps(index: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {p["id"]: p for p in index.get("places") or [] if isinstance(p, dict) and p.get("id")}


def _spot_set(place_entry: dict[str, Any]) -> set[str]:
    return set((place_entry.get("spots") or {}).keys())


def _object_by_id(place_entry: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {o["id"]: o for o in place_entry.get("objects") or [] if o.get("id")}


def _objects_by_type(place_entry: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = {}
    for o in place_entry.get("objects") or []:
        out.setdefault(o.get("type") or "", []).append(o)
    return out


def _char_rules(bible: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {
        c["id"]: c
        for c in bible.get("characters") or []
        if isinstance(c, dict) and c.get("id")
    }


def _walk_steps(scenes: list[Any]):
    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        steps = scene.get("steps") or []
        if isinstance(steps, list):
            for step in steps:
                if isinstance(step, dict):
                    yield scene, step


CHARACTER_STEP_TYPES = frozenset({"talk", "wave", "give_item", "follow", "help_up"})
ITEM_SPOT_STEP_TYPES = frozenset({"pick_up", "put_down"})


def _recipe_character_names(recipe: dict[str, Any], char_map: dict[str, dict[str, Any]]) -> set[str]:
    names = set(char_map.keys())
    for c in recipe.get("cast") or []:
        if isinstance(c, dict) and c.get("name"):
            names.add(c["name"])
    for scene in recipe.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for ch in scene.get("characters") or []:
            if isinstance(ch, dict):
                n = ch.get("name") or ch.get("id")
                if n:
                    names.add(n)
    return names


def validate_world(
    recipe: dict[str, Any],
    *,
    index: dict[str, Any] | None = None,
    characters: dict[str, Any] | None = None,
) -> list[str]:
    """Return a list of grounding problems (empty = ok)."""
    problems: list[str] = []
    index = index or load_world_index()
    characters = characters or load_characters()
    places = _place_maps(index)
    char_map = _char_rules(characters)
    char_names = _recipe_character_names(recipe, char_map)
    type_actions = index.get("type_actions") or {}

    if not places:
        problems.append("world_index.json is missing or empty — run npm run world-index")
        return problems

    scenes = recipe.get("scenes")
    if not isinstance(scenes, list):
        problems.append("recipe has no scenes list")
        return problems

    top_place = resolve_place(recipe.get("place"))
    if top_place and top_place not in places:
        problems.append(f"unknown place '{recipe.get('place')}' (resolved '{top_place}')")

    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        sid = scene.get("id") or "?"
        place = resolve_place(scene.get("place") or recipe.get("place"))
        if not place:
            problems.append(f"scene {sid}: missing place")
            continue
        if place not in places:
            problems.append(f"scene {sid}: place '{place}' not in world_index")
            continue

        entry = places[place]
        spots = _spot_set(entry)
        objs = _object_by_id(entry)
        by_type = _objects_by_type(entry)
        zones = [
            z for z in (entry.get("activity_zones") or []) if isinstance(z, dict) and z.get("id")
        ]
        zone_by_id = {z["id"]: z for z in zones}
        zone_id = scene.get("activity_zone")
        if isinstance(zone_id, dict):
            zone_id = zone_id.get("id")
        active_zone = zone_by_id.get(zone_id) if zone_id else (zones[0] if zones else None)
        if zones and not active_zone:
            problems.append(
                f"scene {sid}: activity_zone '{zone_id}' not found in {place} "
                f"(have: {sorted(zone_by_id)})"
            )
        elif not zones:
            problems.append(f"scene {sid}: place '{place}' has no activity_zones in world_index")

        def _in_zone(pos: dict[str, Any] | None, zone: dict[str, Any]) -> bool:
            if not pos or not zone:
                return True
            c = zone.get("centre") or {}
            r = float(zone.get("radius") or 6)
            dx = float(pos.get("x") or 0) - float(c.get("x") or 0)
            dz = float(pos.get("z") or 0) - float(c.get("z") or 0)
            return (dx * dx + dz * dz) ** 0.5 <= r + 0.75

        zone_spots = set((active_zone or {}).get("spots") or [])
        zone_objs = set((active_zone or {}).get("object_ids") or [])

        # Characters must belong in this place
        for ch in scene.get("characters") or []:
            if not isinstance(ch, dict):
                continue
            name = ch.get("name") or ch.get("id") or "?"
            spot = ch.get("spot")
            if spot and spot not in spots:
                # allow type names that match an object type present here
                if spot not in by_type and not any(spot.endswith(s) or s.endswith(spot) for s in spots):
                    problems.append(
                        f"scene {sid}: character '{name}' spot '{spot}' does not exist in {place}"
                    )
            if active_zone and spot and zone_spots and spot not in zone_spots:
                # Soft: only reject when spot coords are clearly outside the zone
                spot_pos = (entry.get("spots") or {}).get(spot)
                if isinstance(spot_pos, dict) and not _in_zone(spot_pos, active_zone):
                    problems.append(
                        f"scene {sid}: character '{name}' spot '{spot}' is outside "
                        f"activity_zone '{active_zone.get('id')}'"
                    )
            rule = char_map.get(name)
            if rule:
                never = set(rule.get("never_in") or [])
                normal = set(rule.get("normally_in") or [])
                guest_ok = bool(ch.get("invited_guest") or scene.get("guest_visit"))
                if place in never and not guest_ok:
                    problems.append(
                        f"scene {sid}: '{name}' must never be in '{place}' "
                        f"(unless invited_guest / guest_visit)"
                    )
                elif normal and place not in normal and not guest_ok:
                    # Soft but still reject for story bible — guest_visit required to leave home turf
                    if "guest" not in (rule.get("roles") or []) and place not in (
                        rule.get("may_visit") or []
                    ):
                        problems.append(
                            f"scene {sid}: '{name}' does not belong in '{place}' "
                            f"(normally_in={sorted(normal)}; set guest_visit or may_visit)"
                        )

        # Soft furniture words in narration are scrubbed by sanitize_recipe —
        # do not hard-fail the whole episode (wastes a full AI pipeline).

        for scene_ref, step in _walk_steps([scene]):
            stype = step.get("type")
            spot = step.get("spot") or step.get("target")
            obj_id = step.get("object") or step.get("object_id")
            action = step.get("action") or (stype if stype in {
                "sit", "stand_up", "open", "wash_hands", "wave", "jump",
                "pick_up", "give_item", "put_down", "talk", "look", "write",
                "lie_down", "enter", "put_item", "take_item",
            } else None)

            is_char_step = stype in CHARACTER_STEP_TYPES
            refs_character = False
            if is_char_step:
                for name in (step.get("character"), step.get("target"), spot):
                    if name and name in char_names:
                        refs_character = True
                        break

            if spot and not refs_character and spot not in spots:
                # object id used as spot?
                if spot not in objs and spot not in by_type:
                    fuzzy = any(
                        spot == s or spot.endswith(s) or s.endswith(spot.split(".")[-1])
                        for s in spots
                    )
                    if not fuzzy:
                        problems.append(
                            f"scene {sid}: step {stype} uses spot/target '{spot}' "
                            f"missing from {place}"
                        )

            # v3 find / inspect grounding
            if stype == "find":
                for hid in step.get("hiding_spots") or []:
                    if isinstance(hid, str) and hid not in objs and hid not in spots:
                        problems.append(
                            f"scene {sid}: find hiding_spot '{hid}' not in {place}"
                        )
                correct = step.get("correct")
                if isinstance(correct, str) and correct not in objs and correct not in spots:
                    problems.append(
                        f"scene {sid}: find correct '{correct}' not in {place}"
                    )
                for clue in step.get("clues") or []:
                    if isinstance(clue, dict):
                        at = clue.get("at")
                        if isinstance(at, str) and at not in objs and at not in spots:
                            problems.append(
                                f"scene {sid}: find clue at '{at}' not in {place}"
                            )
            if stype == "inspect":
                insp = step.get("object") or step.get("object_id") or step.get("target")
                if isinstance(insp, str) and insp not in objs and insp not in spots:
                    problems.append(
                        f"scene {sid}: inspect object '{insp}' not in {place}"
                    )

            if obj_id and obj_id not in objs:
                problems.append(
                    f"scene {sid}: step uses object '{obj_id}' which is not in {place}"
                )
            elif obj_id and active_zone and zone_objs and obj_id not in zone_objs:
                opos = (objs.get(obj_id) or {}).get("position")
                if isinstance(opos, dict) and not _in_zone(opos, active_zone):
                    problems.append(
                        f"scene {sid}: object '{obj_id}' is outside activity_zone "
                        f"'{active_zone.get('id')}'"
                    )
            if active_zone and spot and zone_spots and spot not in zone_spots and not refs_character:
                spot_pos = (entry.get("spots") or {}).get(spot)
                if isinstance(spot_pos, dict) and not _in_zone(spot_pos, active_zone):
                    problems.append(
                        f"scene {sid}: step {stype} spot '{spot}' is outside "
                        f"activity_zone '{active_zone.get('id')}'"
                    )

            if action and obj_id and obj_id in objs:
                allowed = set(objs[obj_id].get("actions") or [])
                if action not in allowed and action not in {"talk", "wave", "jump", "stand_up"}:
                    problems.append(
                        f"scene {sid}: action '{action}' not allowed on '{obj_id}' "
                        f"(allowed: {sorted(allowed)})"
                    )

            # sit / open / wash_hands require a matching object type in place
            need_type = {
                "sit": ("bench", "chair", "sofa", "bed", "prayer_mat"),
                "stand_up": ("bench", "chair", "sofa", "bed", "prayer_mat"),
                "lie_down": ("bed",),
                "wash_hands": ("tap", "sink"),
                "open": ("door", "gate"),
                "enter": ("door",),
                "write": ("board", "desk"),
            }.get(stype or "")
            if need_type:
                if not any(t in by_type for t in need_type):
                    problems.append(
                        f"scene {sid}: step '{stype}' needs one of {need_type} in {place}, "
                        f"but none exist"
                    )
                if spot:
                    # If spot names a type, ensure that type exists
                    for t in need_type:
                        if t in spot and t not in by_type:
                            problems.append(
                                f"scene {sid}: step '{stype}' targets '{spot}' "
                                f"but {place} has no {t}"
                            )

            # Validate action against type_actions catalog when step names an object type
            skip_type_catalog = stype in ITEM_SPOT_STEP_TYPES or (is_char_step and refs_character)
            if action and spot in by_type and not skip_type_catalog:
                catalog = set(type_actions.get(spot) or [])
                if catalog and action not in catalog and action not in {"talk", "wave", "jump"}:
                    problems.append(
                        f"scene {sid}: action '{action}' not valid for type '{spot}'"
                    )

    return problems


def validate_world_or_raise(recipe: dict[str, Any]) -> None:
    problems = validate_world(recipe)
    if problems:
        raise ValueError("world validation failed:\n- " + "\n- ".join(problems))
