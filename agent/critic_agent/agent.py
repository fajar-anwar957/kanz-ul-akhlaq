"""Critic — scores recipe and returns exact fixes if below 7."""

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
from shared.recipe_validate import validate_recipe  # noqa: E402


def critique(recipe: dict[str, Any], memory_brief: dict[str, Any] | None = None) -> dict[str, Any]:
    menu_problems = validate_recipe(recipe)
    system = read_prompt(HERE) + "\n\n" + menu_prompt_block(agent_name="critic")
    system += (
        "\nReject (pass=false) if any collect/sort/give item is not named in the story "
        "(twist, narration, or cast secret). Ask the designer to change the story or the item.\n"
    )
    user = json.dumps(
        {
            "recipe": recipe,
            "memory_brief": memory_brief or {},
            "validator_problems": menu_problems,
        },
        ensure_ascii=False,
    )
    try:
        data = ask_json(system, user, agent_name="critic", temperature=0.2, max_tokens=2000)
    except (LLMError, json.JSONDecodeError, ValueError, RuntimeError) as e:
        # Local fallback score from validator only
        total = 4.0 if menu_problems else 7.5
        return {
            "scores": {},
            "total": total,
            "pass": total >= 7 and not menu_problems,
            "fixes": menu_problems[:8] or [str(e)],
            "best_parts": [],
            "weak_parts": menu_problems[:5],
            "_local": True,
        }

    scores = data.get("scores") or {}
    if "total" not in data and scores:
        vals = [float(v) for v in scores.values() if isinstance(v, (int, float))]
        data["total"] = round(sum(vals) / max(1, len(vals)), 2) if vals else 0
    data["total"] = float(data.get("total") or 0)
    if menu_problems:
        data.setdefault("fixes", [])
        data["fixes"] = list(data["fixes"]) + [f"validity: {p}" for p in menu_problems[:6]]
        data["total"] = min(data["total"], 6.5)
    data["pass"] = bool(data.get("pass")) and data["total"] >= 7 and not menu_problems
    if data["total"] < 7:
        data["pass"] = False
    return data


def run(message: str) -> dict[str, Any]:
    try:
        payload = json.loads(message)
    except json.JSONDecodeError:
        return {"_error": "expected JSON"}
    recipe = payload.get("recipe")
    if not isinstance(recipe, dict):
        return {"_error": "missing recipe"}
    return critique(recipe, payload.get("memory_brief"))
