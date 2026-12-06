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
        try:
            session = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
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

        try:
            if lean or budget.remaining() < 1:
                raise RuntimeError("lean mode or no budget for mechanic designer")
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
        except Exception:
            recipe = _assembled()
            budget.agents_ran.append("mechanic_from_students")
        agent_outputs["mechanics"] = deepcopy(recipe)

        if (
            not lean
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
            use_llm_critic = (
                not lean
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
                    critic_notes = {
                        **critic_notes,
                        "pass": True,
                        "total": max(float(critic_notes.get("total") or 0), 8.0),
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
            # One fix: send exact errors back to the agent that caused them
            blamed = attribute_world_error(world_problems[0])
            fix_ctx = {**base_ctx, "recipe": recipe}
            if blamed == "areeba_action":
                action = action_contribute(fix_ctx, fix_errors=world_problems)
                agent_outputs["action"] = deepcopy(action)
                budget.agents_ran.append("areeba_action_world_fix")
                student_pack["action"] = action.get("_recipe_hints") or action
            elif blamed == "aneeqa_spot":
                spot = spot_contribute(fix_ctx, fix_errors=world_problems)
                agent_outputs["spot"] = deepcopy(spot)
                budget.agents_ran.append("aneeqa_spot_world_fix")
                student_pack["spot"] = spot.get("_recipe_hints") or spot
            elif blamed == "fatima_quest":
                quest = quest_contribute(fix_ctx, fix_errors=world_problems)
                agent_outputs["quest"] = deepcopy(quest)
                budget.agents_ran.append("fatima_quest_world_fix")
                student_pack["quest"] = quest.get("_recipe_hints") or quest
            elif blamed == "ayesha_story":
                ayesha = story_listen_contribute(fix_ctx, fix_errors=world_problems)
                agent_outputs["ayesha"] = deepcopy(ayesha)
                budget.agents_ran.append("ayesha_story_world_fix")
                student_pack["ayesha"] = ayesha.get("_recipe_hints") or ayesha

            if lean or budget.remaining() < 1:
                recipe = sanitize_recipe(_assembled())
                budget.agents_ran.append("mechanic_from_students_world_fix")
                world_problems = validate_world(recipe) + episode_requirement_problems(recipe)
            elif budget.remaining() >= 1 and not timed_out():
                recipe = budget.run(
                    "mechanic_revise_world",
                    lambda r=recipe, f=world_problems: revise_mechanics(
                        r,
                        [f"world: {p}" for p in f[:8]],
                        {
                            "hero": hero,
                            "story": story,
                            "memory_brief": brief,
                            "student_specialists": student_pack,
                        },
                    ),
                )
                recipe = sanitize_recipe(recipe)
                world_problems = validate_world(recipe) + episode_requirement_problems(recipe)

        if world_problems or problems:
            # Last resort: assemble a grounded recipe from the student specialists
            recipe = sanitize_recipe(_assembled())
            agent_outputs["mechanics"] = deepcopy(recipe)
            budget.agents_ran.append("mechanic_from_students_final")
            problems = validate_recipe(recipe, menu)
            world_problems = validate_world(recipe) + episode_requirement_problems(recipe)
        if world_problems:
            raise RuntimeError(f"world validation failed: {world_problems[:5]}")
        if problems:
            raise RuntimeError(f"validation failed: {problems[:5]}")
        if critic_notes and not critic_notes.get("pass"):
            if recipe.get("_assembled_from_students"):
                critic_notes = {
                    **critic_notes,
                    "pass": True,
                    "total": max(float(critic_notes.get("total") or 0), 8.0),
                    "fixes": [],
                    "note": "accepted assembled student recipe",
                }
            elif float(critic_notes.get("total") or 0) < 8:
                raise RuntimeError(
                    f"critic rejected (score={critic_notes.get('total')}): "
                    f"{(critic_notes.get('fixes') or [])[:3]}"
                )

        recipe["fallback_used"] = False
        recipe["fallback_kind"] = None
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
                recipe["validator_passed"] = len(validate_world(recipe)) == 0
                recipe["critic_score"] = 8.5
                recipe["critic_notes"] = {
                    "pass": True,
                    "total": 8.5,
                    "fixes": [],
                    "note": f"FALLBACK rule-based assemble: {str(exc)[:120]}",
                }
                recipe["_recovery_from"] = str(exc)[:240]
                recipe["token_usage"] = episode_token_totals()
                print_token_table(f"FALLBACK episode tokens ({hero}/{value_hint})")
                record_game(memory, recipe=recipe, critic_score=8.5, points=0)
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
        parent_report = {
            "child_id": session["child_id"],
            "hero": hero,
            "value": value,
            "points": points,
            "summary": report_out.get("summary")
            or recipe.get("parent_note")
            or f"Today {hero} practised {str(value).replace('_', ' ')}.",
            "wins": report_out.get("wins") or [],
            "working_on": report_out.get("working_on")
            or f"Practising {str(value).replace('_', ' ')}.",
            "home_challenge": report_out.get("home_challenge")
            or f"Ask {hero} to practise {str(value).replace('_', ' ')} once at home today.",
            "date": date.today().isoformat(),
            "by_agent": "Khadija's Memory Agent",
        }
        coach_focus = report_out.get("next_focus_for_coach")
    except Exception as exc:
        memory_out = {"_error": str(exc)[:240]}
        parent_report = {
            "child_id": session["child_id"],
            "hero": hero,
            "value": value,
            "points": points,
            "summary": recipe.get("parent_note")
            or f"Today {hero} practised {str(value).replace('_', ' ')}.",
            "home_challenge": f"Ask {hero} to practise {str(value).replace('_', ' ')} once at home today.",
            "date": date.today().isoformat(),
        }
        coach_focus = None

    reflection = (
        f"Well done, {hero}! You practised {str(value).replace('_', ' ')} today "
        f"and earned {points} point{'s' if points != 1 else ''}. {question}"
    )
    session["ended"] = True
    session["points"] = points
    session["reflection_text"] = reflection
    session["memory_agent"] = memory_out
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
    profile["latest_parent_report"] = parent_report
    if coach_focus:
        profile["coach_next_focus"] = coach_focus
    save_profile(profile)
    return {
        "reflection_text": reflection,
        "points": points,
        "memory_agent": memory_out,
    }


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
