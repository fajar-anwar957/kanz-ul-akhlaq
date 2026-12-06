"""Repair common LLM recipe mistakes so games stay playable."""

from __future__ import annotations

from copy import deepcopy
from typing import Any

from shared.recipe_validate import (  # noqa: E402
    STEP_TYPES,
    load_menu,
    menu_sets,
    resolve_place,
    resolve_spot,
)

# Common invented roles → menu character ids
_ROLE_MAP = {
    "shopkeeper": "Uncle Jameel",
    "storekeeper": "Uncle Jameel",
    "merchant": "Uncle Jameel",
    "teacher": "Shamma",
    "friend": "Bilal",
    "neighbour": "Uncle Saeed",
    "neighbor": "Uncle Saeed",
    "mother": "Ammi",
    "father": "Abbu",
    "brother": "Hamza",
    "sister": "Hiba",
    "grandfather": "Dada Jan",
    "grandmother": "Dadi Jan",
    "cat": "Billu",
    "kitten": "Billu",
    "dog": "Dogi",
}


def _map_character_name(name: str, sets: dict[str, set[str]]) -> str:
    if name in sets["characters"] | sets["heroes"] | {"hero", "Hero", "Friend"}:
        return name
    lowered = str(name).lower().strip()
    for cid in sets["characters"]:
        if cid.lower() == lowered or cid.lower().replace(" ", "") == lowered.replace(" ", ""):
            return cid
    if lowered in _ROLE_MAP:
        return _ROLE_MAP[lowered]
    for role, cid in _ROLE_MAP.items():
        if role in lowered:
            return cid
    return "Hamza"


def sanitize_recipe(recipe: dict[str, Any]) -> dict[str, Any]:
    menu = load_menu()
    sets = menu_sets(menu)
    real_places = {p["id"] for p in menu.get("places", [])}
    out = deepcopy(recipe)
    out.setdefault("version", 2 if out.get("endings") else 1)
    if out.get("hero") not in ("Yusuf", "Mariyam"):
        out["hero"] = "Yusuf"
    if out.get("value") not in sets["values"]:
        out["value"] = "kindness"
    ready = [p["id"] for p in menu.get("places", []) if p.get("ready")]
    resolved = resolve_place(out.get("place"), menu)
    if resolved in real_places:
        out["place"] = resolved
    elif out.get("place") not in sets["places"]:
        out["place"] = ready[0] if ready else "home"

    if not isinstance(out.get("variables"), dict):
        out["variables"] = {"trust": 0, "friendship": 0, "courage": 0}
    if not isinstance(out.get("twist"), dict):
        out["twist"] = {"scene_id": "s2", "description": "Someone shares a small secret."}
    elif not out["twist"].get("description"):
        out["twist"]["description"] = "Someone shares a small secret."

    scenes = out.get("scenes") or []
    fixed_scenes = []
    for i, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            continue
        scene = deepcopy(scene)
        scene.setdefault("id", f"s{i+1}")
        scene_place = resolve_place(scene.get("place"), menu)
        if scene_place in real_places:
            scene["place"] = scene_place
        elif scene.get("place") not in sets["places"]:
            scene["place"] = out["place"]
        scene.setdefault("narration", out.get("intro_text") or "What will you do?")
        scene.setdefault("characters", [])
        chars = []
        for ch in scene.get("characters") or []:
            if not isinstance(ch, dict):
                continue
            name = _map_character_name(ch.get("name") or "Hamza", sets)
            ch = dict(ch)
            ch["name"] = name
            spot = resolve_spot(ch.get("spot"), menu) or ch.get("spot")
            place_spots = (menu.get("spots") or {}).get(scene["place"], [])
            if spot not in sets["spots"] | {"centre", "left", "right", "front", "back"}:
                ch["spot"] = place_spots[0] if place_spots else "centre"
            else:
                ch["spot"] = spot if spot in place_spots or spot in {"centre", "left", "right", "front", "back"} else (
                    place_spots[0] if place_spots else spot
                )
            chars.append(ch)
        scene["characters"] = chars
        scene["steps"] = [_fix_step(s, sets, scene["place"], menu) for s in (scene.get("steps") or [])]
        scene["steps"] = [s for s in scene["steps"] if s]
        if not scene["steps"]:
            spot = ((menu.get("spots") or {}).get(scene["place"]) or ["centre"])[0]
            scene["steps"] = [{"type": "go_to", "spot": spot}]
        fixed_scenes.append(scene)

    if not fixed_scenes:
        spot = ((menu.get("spots") or {}).get(out["place"]) or ["centre"])[0]
        fixed_scenes = [
            {
                "id": "s1",
                "place": out["place"],
                "characters": [{"name": "Hamza", "spot": spot, "state": "idle"}],
                "narration": out.get("intro_text") or "A small moment.",
                "steps": [{"type": "go_to", "spot": spot}],
            }
        ]
    out["scenes"] = fixed_scenes[:8]

    cast_fixed = []
    for ch in out.get("cast") or []:
        if not isinstance(ch, dict):
            continue
        entry = dict(ch)
        entry["name"] = _map_character_name(entry.get("name") or "Hamza", sets)
        cast_fixed.append(entry)
    if cast_fixed:
        out["cast"] = cast_fixed

    endings = out.get("endings")
    if not isinstance(endings, list) or len(endings) < 2:
        out["endings"] = [
            {"id": "end_kind", "title": "Kind ending", "text": "Everyone feels a little happier."},
            {"id": "end_quiet", "title": "Quiet ending", "text": "The day ends softly. Tomorrow can be better."},
        ]
    if not out.get("main_mechanic"):
        out["main_mechanic"] = _infer_mechanic(out)
    if not out.get("reflection_question"):
        out["reflection_question"] = "What kind choice did you make?"
    if not out.get("parent_note"):
        out["parent_note"] = f"Today {out['hero']} practised {str(out.get('value') or 'akhlaq').replace('_', ' ')}."
    if not out.get("intro_text"):
        out["intro_text"] = out.get("title") or "A small moment to choose kindly."
    if not out.get("title"):
        out["title"] = "Today's adventure"
    if out.get("version") == 2 and len(out["scenes"]) < 2:
        # duplicate a soft second scene for schema
        extra = deepcopy(out["scenes"][0])
        extra["id"] = "s2"
        extra["is_twist"] = True
        extra["narration"] = out["twist"]["description"]
        out["scenes"].append(extra)
        out["twist"]["scene_id"] = "s2"
    return out


