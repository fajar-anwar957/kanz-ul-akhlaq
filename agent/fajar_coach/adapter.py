"""Connects Fajar's Coach agent to Gamist (tests + daily pipeline)."""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from .agent import run  # noqa: E402


def respond(message: str) -> str:
    """Gamist calls this function. Return your agent's answer as JSON text."""
    result = run(message)
    return json.dumps(result, ensure_ascii=False)


def contribute(context: dict[str, Any], *, fix_errors: list[str] | None = None) -> dict[str, Any]:
    """Pipeline: plan today's value, difficulty and why (from profile + memory)."""
    profile = context.get("child_profile") or context.get("test_profile") or {}
    brief = context.get("memory_brief") or {}
    child_id = context.get("child_id") or profile.get("child_id") or "c001"
    name = profile.get("name") or profile.get("child_name") or child_id
    age = profile.get("age") or 7
    weak = profile.get("weak_values") or brief.get("weak_values") or []
    goals = profile.get("goals") or profile.get("parent_goals") or brief.get("parent_goals") or []
    recent = brief.get("recent_values") or profile.get("recent_values") or []
    last_games = brief.get("recent_titles") or profile.get("recent_choices") or []
    advice = profile.get("parent_advice")
    advice_line = "none"
    if advice:
        advice_line = advice if isinstance(advice, str) else json.dumps(advice, ensure_ascii=False)
    elif goals:
        advice_line = ", ".join(str(g) for g in goals[:3])

    message = (
        f"Child {child_id}, {name}, age {age}. "
        f"Values to work on: {', '.join(str(v) for v in weak) if weak else 'kindness'}. "
        f"Last games: {', '.join(str(x) for x in (last_games or recent)[:5]) or 'none'}. "
        f"Parent advice: {advice_line}. Event: new_day."
    )
    if fix_errors:
        message += "\n\nFix these plan problems:\n" + "\n".join(f"- {e}" for e in fix_errors[:8])

    if os.getenv("STUDENT_DETERMINISTIC", "").strip() in ("1", "true", "yes"):
        result = {"_self_check_problems": ["deterministic mode"]}
    else:
        try:
            result = run(message)
        except Exception as exc:
            result = {"_self_check_problems": [str(exc)]}

    if result.get("_self_check_problems") or not result.get("value_focus"):
        weak = profile.get("weak_values") or brief.get("weak_values") or ["kindness"]
        value = str(weak[0]).strip().lower().replace(" ", "_") if weak else "kindness"
        result = {
            "child_id": child_id,
            "value_focus": value,
            "activity_type": "quest",
            "difficulty": "medium",
            "agents_to_call": ["story", "quest"],
            "used_parent_advice": bool(advice or goals),
            "tell_parent": bool(advice or goals),
            "reason": f"Today {name} practices {value.replace('_', ' ')} with a short quest.",
            "_deterministic_fallback": True,
        }

    result["_pipeline"] = {
        "agent": "fajar_coach",
        "owner": "Fajar",
        "role": "Coach — plans today's value, why and difficulty",
    }
    result["_recipe_hints"] = {
        "value_focus": result.get("value_focus"),
        "difficulty": result.get("difficulty"),
        "activity_type": result.get("activity_type"),
        "reason": result.get("reason"),
        "used_parent_advice": result.get("used_parent_advice"),
        "tell_parent": result.get("tell_parent"),
        "agents_to_call": result.get("agents_to_call"),
    }
    return result
