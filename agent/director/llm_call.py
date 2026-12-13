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
    try:
        data = json.loads(cleaned)
    except json.JSONDecodeError:
        data = _extract_json(cleaned)
    data = _as_object(data)
    if not isinstance(data, dict):
        raise ValueError("LLM JSON was not an object")
    return data


def _extract_json(text: str) -> Any:
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        try:
            return json.loads(text[start : end + 1])
        except json.JSONDecodeError:
            pass
    start = text.find("[")
    end = text.rfind("]")
    if start >= 0 and end > start:
        return json.loads(text[start : end + 1])
    raise ValueError("LLM JSON was not an object")


def _as_object(data: Any) -> Any:
    """Models sometimes return a list, or one object wrapped in a list."""
    if isinstance(data, str):
        stripped = data.strip()
        if stripped.startswith("{") or stripped.startswith("["):
            try:
                return _as_object(json.loads(stripped))
            except json.JSONDecodeError:
                return data
        return data
    if isinstance(data, list):
        dicts = [row for row in data if isinstance(row, dict)]
        for row in dicts:
            if any(key in row for key in ("act1", "act2", "act3", "title", "shots", "thinking")):
                return row
        if len(dicts) == 1:
            return dicts[0]
        if dicts and all(any(key in row for key in ("kind", "text", "label")) for row in dicts):
            return {"act2": {"choice": {"options": dicts}}}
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