def _infer_mechanic(recipe: dict[str, Any]) -> str:
    for scene in recipe.get("scenes") or []:
        for step in scene.get("steps") or []:
            t = step.get("type")
            if t in {"collect", "sort", "follow", "timed", "memory", "talk", "spot_the_problem", "choice"}:
                return t
    return "choice"


def _fix_step(step: Any, sets: dict[str, set[str]], place: str, menu: dict[str, Any]) -> dict[str, Any] | None:
    if not isinstance(step, dict):
        return None
    s = deepcopy(step)
    stype = s.get("type")
    place_spots = (menu.get("spots") or {}).get(place, [])
    default_spot = place_spots[0] if place_spots else "centre"

    if stype == "action":
        action = s.get("action")
        target = s.get("target")
        if action in STEP_TYPES:
            s["type"] = action
        elif target in sets["spots"] or (isinstance(target, str) and target in place_spots):
            s = {"type": "go_to", "spot": target if target in sets["spots"] else default_spot}
        elif action in sets["actions"]:
            s["type"] = action if action in STEP_TYPES else "give_item"
            if action not in STEP_TYPES:
                s["action"] = action
        else:
            s = {
                "type": "choice",
                "prompt": s.get("prompt") or "What will you do?",
                "options": [
                    {"text": "Help kindly", "next": "end_kind", "set": {"trust": 1}},
                    {"text": "Walk away", "next": "end_quiet", "set": {}},
                ],
            }
        stype = s.get("type")

    if stype not in STEP_TYPES:
        s = {
            "type": "choice",
            "prompt": "What will you do?",
            "options": [
                {"text": "Do the kind thing", "next": "end_kind", "set": {"friendship": 1}},
                {"text": "Wait and see", "next": "end_quiet", "set": {}},
            ],
        }

    if s.get("type") == "go_to":
        spot = resolve_spot(s.get("spot"), menu) or s.get("spot")
        if spot not in sets["spots"] | {"centre", "left", "right", "front", "back"}:
            s["spot"] = default_spot
        else:
            s["spot"] = spot if spot in place_spots or spot in {"centre", "left", "right", "front", "back"} else default_spot
    if s.get("type") == "collect":
        items = [i for i in (s.get("items") or []) if i in sets["items"]]
        s["items"] = items or ["flower"]
        s.setdefault("count", len(s["items"]))
        s.setdefault("time_limit_seconds", 40)
    if s.get("type") == "sort":
        pairs = []
        for pair in s.get("pairs") or []:
            if not isinstance(pair, dict):
                continue
            item_ok = pair.get("item") in sets["items"]
            spot_r = resolve_spot(pair.get("spot"), menu) or pair.get("spot")
            if item_ok and spot_r in sets["spots"]:
                pairs.append({**pair, "spot": spot_r})
        # Prefer a real spot in this place; "bin" may only exist via alias → park
        fallback_spot = "park" if "park" in place_spots else default_spot
        s["pairs"] = pairs or [{"item": "trash", "spot": fallback_spot}]
    if s.get("type") == "follow":
        if s.get("target") not in sets["characters"]:
            s["target"] = "Billu"
        path = []
        for p in s.get("path") or []:
            pr = resolve_spot(p, menu) or p
            if pr in sets["spots"]:
                path.append(pr)
        s["path"] = path or [default_spot]
    if s.get("item") and s["item"] not in sets["items"]:
        s["item"] = "flower"
    if s.get("target") and s["target"] not in sets["characters"] | sets["heroes"] | sets["items"] | {"hero"}:
        if s["target"] in sets["places"] or s["target"] in sets["spots"]:
            return {"type": "go_to", "spot": s["target"] if s["target"] in sets["spots"] else default_spot}
        s["target"] = "Hamza"
    if s.get("type") == "choice":
        opts = []
        for opt in s.get("options") or []:
            if not isinstance(opt, dict):
                continue
            o = dict(opt)
            if o.get("item") and o["item"] not in sets["items"]:
                o["item"] = "roti"
            if o.get("spot"):
                spot_r = resolve_spot(o["spot"], menu) or o["spot"]
                o["spot"] = spot_r if spot_r in sets["spots"] else default_spot
            if o.get("target") and o["target"] not in sets["characters"] | sets["heroes"] | sets["items"] | {"hero"}:
                o["target"] = "Hamza"
            if o.get("action") and o["action"] not in sets["actions"] | {"choose"}:
                o["action"] = "talk"
            opts.append(o)
        if len(opts) < 2:
            opts = [
                {"text": "Help", "next": "end_kind", "set": {"trust": 1}},
                {"text": "Not now", "next": "end_quiet", "set": {}},
            ]
        s["options"] = opts
    return s


