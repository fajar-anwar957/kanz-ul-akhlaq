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
RETRY_STATUS = {429, 500, 502, 503}
MAX_RETRY_AFTER_SECONDS = 8.0

# Large model (Story + Critic). Smaller model for everyone else / 429 fallback.
DEFAULT_BIG_MODEL = "openai/gpt-oss-120b"
# llama-3.1-8b-instant is no longer listed on Groq for this org; use gpt-oss-20b.
DEFAULT_SMALL_MODEL = "openai/gpt-oss-20b"

# Per-agent env keys → defaults (Story/Critic = big; rest = small)
AGENT_MODEL_ENV: dict[str, tuple[str, str]] = {
    "story_designer": ("MODEL_STORY", DEFAULT_BIG_MODEL),
    "story_designer_fix": ("MODEL_STORY", DEFAULT_BIG_MODEL),
    "critic": ("MODEL_CRITIC", DEFAULT_BIG_MODEL),
    "game_mechanic_designer": ("MODEL_MECHANIC", DEFAULT_SMALL_MODEL),
    "game_mechanic_designer_fix": ("MODEL_MECHANIC", DEFAULT_SMALL_MODEL),
    "game_mechanic_revise": ("MODEL_MECHANIC", DEFAULT_SMALL_MODEL),
    "dialogue_writer": ("MODEL_DIALOGUE", DEFAULT_SMALL_MODEL),
    "live_director": ("MODEL_LIVE", DEFAULT_SMALL_MODEL),
}

