"""Story Designer — invents dilemma, motives, twist and endings."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

from shared.agent_runtime import ask_json, menu_prompt_block, read_prompt  # noqa: E402
from shared.llm import LLMError  # noqa: E402
from shared.recipe_validate import load_menu  # noqa: E402


def design(context: dict[str, Any], *, allow_self_fix: bool = False) -> dict[str, Any]:
    menu = load_menu()
    system = read_prompt(HERE) + "\n\n" + menu_prompt_block(menu, agent_name="story_designer")
    user = json.dumps(context, ensure_ascii=False)
    # Merge self-check into one call when fixes are likely (saves a second LLM round).
    user_merged = user
    if allow_self_fix:
        user_merged = (
            user
            + "\n\nBefore answering, self-check: value from menu, title+dilemma present, "
            "twist.description present, ≥2 endings, cast names from menu only. "
            "Reply once with valid JSON."
        )
    data = ask_json(
        system,
        user_merged,
        agent_name="story_designer",
        temperature=0.55,
    )
    problems = _check(data, menu)
    data["_self_check_problems"] = problems
    return data


def _check(data: dict[str, Any], menu: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    values = set((menu.get("values") or {}).keys())
    chars = {c["id"] for c in menu.get("characters", [])}
    if data.get("value") not in values:
        problems.append("value must be from menu")
    if not data.get("title") or not data.get("dilemma"):
        problems.append("need title and dilemma")
    if not isinstance(data.get("twist"), dict) or not data["twist"].get("description"):
        problems.append("need twist.description")
    endings = data.get("endings")
    if not isinstance(endings, list) or len(endings) < 2:
        problems.append("need at least 2 endings")
    for ch in data.get("cast") or []:
        if isinstance(ch, dict) and ch.get("name") not in chars:
            problems.append(f"unknown cast name: {ch.get('name')}")
    return problems


def run(message: str) -> dict[str, Any]:
    try:
        ctx = json.loads(message) if message.strip().startswith("{") else {"brief": message}
    except json.JSONDecodeError:
        ctx = {"brief": message}
    try:
        return design(ctx)
    except (LLMError, json.JSONDecodeError, ValueError) as e:
        return {"_error": str(e)}


if __name__ == "__main__":
    demo = {
        "hero": "Mariyam",
        "value_hint": "kindness_to_animals",
        "memory_brief": {"last_mechanic": "choice", "open_arcs": [], "favourite_characters": ["Billu"]},
    }
    print(json.dumps(run(json.dumps(demo)), ensure_ascii=False, indent=2))
