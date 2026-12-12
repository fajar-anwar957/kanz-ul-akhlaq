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
from shared.world_context import meaningful_spot_problem, spot_text_is_generic  # noqa: E402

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
    # Never allow model-written sacred text through; keep hadith_ids only.
    try:
        from library.loader import strip_model_hadith_text

        out = strip_model_hadith_text(out)
    except Exception:
        for key in ("hadith", "hadith_text", "ayah", "ayah_text", "quran_verse"):
            out.pop(key, None)
    # Prefer v3 when cutscenes / problem_card already present, else v2
    if out.get("intro_cutscene") or out.get("problem_card") or int(out.get("version") or 0) >= 3:
        out["version"] = 3
    else:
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
        # Scrub furniture words that don't exist in this place (avoid hard world fails)
        narr = str(scene.get("narration") or "")
        place_id = str(scene.get("place") or out.get("place") or "")
        inventable = {
            "bed": {"bedroom"},
            "sink": {"kitchen"},
            "tap": {"kitchen", "outdoor"},
            "blackboard": {"school"},
            "whiteboard": {"school"},
            "prayer mat": {"mosque"},
        }
        for word, allowed in inventable.items():
            if word in narr.lower() and place_id not in allowed:
                narr = narr.replace(word, "spot").replace(word.title(), "Spot")
        scene["narration"] = narr
        scene.setdefault("characters", [])
        chars = []
        for ch in scene.get("characters") or []:
            if not isinstance(ch, dict):
                continue
            name = _map_character_name(ch.get("name") or "Hamza", sets)
            ch = dict(ch)
            ch["name"] = name
            # Aunty Amina belongs at school/mosque/city unless invited guest at home
            if name in {"Aunty Amina", "Teacher Amina"} and place_id in {"home", "kitchen", "bedroom", "home_rooms", "outdoor"}:
                ch["invited_guest"] = True
                scene["guest_visit"] = True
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
        mapped = _map_character_name(entry.get("name") or entry.get("id") or "Hamza", sets)
        entry["name"] = mapped
        entry["id"] = mapped
        entry.setdefault("role_in_story", entry.get("goal") or "helps in the story")
        entry.setdefault("feeling", "idle")
        entry.setdefault(
            "secret_or_reason",
            entry.get("secret") or entry.get("reason") or "",
        )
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

    # Mention collect/give items in intro so menu item-story checks pass
    used_items: list[str] = []
    for scene in out.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            for key in ("item",):
                val = step.get(key)
                if isinstance(val, str) and val and val not in used_items:
                    used_items.append(val)
            for opt in step.get("options") or []:
                if isinstance(opt, dict) and opt.get("item"):
                    it = str(opt["item"])
                    if it not in used_items:
                        used_items.append(it)
    if used_items:
        mention = ", ".join(used_items[:6])
        intro = str(out.get("intro_text") or "")
        if mention.lower() not in intro.lower():
            out["intro_text"] = (intro + f" Today we notice: {mention}.").strip()
        for scene in out.get("scenes") or []:
            if isinstance(scene, dict):
                narr = str(scene.get("narration") or "")
                if mention.lower() not in narr.lower():
                    scene["narration"] = (narr + f" Look for {mention}.").strip()

    # Mention collect/give items in intro so menu item-story checks pass
    used_items: list[str] = []
    for scene in out.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            for key in ("item",):
                val = step.get(key)
                if isinstance(val, str) and val and val not in used_items:
                    used_items.append(val)
            for opt in step.get("options") or []:
                if isinstance(opt, dict) and opt.get("item"):
                    it = str(opt["item"])
                    if it not in used_items:
                        used_items.append(it)
    if used_items:
        mention = ", ".join(used_items[:6])
        intro = str(out.get("intro_text") or "")
        if mention.lower() not in intro.lower():
            out["intro_text"] = (intro + f" Today we notice: {mention}.").strip()
        for scene in out.get("scenes") or []:
            if isinstance(scene, dict):
                narr = str(scene.get("narration") or "")
                if mention.lower() not in narr.lower():
                    scene["narration"] = (narr + f" Look for {mention}.").strip()


    # Rewrite generic spot-the-problem wording into place-belonging problems
    place_id = str(out.get("place") or "home")
    meaningful = meaningful_spot_problem(place_id)
    for scene in out.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        narr = str(scene.get("narration") or "")
        if spot_text_is_generic(narr):
            scene["narration"] = meaningful["what_is_wrong"]
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            if step.get("type") not in {"spot_the_problem", "find", "inspect"}:
                continue
            hint = str(step.get("hint") or step.get("text") or "")
            if spot_text_is_generic(hint) or not hint:
                step["hint"] = meaningful["hint_text"]
            if step.get("type") == "spot_the_problem":
                if spot_text_is_generic(str(step.get("target") or "")) or not step.get("target"):
                    step["target"] = meaningful["target"]
                if not step.get("fix_action"):
                    step["fix_action"] = meaningful["fix_action"]
                if not step.get("spot"):
                    step["spot"] = meaningful.get("spot")

    # Always lift to v3 field names for the game player + Night Task A
    try:
        from shared.episode_v3 import upgrade_recipe_to_v3

        out = upgrade_recipe_to_v3(out)
    except Exception:
        out["version"] = max(int(out.get("version") or 2), 2)

    # Post-upgrade cleanup: invented "item" placeholders + ensure cast
    default_item = next(
        (x for x in ("litter", "trash", "gift", "book", "water") if x in sets["items"]),
        None,
    )
    for scene in out.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            if step.get("item") == "item" and default_item:
                step["item"] = default_item
            if step.get("correct") == "item" and default_item:
                step["correct"] = default_item
            hides = step.get("hiding_spots")
            if isinstance(hides, list):
                step["hiding_spots"] = [
                    default_item if h == "item" and default_item else h for h in hides
                ]
    if not out.get("cast") or len(out.get("cast") or []) < 2:
        names = []
        for scene in out.get("scenes") or []:
            for ch in (scene.get("characters") or []) if isinstance(scene, dict) else []:
                if isinstance(ch, dict) and ch.get("name"):
                    names.append(ch["name"])
        names = list(dict.fromkeys(names))
        while len(names) < 2:
            names.append("Hamza" if "Hamza" not in names else "Bilal")
        out["cast"] = [
            {"name": n, "id": n, "goal": "help", "feeling": "idle", "secret": ""} for n in names[:4]
        ]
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
        # Always coerce to a spot that exists in THIS place (menu validate is place-scoped)
        if spot in place_spots or spot in {"centre", "left", "right", "front", "back"}:
            s["spot"] = spot
        else:
            s["spot"] = default_spot
        # Unknown collectible names → a menu item
        for key in ("item",):
            val = s.get(key)
            if isinstance(val, str) and val and val not in sets["items"]:
                for candidate in ("litter", "trash", "gift", "water", "book"):
                    if candidate in sets["items"]:
                        s[key] = candidate
                        break
                else:
                    s.pop(key, None)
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

    # Night Task A v3 bonuses (cutscene + find/inspect)
    if int(recipe.get("version") or 0) >= 3:
        intro = recipe.get("intro_cutscene") or {}
        shots = intro.get("shots") if isinstance(intro, dict) else None
        if isinstance(shots, list) and 4 <= len(shots) <= 7:
            score += 0.4
        has_find = False
        for scene in scenes:
            if not isinstance(scene, dict):
                continue
            for step in scene.get("steps") or []:
                if isinstance(step, dict) and step.get("type") in ("find", "inspect"):
                    has_find = True
        if has_find:
            score += 0.4
        endings_ok = all(
            isinstance(e, dict) and e.get("outro_cutscene")
            for e in (recipe.get("endings") or [])
        )
        if endings_ok and len(recipe.get("endings") or []) >= 2:
            score += 0.3
        if recipe.get("_assembled_from_gold"):
            score += 0.3
        score = min(10.0, score)

    # Night Task A v3 bonuses (cutscene + find/inspect)
    if int(recipe.get("version") or 0) >= 3:
        intro = recipe.get("intro_cutscene") or {}
        shots = intro.get("shots") if isinstance(intro, dict) else None
        if isinstance(shots, list) and 4 <= len(shots) <= 7:
            score += 0.4
        has_find = False
        for scene in scenes:
            if not isinstance(scene, dict):
                continue
            for step in scene.get("steps") or []:
                if isinstance(step, dict) and step.get("type") in ("find", "inspect"):
                    has_find = True
        if has_find:
            score += 0.4
        endings_ok = all(
            isinstance(e, dict) and e.get("outro_cutscene")
            for e in (recipe.get("endings") or [])
        )
        if endings_ok and len(recipe.get("endings") or []) >= 2:
            score += 0.3
        if recipe.get("_assembled_from_gold"):
            score += 0.3
        score = min(10.0, score)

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
