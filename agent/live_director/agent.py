"""Live Director — hints, bonus challenges, gentle consequences during play."""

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


def _heuristic(events: list[Any], recipe: dict[str, Any]) -> dict[str, Any] | None:
    """Cheap local reactions without spending a Groq call when obvious."""
    if not events:
        return None
    last = events[-1] if isinstance(events[-1], dict) else {}
    idle = float(last.get("idle_seconds") or last.get("stuck_seconds") or 0)
    if idle >= 25:
        hint = "Look around slowly. Who needs help?"
        twist = (recipe.get("twist") or {}).get("description")
        if twist:
            hint = "Something unexpected is nearby — look carefully."
        return {
            "action": "hint",
            "reason": "child idle too long",
            "insert_steps": [
                {
                    "type": "talk",
                    "turns": [{"speaker": "Ammi", "line": f"Beta, {hint[0].lower() + hint[1:]}"}],
                }
            ],
            "insert_scene": None,
            "_local": True,
        }
    if last.get("finished_fast") or float(last.get("scene_seconds") or 99) < 8:
        return {
            "action": "bonus",
            "reason": "finished fast",
            "insert_steps": [
                {
                    "type": "collect",
                    "items": ["flower"],
                    "count": 1,
                    "time_limit_seconds": 20,
                    "on_success": {"set": {"friendship": 1}},
                    "on_fail": {},
                }
            ],
            "insert_scene": None,
            "_local": True,
        }
    if last.get("poor_choice") or last.get("choice_quality") == "poor":
        return {
            "action": "consequence",
            "reason": "poor choice",
            "insert_steps": [
                {
                    "type": "talk",
                    "turns": [
                        {
                            "speaker": "Hamza",
                            "line": "I feel a bit sad now…",
                        },
                        {
                            "speaker": "hero",
                            "choices": [
                                {"text": "I'm sorry. Let me help.", "set": {"trust": 1}},
                                {"text": "Okay.", "set": {}},
                            ],
                        },
                    ],
                }
            ],
            "insert_scene": None,
            "_local": True,
        }
    return None


def direct(recipe: dict[str, Any], events: list[Any], use_llm: bool = True) -> dict[str, Any]:
    local = _heuristic(events, recipe)
    if local and not use_llm:
        return local
    if local and (local.get("action") == "hint" or not use_llm):
        # Prefer free local hint; still allow LLM for richer reactions when asked
        if local.get("action") in ("hint", "bonus", "consequence"):
            return local

    system = read_prompt(HERE) + "\n\n" + menu_prompt_block(agent_name="live_director")
    user = json.dumps({"recipe": recipe, "events": events[-12:]}, ensure_ascii=False)
    try:
        data = ask_json(system, user, agent_name="live_director", temperature=0.3, max_tokens=1500)
    except (LLMError, json.JSONDecodeError, ValueError):
        return local or {"action": "none", "reason": "no change", "insert_steps": [], "insert_scene": None}
    data.setdefault("insert_steps", [])
    data.setdefault("insert_scene", None)
    data.setdefault("action", "none")
    return data


def run(message: str) -> dict[str, Any]:
    try:
        payload = json.loads(message)
    except json.JSONDecodeError:
        return {"_error": "expected JSON"}
    recipe = payload.get("recipe") or {}
    events = payload.get("events") or []
    use_llm = bool(payload.get("use_llm", False))
    return direct(recipe, events, use_llm=use_llm)
