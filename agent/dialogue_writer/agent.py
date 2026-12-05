"""Dialogue Writer — short natural lines for a 10-year-old."""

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


def write(recipe: dict[str, Any], extra: dict[str, Any] | None = None) -> dict[str, Any]:
    system = read_prompt(HERE) + "\n\n" + menu_prompt_block(agent_name="dialogue_writer")
    user = json.dumps({"recipe": recipe, "notes": extra or {}}, ensure_ascii=False)
    data = ask_json(system, user, agent_name="dialogue_writer", temperature=0.5, max_tokens=3500)
    # Prefer returned recipe; if model wrapped it, unwrap
    if "scenes" not in data and isinstance(data.get("recipe"), dict):
        data = data["recipe"]
    # Preserve structural fields if model dropped them
    for key in (
        "version",
        "recipe_id",
        "hero",
        "value",
        "title",
        "place",
        "intro_text",
        "main_mechanic",
        "variables",
        "twist",
        "cast",
        "endings",
        "reflection_question",
        "parent_note",
    ):
        if key not in data and key in recipe:
            data[key] = recipe[key]
    if "scenes" not in data:
        data["scenes"] = recipe.get("scenes")
    return data


def run(message: str) -> dict[str, Any]:
    try:
        payload = json.loads(message)
    except json.JSONDecodeError:
        return {"_error": "expected JSON with recipe"}
    recipe = payload.get("recipe") if isinstance(payload, dict) else None
    if not isinstance(recipe, dict):
        return {"_error": "missing recipe"}
    try:
        return write(recipe, payload.get("notes"))
    except (LLMError, json.JSONDecodeError, ValueError) as e:
        return {"_error": str(e)}
