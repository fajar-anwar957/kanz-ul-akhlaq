"""Game Mechanic Designer — scenes, steps, mini-games, branches."""

from __future__ import annotations

import json
import sys
import uuid
from datetime import date
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

from shared.agent_runtime import ask_json, menu_prompt_block, read_prompt  # noqa: E402
from shared.llm import LLMError  # noqa: E402
from shared.recipe_validate import load_menu, validate_recipe  # noqa: E402

MECHANICS = {
    "choice",
    "spot_the_problem",
    "collect",
    "sort",
    "follow",
    "timed",
    "memory",
    "talk",
    "quest",
}


def design(context: dict[str, Any], *, allow_self_fix: bool = False) -> dict[str, Any]:
    menu = load_menu()
    place_hint = None
    story = context.get("story") or {}
    if isinstance(story, dict):
        place_hint = story.get("place")
    system = (
        read_prompt(HERE)
        + "\n\n"
        + menu_prompt_block(menu, agent_name="game_mechanic_designer", place_hint=place_hint)
    )
    last = (context.get("memory_brief") or {}).get("last_mechanic")
    system += f"\nDo NOT use main_mechanic={last!r} (used yesterday).\n"
    system += (
        "\nItem rule: every collect/sort/give item MUST be named in the story "
        "(twist/narration/cast secret). If no matching menu item exists, change the story.\n"
    )
    user = json.dumps(context, ensure_ascii=False)
    data = ask_json(
        system,
        user,
        agent_name="game_mechanic_designer",
        temperature=0.45,
        max_tokens=4500,
    )
    data = _normalize(data, context)
    problems = validate_recipe(data, menu)
    if data.get("main_mechanic") == last:
        problems.append(f"main_mechanic repeats yesterday: {last}")
    if data.get("main_mechanic") not in MECHANICS:
        problems.append("invalid main_mechanic")
    if problems and allow_self_fix:
        fix = ask_json(
            system,
            user
            + "\n\nPrevious recipe had problems. Fix and return full recipe JSON:\n"
            + "\n".join(f"- {p}" for p in problems[:12]),
            agent_name="game_mechanic_designer_fix",
            temperature=0.2,
            max_tokens=4500,
        )
        data = _normalize(fix, context)
        problems = validate_recipe(data, menu)
    data["_self_check_problems"] = problems
    return data


def revise(recipe: dict[str, Any], fixes: list[str], context: dict[str, Any]) -> dict[str, Any]:
    menu = load_menu()
    place_hint = recipe.get("place") or (context.get("story") or {}).get("place")
    system = (
        read_prompt(HERE)
        + "\n\n"
        + menu_prompt_block(menu, agent_name="game_mechanic_revise", place_hint=place_hint)
    )
    user = json.dumps(
        {"recipe": recipe, "fixes": fixes, "context": context, "task": "Apply fixes; return full recipe JSON"},
        ensure_ascii=False,
    )
    data = ask_json(system, user, agent_name="game_mechanic_revise", temperature=0.25, max_tokens=4500)
    return _normalize(data, context)


def _normalize(data: dict[str, Any], context: dict[str, Any]) -> dict[str, Any]:
    hero = context.get("hero") or data.get("hero") or "Yusuf"
    data["version"] = 2
    data["hero"] = hero if hero in ("Yusuf", "Mariyam") else "Yusuf"
    data.setdefault("recipe_id", f"{date.today().isoformat()}-{data['hero'].lower()}-{uuid.uuid4().hex[:6]}")
    if not isinstance(data.get("variables"), dict):
        data["variables"] = {"trust": 0, "friendship": 0, "courage": 0}
    data.setdefault("reflection_question", "What kind choice felt hardest today?")
    data.setdefault(
        "parent_note",
        f"Today {data['hero']} practised {str(data.get('value', 'akhlaq')).replace('_', ' ')}.",
    )
    if not data.get("place") and data.get("scenes"):
        data["place"] = data["scenes"][0].get("place") or "home_outside"
    return data


def run(message: str) -> dict[str, Any]:
    try:
        ctx = json.loads(message)
    except json.JSONDecodeError:
        return {"_error": "expected JSON context"}
    try:
        return design(ctx)
    except (LLMError, json.JSONDecodeError, ValueError) as e:
        return {"_error": str(e)}


if __name__ == "__main__":
    print("game_mechanic_designer ready")
