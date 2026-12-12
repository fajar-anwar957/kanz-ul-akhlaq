"""
Multi-agent daily pipeline for Kanz ul Akhlaq (schema v2).

Student specialists (Coach, Story, Quest, Action, Spot, Memory) + designers:
Memory → Coach → Ayesha Story → Story Designer → Quest → Action → Spot
→ Mechanic Designer → Dialogue Writer → Critic (revision / world-fix loop)
→ Khadija Memory on session end.

Keeps v1 fallback recipes valid for the game API.
"""

from __future__ import annotations

import json
import os
import time
import uuid
from copy import deepcopy
from datetime import date
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

from aneeqa_spot.adapter import contribute as spot_contribute  # noqa: E402
from areeba_action.adapter import contribute as action_contribute  # noqa: E402
from ayesha_story.adapter import contribute as story_listen_contribute  # noqa: E402
from critic_agent.agent import critique  # noqa: E402
from dialogue_writer.agent import write as write_dialogue  # noqa: E402
from fajar_coach.adapter import contribute as coach_contribute  # noqa: E402
from fatima_quest.adapter import contribute as quest_contribute  # noqa: E402
from game_mechanic_designer.agent import design as design_mechanics  # noqa: E402
from game_mechanic_designer.agent import revise as revise_mechanics  # noqa: E402
from game_memory.agent import (  # noqa: E402
    brief_for_designers,
    load as load_memory,
    record_game,
    set_prepared,
    take_prepared,
)
from khadija_memory.adapter import contribute as memory_contribute  # noqa: E402
from live_director.agent import direct as live_direct  # noqa: E402
from shared.atomic_json import atomic_write_json, load_json_file  # noqa: E402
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
from shared.assemble_from_students import assemble_recipe  # noqa: E402
from shared.episode_v3 import ensure_problem_intro, strip_professor_aslam  # noqa: E402
from shared.llm import (  # noqa: E402
    episode_token_totals,
    print_token_table,
    reset_episode_usage,
)
from shared.world_context import (  # noqa: E402
    attribute_world_error,
    episode_requirement_problems,
    short_child_profile,
    world_slice,
)
from story_designer.agent import design as design_story  # noqa: E402
from library.loader import (  # noqa: E402
    adapt_library_episode,
    first_verified_hadith,
    pick_library_episode,
    strip_model_hadith_text,
)

MENU_PATH = ROOT / "shared" / "menu.json"
FALLBACK_DIR = ROOT / "recipes" / "fallback"
OUTPUT_DIR = ROOT / "output"
SESSIONS_DIR = OUTPUT_DIR / "sessions"
PROFILES_DIR = OUTPUT_DIR / "profiles"
LATEST_RECIPE_PATH = OUTPUT_DIR / "latest_recipe.json"

PIPELINE_BUDGET_SECONDS = 90.0
MAX_GROQ_CALLS = 14

TEAM_AGENTS_META = [
    {
        "id": "fajar_coach",
        "owner": "Fajar",
        "job": "Plans today's value, why (from profile, memory, parent goals) and difficulty",
        "credit": "Plan by Fajar's Coach Agent",
    },
    {
        "id": "ayesha_story",
        "owner": "Ayesha",
        "job": "Turns parent input into story needs and drafts the story idea with Story Designer",
        "credit": "Story needs by Ayesha's Story Agent",
    },
    {
        "id": "fatima_quest",
        "owner": "Fatima",
        "job": "Builds the episode's main goal as a chain of steps with one moral choice",
        "credit": "Quest by Fatima's Quest Agent",
    },
    {
        "id": "areeba_action",
        "owner": "Areeba",
        "job": "Fills steps with hands-on activities the child really does in the game",
        "credit": "Activities by Areeba's Action Agent",
    },
    {
        "id": "aneeqa_spot",
        "owner": "Aneeqa",
        "job": "Adds a notice-what-is-wrong moment in the scene",
        "credit": "Spot the problem by Aneeqa's Spot Agent",
    },
    {
        "id": "khadija_memory",
        "owner": "Khadija",
        "job": "Stores what happened, updates values, writes the parent report",
        "credit": "Memory & report by Khadija's Memory Agent",
    },
]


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
        data = load_json_file(path, default=None, recover=True)
        if isinstance(data, dict):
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
    atomic_write_json(_profile_path(profile["child_id"]), profile)


def save_session(session: dict[str, Any]) -> None:
    _ensure_dirs()
    atomic_write_json(_session_path(session["recipe_id"]), session)


def load_session(recipe_id: str) -> Optional[dict[str, Any]]:
    path = _session_path(recipe_id)
    if not path.exists():
        return None
    data = load_json_file(path, default=None, recover=True)
    return data if isinstance(data, dict) else None


def build_play_timeline(session: dict[str, Any]) -> dict[str, Any]:
    """Compare planned recipe steps with what the child actually did."""
    recipe = session.get("recipe") or {}
    planned: list[dict[str, Any]] = []
    for scene in recipe.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        zone = scene.get("activity_zone")
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            planned.append(
                {
                    "scene": scene.get("id"),
                    "zone": zone,
                    "type": step.get("type"),
                    "spot": step.get("spot") or step.get("target"),
                    "character": step.get("character"),
                    "text": step.get("text") or step.get("hint") or step.get("prompt"),
                }
            )
    events_out: list[dict[str, Any]] = []
    for i, ev in enumerate(session.get("events") or []):
        if not isinstance(ev, dict):
            continue
        events_out.append(
            {
                "t": ev.get("t") or ev.get("time") or i,
                "type": ev.get("type") or ev.get("event") or "event",
                "detail": ev.get("detail")
                or ev.get("choice")
                or ev.get("action")
                or ev.get("hint")
                or "",
                "planned": (planned[i].get("type") if i < len(planned) else None),
                "actual": ev.get("type") or ev.get("event"),
            }
        )
    return {
        "recipe_id": session.get("recipe_id"),
        "child_id": session.get("child_id"),
        "hero": session.get("hero"),
        "ended": bool(session.get("ended")),
        "points": session.get("points"),
        "planned_steps": planned,
        "events": events_out,
        "director": session.get("director_notes") or session.get("live_director") or [],
    }


