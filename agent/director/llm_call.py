"""One JSON call into the shared LLM, with the provider fallback chain."""

from __future__ import annotations

import json
import re
from typing import Any

from shared.llm import ask_llm, last_call_meta


def _loads(text: str) -> dict[str, Any]:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("LLM JSON was not an object")
    return data


def unwrap(data: dict[str, Any], *keys: str) -> dict[str, Any]:
    if any(k in data for k in keys):
        return data
    for value in data.values():
        if isinstance(value, dict) and any(k in value for k in keys):
            return value
    return data


def ask_json(
    *,
    agent_name: str,
    system: str,
    user: str,
    max_tokens: int,
    temperature: float,
    timeout: float,
    repair_note: str = "",
) -> dict[str, Any]:
    extra = ""
    if repair_note:
        extra = (
            "\n\nYour previous reply failed:\n"
            f"{repair_note[:800]}\n"
            "Return one corrected JSON object only."
        )
    text = ask_llm(
        system,
        user + extra,
        json_mode=True,
        max_tokens=max_tokens,
        temperature=temperature,
        agent_name=agent_name,
        timeout=timeout,
    )
    return _loads(text)


def model_line(role: str) -> str:
    """Print the provider and model that just answered, and return that line."""
    meta = last_call_meta()
    provider = str(meta.get("provider") or "unknown")
    model = str(meta.get("model") or "unknown")
    line = f"{role} model: {provider}/{model}"
    print(line, flush=True)
    return line


def thinking_line(role: str, raw: Any, fallback: str) -> str:
    text = raw
    if isinstance(text, list):
        text = " ".join(str(x) for x in text)
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    if not text:
        text = fallback
    if not text.lower().startswith(role.lower()):
        text = f"{role}: {text}"
    return text[:320]