PROVIDERS = {
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "api_key_env": "GROQ_API_KEY",
        "model_env": "GROQ_MODEL",
        "default_model": DEFAULT_BIG_MODEL,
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


def resolve_agent_model(agent_name: str, explicit: Optional[str] = None) -> str:
    """Pick the model for this agent from env, with per-agent defaults."""
    if explicit:
        return explicit
    cfg = _config()
    entry = AGENT_MODEL_ENV.get(agent_name)
    if entry:
        env_key, default = entry
        return (os.getenv(env_key) or "").strip() or default
    return cfg["model"]


def smaller_fallback_model() -> str:
    return (os.getenv("MODEL_FALLBACK") or "").strip() or DEFAULT_SMALL_MODEL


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


def _status_code(exc: BaseException) -> int | None:
    status = getattr(exc, "status_code", None)
    if status is None:
        status = getattr(exc, "status", None)
    try:
        return int(status) if status is not None else None
    except (TypeError, ValueError):
        return None


def _is_429(exc: BaseException) -> bool:
    if _status_code(exc) == 429:
        return True
    text = str(exc).lower()
    return "429" in text or "rate limit" in text


def _is_daily_limit(exc: BaseException) -> bool:
    text = str(exc).lower()
    return "tokens per day" in text or "tpd" in text or "per day" in text


def _is_model_missing(exc: BaseException) -> bool:
    if _status_code(exc) == 404:
        return True
    text = str(exc).lower()
    return "does not exist" in text or "model_not_found" in text


def _retryable(exc: BaseException) -> bool:
    status = _status_code(exc)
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


def _retry_after_seconds(exc: BaseException) -> float:
    """Read Retry-After from the error response; cap at MAX_RETRY_AFTER_SECONDS."""
    headers = None
    response = getattr(exc, "response", None)
    if response is not None:
        headers = getattr(response, "headers", None)
    if headers is None:
        headers = getattr(exc, "headers", None)
    raw = None
    if headers is not None:
        try:
            raw = headers.get("retry-after") or headers.get("Retry-After")
        except Exception:
            raw = None
    wait = 2.0
    if raw is not None:
        try:
            wait = float(raw)
        except (TypeError, ValueError):
            wait = 2.0
    return max(0.5, min(wait, MAX_RETRY_AFTER_SECONDS))


def _client(cfg: dict[str, str]):
    from openai import OpenAI

    return OpenAI(
        api_key=cfg["api_key"],
        base_url=cfg["base_url"],
        timeout=DEFAULT_TIMEOUT,
    )


def _is_big_model(model: str) -> bool:
    return "120b" in model.lower() or model == DEFAULT_BIG_MODEL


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
    use_model = resolve_agent_model(agent_name, model)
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
    models_tried: list[str] = [use_model]
    # Attempt plan: primary → (on 429) same model once after Retry-After ≤8s
    # → (if big model still fails) smaller model once.
    attempt = 0
    switched_to_small = False
    dropped_json_mode = False

    while attempt < 4:
        attempt += 1
        kwargs["model"] = use_model
        if json_mode and not dropped_json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        else:
            kwargs.pop("response_format", None)
        try:
            reply = client.chat.completions.create(**kwargs)
            text = (reply.choices[0].message.content or "").strip()
            if not text:
                # gpt-oss often spends the whole max_tokens budget on reasoning —
                # retry once with a modestly larger budget (keep TPM-safe).
                retry_kwargs = dict(kwargs)
                retry_kwargs["max_tokens"] = min(max(int(max_tokens) + 800, 2000), 4000)
                retry_kwargs.pop("response_format", None)
                retry_kwargs["messages"] = [
                    {
                        "role": "system",
                        "content": system + "\n\nReply with a single compact JSON object only. No preamble.",
                    },
                    {
                        "role": "user",
                        "content": user + "\n\nReturn JSON only. Keep reasoning short.",
                    },
                ]
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} empty_content=true retry_max_tokens={retry_kwargs['max_tokens']}"
                )
                reply = client.chat.completions.create(**retry_kwargs)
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
                    fix_kwargs.pop("response_format", None)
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
            err_preview = str(e).replace("\n", " ")[:240]
            small = smaller_fallback_model()
            err_l = str(e).lower()

            # Groq json_object mode sometimes 400s — retry once without it.
            if (
                json_mode
                and not dropped_json_mode
                and (
                    "failed to validate json" in err_l
                    or "failed to generate json" in err_l
                    or "json_validate" in err_l
                )
            ):
                dropped_json_mode = True
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} ok=false drop_json_mode=true "
                    f"error={type(e).__name__}: {err_preview}"
                )
                continue

            # Daily TPD on the big model: waiting ≤8s won't help — switch to small now.
            if (
                ((_is_429(e) and _is_daily_limit(e)) or _is_model_missing(e))
                and _is_big_model(use_model)
                and not switched_to_small
                and small != use_model
            ):
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} ok=false status={_status_code(e)} "
                    f"fallback_model={small} error={type(e).__name__}: {err_preview}"
                )
                use_model = small
                models_tried.append(small)
                switched_to_small = True
                dropped_json_mode = False
                continue

            # Per-minute 429: honour Retry-After (capped at 8s), retry once on same model.
            if _is_429(e) and attempt == 1 and not _is_daily_limit(e):
                wait = _retry_after_seconds(e)
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} ok=false status=429 retry_after={wait}s "
                    f"error={type(e).__name__}: {err_preview}"
                )
                time.sleep(wait)
                continue

            if (
                _is_429(e)
                and attempt >= 2
                and _is_big_model(use_model)
                and not switched_to_small
                and small != use_model
            ):
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} ok=false status=429 fallback_model={small} "
                    f"error={type(e).__name__}: {err_preview}"
                )
                use_model = small
                models_tried.append(small)
                switched_to_small = True
                dropped_json_mode = False
                continue

            if attempt < 4 and _retryable(e) and not _is_429(e) and not _is_model_missing(e):
                wait = min(2 ** (attempt - 1), MAX_RETRY_AFTER_SECONDS)
                _log(
                    f"agent={agent_name} provider={cfg['name']} model={use_model} "
                    f"attempt={attempt} ok=false retry_in={wait}s error={type(e).__name__}"
                )
                time.sleep(wait)
                continue
            break

    elapsed = time.time() - started
    _log(
        f"agent={agent_name} provider={cfg['name']} model={models_tried[-1]} "
        f"attempt=final ok=false secs={elapsed:.2f} models={models_tried} "
        f"error={type(last_error).__name__}: {last_error}"
    )
    raise LLMError(
        f"LLM call failed for agent={agent_name} after retries "
        f"(provider={cfg['name']}, model={models_tried[-1]}): {last_error}"
    )
