"""Critic — scores recipe and returns exact fixes if below 8."""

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
from shared.validate_world import validate_world  # noqa: E402

PASS_THRESHOLD = 8.0


def critique(recipe: dict[str, Any], memory_brief: dict[str, Any] | None = None) -> dict[str, Any]:
    menu_problems = validate_recipe(recipe)
    world_problems = validate_world(recipe)
    system = read_prompt(HERE) + "\n\n" + menu_prompt_block(agent_name="critic")
    system += (
        "\nReject (pass=false) if world_problems or validator_problems is non-empty. "
        "Agents may ONLY use places, spots, and objects from world_index. "
        "Characters must obey characters.json place rules. "
        "Pass requires total >= 8.\n"
    )
    # Attach compact world + character bibles for the LLM critic
    try:
        world_path = ROOT / "shared" / "world_index.json"
        chars_path = ROOT / "shared" / "characters.json"
        world_snip = {}
        if world_path.exists():
            wi = json.loads(world_path.read_text(encoding="utf-8"))
            world_snip = {
                "counts": wi.get("counts"),
                "places": [
                    {
                        "id": p.get("id"),
                        "spots": list((p.get("spots") or {}).keys()),
                        "object_types": sorted({o.get("type") for o in p.get("objects") or []}),
                    }
                    for p in wi.get("places") or []
                ],
            }
        char_snip = []
        if chars_path.exists():
            cb = json.loads(chars_path.read_text(encoding="utf-8"))
            char_snip = [
                {
                    "id": c.get("id"),
                    "normally_in": c.get("normally_in"),
                    "may_visit": c.get("may_visit"),
                    "never_in": c.get("never_in"),
                }
                for c in cb.get("characters") or []
            ]
        system += "\n\nWORLD_INDEX (allowed):\n" + json.dumps(world_snip, ensure_ascii=False)
        system += "\n\nCHARACTERS (place rules):\n" + json.dumps(char_snip, ensure_ascii=False)
    except OSError:
        pass

    user = json.dumps(
        {
            "recipe": recipe,
            "memory_brief": memory_brief or {},
            "validator_problems": menu_problems,
            "world_problems": world_problems,
        },
        ensure_ascii=False,
    )
    try:
        data = ask_json(system, user, agent_name="critic", temperature=0.2, max_tokens=2000)
    except (LLMError, json.JSONDecodeError, ValueError, RuntimeError) as e:
        all_problems = menu_problems + world_problems
        total = 4.0 if all_problems else 8.0
        return {
            "scores": {},
            "total": total,
            "pass": total >= PASS_THRESHOLD and not all_problems,
            "fixes": all_problems[:8] or [str(e)],
            "best_parts": [],
            "weak_parts": all_problems[:5],
            "_local": True,
        }

    scores = data.get("scores") or {}
    if "total" not in data and scores:
        vals = [float(v) for v in scores.values() if isinstance(v, (int, float))]
        data["total"] = round(sum(vals) / max(1, len(vals)), 2) if vals else 0
    data["total"] = float(data.get("total") or 0)

    all_problems = menu_problems + world_problems
    if all_problems:
        data.setdefault("fixes", [])
        data["fixes"] = list(data["fixes"]) + [
            f"validity: {p}" for p in menu_problems[:4]
        ] + [f"world: {p}" for p in world_problems[:6]]
        data["total"] = min(data["total"], 6.5)

    data["pass"] = bool(data.get("pass")) and data["total"] >= PASS_THRESHOLD and not all_problems
    if data["total"] < PASS_THRESHOLD:
        data["pass"] = False
    data["world_problems"] = world_problems
    data["validator_problems"] = menu_problems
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
