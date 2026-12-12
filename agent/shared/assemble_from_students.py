"""Assemble a grounded v3 recipe from student specialist outputs (no LLM).

Prefers gold example episodes when value/place match, so emergency assemble
still meets the Night Task A cartoon quality bar.
"""

from __future__ import annotations

import json
import uuid
from copy import deepcopy
from datetime import date
from pathlib import Path
from typing import Any

from shared.world_context import meaningful_spot_problem, spot_text_is_generic, world_slice
from shared.validate_world import load_world_index, resolve_place

GOLD_DIR = Path(__file__).resolve().parent / "example_episodes"


def _pick_zone(place: str, prefer_spots: list[str] | None = None) -> dict[str, Any] | None:
    index = load_world_index()
    resolved = resolve_place(place) or place
    for p in index.get("places") or []:
        if isinstance(p, dict) and p.get("id") == resolved:
            zones = [z for z in (p.get("activity_zones") or []) if isinstance(z, dict)]
            if not zones:
                return None
            if prefer_spots:
                for z in zones:
                    zspots = set(z.get("spots") or [])
                    if any(s in zspots for s in prefer_spots):
                        return z
            return zones[0]
    return None


def _load_gold_match(value: str, place: str, hero: str) -> dict[str, Any] | None:
    if not GOLD_DIR.exists():
        return None
    candidates: list[tuple[int, Path]] = []
    for path in GOLD_DIR.glob("*.json"):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(data, dict) or int(data.get("version") or 0) < 3:
            continue
        score = 0
        if str(data.get("value") or "") == value:
            score += 3
        if resolve_place(str(data.get("place") or "")) == resolve_place(place):
            score += 2
        if str(data.get("hero") or "") == hero:
            score += 1
        if score >= 3:
            candidates.append((score, path))
    if not candidates:
        return None
    candidates.sort(key=lambda x: (-x[0], x[1].name))
    try:
        return json.loads(candidates[0][1].read_text(encoding="utf-8"))
    except Exception:
        return None


