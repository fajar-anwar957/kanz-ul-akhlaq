"""
One shared LLM client for every Gamist agent.

Provider is chosen in .env (default: groq). Uses the openai package with a
different base_url per provider so agent code stays the same.
"""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Any, Optional

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

LOG_DIR = ROOT / "logs"
LOG_FILE = LOG_DIR / "llm.log"

DEFAULT_TIMEOUT = 20.0
MAX_RETRIES = 3
RETRY_STATUS = {429, 500, 502, 503}

PROVIDERS = {
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "api_key_env": "GROQ_API_KEY",
        "model_env": "GROQ_MODEL",
        # Llama 3.x 70B is no longer on Groq's live model list (Dec 2026).
        "default_model": "openai/gpt-oss-120b",
    },
    "grok": {
        "base_url": "https://api.x.ai/v1",
        "api_key_env": "XAI_API_KEY",
        "model_env": "XAI_MODEL",
        "default_model": "grok-4",
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "api_key_env": "GEMINI_API_KEY",
        "model_env": "GEMINI_MODEL",
        "default_model": "gemini-2.5-flash",
    },
}


class LLMError(RuntimeError):
    """Raised when every retry fails. Orchestrator should catch this."""


_fence_re = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE | re.MULTILINE)


def _provider_name() -> str:
    name = (os.getenv("LLM_PROVIDER") or "groq").strip().lower()
    if name not in PROVIDERS:
        raise LLMError(f"Unknown LLM_PROVIDER={name!r}. Use groq, grok, or gemini.")
    return name


def _config() -> dict[str, str]:
    name = _provider_name()
    cfg = PROVIDERS[name]
    api_key = os.getenv(cfg["api_key_env"]) or ""
    if not api_key:
        raise LLMError(
            f"{cfg['api_key_env']} is missing. Add it to the Gamist .env file "
            f"(LLM_PROVIDER={name})."
        )
    model = os.getenv(cfg["model_env"]) or cfg["default_model"]
    return {
        "name": name,
        "base_url": cfg["base_url"],
        "api_key": api_key,
        "model": model,
    }


def _log(line: str) -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    with LOG_FILE.open("a", encoding="utf-8") as f:
        f.write(f"{stamp} {line}\n")


def _strip_fences(text: str) -> str:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = _fence_re.sub("", cleaned).strip()
        lines = cleaned.splitlines()
        if lines and lines[0].strip().lower() == "json":
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return cleaned


def _parse_json(text: str) -> Any:
    return json.loads(_strip_fences(text))


def _retryable(exc: BaseException) -> bool:
    status = getattr(exc, "status_code", None)
    if status is None:
        status = getattr(exc, "status", None)
    if status in RETRY_STATUS:
        return True
    text = str(exc).lower()
    markers = (
        "timeout",
        "timed out",
        "429",
        "500",
        "502",
        "503",
        "rate limit",
        "overloaded",
        "unavailable",
        "high demand",
        "resource_exhausted",
    )
    return any(m in text for m in markers)


def _client(cfg: dict[str, str]):
    from openai import OpenAI

    return OpenAI(
        api_key=cfg["api_key"],
        base_url=cfg["base_url"],
        timeout=DEFAULT_TIMEOUT,
    )


def ask_llm(
    system: str,
    user: str,
    *,
    json_mode: bool = True,
    max_tokens: int = 4096,
    temperature: float = 0.4,
    agent_name: str = "unknown",
    model: Optional[str] = None,
) -> str:
    """Call the shared LLM. Returns assistant text. Never logs the API key."""
    cfg = _config()
    use_model = model or cfg["model"]
    client = _client(cfg)

    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]
    kwargs: dict[str, Any] = {
        "model": use_model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if json_mode:
        kwargs["response_format"] = {"type": "json_object"}

    last_error: BaseException | None = None
    started = time.time()

    for attempt in range(1, MAX_RETRIES + 1):
        try:
            reply = client.chat.completions.create(**kwargs)
            text = (reply.choices[0].message.content or "").strip()
            if not text:
                raise LLMError("LLM returned an empty response.")

            if json_mode:
                try:
                    _parse_json(text)
                except (json.JSONDecodeError, ValueError) as e:
                    fix_user = (
                        "Your previous reply was not valid JSON.\n"
                        f"Error: {e}\n\n"
                        "Previous reply:\n"
                        f"{text}\n\n"
                        "Reply again with valid JSON only. No markdown fences."
                    )
                    fix_kwargs = dict(kwargs)
                    fix_kwargs["messages"] = [
                        {"role": "system", "content": system},
                        {"role": "user", "content": fix_user},
                    ]
                    fix_reply = client.chat.completions.create(**fix_kwargs)
                    text = (fix_reply.choices[0].message.content or "").strip()
                    _parse_json(text)

            elapsed = time.time() - started
            _log(
                f"agent={agent_name} provider={cfg['name']} model={use_model} "
                f"attempt={attempt} ok=true secs={elapsed:.2f}"
            )
            return text
        except Exception as e:
            last_error = e
            if attempt < MAX_RETRIES and _retryable(e):
                wait = 2 ** (attempt - 1)
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} ok=false retry_in={wait}s error={type(e).__name__}"
                )
                time.sleep(wait)
                continue
            break

    elapsed = time.time() - started
    _log(
        f"agent={agent_name} provider={cfg['name']} model={use_model} "
        f"attempt=final ok=false secs={elapsed:.2f} error={type(last_error).__name__}: {last_error}"
    )
    raise LLMError(
        f"LLM call failed for agent={agent_name} after retries "
        f"(provider={cfg['name']}, model={use_model}): {last_error}"
    )
