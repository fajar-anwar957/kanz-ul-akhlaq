"""
Daily game pipeline for Kanz ul Akhlaq.

Loads a child profile, plans with the Coach (Groq), builds a story + activity,
validates a scene recipe, and always returns a playable recipe (fallback if needed).
"""

from __future__ import annotations

import json
import time
import uuid
from copy import deepcopy
from datetime import date
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

MENU_PATH = ROOT / "shared" / "menu.json"
FALLBACK_DIR = ROOT / "recipes" / "fallback"
OUTPUT_DIR = ROOT / "output"
SESSIONS_DIR = OUTPUT_DIR / "sessions"
PROFILES_DIR = OUTPUT_DIR / "profiles"
LATEST_RECIPE_PATH = OUTPUT_DIR / "latest_recipe.json"

PIPELINE_BUDGET_SECONDS = 25.0

# Menu values -> coach/library values used by student agents
VALUE_TO_LIBRARY = {
    "honesty": "honesty",
    "kindness": "kindness",
    "kindness_to_animals": "kindness",
    "respect_for_elders": "respect",
    "cleanliness": "cleanliness",
    "sharing": "sharing",
    "patience": "patience",
    "gratitude": "gratitude",
    "helping": "kindness",
    "keeping_promises": "honesty",
}

LIBRARY_TO_MENU = {
    "honesty": "honesty",
    "kindness": "kindness",
    "respect": "respect_for_elders",
    "cleanliness": "cleanliness",
    "sharing": "sharing",
    "patience": "patience",
    "gratitude": "gratitude",
    "responsibility": "helping",
}

ACTIVITY_AGENT = {
    "action": "areeba_action",
    "spot": "aneeqa_spot",
    "quest": "fatima_quest",
}

WORLD_TO_PLACE = {
    "home": "home_inside",
    "park": "park",
    "school": "school",
    "market": "baqala",
    "masjid": "masjid_outside",
}


def _ensure_dirs() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    PROFILES_DIR.mkdir(parents=True, exist_ok=True)


def load_menu() -> dict[str, Any]:
    return json.loads(MENU_PATH.read_text(encoding="utf-8"))


def _normalize_hero(hero: str) -> str:
    name = (hero or "").strip().title()
    if name in ("Yusuf", "Mariyam"):
        return name
    return "Yusuf"


def _ready_places(menu: dict[str, Any]) -> list[str]:
    return [p["id"] for p in menu.get("places", []) if p.get("ready")]


def _profile_path(child_id: str) -> Path:
    safe = "".join(c for c in child_id if c.isalnum() or c in ("-", "_")) or "child"
    return PROFILES_DIR / f"{safe}.json"


def _session_path(recipe_id: str) -> Path:
    safe = "".join(c for c in recipe_id if c.isalnum() or c in ("-", "_")) or "session"
    return SESSIONS_DIR / f"{safe}.json"


def load_profile(child_id: str, hero: str) -> dict[str, Any]:
    _ensure_dirs()
    path = _profile_path(child_id)
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        data["hero"] = _normalize_hero(hero or data.get("hero", "Yusuf"))
        return data
    menu = load_menu()
    profile = {
        "child_id": child_id,
        "hero": _normalize_hero(hero),
        "age": 10,
        "value_points": {v: 0 for v in menu.get("values", {})},
        "recent_values": [],
        "sessions": [],
        "parent_advice": None,
        "latest_parent_report": None,
    }
    save_profile(profile)
    return profile


