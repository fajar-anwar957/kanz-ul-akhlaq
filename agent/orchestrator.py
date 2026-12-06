"""
Multi-agent daily pipeline for Kanz ul Akhlaq (schema v2).

Memory → Story Designer → Game Mechanic Designer → Dialogue Writer → Critic
(with up to 2 revision rounds). Max 7 Groq calls. Soft budget 20s, then fallback.
Keeps v1 fallback recipes valid for the game API.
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

from critic_agent.agent import critique  # noqa: E402
from dialogue_writer.agent import write as write_dialogue  # noqa: E402
from game_mechanic_designer.agent import design as design_mechanics  # noqa: E402
from game_mechanic_designer.agent import revise as revise_mechanics  # noqa: E402
from game_memory.agent import (  # noqa: E402
    brief_for_designers,
    load as load_memory,
    record_game,
    save as save_memory,
    set_prepared,
    take_prepared,
)
from live_director.agent import direct as live_direct  # noqa: E402
from shared.child_profile import get_child_profile  # noqa: E402
from shared.reasoning_card import build_reasoning_card  # noqa: E402
from shared.recipe_sanitize import local_critic_score, sanitize_recipe  # noqa: E402
from shared.recipe_store import (  # noqa: E402
    pick_approved,
    review_mode_enabled,
    save_generated_recipe,
)
from shared.recipe_validate import load_menu, validate_recipe  # noqa: E402
from shared.validate_world import validate_world  # noqa: E402
from story_designer.agent import design as design_story  # noqa: E402

MENU_PATH = ROOT / "shared" / "menu.json"
FALLBACK_DIR = ROOT / "recipes" / "fallback"
OUTPUT_DIR = ROOT / "output"
SESSIONS_DIR = OUTPUT_DIR / "sessions"
PROFILES_DIR = OUTPUT_DIR / "profiles"
LATEST_RECIPE_PATH = OUTPUT_DIR / "latest_recipe.json"

PIPELINE_BUDGET_SECONDS = 45.0
MAX_GROQ_CALLS = 7


def _ensure_dirs() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    SESSIONS_DIR.mkdir(parents=True, exist_ok=True)
    PROFILES_DIR.mkdir(parents=True, exist_ok=True)


def _normalize_hero(hero: str) -> str:
    name = (hero or "").strip().title()
    if name in ("Yusuf", "Mariyam"):
        return name
    return "Yusuf"


def _session_path(recipe_id: str) -> Path:
    safe = "".join(c for c in recipe_id if c.isalnum() or c in ("-", "_")) or "session"
    return SESSIONS_DIR / f"{safe}.json"


def _profile_path(child_id: str) -> Path:
    safe = "".join(c for c in child_id if c.isalnum() or c in ("-", "_")) or "child"
    return PROFILES_DIR / f"{safe}.json"


def load_profile(child_id: str, hero: str) -> dict[str, Any]:
    """Compat profile used by parent report / end_session."""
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


def _pick_value(memory: dict[str, Any], menu: dict[str, Any]) -> str:
    values = list(menu.get("values", {}).keys())
    recent = list(memory.get("values_played") or [])
    # Prefer unused / least recent
    for value in values:
        if value not in recent[-3:]:
            return value
    return values[len(recent) % len(values)] if values else "kindness"


def load_fallback_recipe(
    value: str,
    hero: str,
    *,
    reason: str = "pipeline_failed",
) -> dict[str, Any]:
    hero = _normalize_hero(hero)
    path = FALLBACK_DIR / f"{value}.json"
    if not path.exists():
        files = sorted(FALLBACK_DIR.glob("*.json"))
        if not files:
            raise RuntimeError("No fallback recipes found in recipes/fallback/")
        path = files[0]
    recipe = deepcopy(json.loads(path.read_text(encoding="utf-8")))
    recipe["hero"] = hero
    recipe["version"] = int(recipe.get("version") or 1)
    recipe["recipe_id"] = f"fallback-{date.today().isoformat()}-{uuid.uuid4().hex[:6]}"
    note = recipe.get("parent_note") or "Today {hero} practised a good value."
    recipe["parent_note"] = str(note).replace("{hero}", hero).replace("Yusuf", hero).replace("Mariyam", hero)
    recipe = sanitize_recipe(recipe)
    recipe["fallback_used"] = True
    recipe["fallback_reason"] = reason
    recipe["agents_ran"] = []
    recipe["timings_ms"] = {}
    recipe["groq_calls"] = 0
    problems = validate_recipe(recipe)
    scored = local_critic_score(recipe, problems, {})
    # Ready fallbacks are hand-checked; keep them playable even if local score is strict
    recipe["critic_score"] = max(7.0, float(scored.get("total") or 7.0)) if not problems else float(scored.get("total") or 5.0)
    recipe["critic_notes"] = {"pass": not problems, "fixes": problems, "local": True}
    return recipe


def _write_latest(recipe: dict[str, Any]) -> None:
    _ensure_dirs()
    LATEST_RECIPE_PATH.write_text(
        json.dumps(recipe, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


class _CallBudget:
    def __init__(self, max_calls: int = MAX_GROQ_CALLS) -> None:
        self.max_calls = max_calls
        self.used = 0
        self.timings_ms: dict[str, int] = {}
        self.agents_ran: list[str] = []

    def remaining(self) -> int:
        return self.max_calls - self.used

    def run(self, name: str, fn):
        if self.used >= self.max_calls:
            raise RuntimeError(f"Groq call budget exhausted before {name}")
        t0 = time.time()
        result = fn()
        self.used += 1
        self.timings_ms[name] = int((time.time() - t0) * 1000)
        self.agents_ran.append(name)
        return result


def build_today_recipe(
    child_id: str,
    hero: str,
    *,
    value: str | None = None,
    persist: bool = True,
    test_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Full multi-agent pipeline with fallback. Always persists a review record when persist=True."""
    _ensure_dirs()
    started = time.time()
    menu = load_menu()
    hero = _normalize_hero(hero)
    memory = load_memory(child_id, hero)
    brief = brief_for_designers(memory)
    profile = test_profile or get_child_profile(child_id)
    # Merge weak values / goals into the designer brief when available
    if isinstance(profile, dict):
        if profile.get("weak_values") and not brief.get("weak_values"):
            brief = {**brief, "weak_values": profile.get("weak_values")}
        if profile.get("goals") and not brief.get("parent_goals"):
            brief = {**brief, "parent_goals": profile.get("goals")}
        if profile.get("recent_choices"):
            brief = {**brief, "recent_choices": profile.get("recent_choices")}
        if profile.get("hero") and not test_profile:
            # Prefer explicit request hero; test lab may override
            pass
        if test_profile and test_profile.get("hero"):
            hero = _normalize_hero(str(test_profile.get("hero")))
    values = list(menu.get("values", {}).keys())
    if test_profile and test_profile.get("value") and test_profile.get("value") in values:
        value_hint = str(test_profile.get("value"))
    else:
        value_hint = value if value in values else _pick_value(memory, menu)
        # Prefer a weak value from the profile when auto-picking
        if value is None and isinstance(profile, dict):
            for w in profile.get("weak_values") or []:
                key = str(w).strip().lower().replace(" ", "_")
                if key in values:
                    value_hint = key
                    break
    budget = _CallBudget()
    best_recipe: dict[str, Any] | None = None
    best_score = -1.0
    critic_notes: dict[str, Any] | None = None
    agent_outputs: dict[str, Any] = {
        "story": None,
        "mechanics": None,
        "dialogue": None,
    }
    story: dict[str, Any] | None = None
    reasoning: dict[str, Any] | None = None

    def timed_out() -> bool:
        return (time.time() - started) >= PIPELINE_BUDGET_SECONDS

    def _attach_reasoning(recipe: dict[str, Any]) -> dict[str, Any]:
        nonlocal reasoning
        reasoning = build_reasoning_card(
            profile=profile if not test_profile else None,
            memory_brief=brief,
            value=recipe.get("value") or value_hint,
            place=recipe.get("place"),
            story=agent_outputs.get("story") if isinstance(agent_outputs.get("story"), dict) else story,
            mechanics=agent_outputs.get("mechanics")
            if isinstance(agent_outputs.get("mechanics"), dict)
            else recipe,
            dialogue=agent_outputs.get("dialogue")
            if isinstance(agent_outputs.get("dialogue"), dict)
            else None,
            critic_notes=critic_notes,
            agents_ran=budget.agents_ran,
            test_profile=test_profile,
        )
        recipe["reasoning"] = reasoning
        return recipe

    def _persist(recipe: dict[str, Any]) -> dict[str, Any]:
        recipe = _attach_reasoning(recipe)
        if not persist:
            return recipe
        try:
            save_generated_recipe(
                recipe,
                child_id=child_id,
                hero=hero,
                agent_outputs=agent_outputs,
                reasoning=reasoning,
            )
        except Exception as exc:  # never break gameplay on disk errors
            print(f"[recipe_store] save failed: {exc}")
        return recipe

    try:
        if timed_out():
            raise TimeoutError("budget exhausted")

        story = budget.run(
            "story_designer",
            lambda: design_story(
                {
                    "child_id": child_id,
                    "hero": hero,
                    "value_hint": value_hint,
                    "memory_brief": brief,
                    "child_profile": profile,
                    "test_profile": test_profile,
                },
                allow_self_fix=False,
            ),
        )
        agent_outputs["story"] = deepcopy(story)
        if story.get("_error"):
            raise RuntimeError(story["_error"])

        # Still try mechanics if we have a call left; story alone is not a recipe.
        if budget.remaining() < 1:
            raise TimeoutError("budget before mechanics")

        recipe = budget.run(
            "game_mechanic_designer",
            lambda: design_mechanics(
                {
                    "child_id": child_id,
                    "hero": hero,
                    "story": story,
                    "memory_brief": brief,
                },
                allow_self_fix=False,
            ),
        )
        agent_outputs["mechanics"] = deepcopy(recipe)
        if recipe.get("_error"):
            raise RuntimeError(recipe["_error"])

        # Dialogue only if enough time/budget; otherwise keep mechanic draft
        if (
            not timed_out()
            and budget.remaining() >= 1
            and (PIPELINE_BUDGET_SECONDS - (time.time() - started)) > 6
        ):
            polished = budget.run(
                "dialogue_writer",
                lambda: write_dialogue(recipe, {"hero": hero}),
            )
            if not polished.get("_error"):
                agent_outputs["dialogue"] = deepcopy(polished)
                recipe = polished

        recipe = sanitize_recipe(recipe)

        # Critic: prefer local when time is tight; LLM critic at most twice
        for round_i in range(2):
            remaining = PIPELINE_BUDGET_SECONDS - (time.time() - started)
            use_llm_critic = (
                budget.remaining() >= 1
                and remaining > 8
                and not timed_out()
            )
            if use_llm_critic:
                critic_notes = budget.run(
                    f"critic_r{round_i+1}",
                    lambda r=recipe: critique(r, brief),
                )
            else:
                problems_now = validate_recipe(recipe, menu)
                critic_notes = local_critic_score(recipe, problems_now, brief)
                budget.agents_ran.append(f"critic_local_r{round_i+1}")

            score = float(critic_notes.get("total") or 0)
            if score > best_score:
                best_score = score
                best_recipe = deepcopy(recipe)
            if critic_notes.get("pass"):
                break
            if round_i == 1 or budget.remaining() < 1 or timed_out():
                break
            if (PIPELINE_BUDGET_SECONDS - (time.time() - started)) < 6:
                break
            fixes = critic_notes.get("fixes") or ["Improve fun, surprise and branching."]
            recipe = budget.run(
                f"mechanic_revise_r{round_i+1}",
                lambda r=recipe, f=fixes: revise_mechanics(
                    r, f, {"hero": hero, "story": story, "memory_brief": brief}
                ),
            )
            recipe = sanitize_recipe(recipe)

        recipe = sanitize_recipe(best_recipe or recipe)
        # Second sanitize pass catches null/wrong-type fields LLMs leave behind
        recipe = sanitize_recipe(recipe)
        problems = validate_recipe(recipe, menu)
        world_problems = validate_world(recipe)
        if world_problems:
            # Reject ungrounded recipes — send back through one revise if possible
            if budget.remaining() >= 1 and not timed_out():
                recipe = budget.run(
                    "mechanic_revise_world",
                    lambda r=recipe, f=world_problems: revise_mechanics(
                        r,
                        [f"world: {p}" for p in f[:8]],
                        {"hero": hero, "story": story, "memory_brief": brief},
                    ),
                )
                recipe = sanitize_recipe(recipe)
                world_problems = validate_world(recipe)
            if world_problems:
                raise RuntimeError(f"world validation failed: {world_problems[:5]}")
        if problems:
            raise RuntimeError(f"validation failed: {problems[:5]}")
        if critic_notes and not critic_notes.get("pass"):
            # Failed critic after revisions — use fallback rather than ship weak story
            if float(critic_notes.get("total") or 0) < 8:
                raise RuntimeError(
                    f"critic rejected (score={critic_notes.get('total')}): "
                    f"{(critic_notes.get('fixes') or [])[:3]}"
                )

        recipe["fallback_used"] = False
        recipe["agents_ran"] = budget.agents_ran
        recipe["timings_ms"] = budget.timings_ms
        recipe["groq_calls"] = budget.used
        recipe["pipeline_ms"] = int((time.time() - started) * 1000)
        recipe["agent_outputs"] = agent_outputs
        if critic_notes:
            recipe["critic_score"] = float(critic_notes.get("total") or best_score)
            recipe["critic_notes"] = {
                "scores": critic_notes.get("scores"),
                "fixes": critic_notes.get("fixes"),
                "pass": critic_notes.get("pass"),
            }
        # Remember design choices immediately so the next day can vary
        record_game(
            memory,
            recipe=recipe,
            critic_score=recipe.get("critic_score"),
            points=0,
        )
        return _persist(recipe)
    except Exception as exc:
        recipe = load_fallback_recipe(value_hint, hero, reason=str(exc)[:240])
        recipe["agents_ran"] = budget.agents_ran
        recipe["timings_ms"] = budget.timings_ms
        recipe["groq_calls"] = budget.used
        recipe["pipeline_ms"] = int((time.time() - started) * 1000)
        recipe["agent_outputs"] = agent_outputs
        record_game(memory, recipe=recipe, critic_score=None, points=0)
        return _persist(recipe)


