"""Validate recipes against schema + menu (v1 and v2)."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "shared" / "recipe_schema.json"
MENU_PATH = ROOT / "shared" / "menu.json"

STEP_TYPES = {
    "go_to",
    "talk",
    "choice",
    "spot_the_problem",
    "find",
    "inspect",
    "activity",
    "collect",
    "sort",
    "follow",
    "timed",
    "memory",
    "give_item",
    "give",
    "pick_up",
    "put_down",
    "place",
    "wave",
    "sit",
    "stand_up",
    "stand",
    "jump",
    "help_up",
    "clean",
    "pray",
    "walk_to",
    "choose",
    "narrate",
    "wash_hands",
    "open",
}

# Steps whose items must appear in the story text.
ITEM_STEPS = {"collect", "sort", "give_item", "pick_up", "put_down"}


def load_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def load_menu() -> dict[str, Any]:
    return json.loads(MENU_PATH.read_text(encoding="utf-8"))


def resolve_place(place: str | None, menu: dict[str, Any] | None = None) -> str | None:
    if not place:
        return place
    menu = menu or load_menu()
    aliases = menu.get("place_aliases") or {}
    return aliases.get(place, place)


def resolve_spot(spot: str | None, menu: dict[str, Any] | None = None) -> str | None:
    if not spot:
        return spot
    menu = menu or load_menu()
    aliases = menu.get("spot_aliases") or {}
    return aliases.get(spot, spot)


def menu_sets(menu: dict[str, Any] | None = None) -> dict[str, set[str]]:
    menu = menu or load_menu()
    places = {p["id"] for p in menu.get("places", [])}
    spots: set[str] = set()
    for vals in (menu.get("spots") or {}).values():
        spots.update(vals)
    # Alias keys are also accepted (resolved later); include targets so checks pass.
    for alias, target in (menu.get("place_aliases") or {}).items():
        places.add(alias)
        if target:
            places.add(target)
    for alias, target in (menu.get("spot_aliases") or {}).items():
        spots.add(alias)
        if target:
            spots.add(target)
    characters = {c["id"] for c in menu.get("characters", [])}
    # Accept "also" aliases from menu + characters.json (e.g. Dogi → Doggi)
    for c in menu.get("characters", []) or []:
        if isinstance(c, dict):
            for alias in c.get("also") or []:
                if alias:
                    characters.add(str(alias))
    try:
        from shared.validate_world import load_characters

        bible = load_characters()
        for c in bible.get("characters") or []:
            if not isinstance(c, dict):
                continue
            if c.get("id"):
                characters.add(str(c["id"]))
            for alias in c.get("also") or []:
                if alias:
                    characters.add(str(alias))
    except Exception:
        pass
    heroes = {h["id"] for h in menu.get("heroes", [])}
    items = set(menu.get("items") or [])
    actions = {a["id"] for a in menu.get("actions", [])}
    values = set((menu.get("values") or {}).keys())
    return {
        "places": places,
        "spots": spots,
        "characters": characters,
        "heroes": heroes,
        "items": items,
        "actions": actions,
        "values": values,
    }


def _schema_problems(recipe: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    version = int(recipe.get("version") or 1)
    if version >= 3:
        # v3: episode_id may replace recipe_id; intro_cutscene may replace intro_text
        if not (recipe.get("recipe_id") or recipe.get("episode_id")):
            problems.append("missing recipe_id/episode_id")
        if not recipe.get("intro_text") and not recipe.get("intro_cutscene"):
            problems.append("missing intro_text/intro_cutscene")
        for key in ("value", "title", "place", "scenes", "reflection_question", "parent_note"):
            if recipe.get(key) in (None, "", []):
                problems.append(f"missing {key}")
        if recipe.get("hero") not in ("Yusuf", "Mariyam", None, ""):
            problems.append("hero must be Yusuf or Mariyam")
        elif not recipe.get("hero"):
            # hero preferred for pipeline; soft — do not fail gold if missing
            pass
        scenes = recipe.get("scenes")
        if not isinstance(scenes, list) or not scenes:
            problems.append("scenes must be a non-empty list")
        elif len(scenes) > 10:
            problems.append("scenes max is 10")
        endings = recipe.get("endings")
        if not isinstance(endings, list) or len(endings) < 2:
            problems.append("v3 requires at least 2 endings")
        if not recipe.get("problem_card"):
            problems.append("v3 requires problem_card")
        if not recipe.get("intro_cutscene"):
            problems.append("v3 requires intro_cutscene")
        return problems

    required = [
        "recipe_id",
        "hero",
        "value",
        "title",
        "place",
        "intro_text",
        "scenes",
        "reflection_question",
        "parent_note",
    ]
    for key in required:
        if key not in recipe or recipe[key] in (None, "", []):
            problems.append(f"missing {key}")

    if recipe.get("hero") not in ("Yusuf", "Mariyam"):
        problems.append("hero must be Yusuf or Mariyam")

    scenes = recipe.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        problems.append("scenes must be a non-empty list")
    elif len(scenes) > 8:
        problems.append("scenes max is 8")

    if version == 2:
        if not isinstance(recipe.get("variables"), dict):
            problems.append("v2 requires variables object")
        if not isinstance(recipe.get("twist"), dict) or not recipe["twist"].get("description"):
            problems.append("v2 requires twist with description")
        endings = recipe.get("endings")
        if not isinstance(endings, list) or len(endings) < 2:
            problems.append("v2 requires at least 2 endings")
        if not recipe.get("main_mechanic"):
            problems.append("v2 requires main_mechanic")
        if isinstance(scenes, list) and len(scenes) < 2:
            problems.append("v2 requires at least 2 scenes")
    return problems


def _spot_ok(spot: str | None, sets: dict[str, set[str]], menu: dict[str, Any]) -> bool:
    if not spot:
        return True
    place_words = {"centre", "left", "right", "front", "back"}
    resolved = resolve_spot(spot, menu) or spot
    if resolved in sets["spots"] | place_words:
        return True
    if "." in resolved:
        _, short = resolved.split(".", 1)
        return short in sets["spots"] | place_words
    return False


def _walk_steps(
    steps: list[Any],
    sets: dict[str, set[str]],
    problems: list[str],
    prefix: str,
    menu: dict[str, Any],
    collected_items: list[str],
) -> None:
    for i, step in enumerate(steps or []):
        if not isinstance(step, dict):
            problems.append(f"{prefix}.steps[{i}] not an object")
            continue
        stype = step.get("type")
        if stype not in STEP_TYPES:
            problems.append(f"{prefix}.steps[{i}] unknown type: {stype}")
        spot = step.get("spot")
        if isinstance(spot, str) and spot and not _spot_ok(spot, sets, menu):
            problems.append(f"{prefix}.steps[{i}] unknown spot: {spot}")
        for key in ("item",):
            val = step.get(key)
            if isinstance(val, str) and val and val not in sets["items"]:
                problems.append(f"{prefix}.steps[{i}] unknown item: {val}")
            if isinstance(val, str) and val and stype in ITEM_STEPS:
                collected_items.append(val)
        allowed_targets = sets["characters"] | sets["heroes"] | sets["items"] | sets[
            "spots"
        ] | {
            "hero",
            "Hero",
            "Friend",
            "problem",
        }
        # Object ids from world_index are also valid targets (find/go_to/pick_up)
        try:
            from shared.validate_world import load_world_index

            for place in load_world_index().get("places") or []:
                for obj in place.get("objects") or []:
                    if isinstance(obj, dict) and obj.get("id"):
                        allowed_targets.add(str(obj["id"]))
                for spot_id in (place.get("spots") or {}).keys():
                    allowed_targets.add(str(spot_id))
        except Exception:
            pass
        for key in ("target",):
            val = step.get(key)
            # go_to / find / activity may target spots or object ids
            if isinstance(val, str) and val and val not in allowed_targets:
                if stype in {
                    "go_to",
                    "walk_to",
                    "find",
                    "inspect",
                    "activity",
                    "pick_up",
                    "place",
                    "put_down",
                    "sit",
                    "stand",
                    "stand_up",
                    "jump",
                    "follow",
                }:
                    continue  # world validator handles grounding
                problems.append(f"{prefix}.steps[{i}] unknown target: {val}")
        action = step.get("action")
        if isinstance(action, str) and action and action not in sets["actions"] | {"choose"}:
            problems.append(f"{prefix}.steps[{i}] unknown action: {action}")
        for item in step.get("items") or []:
            if item not in sets["items"]:
                problems.append(f"{prefix}.steps[{i}] unknown collect item: {item}")
            else:
                collected_items.append(item)
        for pair in step.get("pairs") or []:
            if isinstance(pair, dict):
                if pair.get("item") and pair["item"] not in sets["items"]:
                    problems.append(f"{prefix}.steps[{i}] unknown sort item: {pair.get('item')}")
                elif pair.get("item"):
                    collected_items.append(pair["item"])
                if pair.get("spot") and not _spot_ok(pair["spot"], sets, menu):
                    problems.append(f"{prefix}.steps[{i}] unknown sort spot: {pair.get('spot')}")
        for opt in step.get("options") or []:
            if not isinstance(opt, dict):
                continue
            if opt.get("item") and opt["item"] not in sets["items"]:
                problems.append(f"{prefix}.steps[{i}] option unknown item")
            elif opt.get("item") and (opt.get("action") in ITEM_STEPS or stype in ITEM_STEPS | {"choice"}):
                if opt.get("action") in ITEM_STEPS or opt.get("item"):
                    if opt.get("action") in ITEM_STEPS:
                        collected_items.append(opt["item"])
            if opt.get("spot") and not _spot_ok(opt["spot"], sets, menu):
                problems.append(f"{prefix}.steps[{i}] option unknown spot")
            if opt.get("target") and opt["target"] not in sets["characters"] | sets["heroes"] | sets["items"] | {"hero"}:
                problems.append(f"{prefix}.steps[{i}] option unknown target: {opt.get('target')}")
            if opt.get("action") and opt["action"] not in sets["actions"] | {"choose"}:
                problems.append(f"{prefix}.steps[{i}] option unknown action: {opt.get('action')}")
            if opt.get("action") in ITEM_STEPS and opt.get("item"):
                collected_items.append(opt["item"])
        for turn in step.get("turns") or []:
            if not isinstance(turn, dict):
                continue
            speaker = turn.get("speaker")
            if speaker and speaker not in sets["characters"] | sets["heroes"] | {"hero"}:
                problems.append(f"{prefix}.steps[{i}] unknown speaker: {speaker}")
            for opt in turn.get("choices") or []:
                if isinstance(opt, dict) and opt.get("next") is None and not opt.get("text"):
                    problems.append(f"{prefix}.steps[{i}] talk choice incomplete")


def _story_blob(recipe: dict[str, Any]) -> str:
    parts: list[str] = [
        str(recipe.get("title") or ""),
        str(recipe.get("intro_text") or ""),
        str((recipe.get("twist") or {}).get("description") or ""),
    ]
    for ch in recipe.get("cast") or []:
        if isinstance(ch, dict):
            parts.append(str(ch.get("secret") or ""))
            parts.append(str(ch.get("goal") or ""))
    for scene in recipe.get("scenes") or []:
        if isinstance(scene, dict):
            parts.append(str(scene.get("narration") or ""))
    return " ".join(parts).lower().replace("_", " ")


def _item_story_problems(recipe: dict[str, Any], items: list[str]) -> list[str]:
    """Every collect/sort/give item must be mentioned in the story text."""
    if not items:
        return []
    blob = _story_blob(recipe)
    problems: list[str] = []
    for item in dict.fromkeys(items):
        token = str(item).replace("_", " ").lower()
        # Accept singular/plural light match: "book" in "books", "roti" in "rotis"
        if token and token not in blob and not any(
            token in word or word in token for word in blob.split() if len(word) > 2
        ):
            problems.append(
                f"item '{item}' used in collect/sort/give but not mentioned in the story — "
                "change the story or pick a matching menu item"
            )
    return problems


def validate_menu(recipe: dict[str, Any], menu: dict[str, Any] | None = None) -> list[str]:
    menu = menu or load_menu()
    sets = menu_sets(menu)
    problems: list[str] = []
    collected_items: list[str] = []

    if recipe.get("value") not in sets["values"]:
        problems.append(f"unknown value: {recipe.get('value')}")

    place = recipe.get("place")
    resolved_place = resolve_place(place, menu)
    real_places = {p["id"] for p in menu.get("places", [])}
    if place and resolved_place not in real_places and place not in sets["places"]:
        problems.append(f"unknown place: {place}")

    for i, scene in enumerate(recipe.get("scenes") or []):
        if not isinstance(scene, dict):
            problems.append(f"scenes[{i}] not an object")
            continue
        scene_place = scene.get("place")
        resolved_scene = resolve_place(scene_place, menu)
        if scene_place and resolved_scene not in real_places and scene_place not in sets["places"]:
            problems.append(f"scenes[{i}] unknown place: {scene_place}")
        for j, ch in enumerate(scene.get("characters") or []):
            if not isinstance(ch, dict):
                continue
            name = ch.get("name")
            if name and name not in sets["characters"] | sets["heroes"] | {"hero", "Hero", "Friend"}:
                problems.append(f"scenes[{i}].characters[{j}] unknown name: {name}")
            spot = ch.get("spot")
            if spot and not _spot_ok(spot, sets, menu):
                problems.append(f"scenes[{i}].characters[{j}] unknown spot: {spot}")
        _walk_steps(
            scene.get("steps") or [],
            sets,
            problems,
            f"scenes[{i}]",
            menu,
            collected_items,
        )

    for i, ch in enumerate(recipe.get("cast") or []):
        if isinstance(ch, dict):
            name = ch.get("name") or ch.get("id")
            if name and name not in sets["characters"] | sets["heroes"]:
                problems.append(f"cast[{i}] unknown name: {name}")

    problems.extend(_item_story_problems(recipe, collected_items))
    return problems


def validate_recipe(recipe: dict[str, Any], menu: dict[str, Any] | None = None) -> list[str]:
    problems = _schema_problems(recipe)
    problems.extend(validate_menu(recipe, menu))
    if int(recipe.get("version") or 1) >= 3:
        try:
            from shared.episode_v3 import v3_act_problems, v3_schema_problems

            problems.extend(v3_schema_problems(recipe))
            problems.extend(v3_act_problems(recipe))
        except Exception:
            pass
    # Soft de-dupe
    return list(dict.fromkeys(problems))


def is_valid_recipe(recipe: dict[str, Any], menu: dict[str, Any] | None = None) -> bool:
    return not validate_recipe(recipe, menu)


_COND_RE = re.compile(
    r"^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(>=|<=|==|>|<)\s*(-?\d+(?:\.\d+)?)\s*$"
)


def parse_condition(cond: Any) -> dict[str, Any] | None:
    if cond is None or cond == "":
        return None
    if isinstance(cond, dict) and "variable" in cond:
        return cond
    if isinstance(cond, str):
        m = _COND_RE.match(cond)
        if not m:
            return None
        return {"variable": m.group(1), "op": m.group(2), "value": float(m.group(3))}
    return None