def assemble_recipe(
    *,
    hero: str,
    value: str,
    place: str,
    story: dict[str, Any] | None,
    quest: dict[str, Any] | None,
    action: dict[str, Any] | None,
    spot: dict[str, Any] | None,
    difficulty: str = "medium",
) -> dict[str, Any]:
    hero = hero if hero in ("Yusuf", "Mariyam") else "Yusuf"
    # Prefer a gold v3 episode when available (quality floor for Night Task A)
    gold = _load_gold_match(value, place, hero)
    if isinstance(gold, dict) and gold.get("scenes"):
        recipe = deepcopy(gold)
        eid = f"{date.today().isoformat()}-{hero.lower()}-{uuid.uuid4().hex[:6]}"
        recipe["episode_id"] = eid
        recipe["recipe_id"] = eid
        recipe["hero"] = hero
        recipe["value"] = value or recipe.get("value")
        recipe["difficulty"] = difficulty
        st = story or {}
        if st.get("title"):
            recipe["title"] = st["title"]
        if st.get("premise") or st.get("dilemma"):
            recipe["intro_text"] = st.get("premise") or st.get("dilemma")
            card = dict(recipe.get("problem_card") or {})
            card.setdefault("title", recipe.get("title") or "Today's quest")
            card["goal"] = st.get("premise") or st.get("dilemma") or card.get("goal")
            recipe["problem_card"] = card
        recipe["_assembled_from_students"] = True
        recipe["_assembled_from_gold"] = True
        try:
            from shared.episode_v3 import upgrade_recipe_to_v3

            recipe = upgrade_recipe_to_v3(recipe)
        except Exception:
            pass
        return recipe

    slice_data = world_slice(place)
    spots = list(slice_data.get("spots") or []) or ["centre", "front"]
    chars_allowed = [c.get("id") for c in (slice_data.get("characters") or []) if c.get("id")]
    objs = [o for o in (slice_data.get("objects") or []) if isinstance(o, dict) and o.get("id")]

    qh = (quest or {}).get("_recipe_hints") or quest or {}
    ah = (action or {}).get("_recipe_hints") or action or {}
    sh = (spot or {}).get("_recipe_hints") or spot or {}
    st = story or {}

    HANDS_ON = {
        "pick_up",
        "put_down",
        "give_item",
        "sit",
        "stand_up",
        "open",
        "wash_hands",
        "clean",
        "help_up",
        "wave",
        "jump",
    }
    hands = [
        a
        for a in (ah.get("hands_on_activities") or ah.get("good_actions") or [])
        if isinstance(a, dict) and str(a.get("action") or "") in HANDS_ON
    ]
    # Prefer real pick_up / put_down / give_item when objects allow it
    prefer = ("pick_up", "put_down", "give_item", "sit", "open", "wash_hands")
    for want in prefer:
        if len(hands) >= 2:
            break
        if any(str(h.get("action")) == want for h in hands):
            continue
        hit = next((o for o in objs if want in (o.get("actions") or [])), None)
        if hit:
            hands.append({"action": want, "target": hit["id"], "points": 5})
        elif want == "give_item":
            hands.append({"action": "give_item", "target": "gift", "points": 5})
        elif want == "pick_up":
            hands.append(
                {
                    "action": "pick_up",
                    "target": (objs[0]["id"] if objs else "item"),
                    "points": 5,
                }
            )
        elif want == "put_down":
            hands.append({"action": "put_down", "target": spots[0], "points": 5})
        elif want == "sit":
            hands.append({"action": "sit", "target": spots[0], "points": 5})
    while len(hands) < 2:
        hands.append({"action": "wave", "target": spots[0], "points": 3})

    spot_prob = sh.get("spot_the_problem") if isinstance(sh.get("spot_the_problem"), dict) else {}
    if (not spot_prob.get("target")) or spot_text_is_generic(str(spot_prob.get("what_is_wrong") or "")):
        spot_prob = meaningful_spot_problem(place, slice_data)

    cast_names = []
    for c in st.get("cast") or []:
        if isinstance(c, dict) and c.get("name"):
            cast_names.append(str(c["name"]))
    for c in chars_allowed:
        if c not in cast_names and c not in ("Yusuf", "Mariyam"):
            cast_names.append(c)
        if len(cast_names) >= 2:
            break
    if len(cast_names) < 2:
        cast_names = (chars_allowed[:2] or ["Ammi", "Bilal"])[:2]

    title = (
        st.get("title")
        or qh.get("quest_title")
        or f"{hero} helps in {slice_data.get('name') or place}"
    )
    spot0 = spots[0]
    spot1 = spots[1] if len(spots) > 1 else spots[0]
    h0, h1 = hands[0], hands[1]

    def _nearest_spot(target: str, fallback: str) -> str:
        """Map an object id to a real spot id when possible."""
        t = (target or "").lower()
        for s in spots:
            if s.lower() in t or t in s.lower():
                return s
        # object metadata may already name a spot
        for o in objs:
            if o.get("id") == target and o.get("spot") in spots:
                return str(o["spot"])
        return fallback

    def _step_for(hand: dict[str, Any], fallback_spot: str) -> dict[str, Any]:
        act = str(hand.get("action") or "go_to")
        target = str(hand.get("target") or fallback_spot)
        spot_id = _nearest_spot(target, fallback_spot)
        # Menu validator: spot must be a place spot, never a raw object id.
        if act in ("sit", "stand_up", "wash_hands", "open", "clean"):
            return {"type": act, "spot": spot_id, "target": target}
        if act in ("pick_up", "put_down"):
            return {"type": act, "spot": spot_id, "item": target, "target": target, "points": 3}
        if act == "give_item":
            character = (
                target if target in cast_names or target in chars_allowed else cast_names[0]
            )
            return {
                "type": "give_item",
                "character": character,
                "spot": spot_id,
                "item": "gift",
                "points": 4,
            }
        if act in ("talk", "wave", "help_up", "jump"):
            character = (
                target if target in cast_names or target in chars_allowed else cast_names[0]
            )
            return {"type": act, "character": character, "spot": spot_id, "points": 2}
        if act in HANDS_ON:
            return {"type": act, "spot": spot_id, "target": target, "points": 3}
        return {"type": "go_to", "spot": spot_id}

    cast = [{"name": n, "goal": "help kindly", "feeling": "idle", "secret": ""} for n in cast_names[:4]]
    zone = _pick_zone(place, prefer_spots=[spot0, spot1])
    zone_id = (zone or {}).get("id")
    recipe: dict[str, Any] = {
        "version": 2,
        "recipe_id": f"{date.today().isoformat()}-{hero.lower()}-{uuid.uuid4().hex[:6]}",
        "hero": hero,
        "value": value,
        "title": title,
        "place": place if place in ("home", "school", "city", "outdoor", "mosque", "kitchen", "bedroom", "home_rooms", "modern_room") else (slice_data.get("place") or "home"),
        "main_mechanic": "quest",
        "intro_text": st.get("premise") or st.get("dilemma") or qh.get("summary") or f"{hero} has a kind job today.",
        "goal": qh.get("quest_title") or "Finish the kind quest",
        "difficulty": difficulty,
        "twist": st.get("twist")
        if isinstance(st.get("twist"), dict)
        else {"scene_id": "s3", "description": str(st.get("twist") or spot_prob.get("what_is_wrong") or "A small surprise")},
        "cast": cast,
        "variables": {"trust": 0, "friendship": 0, "courage": 0},
        "scenes": [
            {
                "id": "s1",
                "place": place,
                "activity_zone": zone_id,
                "goal": "Start the quest",
                "narration": f"{hero} arrives. {cast_names[0]} is nearby.",
                "characters": [
                    {"name": cast_names[0], "spot": spot0, "state": "idle"},
                    {"name": cast_names[1], "spot": spot1, "state": "idle"},
                ],
                "dialogue": [
                    {"speaker": cast_names[0], "text": f"Assalamu alaikum, {hero}."},
                    {"speaker": "hero", "text": "Wa alaikum assalam. I can help."},
                ],
                "steps": [
                    {"type": "go_to", "spot": spot0},
                    {"type": "talk", "character": cast_names[0]},
                    _step_for(h0, spot0),
                    _step_for(h1, spot1),
                ],
                "next": "s2",
            },
            {
                "id": "s2",
                "place": place,
                "activity_zone": zone_id,
                "goal": "Notice what is wrong",
                "narration": spot_prob.get("what_is_wrong") or "Something is out of place.",
                "characters": [
                    {"name": cast_names[0], "spot": spot1, "state": "watching"},
                    {"name": cast_names[1], "spot": spot0, "state": "idle"},
                ],
                "dialogue": [
                    {"speaker": cast_names[1], "text": spot_prob.get("hint_text") or "Look carefully."},
                    {"speaker": "hero", "text": "I see it. I can fix it."},
                ],
                "steps": [
                    {
                        "type": "spot_the_problem",
                        "target": spot_prob.get("target"),
                        "spot": spot1,
                        "hint": spot_prob.get("hint_text"),
                        "fix_action": spot_prob.get("fix_action"),
                    },
                    {
                        "type": "pick_up",
                        "spot": spot1,
                        "item": str(spot_prob.get("target") or "item"),
                        "points": 3,
                        "hint": "Pick it up (E)",
                    },
                    {
                        "type": "put_down",
                        "spot": spot0,
                        "item": str(spot_prob.get("target") or "item"),
                        "points": 3,
                        "hint": "Put it where it belongs (E)",
                    },
                ],
                "next": "s3",
            },
            {
                "id": "s3",
                "place": place,
                "activity_zone": zone_id,
                "goal": "Make the kind choice",
                "is_twist": True,
                "narration": (st.get("twist") or {}).get("description")
                if isinstance(st.get("twist"), dict)
                else "A choice appears.",
                "characters": [
                    {"name": cast_names[0], "spot": spot0, "state": "waiting"},
                    {"name": cast_names[1], "spot": spot1, "state": "waiting"},
                ],
                "dialogue": [
                    {"speaker": cast_names[0], "text": "What will you choose?"},
                    {"speaker": "hero", "text": "I will think of others."},
                ],
                "steps": [
                    {
                        "type": "choice",
                        "prompt": "What do you do?",
                        "text": "What do you do?",
                        "options": [
                            {
                                "id": "kind",
                                "text": "Choose the kind path",
                                "next": "s4_kind",
                                "points": {value: 3},
                                "set": {"trust": 1},
                                "response": "That was kind.",
                            },
                            {
                                "id": "unkind",
                                "text": "Take the easy path",
                                "next": "s4_repair",
                                "points": {},
                                "set": {},
                                "response": "You can still make it right.",
                            },
                        ],
                    }
                ],
            },
            {
                "id": "s4_kind",
                "place": place,
                "activity_zone": zone_id,
                "goal": "Kind ending",
                "is_ending": True,
                "narration": (qh.get("endings") or {}).get("kind")
                if isinstance(qh.get("endings"), dict)
                else f"{cast_names[0]} smiles.",
                "characters": [{"name": cast_names[0], "spot": spot0, "state": "happy"}],
                "dialogue": [{"speaker": cast_names[0], "text": "MashaAllah. Thank you."}],
                "steps": [{"type": "wave", "character": cast_names[0]}],
            },
            {
                "id": "s4_repair",
                "place": place,
                "activity_zone": zone_id,
                "goal": "Repair ending",
                "is_ending": True,
                "narration": (qh.get("endings") or {}).get("unkind")
                if isinstance(qh.get("endings"), dict)
                else "You can say sorry and try again.",
                "characters": [{"name": cast_names[0], "spot": spot0, "state": "worried"}],
                "dialogue": [{"speaker": "hero", "text": "I am sorry. Let me fix it."}],
                "steps": [{"type": "talk", "character": cast_names[0]}],
            },
        ],
        "endings": [
            {"id": "s4_kind", "text": "Kind ending"},
            {"id": "s4_repair", "text": "Repair ending"},
        ],
        "reflection_question": "What kind choice did you make?",
        "parent_note": f"Today {hero} practised {value.replace('_', ' ')} with real hands-on help.",
        "_assembled_from_students": True,
    }
    try:
        from shared.episode_v3 import upgrade_recipe_to_v3

        recipe = upgrade_recipe_to_v3(recipe)
    except Exception:
        pass
    return recipe