def start_session(child_id: str, hero: str) -> dict[str, Any]:
    hero = _normalize_hero(hero)
    memory = load_memory(child_id, hero)

    # Review mode: children only receive human-approved recipes (else fallback).
    if review_mode_enabled():
        approved = pick_approved(hero=hero)
        if approved is None:
            menu = load_menu()
            value_hint = _pick_value(memory, menu)
            recipe = load_fallback_recipe(
                value_hint,
                hero,
                reason="REVIEW_MODE=true and no approved recipes",
            )
            recipe["review_mode"] = True
            recipe["from_approved"] = False
        else:
            recipe = deepcopy(approved)
            recipe["hero"] = hero
            recipe["review_mode"] = True
            recipe["from_approved"] = True
            # Fresh session id so play logs do not collide with the review record
            base = str(recipe.get("recipe_id") or "approved")
            recipe["recipe_id"] = f"{base}-play-{uuid.uuid4().hex[:6]}"
        session = {
            "recipe_id": recipe["recipe_id"],
            "child_id": child_id,
            "hero": recipe.get("hero") or hero,
            "value": recipe.get("value"),
            "recipe": recipe,
            "events": [],
            "started_at": time.time(),
            "ended": False,
            "points": 0,
            "reflection_text": None,
            "live_inserts": [],
        }
        save_session(session)
        _write_latest(recipe)
        return recipe

    prepared = take_prepared(memory)
    if isinstance(prepared, dict) and prepared.get("recipe_id"):
        recipe = prepared
        recipe["from_prepare"] = True
    else:
        recipe = build_today_recipe(child_id, hero)

    session = {
        "recipe_id": recipe["recipe_id"],
        "child_id": child_id,
        "hero": recipe.get("hero") or hero,
        "value": recipe.get("value"),
        "recipe": recipe,
        "events": [],
        "started_at": time.time(),
        "ended": False,
        "points": 0,
        "reflection_text": None,
        "live_inserts": [],
    }
    save_session(session)
    _write_latest(recipe)
    return recipe