def save_profile(profile: dict[str, Any]) -> None:
    _ensure_dirs()
    _profile_path(profile["child_id"]).write_text(
        json.dumps(profile, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def save_session(session: dict[str, Any]) -> None:
    _ensure_dirs()
    _session_path(session["recipe_id"]).write_text(
        json.dumps(session, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def load_session(recipe_id: str) -> Optional[dict[str, Any]]:
    path = _session_path(recipe_id)
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _call_agent(folder: str, message: str) -> dict[str, Any]:
    import importlib

    respond = importlib.import_module(f"{folder}.adapter").respond
    raw = respond(message)
    data = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(data, dict):
        raise RuntimeError(f"{folder} returned non-object JSON")
    if data.get("_self_check_problems") or data.get("mode") == "error":
        raise RuntimeError(f"{folder} failed self-check or returned error: {data}")
    return data


def _pick_value(profile: dict[str, Any], menu: dict[str, Any]) -> str:
    values = list(menu.get("values", {}).keys())
    advice = (profile.get("parent_advice") or "").strip().lower()
    if advice:
        for value in values:
            if value.replace("_", " ") in advice or value in advice:
                return value
        for lib, menu_value in LIBRARY_TO_MENU.items():
            if lib in advice:
                return menu_value

    points = profile.get("value_points") or {}
    lowest = sorted(values, key=lambda v: (int(points.get(v, 0)), v))
    recent = set(profile.get("recent_values") or [])
    for value in lowest:
        if value not in recent:
            return value
    return lowest[0] if lowest else "kindness"


def _validate_recipe(recipe: dict[str, Any], menu: dict[str, Any]) -> list[str]:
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

    menu_values = set(menu.get("values", {}).keys())
    if recipe.get("value") not in menu_values:
        problems.append(f"unknown value: {recipe.get('value')}")

    place_ids = {p["id"] for p in menu.get("places", [])}
    if recipe.get("place") not in place_ids:
        problems.append(f"unknown place: {recipe.get('place')}")

    scenes = recipe.get("scenes")
    if not isinstance(scenes, list) or not scenes or len(scenes) > 5:
        problems.append("scenes must be a list of 1 to 5 items")
    else:
        for scene in scenes:
            if not isinstance(scene, dict):
                problems.append("scene must be an object")
                continue
            for key in ("id", "place", "characters", "narration", "steps"):
                if key not in scene:
                    problems.append(f"scene missing {key}")
            if not isinstance(scene.get("steps"), list) or not scene.get("steps"):
                problems.append("scene.steps must be a non-empty list")

    return problems


def load_fallback_recipe(
    value: str,
    hero: str,
    *,
    reason: str = "pipeline_failed",
) -> dict[str, Any]:
    menu = load_menu()
    hero = _normalize_hero(hero)
    path = FALLBACK_DIR / f"{value}.json"
    if not path.exists():
        files = sorted(FALLBACK_DIR.glob("*.json"))
        if not files:
            raise RuntimeError("No fallback recipes found in recipes/fallback/")
        path = files[0]

    recipe = json.loads(path.read_text(encoding="utf-8"))
    recipe = deepcopy(recipe)
    recipe["hero"] = hero
    recipe["recipe_id"] = f"fallback-{date.today().isoformat()}-{uuid.uuid4().hex[:6]}"
    note = recipe.get("parent_note") or "Today {hero} practised a good value."
    recipe["parent_note"] = note.replace("{hero}", hero)
    recipe["fallback_used"] = True
    recipe["fallback_reason"] = reason
    recipe["agents_ran"] = []
    recipe["timings_ms"] = {}

    problems = _validate_recipe(recipe, menu)
    if problems:
        raise RuntimeError(f"Fallback recipe invalid ({path.name}): {problems}")
    return recipe


def _story_brief(story: dict[str, Any]) -> str:
    if story.get("needs_human"):
        raise RuntimeError("Story marked needs_human; using fallback.")
    body = story.get("story") if isinstance(story.get("story"), dict) else story
    parts = [
        f"Title: {body.get('title') or story.get('title') or 'Today'}",
        f"World: {body.get('world') or 'home'}",
        f"Characters: {', '.join(body.get('characters') or ['hero'])}",
        f"Objects: {', '.join(body.get('objects') or [])}",
        f"Setup: {body.get('setup') or ''}",
        f"Problem: {body.get('problem') or ''}",
        f"Good path: {body.get('good_path') or ''}",
        f"Gentle wrong path: {body.get('gentle_wrong_path') or ''}",
        f"Moral: {body.get('moral_in_one_line') or ''}",
    ]
    return "\n".join(p for p in parts if p and not p.endswith(": "))


def _activity_to_scene_recipe(
    *,
    hero: str,
    menu_value: str,
    plan: dict[str, Any],
    story: dict[str, Any],
    activity: dict[str, Any],
    activity_type: str,
) -> dict[str, Any]:
    body = story.get("story") if isinstance(story.get("story"), dict) else story
    world = activity.get("world") or body.get("world") or "home"
    place = WORLD_TO_PLACE.get(str(world), "home_outside")
    ready = set(_ready_places(load_menu()))
    if place not in ready:
        place = sorted(ready)[0] if ready else "home_outside"

    title = (
        activity.get("quest_title")
        or body.get("title")
        or activity.get("summary")
        or f"Today's {menu_value}"
    )
    intro = (
        activity.get("situation_text")
        or activity.get("summary")
        or body.get("setup")
        or f"A short adventure about {menu_value}."
    )
    narration = intro
    characters = []
    for ch in activity.get("characters") or []:
        if isinstance(ch, dict):
            name = ch.get("id") or ch.get("name") or "friend"
            characters.append(
                {
                    "name": str(name).replace("_", " ").title(),
                    "spot": ch.get("place") or "centre",
                    "state": ch.get("mood") or "idle",
                }
            )
    if not characters:
        characters = [{"name": "Friend", "spot": "centre", "state": "idle"}]

    options = []
    for good in (activity.get("good_actions") or [])[:2]:
        if not isinstance(good, dict):
            continue
        action = good.get("action") or good.get("fix_action") or "help_up"
        target = good.get("target") or "friend"
        pts = int(good.get("points") or 3)
        options.append(
            {
                "text": f"{action} {target}".replace("_", " "),
                "action": "choose",
                "target": target,
                "points": {menu_value: pts},
                "next": "end_good",
            }
        )
    for wrong in (activity.get("tempting_wrong_actions") or [])[:1]:
        if not isinstance(wrong, dict):
            continue
        action = wrong.get("action") or "walk_to"
        target = wrong.get("target") or "away"
        options.append(
            {
                "text": f"{action} {target}".replace("_", " "),
                "action": "choose",
                "target": target,
                "points": {},
                "next": "end_neutral",
            }
        )
    for problem in (activity.get("problems") or [])[:1]:
        if not isinstance(problem, dict):
            continue
        options.append(
            {
                "text": problem.get("fix_action") or "fix it",
                "action": "choose",
                "target": problem.get("target") or "problem",
                "points": {menu_value: int(problem.get("points") or 3)},
                "next": "end_good",
            }
        )
    if activity_type == "quest" and isinstance(activity.get("choice_point"), dict):
        choice = activity["choice_point"]
        kind = choice.get("kind_choice") or {}
        unkind = choice.get("unkind_choice") or {}
        if kind:
            options.append(
                {
                    "text": f"{kind.get('action', 'help')} {kind.get('target', '')}".strip(),
                    "action": "choose",
                    "points": {menu_value: 3},
                    "next": "end_good",
                }
            )
        if unkind:
            options.append(
                {
                    "text": f"{unkind.get('action', 'walk')} {unkind.get('target', '')}".strip(),
                    "action": "choose",
                    "points": {},
                    "next": "end_neutral",
                }
            )
    if not options:
        options = [
            {
                "text": "Do the kind thing",
                "action": "choose",
                "points": {menu_value: 3},
                "next": "end_good",
            },
            {
                "text": "Walk away",
                "action": "walk_to",
                "points": {},
                "next": "end_neutral",
            },
        ]

    steps: list[dict[str, Any]] = [{"type": "go_to", "spot": characters[0].get("spot", "centre")}]
    if activity_type == "spot":
        target = (activity.get("problems") or [{}])[0]
        steps.append(
            {
                "type": "spot_the_problem",
                "target": target.get("target") if isinstance(target, dict) else "problem",
                "hint": (target.get("hint_text") if isinstance(target, dict) else None)
                or "Look carefully.",
            }
        )
    steps.append({"type": "choice", "prompt": "What will you do?", "options": options})

    recipe_id = f"{date.today().isoformat()}-{hero.lower()}-{uuid.uuid4().hex[:6]}"
    return {
        "recipe_id": recipe_id,
        "hero": hero,
        "value": menu_value,
        "title": str(title)[:80],
        "place": place,
        "intro_text": str(intro)[:240],
        "scenes": [
            {
                "id": "s1",
                "place": place,
                "characters": characters[:4],
                "narration": str(narration)[:240],
                "steps": steps,
            }
        ],
        "reflection_question": f"How did practising {menu_value.replace('_', ' ')} feel today?",
        "parent_note": f"Today {hero} practised {menu_value.replace('_', ' ')}.",
        "fallback_used": False,
        "plan_reason": plan.get("reason"),
        "activity_type": activity_type,
    }


def build_today_recipe(child_id: str, hero: str) -> dict[str, Any]:
    """Run the agent pipeline with Groq; fall back to a ready recipe on any failure."""
    _ensure_dirs()
    started = time.time()
    menu = load_menu()
    hero = _normalize_hero(hero)
    profile = load_profile(child_id, hero)
    agents_ran: list[str] = []
    timings_ms: dict[str, int] = {}
    chosen_value = _pick_value(profile, menu)

    def remaining() -> float:
        return PIPELINE_BUDGET_SECONDS - (time.time() - started)

    try:
        if remaining() < 3:
            raise TimeoutError("budget exhausted before pipeline")

        lib_value = VALUE_TO_LIBRARY.get(chosen_value, "kindness")
        recent = profile.get("sessions") or []
        recent_bits = []
        for item in recent[-5:]:
            recent_bits.append(
                f"{item.get('activity_type', 'game')} {item.get('value', '')} "
                f"{item.get('points', 0)}/10"
            )
        coach_msg = (
            f"Child {child_id}, {hero}, age {profile.get('age', 10)}. "
            f"Goals: {lib_value}. "
            f"Last games: {', '.join(recent_bits) or 'none'}. "
            f"Parent advice: {profile.get('parent_advice') or 'none'}. "
            f"Event: new_day. Prefer a ready place from: {', '.join(_ready_places(menu))}."
        )
        t0 = time.time()
        plan = _call_agent("fajar_coach", coach_msg)
        agents_ran.append("fajar_coach")
        timings_ms["fajar_coach"] = int((time.time() - t0) * 1000)

        menu_value = LIBRARY_TO_MENU.get(plan.get("value_focus"), chosen_value)
        if menu_value not in menu.get("values", {}):
            menu_value = chosen_value
        activity_type = plan.get("activity_type") or "action"
        if activity_type not in ACTIVITY_AGENT:
            activity_type = "action"
        difficulty = plan.get("difficulty") or "easy"

        if remaining() < 4:
            raise TimeoutError("budget exhausted before story")

        story_msg = (
            f"Write a gentle UAE/Pakistan neighbourhood story for {hero} about "
            f"{plan.get('value_focus') or lib_value}. Keep it short and child-friendly. "
            f"Parent concern: {profile.get('parent_advice') or 'practise good akhlaq today'}."
        )
        t0 = time.time()
        story = _call_agent("ayesha_story", story_msg)
        agents_ran.append("ayesha_story")
        timings_ms["ayesha_story"] = int((time.time() - t0) * 1000)

        if remaining() < 4:
            raise TimeoutError("budget exhausted before activity")

        activity_folder = ACTIVITY_AGENT[activity_type]
        activity_msg = (
            f"Difficulty: {difficulty}. Story:\n{_story_brief(story)}\n"
            f"Value: {plan.get('value_focus') or lib_value}."
        )
        t0 = time.time()
        activity = _call_agent(activity_folder, activity_msg)
        agents_ran.append(activity_folder)
        timings_ms[activity_folder] = int((time.time() - t0) * 1000)

        recipe = _activity_to_scene_recipe(
            hero=hero,
            menu_value=menu_value,
            plan=plan,
            story=story,
            activity=activity,
            activity_type=activity_type,
        )
        problems = _validate_recipe(recipe, menu)
        if problems:
            raise RuntimeError(f"validation failed: {problems}")

        recipe["agents_ran"] = agents_ran
        recipe["timings_ms"] = timings_ms
        recipe["fallback_used"] = False
        return recipe
    except Exception as exc:
        recipe = load_fallback_recipe(chosen_value, hero, reason=str(exc)[:200])
        recipe["agents_ran"] = agents_ran
        recipe["timings_ms"] = timings_ms
        recipe["pipeline_ms"] = int((time.time() - started) * 1000)
        return recipe


def _write_latest(recipe: dict[str, Any]) -> None:
    _ensure_dirs()
    LATEST_RECIPE_PATH.write_text(
        json.dumps(recipe, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def start_session(child_id: str, hero: str) -> dict[str, Any]:
    recipe = build_today_recipe(child_id, hero)
    profile = load_profile(child_id, hero)
    session = {
        "recipe_id": recipe["recipe_id"],
        "child_id": child_id,
        "hero": recipe["hero"],
        "value": recipe["value"],
        "recipe": recipe,
        "events": [],
        "started_at": time.time(),
        "ended": False,
        "points": 0,
        "reflection_text": None,
    }
    save_session(session)
    _write_latest(recipe)
    return recipe


def record_events(recipe_id: str, events: list[Any]) -> dict[str, Any]:
    session = load_session(recipe_id)
    if session is None:
        return {"ok": False, "error": f"unknown recipe_id: {recipe_id}"}
    if not isinstance(events, list):
        return {"ok": False, "error": "events must be a list"}
    session.setdefault("events", []).extend(events)
    save_session(session)
    return {"ok": True, "event_count": len(session["events"])}


def _points_from_events(recipe: dict[str, Any], events: list[Any]) -> int:
    total = 0
    option_points: dict[str, int] = {}
    for scene in recipe.get("scenes") or []:
        for step in scene.get("steps") or []:
            if step.get("type") != "choice":
                continue
            for opt in step.get("options") or []:
                pts = sum(int(v) for v in (opt.get("points") or {}).values())
                key = (opt.get("text") or opt.get("next") or "").strip().lower()
                if key:
                    option_points[key] = pts
                action_key = f"{opt.get('action', '')}:{opt.get('target', '')}".lower()
                option_points[action_key] = pts

    for event in events:
        if not isinstance(event, dict):
            continue
        if "points" in event:
            try:
                total += int(event["points"])
                continue
            except (TypeError, ValueError):
                pass
        for key in (
            str(event.get("choice", "")).lower(),
            str(event.get("text", "")).lower(),
            str(event.get("option", "")).lower(),
            f"{event.get('action', '')}:{event.get('target', '')}".lower(),
        ):
            if key in option_points:
                total += option_points[key]
                break
    return max(0, total)


def _reflection_text(hero: str, value: str, points: int, question: str) -> str:
    praise = (
        f"Well done, {hero}! You practised {value.replace('_', ' ')} today "
        f"and earned {points} point{'s' if points != 1 else ''}."
    )
    return f"{praise} {question}".strip()


def end_session(recipe_id: str) -> dict[str, Any]:
    session = load_session(recipe_id)
    if session is None:
        return {
            "reflection_text": "Thanks for playing. Come back tomorrow for a new adventure.",
            "points": 0,
            "error": f"unknown recipe_id: {recipe_id}",
        }

    recipe = session.get("recipe") or {}
    points = _points_from_events(recipe, session.get("events") or [])
    question = recipe.get("reflection_question") or "What kind choice did you make?"
    reflection = _reflection_text(
        session.get("hero") or "friend",
        session.get("value") or "kindness",
        points,
        question,
    )

    # Optional Coach polish (never block ending)
    try:
        from shared.llm import ask_llm

        reply = ask_llm(
            "You write one kind reflection for a 10-year-old. JSON only.",
            json.dumps(
                {
                    "hero": session.get("hero"),
                    "value": session.get("value"),
                    "points": points,
                    "question": question,
                    "need": "reflection_text: one praise sentence + the question. Never shame.",
                }
            ),
            json_mode=True,
            agent_name="orchestrator_reflect",
            temperature=0.3,
            max_tokens=180,
        )
        data = json.loads(reply)
        text = (data.get("reflection_text") or "").strip()
        if text:
            reflection = text
    except Exception:
        pass

    session["ended"] = True
    session["points"] = points
    session["reflection_text"] = reflection
    save_session(session)

    profile = load_profile(session["child_id"], session.get("hero", "Yusuf"))
    value = session.get("value") or "kindness"
    profile.setdefault("value_points", {})
    profile["value_points"][value] = int(profile["value_points"].get(value, 0)) + points
    recent = list(profile.get("recent_values") or [])
    recent.append(value)
    profile["recent_values"] = recent[-3:]
    sessions = list(profile.get("sessions") or [])
    sessions.append(
        {
            "recipe_id": recipe_id,
            "value": value,
            "points": points,
            "activity_type": recipe.get("activity_type") or "scene",
            "date": date.today().isoformat(),
        }
    )
    profile["sessions"] = sessions[-20:]
    report = {
        "child_id": session["child_id"],
        "hero": session.get("hero"),
        "value": value,
        "points": points,
        "summary": recipe.get("parent_note")
        or f"Today {session.get('hero')} practised {value.replace('_', ' ')}.",
        "home_challenge": f"Ask {session.get('hero')} to practise {value.replace('_', ' ')} once at home today.",
        "date": date.today().isoformat(),
    }
    profile["latest_parent_report"] = report
    save_profile(profile)

    return {"reflection_text": reflection, "points": points}


def get_parent_report(child_id: str) -> dict[str, Any]:
    profile = load_profile(child_id, "Yusuf")
    report = profile.get("latest_parent_report")
    if report:
        return report
    return {
        "child_id": child_id,
        "summary": "No games finished yet this week.",
        "wins": [],
        "working_on": "Play one short adventure today.",
        "home_challenge": "Ask your child what kind choice they want to try.",
    }
