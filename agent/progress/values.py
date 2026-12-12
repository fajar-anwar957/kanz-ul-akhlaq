"""Ask the LLM which values to focus on. Fall back to the age band."""

from __future__ import annotations

import json
from typing import Any

from progress.value_map import allowed_values, load_bands, values_for_age

_SYSTEM = (
    "You help a parent choose behaviour values for a children's game. "
    "Reply with STRICT JSON only, no markdown. Shape: "
    '{"target_values": ["..", ".."], "reasoning": "why these values"}. '
    "Pick 2 or 3 values. Every value MUST come from the mapping table for this age. "
    "If the parent wrote a concern, put the closest matching value first. "
    "reasoning is one or two short sentences in simple English."
)


def _extract_json(text: str) -> dict[str, Any] | None:
    """Parse the model's JSON. Returns None when the shape is wrong."""
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    raw_values = data.get("target_values")
    reasoning = data.get("reasoning")
    if not isinstance(raw_values, list) or not isinstance(reasoning, str) or not reasoning.strip():
        return None
    allowed = allowed_values()
    cleaned: list[str] = []
    for item in raw_values:
        key = str(item).strip().lower()
        if key in allowed and key not in cleaned:
            cleaned.append(key)
    if len(cleaned) < 2:
        return None
    return {"target_values": cleaned[:3], "reasoning": reasoning.strip()[:500]}


def _accept(parsed: dict[str, Any], age: int) -> dict[str, Any] | None:
    """Keep the reply only when every value belongs to this age band."""
    band = values_for_age(age)
    if not band:
        return None
    chosen = [v for v in parsed["target_values"] if v in band]
    if len(chosen) < 2:
        return None
    return {"target_values": chosen[:3], "reasoning": parsed["reasoning"], "source": "llm"}


def _ask_once(age: int, school_class: str, concern: str) -> dict[str, Any] | None:
    from shared.llm import ask_llm

    user = json.dumps(
        {
            "age": age,
            "class": school_class,
            "concern": concern or None,
            "mapping_table": load_bands().get("bands"),
        },
        ensure_ascii=False,
    )
    text = ask_llm(
        _SYSTEM,
        user,
        json_mode=True,
        max_tokens=300,
        temperature=0.2,
        agent_name="progress_values",
    )
    parsed = _extract_json(text or "")
    if parsed is None:
        return None
    return _accept(parsed, age)


def select_target_values(age: int, school_class: str, concern: str) -> dict[str, Any]:
    """Return target values. Tries the LLM twice, then the mapping table."""
    band = values_for_age(age)
    fallback = {
        "target_values": list(band),
        "reasoning": (
            f"These values match age {age}. "
            "The helper was unavailable, so the age table was used."
        ),
        "source": "mapping",
    }
    if not band:
        fallback["reasoning"] = "No age band matched, so no extra values were chosen."
        return fallback
    for _attempt in range(2):
        try:
            picked = _ask_once(age, school_class, concern)
        except Exception as exc:
            print(f"[progress] value selection failed: {exc}")
            message = str(exc)
            # Missing key or dry mode will not succeed on a second try.
            if "missing" in message.lower() or "LLM_DRY" in message:
                break
            picked = None
        if picked:
            return picked
    return fallback