def prepare_session(child_id: str, hero: str) -> dict[str, Any]:
    """Build tomorrow/next game early and cache it on the child memory."""
    hero = _normalize_hero(hero)
    if review_mode_enabled():
        approved = pick_approved(hero=hero)
        return {
            "ok": True,
            "recipe_id": (approved or {}).get("recipe_id"),
            "title": (approved or {}).get("title"),
            "fallback_used": approved is None,
            "prepared": False,
            "review_mode": True,
        }
    recipe = build_today_recipe(child_id, hero)
    memory = load_memory(child_id, hero)
    set_prepared(memory, recipe)
    _write_latest(recipe)
    return {
        "ok": True,
        "recipe_id": recipe.get("recipe_id"),
        "title": recipe.get("title"),
        "fallback_used": bool(recipe.get("fallback_used")),
        "prepared": True,
    }


def generate_for_review(
    *,
    hero: str,
    value: str | None = None,
    child_id: str = "review",
    test_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run the pipeline and return the saved review record (with reasoning card)."""
    from shared.recipe_store import load_record

    hero = _normalize_hero(hero)
    if test_profile and test_profile.get("hero"):
        hero = _normalize_hero(str(test_profile.get("hero")))
    recipe = build_today_recipe(
        child_id,
        hero,
        value=value or (test_profile or {}).get("value"),
        persist=True,
        test_profile=test_profile,
    )
    record = load_record(str(recipe.get("recipe_id")))
    if record is None:
        # Extremely defensive — rebuild a record wrapper
        from shared.recipe_store import build_record, save_record

        record = save_record(
            build_record(
                recipe,
                child_id=child_id,
                hero=hero,
                reasoning=recipe.get("reasoning"),
            )
        )
    return record


def record_events(recipe_id: str, events: list[Any]) -> dict[str, Any]:
    session = load_session(recipe_id)
    if session is None:
        return {"ok": False, "error": f"unknown recipe_id: {recipe_id}"}
    if not isinstance(events, list):
        return {"ok": False, "error": "events must be a list"}
    session.setdefault("events", []).extend(events)

    # Live Director (heuristic first; no Groq unless event asks)
    use_llm = any(isinstance(e, dict) and e.get("ask_director") for e in events)
    director = live_direct(session.get("recipe") or {}, session["events"], use_llm=use_llm)
    insert = {
        "action": director.get("action"),
        "reason": director.get("reason"),
        "insert_steps": director.get("insert_steps") or [],
        "insert_scene": director.get("insert_scene"),
    }
    if insert["action"] and insert["action"] != "none":
        session.setdefault("live_inserts", []).append(insert)
    save_session(session)
    return {
        "ok": True,
        "event_count": len(session["events"]),
        "director": insert,
    }


def _points_from_events(recipe: dict[str, Any], events: list[Any]) -> int:
    total = 0
    option_points: dict[str, int] = {}
    for scene in recipe.get("scenes") or []:
        for step in scene.get("steps") or []:
            if step.get("type") != "choice":
                continue
            for opt in step.get("options") or []:
                pts = sum(int(v) for v in (opt.get("points") or {}).values())
                pts += sum(int(v) for v in (opt.get("set") or {}).values() if isinstance(v, (int, float)))
                key = (opt.get("text") or opt.get("next") or "").strip().lower()
                if key:
                    option_points[key] = pts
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
        ):
            if key in option_points:
                total += option_points[key]
                break
    return max(0, total)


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
    hero = session.get("hero") or "friend"
    value = session.get("value") or "kindness"
    reflection = (
        f"Well done, {hero}! You practised {str(value).replace('_', ' ')} today "
        f"and earned {points} point{'s' if points != 1 else ''}. {question}"
    )

    session["ended"] = True
    session["points"] = points
    session["reflection_text"] = reflection
    save_session(session)

    # Update game memory + parent-facing profile
    memory = load_memory(session["child_id"], hero)
    record_game(
        memory,
        recipe=recipe,
        critic_score=recipe.get("critic_score"),
        choices=[e for e in (session.get("events") or []) if isinstance(e, dict)],
        points=points,
    )

    profile = load_profile(session["child_id"], hero)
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
            "activity_type": recipe.get("main_mechanic") or recipe.get("activity_type") or "scene",
            "date": date.today().isoformat(),
        }
    )
    profile["sessions"] = sessions[-20:]
    profile["latest_parent_report"] = {
        "child_id": session["child_id"],
        "hero": hero,
        "value": value,
        "points": points,
        "summary": recipe.get("parent_note")
        or f"Today {hero} practised {str(value).replace('_', ' ')}.",
        "home_challenge": f"Ask {hero} to practise {str(value).replace('_', ' ')} once at home today.",
        "date": date.today().isoformat(),
    }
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
