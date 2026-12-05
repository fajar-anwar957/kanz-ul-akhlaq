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
    "collect",
    "sort",
    "follow",
    "timed",
    "memory",
    "give_item",
    "pick_up",
    "put_down",
    "wave",
    "sit",
    "help_up",
    "clean",
    "pray",
    "walk_to",
    "choose",
}


def load_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def load_menu() -> dict[str, Any]:
    return json.loads(MENU_PATH.read_text(encoding="utf-8"))


def menu_sets(menu: dict[str, Any] | None = None) -> dict[str, set[str]]:
    menu = menu or load_menu()
    places = {p["id"] for p in menu.get("places", [])}
    spots: set[str] = set()
    for vals in (menu.get("spots") or {}).values():
        spots.update(vals)
    characters = {c["id"] for c in menu.get("characters", [])}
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

    version = int(recipe.get("version") or 1)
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


def _walk_steps(steps: list[Any], sets: dict[str, set[str]], problems: list[str], prefix: str) -> None:
    for i, step in enumerate(steps or []):
        if not isinstance(step, dict):
            problems.append(f"{prefix}.steps[{i}] not an object")
            continue
        stype = step.get("type")
        if stype not in STEP_TYPES:
            problems.append(f"{prefix}.steps[{i}] unknown type: {stype}")
        place_words = {"centre", "left", "right", "front", "back"}
        spot = step.get("spot")
        if isinstance(spot, str) and spot and spot not in sets["spots"] | place_words:
            if "." in spot:
                _, short = spot.split(".", 1)
                if short not in sets["spots"] | place_words:
                    problems.append(f"{prefix}.steps[{i}] unknown spot: {spot}")
            else:
                problems.append(f"{prefix}.steps[{i}] unknown spot: {spot}")
        for key in ("item",):
            val = step.get(key)
            if isinstance(val, str) and val and val not in sets["items"]:
                problems.append(f"{prefix}.steps[{i}] unknown item: {val}")
        allowed_targets = sets["characters"] | sets["heroes"] | sets["items"] | {
            "hero",
            "Hero",
            "Friend",
            "problem",
        }
        for key in ("target",):
            val = step.get(key)
            if isinstance(val, str) and val and val not in allowed_targets:
                problems.append(f"{prefix}.steps[{i}] unknown target: {val}")
        action = step.get("action")
        if isinstance(action, str) and action and action not in sets["actions"] | {"choose"}:
            problems.append(f"{prefix}.steps[{i}] unknown action: {action}")
        for item in step.get("items") or []:
            if item not in sets["items"]:
                problems.append(f"{prefix}.steps[{i}] unknown collect item: {item}")
        for pair in step.get("pairs") or []:
            if isinstance(pair, dict):
                if pair.get("item") and pair["item"] not in sets["items"]:
                    problems.append(f"{prefix}.steps[{i}] unknown sort item: {pair.get('item')}")
                if pair.get("spot") and pair["spot"] not in sets["spots"]:
                    problems.append(f"{prefix}.steps[{i}] unknown sort spot: {pair.get('spot')}")
        for opt in step.get("options") or []:
            if not isinstance(opt, dict):
                continue
            if opt.get("item") and opt["item"] not in sets["items"]:
                problems.append(f"{prefix}.steps[{i}] option unknown item")
            if opt.get("spot") and opt["spot"] not in sets["spots"]:
                problems.append(f"{prefix}.steps[{i}] option unknown spot")
            if opt.get("target") and opt["target"] not in sets["characters"] | sets["heroes"] | sets["items"] | {"hero"}:
                problems.append(f"{prefix}.steps[{i}] option unknown target: {opt.get('target')}")
            if opt.get("action") and opt["action"] not in sets["actions"] | {"choose"}:
                problems.append(f"{prefix}.steps[{i}] option unknown action: {opt.get('action')}")
        for turn in step.get("turns") or []:
            if not isinstance(turn, dict):
                continue
            speaker = turn.get("speaker")
            if speaker and speaker not in sets["characters"] | sets["heroes"] | {"hero"}:
                problems.append(f"{prefix}.steps[{i}] unknown speaker: {speaker}")
            for opt in turn.get("choices") or []:
                if isinstance(opt, dict) and opt.get("next") is None and not opt.get("text"):
                    problems.append(f"{prefix}.steps[{i}] talk choice incomplete")


def validate_menu(recipe: dict[str, Any], menu: dict[str, Any] | None = None) -> list[str]:
    sets = menu_sets(menu)
    problems: list[str] = []
    if recipe.get("value") not in sets["values"]:
        problems.append(f"unknown value: {recipe.get('value')}")
    if recipe.get("place") not in sets["places"]:
        problems.append(f"unknown place: {recipe.get('place')}")

    for i, scene in enumerate(recipe.get("scenes") or []):
        if not isinstance(scene, dict):
            problems.append(f"scenes[{i}] not an object")
            continue
        if scene.get("place") not in sets["places"]:
            problems.append(f"scenes[{i}] unknown place: {scene.get('place')}")
        for j, ch in enumerate(scene.get("characters") or []):
            if not isinstance(ch, dict):
                continue
            name = ch.get("name")
            if name and name not in sets["characters"] | sets["heroes"] | {"hero", "Hero", "Friend"}:
                problems.append(f"scenes[{i}].characters[{j}] unknown name: {name}")
            spot = ch.get("spot")
            if spot and spot not in sets["spots"] | {"centre", "left", "right", "front", "back"}:
                problems.append(f"scenes[{i}].characters[{j}] unknown spot: {spot}")
        _walk_steps(scene.get("steps") or [], sets, problems, f"scenes[{i}]")

    for i, ch in enumerate(recipe.get("cast") or []):
        if isinstance(ch, dict):
            name = ch.get("name")
            if name and name not in sets["characters"] | sets["heroes"]:
                problems.append(f"cast[{i}] unknown name: {name}")
    return problems


def validate_recipe(recipe: dict[str, Any], menu: dict[str, Any] | None = None) -> list[str]:
    problems = _schema_problems(recipe)
    problems.extend(validate_menu(recipe, menu))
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