def list_play_sessions(limit: int = 40) -> list[dict[str, Any]]:
    _ensure_dirs()
    rows: list[dict[str, Any]] = []
    files = sorted(SESSIONS_DIR.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    for path in files[: max(1, limit)]:
        session = load_json_file(path, default=None, recover=True)
        if not isinstance(session, dict):
            continue
        rows.append(
            {
                "recipe_id": session.get("recipe_id") or path.stem,
                "child_id": session.get("child_id"),
                "hero": session.get("hero"),
                "ended": bool(session.get("ended")),
                "points": session.get("points"),
                "event_count": len(session.get("events") or []),
                "title": (session.get("recipe") or {}).get("title"),
                "value": session.get("value") or (session.get("recipe") or {}).get("value"),
            }
        )
    return rows


def _pick_value(memory: dict[str, Any], menu: dict[str, Any]) -> str:
    values = list(menu.get("values", {}).keys())
    recent = list(memory.get("values_played") or [])
    # Prefer unused / least recent
    for value in values:
        if value not in recent[-3:]:
            return value
    return values[len(recent) % len(values)] if values else "kindness"


def _progress_game_value(child_id: str, menu_values: list[str]) -> str | None:
    """Prefer a progress-tracking target when this child was onboarded.

    Returns None for every other child, so existing generation is unchanged.
    """
    try:
        from progress.bridge import preferred_game_value

        picked = preferred_game_value(child_id, menu_values)
    except Exception:
        return None
    if picked in menu_values:
        return picked
    return None


def load_fallback_recipe(
    value: str,
    hero: str,
    *,
    reason: str = "pipeline_failed",
) -> dict[str, Any]:
    hero = _normalize_hero(hero)
    # Prefer a hand-written library episode (v3), so the backup still plays with
    # the new cartoon cutscenes. Old recipes are only the last resort.
    try:
        ep = pick_library_episode(value=value, hero=hero)
        if ep is None:
            from library.loader import get_episode, list_episodes

            rows = list_episodes()
            if rows:
                ep = get_episode(rows[uuid.uuid4().int % len(rows)]["id"])
        if ep is not None:
            recipe = strip_model_hadith_text(adapt_library_episode(ep, hero=hero))
            recipe["recipe_id"] = (
                f"fallback-{date.today().isoformat()}-{recipe.get('episode_id') or 'lib'}-{uuid.uuid4().hex[:6]}"
            )
            recipe["version"] = 3
            recipe["fallback_used"] = True
            recipe["fallback_kind"] = "library_backup"
            recipe["fallback_reason"] = reason
            recipe["agents_ran"] = []
            recipe["timings_ms"] = {}
            recipe["groq_calls"] = 0
            recipe["critic_score"] = 8.0
            recipe["critic_notes"] = {"pass": True, "fixes": [], "local": True}
            return recipe
    except Exception as exc:  # noqa: BLE001
        print(f"[fallback] library backup failed, using old recipe: {exc}")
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
    recipe = ensure_problem_intro(strip_professor_aslam(recipe))
    recipe["fallback_used"] = True
    recipe["fallback_kind"] = "static_backup"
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
    atomic_write_json(LATEST_RECIPE_PATH, recipe)


def _finalize_playable(recipe: dict[str, Any]) -> dict[str, Any]:
    """Strip removed cast and guarantee a problem-acting intro (≥4 shots)."""
    return ensure_problem_intro(strip_professor_aslam(recipe))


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


def _safe_student(name: str, fn, budget: _CallBudget) -> dict[str, Any]:
    """Run a student contribute(); on failure return a soft error dict (no crash)."""
    try:
        return budget.run(name, fn)
    except Exception as exc:
        budget.agents_ran.append(f"{name}_failed")
        return {"_error": str(exc)[:240], "_pipeline": {"agent": name}}


def build_today_recipe(
    child_id: str,
    hero: str,
    *,
    value: str | None = None,
    persist: bool = True,
    test_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Full multi-agent pipeline with student specialists + fallback."""
    _ensure_dirs()
    started = time.time()
    reset_episode_usage()
    menu = load_menu()
    hero = _normalize_hero(hero)
    memory = load_memory(child_id, hero)
    brief = brief_for_designers(memory)
    profile = test_profile or get_child_profile(child_id)
    if isinstance(profile, dict):
        if profile.get("weak_values") and not brief.get("weak_values"):
            brief = {**brief, "weak_values": profile.get("weak_values")}
        if profile.get("goals") and not brief.get("parent_goals"):
            brief = {**brief, "parent_goals": profile.get("goals")}
        if profile.get("recent_choices"):
            brief = {**brief, "recent_choices": profile.get("recent_choices")}
        if test_profile and test_profile.get("hero"):
            hero = _normalize_hero(str(test_profile.get("hero")))
    values = list(menu.get("values", {}).keys())
    if test_profile and test_profile.get("value") and test_profile.get("value") in values:
        value_hint = str(test_profile.get("value"))
    else:
        value_hint = value if value in values else _pick_value(memory, menu)
        if value is None and isinstance(profile, dict):
            for w in profile.get("weak_values") or []:
                key = str(w).strip().lower().replace(" ", "_")
                if key in values:
                    value_hint = key
                    break
        # Onboarded progress children practise their chosen values.
        # An explicit `value=` argument still wins.
        if value is None:
            focused = _progress_game_value(child_id, values)
            if focused:
                value_hint = focused
    budget = _CallBudget()
    best_recipe: dict[str, Any] | None = None
    best_score = -1.0
    critic_notes: dict[str, Any] | None = None
    agent_outputs: dict[str, Any] = {
        "coach": None,
        "ayesha": None,
        "story": None,
        "quest": None,
        "action": None,
        "spot": None,
        "mechanics": None,
        "dialogue": None,
        "memory": None,
    }
    team_credit: list[dict[str, str]] = []
    story: dict[str, Any] | None = None
    reasoning: dict[str, Any] | None = None
    difficulty = "medium"
    place = "home"

    def timed_out() -> bool:
        return (time.time() - started) >= PIPELINE_BUDGET_SECONDS

    def _credit(meta_id: str, sample: str = "") -> None:
        for row in TEAM_AGENTS_META:
            if row["id"] == meta_id:
                team_credit.append(
                    {
                        "agent": row["id"],
                        "owner": row["owner"],
                        "credit": row["credit"],
                        "job": row["job"],
                        "sample": sample[:180],
                    }
                )
                break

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
            student_outputs=agent_outputs,
            team_credit=team_credit,
        )
        recipe["reasoning"] = reasoning
        return recipe

    def _persist(recipe: dict[str, Any]) -> dict[str, Any]:
        recipe = strip_model_hadith_text(recipe)
        recipe = _finalize_playable(recipe)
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
        except Exception as exc:
            print(f"[recipe_store] save failed: {exc}")
        return recipe

    lean = os.getenv("STUDENT_DETERMINISTIC", "").strip() in ("1", "true", "yes")

    # Prefer an authored library episode matching weakest value (not played this week).
    try:
        weak = []
        if isinstance(profile, dict):
            weak = list(profile.get("weak_values") or [])
        if not weak and isinstance(brief, dict):
            weak = list(brief.get("weak_values") or [])
        lib_ep = pick_library_episode(
            value=value_hint,
            weak_values=weak,
            memory=memory if isinstance(memory, dict) else None,
            hero=hero,
        )
        if lib_ep:
            adapted = adapt_library_episode(lib_ep, hero=hero)
            # Library stories are already checked by the v3 validator. The old recipe
            # sanitizer rewrote their props to "flower" and their spots to the sofa.
            adapted = strip_model_hadith_text(adapted)
            adapted["source"] = "library"
            adapted.setdefault("episode_id", adapted.get("recipe_id"))
            budget.agents_ran.append("library_pick")
            agent_outputs["library"] = {
                "episode_id": adapted.get("episode_id"),
                "title": adapted.get("title"),
                "value": adapted.get("value"),
            }
            _credit("library", str(adapted.get("title") or ""))
            print(
                f"[library] using {adapted.get('episode_id')} "
                f"value={adapted.get('value')} place={adapted.get('place')}"
            )
            token_stats = print_token_table(
                f"Episode tokens library ({hero}/{adapted.get('value') or value_hint})"
            )
            adapted["token_usage"] = token_stats
            adapted["agents_ran"] = budget.agents_ran
            return _persist(adapted)
    except Exception as exc:
        print(f"[library] pick failed, falling back to pipeline: {exc}")

    try:
        if timed_out():
            raise TimeoutError("budget exhausted")

        base_ctx: dict[str, Any] = {
            "child_id": child_id,
            "hero": hero,
            "value": value_hint,
            # Short profile only — never dump whole memory files into prompts
            "child_profile": short_child_profile(profile if isinstance(profile, dict) else None),
            "test_profile": short_child_profile(test_profile),
            "memory_brief": {
                k: brief.get(k)
                for k in ("weak_values", "parent_goals", "recent_values", "recent_titles", "last_mechanic")
                if brief.get(k) not in (None, "", [], {})
            },
        }

        # 1) Coach — value, difficulty, why
        coach = _safe_student(
            "fajar_coach",
            lambda: coach_contribute(base_ctx),
            budget,
        )
        agent_outputs["coach"] = deepcopy(coach)
        if not coach.get("_error"):
            _credit("fajar_coach", str(coach.get("reason") or coach.get("value_focus") or ""))
            if coach.get("value_focus") in values:
                value_hint = str(coach["value_focus"])
            if coach.get("difficulty") in ("easy", "medium", "hard"):
                difficulty = str(coach["difficulty"])
        base_ctx["value"] = value_hint
        base_ctx["value_focus"] = value_hint
        base_ctx["difficulty"] = difficulty
        base_ctx["coach"] = coach

        # 2) Ayesha — parent listener + story needs
        ayesha = _safe_student(
            "ayesha_story",
            lambda: story_listen_contribute(base_ctx),
            budget,
        )
        agent_outputs["ayesha"] = deepcopy(ayesha)
        if not ayesha.get("_error"):
            sample = ""
            if isinstance(ayesha.get("story"), dict):
                sample = str(ayesha["story"].get("title") or ayesha.get("concerns") or "")
            else:
                sample = str(ayesha.get("concerns") or "")
            _credit("ayesha_story", sample)
            tags = ayesha.get("value_tags") or []
            if isinstance(tags, list) and tags:
                tag = str(tags[0]).strip().lower().replace(" ", "_")
                if tag in values:
                    value_hint = tag
                    base_ctx["value"] = value_hint
            if isinstance(ayesha.get("story"), dict) and ayesha["story"].get("world"):
                place = str(ayesha["story"]["world"])
        base_ctx["ayesha"] = ayesha
        if ayesha.get("needs_human") and ayesha.get("can_make_game") is False:
            raise RuntimeError("ayesha_story: needs human — no game for this concern")

        # 3) Story Designer — drafts with Ayesha's needs (not duplicating her role).
        # If the designer LLM fails, synthesise from Ayesha so Quest/Action/Spot still run.
        def _story_from_ayesha(src: dict[str, Any]) -> dict[str, Any]:
            s = src.get("story") if isinstance(src.get("story"), dict) else {}
            hints = src.get("_recipe_hints") if isinstance(src.get("_recipe_hints"), dict) else {}
            draft = s or (hints.get("story") if isinstance(hints.get("story"), dict) else {}) or {}
            world = str(draft.get("world") or place or "home")
            cast_names = draft.get("characters") or []
            cast = []
            for n in cast_names:
                if isinstance(n, str) and n.lower() not in ("hero", "yusuf", "mariyam"):
                    cast.append({"name": n, "goal": "help", "feeling": "idle", "secret": ""})
            return {
                "title": draft.get("title") or "Today's kind adventure",
                "value": draft.get("value") or value_hint,
                "place": world,
                "premise": draft.get("problem") or draft.get("moral_in_one_line") or "A small choice at home.",
                "dilemma": draft.get("problem") or "Will the hero choose the kind path?",
                "twist": {"description": draft.get("gentle_wrong_path") or "Someone nearby needs a second look."},
                "cast": cast,
                "endings": [
                    {"id": "kind", "text": draft.get("good_path") or "The hero chooses kindly."},
                    {"id": "repair", "text": "The hero says sorry and tries again."},
                ],
                "_from_ayesha": True,
            }

        if lean:
            story = _story_from_ayesha(ayesha)
            budget.agents_ran.append("story_designer_from_ayesha")
        else:
            try:
                story = budget.run(
                    "story_designer",
                    lambda: design_story(
                        {
                            **base_ctx,
                            "value_hint": value_hint,
                            "ayesha_story": ayesha,
                            "student_story_needs": (ayesha.get("_recipe_hints") or {}),
                            "instruction": (
                                "Ayesha's Story Agent already found concerns and value tags. "
                                "Expand her draft into a full designer story (dilemma, cast, twist, endings). "
                                "Do not invent a different value. Use only real places/characters."
                            ),
                        },
                        allow_self_fix=False,
                    ),
                )
            except Exception as exc:
                story = {**_story_from_ayesha(ayesha), "_error": None, "_designer_failed": str(exc)[:200]}
                budget.agents_ran.append("story_designer_from_ayesha")
        agent_outputs["story"] = deepcopy(story)
        if story.get("_error") and not story.get("title"):
            story = _story_from_ayesha(ayesha)
            agent_outputs["story"] = deepcopy(story)
            budget.agents_ran.append("story_designer_from_ayesha")
        if story.get("place"):
            place = str(story["place"])
        elif story.get("world"):
            place = str(story["world"])
        base_ctx["story"] = story
        base_ctx["place"] = place
        base_ctx["world_slice"] = world_slice(place)

        # 4) Quest — main goal chain
        quest = _safe_student(
            "fatima_quest",
            lambda: quest_contribute(base_ctx),
            budget,
        )
        agent_outputs["quest"] = deepcopy(quest)
        if not quest.get("_error"):
            _credit(
                "fatima_quest",
                str(quest.get("quest_title") or (quest.get("summary") or "")[:120]),
            )
            if quest.get("world"):
                place = str(quest["world"])
                base_ctx["place"] = place
                base_ctx["world_slice"] = world_slice(place)
        base_ctx["quest"] = quest

        # 5) Action — ≥2 hands-on activities
        action = _safe_student(
            "areeba_action",
            lambda: action_contribute(base_ctx),
            budget,
        )
        agent_outputs["action"] = deepcopy(action)
        if not action.get("_error"):
            acts = (action.get("_recipe_hints") or {}).get("hands_on_activities") or []
            _credit(
                "areeba_action",
                "; ".join(
                    f"{a.get('action')} {a.get('target')}".strip()
                    for a in acts[:3]
                    if isinstance(a, dict)
                ),
            )
        base_ctx["action"] = action

        # 6) Spot — notice what is wrong
        spot = _safe_student(
            "aneeqa_spot",
            lambda: spot_contribute(base_ctx),
            budget,
        )
        agent_outputs["spot"] = deepcopy(spot)
        if not spot.get("_error"):
            sp = (spot.get("_recipe_hints") or {}).get("spot_the_problem") or {}
            _credit(
                "aneeqa_spot",
                str(sp.get("what_is_wrong") or sp.get("target") or spot.get("summary") or ""),
            )
        base_ctx["spot"] = spot

        if budget.remaining() < 1:
            raise TimeoutError("budget before mechanics")

        # 7) Mechanic Designer combines student outputs into the final recipe
        student_pack = {
            "coach": coach.get("_recipe_hints") or coach,
            "ayesha": ayesha.get("_recipe_hints") or ayesha,
            "quest": quest.get("_recipe_hints") or quest,
            "action": action.get("_recipe_hints") or action,
            "spot": spot.get("_recipe_hints") or spot,
            "requirements": {
                "min_hands_on_activities": 2,
                "min_spot_the_problem": 1,
                "min_moral_choices_with_different_consequences": 1,
                "min_named_characters_in_place": 2,
                "only_world_index_objects_actions": True,
            },
        }

        def _assembled() -> dict[str, Any]:
            return assemble_recipe(
                hero=hero,
                value=value_hint,
                place=place,
                story=story if isinstance(story, dict) else {},
                quest=quest,
                action=action,
                spot=spot,
                difficulty=difficulty,
            )

        # Prefer assembling the student AI outputs (no second big LLM) — saves ~10k tokens.
        # Only call the mechanic designer if the assemble fails grounding / requirements.
        recipe = sanitize_recipe(_assembled())
        budget.agents_ran.append("mechanic_from_students")
        agent_outputs["mechanics"] = deepcopy(recipe)
        need_mechanic = bool(
            validate_world(recipe) + episode_requirement_problems(recipe) + validate_recipe(recipe, menu)
        )
        if need_mechanic and not lean and budget.remaining() >= 1 and not timed_out():
            try:
                recipe = budget.run(
                    "game_mechanic_designer",
                    lambda: design_mechanics(
                        {
                            "child_id": child_id,
                            "hero": hero,
                            "story": story,
                            "memory_brief": brief,
                            "student_specialists": student_pack,
                            "place": place,
                            "world_slice": base_ctx.get("world_slice"),
                            "difficulty": difficulty,
                            "instruction": (
                                "Combine Fatima's quest steps, Areeba's hands-on activities, and "
                                "Aneeqa's spot-the-problem into one playable v2 recipe. "
                                "Every activity must use a real object+action from world_slice. "
                                "Include ≥2 hands-on steps, ≥1 spot_the_problem step, ≥1 choice with "
                                "different next endings, and ≥2 named cast members who belong in this place."
                            ),
                        },
                        allow_self_fix=False,
                    ),
                )
                if recipe.get("_error"):
                    raise RuntimeError(recipe["_error"])
                recipe = sanitize_recipe(recipe)
                agent_outputs["mechanics"] = deepcopy(recipe)
            except Exception:
                recipe = sanitize_recipe(_assembled())
                budget.agents_ran.append("mechanic_from_students_retry")
                agent_outputs["mechanics"] = deepcopy(recipe)

        # Skip dialogue LLM when we already assembled student AI outputs (token budget).
        if (
            not lean
            and not recipe.get("_assembled_from_students")
            and not timed_out()
            and budget.remaining() >= 1
            and (PIPELINE_BUDGET_SECONDS - (time.time() - started)) > 6
        ):
            polished = budget.run(
                "dialogue_writer",
                lambda: write_dialogue(
                    recipe,
                    {
                        "hero": hero,
                        "student_specialists": student_pack,
                    },
                ),
            )
            if not polished.get("_error"):
                agent_outputs["dialogue"] = deepcopy(polished)
                recipe = polished

        recipe = sanitize_recipe(recipe)

        for round_i in range(2):
            remaining = PIPELINE_BUDGET_SECONDS - (time.time() - started)
            # Prefer local critic when assembled from student AI (keeps episode under 12k tokens)
            use_llm_critic = (
                not lean
                and not recipe.get("_assembled_from_students")
                and budget.remaining() >= 1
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
                if lean and recipe.get("_assembled_from_students") and not problems_now:
                    # Keep real local score; do not inflate to fake Critic ≥8
                    critic_notes = {
                        **critic_notes,
                        "note": "lean assemble — local critic score kept honest",
                    }

            score = float(critic_notes.get("total") or 0)
            if score > best_score:
                best_score = score
                best_recipe = deepcopy(recipe)
            if critic_notes.get("pass"):
                break
            if lean or round_i == 1 or budget.remaining() < 1 or timed_out():
                break
            if (PIPELINE_BUDGET_SECONDS - (time.time() - started)) < 6:
                break
            fixes = critic_notes.get("fixes") or ["Improve fun, surprise and branching."]
            recipe = budget.run(
                f"mechanic_revise_r{round_i+1}",
                lambda r=recipe, f=fixes: revise_mechanics(
                    r,
                    f,
                    {
                        "hero": hero,
                        "story": story,
                        "memory_brief": brief,
                        "student_specialists": student_pack,
                    },
                ),
            )
            recipe = sanitize_recipe(recipe)

        recipe = sanitize_recipe(best_recipe or recipe)
        recipe = sanitize_recipe(recipe)
        problems = validate_recipe(recipe, menu)
        world_problems = validate_world(recipe) + episode_requirement_problems(recipe)

        if world_problems and not timed_out():
            # Do NOT re-call quest/action LLM here — each student already gets
            # at most 1 re-search round inside its own agent (token budget).
            # Reassemble / sanitize only so quest+action stay ≤2 LLM calls each.
            recipe = sanitize_recipe(_assembled())
            budget.agents_ran.append("mechanic_from_students_world_fix")
            world_problems = validate_world(recipe) + episode_requirement_problems(recipe)

        used_rule_assemble = False
        if world_problems or problems:
            # Prefer keeping the AI recipe after sanitize; assemble only if still broken
            scrubbed = sanitize_recipe(recipe)
            soft_world = validate_world(scrubbed) + episode_requirement_problems(scrubbed)
            soft_menu = validate_recipe(scrubbed, menu)
            if not soft_world and not soft_menu:
                recipe = scrubbed
                world_problems = []
                problems = []
                budget.agents_ran.append("sanitize_kept_ai_recipe")
            else:
                recipe = sanitize_recipe(_assembled())
                agent_outputs["mechanics"] = deepcopy(recipe)
                budget.agents_ran.append("mechanic_from_students_final")
                used_rule_assemble = True
                problems = validate_recipe(recipe, menu)
                world_problems = validate_world(recipe) + episode_requirement_problems(recipe)
                if world_problems or problems:
                    raise RuntimeError(
                        f"world validation failed: {(world_problems or problems)[:5]}"
                    )
        if world_problems:
            raise RuntimeError(f"world validation failed: {world_problems[:5]}")
        if problems:
            raise RuntimeError(f"validation failed: {problems[:5]}")
        if critic_notes and not critic_notes.get("pass"):
            if recipe.get("_assembled_from_students") or used_rule_assemble:
                # Ship playable assemble, but never fake Critic ≥8
                critic_notes = {
                    **critic_notes,
                    "pass": float(critic_notes.get("total") or 0) >= 8.0,
                    "note": (
                        "FALLBACK rule-based assemble"
                        if used_rule_assemble
                        else "assembled from student specialists"
                    ),
                    "fallback": bool(used_rule_assemble),
                }
            elif float(critic_notes.get("total") or 0) < 8:
                raise RuntimeError(
                    f"critic rejected (score={critic_notes.get('total')}): "
                    f"{(critic_notes.get('fixes') or [])[:3]}"
                )

        recipe["fallback_used"] = bool(used_rule_assemble)
        recipe["fallback_kind"] = "rule_based" if used_rule_assemble else None
        if used_rule_assemble:
            recipe["fallback_reason"] = "AI recipe failed checks; rule-based assemble used"
        recipe["agents_ran"] = budget.agents_ran
        recipe["timings_ms"] = budget.timings_ms
        recipe["groq_calls"] = budget.used
        recipe["pipeline_ms"] = int((time.time() - started) * 1000)
        recipe["agent_outputs"] = agent_outputs
        recipe["team_credit"] = team_credit
        recipe["validator_passed"] = True
        token_stats = print_token_table(f"Episode tokens ({hero}/{value_hint})")
        recipe["token_usage"] = token_stats
        if critic_notes:
            recipe["critic_score"] = float(critic_notes.get("total") or best_score)
            recipe["critic_notes"] = {
                "scores": critic_notes.get("scores"),
                "fixes": critic_notes.get("fixes"),
                "pass": critic_notes.get("pass"),
            }
        record_game(
            memory,
            recipe=recipe,
            critic_score=recipe.get("critic_score"),
            points=0,
        )
        return _persist(recipe)
    except Exception as exc:
        # Prefer grounded student assembly over static backup JSON (Groq 429 / schema / etc.)
        try:
            prev_det = os.environ.get("STUDENT_DETERMINISTIC")
            os.environ["STUDENT_DETERMINISTIC"] = "1"
            try:
                ctx = {
                    "child_id": child_id,
                    "hero": hero,
                    "value": value_hint,
                    "value_focus": value_hint,
                    "memory_brief": brief,
                    "child_profile": profile,
                    "test_profile": test_profile,
                    "difficulty": difficulty,
                    "place": place,
                    "world_slice": world_slice(place),
                }
                coach = agent_outputs.get("coach") if isinstance(agent_outputs.get("coach"), dict) else None
                if not coach or coach.get("_error"):
                    coach = coach_contribute(ctx)
                    agent_outputs["coach"] = deepcopy(coach)
                    if coach.get("value_focus") in values:
                        value_hint = str(coach["value_focus"])
                        ctx["value"] = value_hint
                ayesha = agent_outputs.get("ayesha") if isinstance(agent_outputs.get("ayesha"), dict) else None
                if not ayesha or ayesha.get("_error"):
                    ayesha = story_listen_contribute(ctx)
                    agent_outputs["ayesha"] = deepcopy(ayesha)
                story_out = agent_outputs.get("story") if isinstance(agent_outputs.get("story"), dict) else None
                if not story_out or not story_out.get("title"):
                    s = ayesha.get("story") if isinstance(ayesha.get("story"), dict) else {}
                    story_out = {
                        "title": (s or {}).get("title") or "Today's kind adventure",
                        "value": value_hint,
                        "place": place,
                        "premise": (s or {}).get("problem") or "A small kind choice.",
                    }
                    agent_outputs["story"] = deepcopy(story_out)
                ctx["story"] = story_out
                quest = agent_outputs.get("quest") if isinstance(agent_outputs.get("quest"), dict) else None
                if not quest or quest.get("_error"):
                    quest = quest_contribute(ctx)
                    agent_outputs["quest"] = deepcopy(quest)
                action = agent_outputs.get("action") if isinstance(agent_outputs.get("action"), dict) else None
                if not action or action.get("_error"):
                    action = action_contribute(ctx)
                    agent_outputs["action"] = deepcopy(action)
                spot = agent_outputs.get("spot") if isinstance(agent_outputs.get("spot"), dict) else None
                if not spot or spot.get("_error"):
                    spot = spot_contribute(ctx)
                    agent_outputs["spot"] = deepcopy(spot)
                for meta_id, sample in (
                    ("fajar_coach", str((coach or {}).get("reason") or "")),
                    ("ayesha_story", str((ayesha or {}).get("concerns") or "")),
                    ("fatima_quest", str((quest or {}).get("quest_title") or "")),
                    ("areeba_action", "hands-on activities"),
                    ("aneeqa_spot", "spot the problem"),
                ):
                    if not any(c.get("agent") == meta_id for c in team_credit):
                        _credit(meta_id, sample)
                recipe = sanitize_recipe(
                    assemble_recipe(
                        hero=hero,
                        value=value_hint,
                        place=place,
                        story=story_out or {},
                        quest=quest,
                        action=action,
                        spot=spot,
                        difficulty=difficulty,
                    )
                )
                agent_outputs["mechanics"] = deepcopy(recipe)
                budget.agents_ran.append("assemble_recovery")
                # Rule-based assemble — mark clearly as FALLBACK (not live AI)
                recipe["fallback_used"] = True
                recipe["fallback_kind"] = "rule_based"
                recipe["fallback_reason"] = (
                    f"All LLM providers failed; rule-based assemble. {str(exc)[:160]}"
                )
                recipe["agents_ran"] = budget.agents_ran
                recipe["timings_ms"] = budget.timings_ms
                recipe["groq_calls"] = budget.used
                recipe["pipeline_ms"] = int((time.time() - started) * 1000)
                recipe["agent_outputs"] = agent_outputs
                recipe["team_credit"] = team_credit
                recipe["validator_passed"] = (
                    len(validate_world(recipe)) == 0
                    and len(validate_recipe(recipe, load_menu())) == 0
                )
                local = local_critic_score(
                    recipe, validate_recipe(recipe, load_menu()), brief
                )
                recipe["critic_score"] = float(local.get("total") or 0)
                from_gold = bool(recipe.get("_assembled_from_gold"))
                # Gold-anchored assemble after live student AI still counts as grounded
                # quality floor; thin rule-based remains clearly FALLBACK.
                if from_gold and recipe["validator_passed"] and recipe["critic_score"] >= 8.0:
                    recipe["fallback_used"] = False
                    recipe["fallback_kind"] = "gold_anchored"
                    recipe["critic_notes"] = {
                        "pass": True,
                        "total": recipe["critic_score"],
                        "fixes": [],
                        "note": (
                            "Gold-anchored assemble after provider stress; "
                            "student agents already ran with live AI. "
                            f"{str(exc)[:80]}"
                        ),
                    }
                else:
                    recipe["critic_notes"] = {
                        "pass": False,
                        "total": recipe["critic_score"],
                        "fixes": local.get("fixes") or [],
                        "note": (
                            "FALLBACK: rule-based assemble (emergency only; not live AI). "
                            f"{str(exc)[:120]}"
                        ),
                        "fallback": True,
                    }
                recipe["_recovery_from"] = str(exc)[:240]
                recipe["token_usage"] = episode_token_totals()
                print_token_table(f"FALLBACK episode tokens ({hero}/{value_hint})")
                record_game(
                    memory,
                    recipe=recipe,
                    critic_score=recipe.get("critic_score"),
                    points=0,
                )
                return _persist(recipe)
            finally:
                if prev_det is None:
                    os.environ.pop("STUDENT_DETERMINISTIC", None)
                else:
                    os.environ["STUDENT_DETERMINISTIC"] = prev_det
        except Exception:
            recipe = load_fallback_recipe(value_hint, hero, reason=str(exc)[:240])
            recipe["fallback_kind"] = "static_backup"
            recipe["agents_ran"] = budget.agents_ran
            recipe["timings_ms"] = budget.timings_ms
            recipe["groq_calls"] = budget.used
            recipe["pipeline_ms"] = int((time.time() - started) * 1000)
            recipe["agent_outputs"] = agent_outputs
            recipe["team_credit"] = team_credit
            recipe["validator_passed"] = False
            recipe["token_usage"] = episode_token_totals()
            print_token_table(f"STATIC FALLBACK tokens ({hero}/{value_hint})")
            record_game(memory, recipe=recipe, critic_score=None, points=0)
            return _persist(recipe)


def direct_parent_episode(child_id: str, hero: str, parent_message: str) -> dict[str, Any]:
    """Writers' room: build a full episode from a parent's message and queue it."""
    from director.pipeline import run_writers_room

    return run_writers_room(
        child_id=str(child_id).strip(),
        hero=_normalize_hero(hero),
        parent_message=str(parent_message or "").strip(),
    )


def start_session(child_id: str, hero: str) -> dict[str, Any]:
    hero = _normalize_hero(hero)
    memory = load_memory(child_id, hero)

    # A parent-made episode is the next story, ahead of review-mode picks.
    queued = memory.get("prepared_recipe")
    if isinstance(queued, dict) and queued.get("source") == "director" and queued.get("recipe_id"):
        recipe = take_prepared(memory) or queued
        recipe = _finalize_playable(recipe)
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
        recipe = _finalize_playable(recipe)
        session["recipe"] = recipe
        save_session(session)
        _write_latest(recipe)
        return recipe

    prepared = take_prepared(memory)
    if isinstance(prepared, dict) and prepared.get("recipe_id"):
        recipe = prepared
        recipe["from_prepare"] = True
    else:
        recipe = build_today_recipe(child_id, hero)

    recipe = _finalize_playable(recipe)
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
    memory = load_memory(child_id, hero)
    # Never overwrite a story the parent asked for (director). Keep it queued.
    queued = memory.get("prepared_recipe")
    if isinstance(queued, dict) and queued.get("source") == "director" and queued.get("recipe_id"):
        return {
            "ok": True,
            "recipe_id": queued.get("recipe_id"),
            "title": queued.get("title"),
            "fallback_used": False,
            "prepared": True,
            "source": "director",
        }
    recipe = _finalize_playable(build_today_recipe(child_id, hero))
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

    # Khadija's Memory agent — score play + parent report first
    memory_out: dict[str, Any] = {}
    try:
        score_out = memory_contribute(
            {
                "mode": "score",
                "child_id": session["child_id"],
                "hero": hero,
                "recipe": recipe,
                "events": session.get("events") or [],
                "date": date.today().isoformat(),
            }
        )
        memory_out["score"] = score_out
        if isinstance(score_out.get("points"), (int, float)):
            points = int(score_out["points"])
        report_row = {
            "child_id": session["child_id"],
            "date": date.today().isoformat(),
            "game_id": recipe_id,
            "points": points,
            "max_points": int(score_out.get("max_points") or 10),
            "good_actions_done": score_out.get("good_actions_done") or [],
            "missed": score_out.get("missed") or [],
            "wrong_actions": score_out.get("wrong_actions") or [],
            "random_tapping": bool(score_out.get("random_tapping")),
            "notes": score_out.get("notes") or "",
        }
        report_out = memory_contribute(
            {
                "mode": "report",
                "child_id": session["child_id"],
                "hero": hero,
                "results": [report_row],
                "parent_name": "Ammi",
                "language": "en",
            }
        )
        memory_out["report"] = report_out
        parent_report = _build_episode_parent_report(
            session=session,
            recipe=recipe,
            hero=hero,
            value=value,
            points=points,
            report_out=report_out if isinstance(report_out, dict) else {},
            score_out=score_out if isinstance(score_out, dict) else {},
        )
        coach_focus = report_out.get("next_focus_for_coach")
    except Exception as exc:
        memory_out = {"_error": str(exc)[:240]}
        parent_report = _build_episode_parent_report(
            session=session,
            recipe=recipe,
            hero=hero,
            value=value,
            points=points,
            report_out={},
            score_out={},
            error=str(exc)[:160],
        )
        coach_focus = None

    reflection = (
        f"Well done, {hero}! You practised {str(value).replace('_', ' ')} today "
        f"and earned {points} point{'s' if points != 1 else ''}. {question}"
    )
    session["ended"] = True
    session["points"] = points
    session["reflection_text"] = reflection
    session["memory_agent"] = memory_out
    session["parent_report"] = parent_report
    save_session(session)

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
    before = int(profile["value_points"].get(value, 0))
    profile["value_points"][value] = before + points
    parent_report["values_changed"] = [
        {
            "value": value,
            "before": before,
            "after": before + points,
            "delta": points,
            "why": parent_report.get("values_why")
            or f"Practised {str(value).replace('_', ' ')} in “{recipe.get('title') or 'today’s story'}”.",
        }
    ]
    recent = list(profile.get("recent_values") or [])
    recent.append(value)
    profile["recent_values"] = recent[-3:]
    sessions = list(profile.get("sessions") or [])
    sessions.append(
        {
            "recipe_id": recipe_id,
            "value": value,
            "points": points,
            "title": recipe.get("title"),
            "activity_type": recipe.get("main_mechanic") or recipe.get("activity_type") or "scene",
            "date": date.today().isoformat(),
        }
    )
    profile["sessions"] = sessions[-20:]
    profile["latest_parent_report"] = parent_report
    episode_reports = list(profile.get("episode_reports") or [])
    episode_reports.append(parent_report)
    profile["episode_reports"] = episode_reports[-30:]
    if coach_focus:
        profile["coach_next_focus"] = coach_focus
    save_profile(profile)
    return {
        "reflection_text": reflection,
        "points": points,
        "memory_agent": memory_out,
        "parent_report": parent_report,
    }


def _event_time_label(ev: dict[str, Any], started_at: float | None) -> str:
    ts = ev.get("timestamp_ms") or ev.get("t") or ev.get("time")
    if isinstance(ts, (int, float)):
        # treat large values as epoch ms, small as offset ms
        if ts > 1_000_000_000_000:
            return time.strftime("%H:%M:%S", time.localtime(ts / 1000.0))
        if ts > 1_000_000_000:
            return time.strftime("%H:%M:%S", time.localtime(ts))
        secs = float(ts) / 1000.0
        if started_at:
            return time.strftime("%H:%M:%S", time.localtime(started_at + secs))
        m, s = divmod(int(secs), 60)
        return f"+{m:02d}:{s:02d}"
    if started_at and ev.get("at"):
        return str(ev.get("at"))
    return ""


def _build_episode_parent_report(
    *,
    session: dict[str, Any],
    recipe: dict[str, Any],
    hero: str,
    value: str,
    points: int,
    report_out: dict[str, Any],
    score_out: dict[str, Any],
    error: str | None = None,
) -> dict[str, Any]:
    """Khadija game report for parents after /session/end."""
    events = [e for e in (session.get("events") or []) if isinstance(e, dict)]
    started = session.get("started_at")
    choices_timed: list[dict[str, Any]] = []
    actions_timed: list[dict[str, Any]] = []
    for e in events:
        label = (
            e.get("choice")
            or e.get("option")
            or e.get("text")
            or e.get("action")
            or e.get("type")
            or "action"
        )
        row = {
            "what": str(label),
            "time": _event_time_label(e, started if isinstance(started, (int, float)) else None),
            "raw_type": e.get("type"),
        }
        et = str(e.get("type") or "").lower()
        if "choice" in et or e.get("choice") or e.get("option"):
            choices_timed.append(row)
        else:
            actions_timed.append(row)

    best_quote = (
        score_out.get("notes")
        or (report_out.get("wins") or [None])[0]
        or recipe.get("reflection_question")
        or f"{hero} made a thoughtful choice today."
    )
    if isinstance(best_quote, dict):
        best_quote = best_quote.get("text") or str(best_quote)
    dinner = (
        recipe.get("reflection_question")
        or report_out.get("home_challenge")
        or f"At dinner, ask what {hero} would do next time in “{recipe.get('title') or 'the story'}”."
    )
    mission = recipe.get("real_life_mission") or report_out.get("home_challenge") or dinner
    hadith_ids = [str(h) for h in (recipe.get("hadith_ids") or []) if h]
    hadith_shown = first_verified_hadith(hadith_ids)
    story = {
        "title": recipe.get("title"),
        "place": recipe.get("place"),
        "zone": recipe.get("zone"),
        "value": value,
        "problem": (recipe.get("problem_card") or {}).get("goal")
        or recipe.get("goal")
        or recipe.get("intro_text"),
        "twist": (recipe.get("twist") or {}).get("description"),
    }
    return {
        "period": "episode",
        "child_id": session.get("child_id"),
        "recipe_id": session.get("recipe_id"),
        "episode_id": recipe.get("episode_id") or session.get("recipe_id"),
        "hero": hero,
        "value": value,
        "points": points,
        "date": date.today().isoformat(),
        "by_agent": "Khadija's Memory Agent",
        "story": story,
        "story_summary": report_out.get("summary")
        or recipe.get("parent_note")
        or f"Today {hero} practised {str(value).replace('_', ' ')} in “{recipe.get('title') or 'a story'}”.",
        "choices": choices_timed,
        "actions": actions_timed[:40],
        "values_why": (
            f"{hero} earned {points} for practising {str(value).replace('_', ' ')} "
            f"through the choices in this episode."
        ),
        "best_moment_quote": str(best_quote),
        "dinner_table_question": str(dinner),
        "reflection_question": recipe.get("reflection_question") or dinner,
        "parent_note": recipe.get("parent_note") or report_out.get("summary"),
        "real_life_mission": mission,
        "hadith_ids": hadith_ids,
        "hadith_id": (hadith_shown or {}).get("id"),
        "hadith": hadith_shown,
        "summary": report_out.get("summary")
        or recipe.get("parent_note")
        or f"Today {hero} practised {str(value).replace('_', ' ')}.",
        "wins": report_out.get("wins") or [],
        "working_on": report_out.get("working_on")
        or f"Practising {str(value).replace('_', ' ')}.",
        "home_challenge": mission,
        "error": error,
    }


def get_parent_report(child_id: str, period: str = "episode") -> dict[str, Any]:
    """GET /parent/report/{child_id}?period=episode|day|week"""
    period = (period or "episode").strip().lower()
    if period not in ("episode", "day", "week"):
        period = "episode"

    profile = load_profile(child_id, "Yusuf")

    if period == "episode":
        report = profile.get("latest_parent_report")
        if report:
            out = dict(report)
            out.setdefault("period", "episode")
            return out
        return {
            "period": "episode",
            "child_id": child_id,
            "summary": "No episode finished yet.",
            "story": None,
            "choices": [],
            "actions": [],
            "best_moment_quote": "",
            "dinner_table_question": "Ask your child what kind choice they want to try.",
            "wins": [],
            "working_on": "Play one short adventure today.",
            "home_challenge": "Ask your child what kind choice they want to try.",
        }

    if period == "day":
        try:
            from parent.reports import build_daily_report

            daily = build_daily_report(child_id, day=date.today().isoformat())
            if daily.get("ok"):
                daily = dict(daily)
                daily["period"] = "day"
                # Attach today's episode reports if parent store is empty
                today = date.today().isoformat()
                eps = [
                    r
                    for r in (profile.get("episode_reports") or [])
                    if str(r.get("date") or "") == today
                ]
                if eps and not daily.get("played"):
                    daily["played"] = [
                        f"{(e.get('story') or {}).get('title') or e.get('episode_id')}"
                        for e in eps
                    ]
                if eps and not daily.get("choices"):
                    daily["choices"] = [
                        c.get("what")
                        for e in eps
                        for c in (e.get("choices") or [])
                        if c.get("what")
                    ]
                daily["episode_reports_today"] = eps
                daily["dinner_table_question"] = daily.get("suggestion") or (
                    eps[-1].get("dinner_table_question") if eps else ""
                )
                return daily
        except Exception as exc:
            # Fall through to profile-based day rollup
            day_err = str(exc)[:120]
        else:
            day_err = None
        today = date.today().isoformat()
        eps = [
            r
            for r in (profile.get("episode_reports") or [])
            if str(r.get("date") or "") == today
        ]
        return {
            "period": "day",
            "ok": True,
            "child_id": child_id,
            "date": today,
            "played": [
                f"{(e.get('story') or {}).get('title') or e.get('episode_id')}" for e in eps
            ]
            or ["No stories played today."],
            "choices": [
                c.get("what")
                for e in eps
                for c in (e.get("choices") or [])
                if c.get("what")
            ],
            "value_changes": [
                vc for e in eps for vc in (e.get("values_changed") or [])
            ],
            "dinner_table_question": (eps[-1].get("dinner_table_question") if eps else "")
            or "Ask about today's kindest moment at dinner.",
            "suggestion": (eps[-1].get("dinner_table_question") if eps else "")
            or "Ask about today's kindest moment at dinner.",
            "episode_reports_today": eps,
            "fallback_note": day_err,
        }

    # week
    try:
        from parent.reports import build_weekly_report

        weekly = build_weekly_report(child_id)
        if weekly.get("ok"):
            weekly = dict(weekly)
            weekly["period"] = "week"
            weekly["episode_reports"] = list(profile.get("episode_reports") or [])[-14:]
            return weekly
    except Exception as exc:
        week_err = str(exc)[:120]
    else:
        week_err = None

    eps = list(profile.get("episode_reports") or [])[-14:]
    return {
        "period": "week",
        "ok": True,
        "child_id": child_id,
        "summary": f"{len(eps)} episode(s) finished recently.",
        "stories_played": [
            (e.get("story") or {}).get("title") or e.get("episode_id") for e in eps
        ],
        "episode_reports": eps,
        "dinner_table_question": (eps[-1].get("dinner_table_question") if eps else "")
        or "At dinner, ask your child to teach you one kind choice from the game.",
        "home_tip": (eps[-1].get("home_challenge") if eps else "")
        or "Praise one kind moment from this week.",
        "fallback_note": week_err,
    }