def local_critic_score(recipe: dict[str, Any], problems: list[str], memory_brief: dict[str, Any] | None = None) -> dict[str, Any]:
    """Fast critic without Groq — enforces Prompt 3 story quality bar."""
    memory_brief = memory_brief or {}
    score = 8.5
    fixes: list[str] = []
    if problems:
        score -= min(3.0, 0.6 * len(problems))
        fixes.extend(problems[:6])

    blob = str(recipe).lower()

    named: set[str] = set()
    for c in recipe.get("characters") or []:
        if isinstance(c, dict):
            n = str(c.get("id") or c.get("name") or "").strip()
            if n:
                named.add(n)
    for scene in recipe.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for line in scene.get("dialogue") or []:
            if isinstance(line, dict) and line.get("speaker"):
                named.add(str(line["speaker"]).strip())
        for ch in scene.get("characters") or []:
            if isinstance(ch, dict):
                n = str(ch.get("id") or ch.get("name") or "").strip()
                if n:
                    named.add(n)
        for step in scene.get("steps") or []:
            if isinstance(step, dict) and step.get("character"):
                named.add(str(step["character"]).strip())
    # Drop hero aliases / empties
    named = {
        n
        for n in named
        if n and n.lower() not in ("hero", "yusuf", "mariyam", "you", "player")
    }
    if len(named) < 2:
        score -= 2.0
        fixes.append(
            "Use at least 2 named characters from characters.json with real roles "
            f"(found: {', '.join(sorted(named)) or 'none'})"
        )

    scenes = recipe.get("scenes") or []
    if len(scenes) < 2:
        score -= 1.5
        fixes.append("Add a second scene for branching/twist")

    staged = False
    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        if scene.get("doing") or scene.get("staging") or scene.get("narration"):
            staged = True
            break
        for ch in scene.get("characters") or []:
            if isinstance(ch, dict) and (ch.get("doing") or ch.get("activity") or ch.get("pose")):
                staged = True
                break
    if not staged and scenes:
        score -= 1.0
        fixes.append("Stage characters already doing something when the hero arrives (reading, cooking, playing)")

    endings = recipe.get("endings") or []
    if len(endings) < 2:
        score -= 1.0
        fixes.append("Need at least two endings with different consequences")

    # Choice branching
    has_choice = False
    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if isinstance(step, dict) and step.get("type") in ("choice", "decide"):
                has_choice = True
                opts = step.get("options") or []
                if len(opts) < 2:
                    score -= 1.0
                    fixes.append(f"Choice in {scene.get('id')}: need 2–3 options with different next/endings")
    if not has_choice:
        score -= 1.5
        fixes.append("Add a real moral choice step with different consequences")

    twist = recipe.get("twist")
    twist_desc = ""
    if isinstance(twist, dict):
        twist_desc = str(twist.get("description") or "")
    elif isinstance(twist, str):
        twist_desc = twist
    if not twist_desc.strip():
        score -= 1.0
        fixes.append("Add a mid-story twist")

    warm = any(
        w in blob
        for w in ("hug", "laugh", "smile", "shukriya", "mashaallah", "funny", "giggle", "warm")
    )
    if not warm:
        score -= 0.5
        fixes.append("Add a warm or funny moment (laugh, hug, playful line)")

    mech = recipe.get("main_mechanic")
    if mech and mech == memory_brief.get("last_mechanic"):
        score -= 1.5
        fixes.append(f"Change main_mechanic; repeated {mech}")

    if "you should always" in blob or ("remember that" in blob and "islamic value" in blob):
        score -= 1.0
        fixes.append("Remove preachy lecture lines")

    score = round(max(1.0, min(10.0, score)), 2)
    return {
        "scores": {
            "validity": 10 - min(5, len(problems)),
            "local": score,
            "cast": 9 if len(named) >= 2 else 5,
            "twist": 9 if twist_desc else 4,
            "choice": 9 if has_choice else 4,
        },
        "total": score,
        "pass": score >= 8 and not problems,
        "fixes": fixes,
        "best_parts": ["local review"],
        "weak_parts": fixes[:3],
        "_local": True,
    }
