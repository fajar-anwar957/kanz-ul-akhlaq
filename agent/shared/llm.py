"""
One shared LLM client for every Gamist agent.

Provider chain (automatic fallback on 429 / error):
  1) Groq big model
  2) Groq small model (separate quota)
  3) Google Gemini flash

Uses the openai-compatible HTTP API so agent code stays the same.
Cache: identical inputs → identical outputs under agent/data/llm_cache/.
"""

from __future__ import annotations

import hashlib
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
CACHE_DIR = ROOT / "data" / "llm_cache"
USAGE_FILE = ROOT / "logs" / "llm_usage.jsonl"

DEFAULT_TIMEOUT = 25.0
RETRY_STATUS = {429, 500, 502, 503}
MAX_RETRY_AFTER_SECONDS = 8.0

DEFAULT_BIG_MODEL = "openai/gpt-oss-120b"
DEFAULT_SMALL_MODEL = "openai/gpt-oss-20b"
DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite"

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
    # Writers' room. Planner and scene writers stay on the big model (not flash-lite).
    "director_listener": ("MODEL_STORY", DEFAULT_BIG_MODEL),
    "director_planner": ("MODEL_STORY", DEFAULT_BIG_MODEL),
    "director_scene": ("MODEL_STORY", DEFAULT_BIG_MODEL),
    "director_critic": ("MODEL_STORY", DEFAULT_BIG_MODEL),
}

# Tight reply budgets (output tokens) — keeps TPD under control
AGENT_MAX_TOKENS: dict[str, int] = {
    "fajar_coach": 400,
    "ayesha_story": 550,
    "fatima_quest": 920,
    "areeba_action": 700,
    "aneeqa_spot": 820,
    "khadija_memory": 500,
    "story_designer": 600,
    "story_designer_fix": 500,
    "game_mechanic_designer": 800,
    "game_mechanic_designer_fix": 700,
    "game_mechanic_revise": 700,
    "dialogue_writer": 500,
    "critic": 450,
    "live_director": 300,
    "director_listener": 900,
    "director_planner": 2800,
    "director_scene": 5000,
    "director_critic": 4000,
}

# Primary model for these agents must not be flash-lite. Fallback chain still applies.
STRONG_AGENTS = frozenset({"director_planner", "director_scene", "director_critic"})

PROVIDERS = {
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "api_key_env": "GROQ_API_KEY",
        "model_env": "GROQ_MODEL",
        "default_model": DEFAULT_BIG_MODEL,
    },
    "groq_small": {
        "base_url": "https://api.groq.com/openai/v1",
        "api_key_env": "GROQ_API_KEY",
        "model_env": "MODEL_FALLBACK",
        "default_model": DEFAULT_SMALL_MODEL,
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "api_key_env": "GEMINI_API_KEY",
        "model_env": "GEMINI_MODEL",
        "default_model": DEFAULT_GEMINI_MODEL,
    },
    "grok": {
        "base_url": "https://api.x.ai/v1",
        "api_key_env": "XAI_API_KEY",
        "model_env": "XAI_MODEL",
        "default_model": "grok-4",
    },
}


class LLMError(RuntimeError):
    """Raised when every provider / retry fails. Orchestrator should catch this."""


_fence_re = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE | re.MULTILINE)

# Episode-scoped usage (reset per generate / proof run)
_episode_usage: list[dict[str, Any]] = []
_last_call_meta: dict[str, Any] = {}


def reset_episode_usage() -> None:
    _episode_usage.clear()


def get_episode_usage() -> list[dict[str, Any]]:
    return list(_episode_usage)


def episode_token_totals() -> dict[str, Any]:
    by_agent: dict[str, int] = {}
    total = 0
    providers: list[str] = []
    for row in _episode_usage:
        agent = str(row.get("agent") or "unknown")
        tok = int(row.get("total_tokens") or 0)
        by_agent[agent] = by_agent.get(agent, 0) + tok
        total += tok
        if row.get("provider"):
            providers.append(f"{agent}:{row.get('provider')}/{row.get('model')}")
    return {
        "total_tokens": total,
        "by_agent": by_agent,
        "calls": len(_episode_usage),
        "providers": providers,
        "rows": list(_episode_usage),
    }


def log_episode_total(label: str) -> dict[str, Any]:
    """Write one line with the running episode's total tokens."""
    totals = episode_token_totals()
    _log(
        f"episode_total label={label} tokens={totals['total_tokens']} "
        f"calls={totals['calls']} by_agent={totals['by_agent']}"
    )
    return totals


def print_token_table(title: str = "Tokens per agent") -> dict[str, Any]:
    totals = episode_token_totals()
    print(f"\n=== {title} ===")
    print(f"{'agent':<28} {'tokens':>8}  provider/model")
    print("-" * 64)
    for row in _episode_usage:
        print(
            f"{str(row.get('agent')):<28} {int(row.get('total_tokens') or 0):>8}  "
            f"{row.get('provider')}/{row.get('model')}"
        )
    print("-" * 64)
    print(f"{'TOTAL':<28} {totals['total_tokens']:>8}  ({totals['calls']} calls)")
    print()
    return totals


def last_call_meta() -> dict[str, Any]:
    return dict(_last_call_meta)


def _provider_order() -> list[str]:
    raw = (os.getenv("LLM_PROVIDER_ORDER") or "").strip()
    if raw:
        order = [p.strip().lower() for p in raw.split(",") if p.strip()]
    else:
        # Default chain: Groq big → Groq small → Gemini
        order = ["groq", "groq_small", "gemini"]
    # Deduplicate while keeping order
    seen: set[str] = set()
    out: list[str] = []
    for p in order:
        if p in PROVIDERS and p not in seen:
            seen.add(p)
            out.append(p)
    return out or ["groq"]


def _cfg_for(provider: str, *, agent_name: str, explicit_model: Optional[str] = None) -> dict[str, str]:
    meta = PROVIDERS[provider]
    api_key = os.getenv(meta["api_key_env"]) or ""
    if not api_key:
        raise LLMError(f"{meta['api_key_env']} missing for provider={provider}")
    if explicit_model:
        model = explicit_model
    elif provider == "groq":
        model = resolve_agent_model(agent_name, None)
    elif provider == "groq_small":
        model = smaller_fallback_model()
    else:
        model = (os.getenv(meta["model_env"]) or "").strip() or meta["default_model"]
    return {
        "name": provider,
        "base_url": meta["base_url"],
        "api_key": api_key,
        "model": model,
        "api_key_env": meta["api_key_env"],
    }


def resolve_agent_model(agent_name: str, explicit: Optional[str] = None) -> str:
    if explicit:
        model = explicit
    else:
        entry = AGENT_MODEL_ENV.get(agent_name)
        if entry:
            env_key, default = entry
            model = (os.getenv(env_key) or "").strip() or default
        else:
            model = (os.getenv("GROQ_MODEL") or "").strip() or DEFAULT_BIG_MODEL
    if agent_name in STRONG_AGENTS and "flash-lite" in model.lower():
        return DEFAULT_BIG_MODEL
    return model


def smaller_fallback_model() -> str:
    return (os.getenv("MODEL_FALLBACK") or "").strip() or DEFAULT_SMALL_MODEL


def default_max_tokens(agent_name: str, explicit: Optional[int] = None) -> int:
    if explicit is not None:
        return explicit
    return AGENT_MAX_TOKENS.get(agent_name, 1000)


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


def _client(cfg: dict[str, str], timeout: float | None = None):
    from openai import OpenAI

    return OpenAI(
        api_key=cfg["api_key"],
        base_url=cfg["base_url"],
        timeout=DEFAULT_TIMEOUT if timeout is None else timeout,
    )


def _gemini_native(
    *,
    api_key: str,
    model: str,
    system: str,
    user: str,
    max_tokens: int,
    temperature: float,
    json_mode: bool,
    timeout: float | None = None,
) -> tuple[str, int, int, int]:
    """Call Gemini via generateContent (OpenAI-compat often 404s on free keys)."""
    import urllib.error
    import urllib.request

    model_id = model if model.startswith("models/") else f"models/{model}"
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/{model_id}:generateContent"
        f"?key={api_key}"
    )
    body: dict[str, Any] = {
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {
            "temperature": temperature,
            # Gemini flash/lite may spend budget on internal tokens; keep headroom.
            "maxOutputTokens": max(int(max_tokens), 2048),
        },
    }
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=DEFAULT_TIMEOUT if timeout is None else timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:240]
        raise LLMError(f"gemini native HTTP {e.code}: {detail}") from e

    text = ""
    for cand in payload.get("candidates") or []:
        content = cand.get("content") or {}
        for part in content.get("parts") or []:
            if part.get("text"):
                text += part["text"]
    text = text.strip()
    if not text:
        raise LLMError("gemini native returned empty content")
    usage = payload.get("usageMetadata") or {}
    prompt_t = int(usage.get("promptTokenCount") or 0) or _est_tokens(system + user)
    completion_t = int(usage.get("candidatesTokenCount") or 0) or _est_tokens(text)
    total_t = int(usage.get("totalTokenCount") or 0) or (prompt_t + completion_t)
    return text, prompt_t, completion_t, total_t


def _est_tokens(text: str) -> int:
    # Rough heuristic when the API omits usage (~4 chars / token)
    return max(1, len(text or "") // 4)


def _cache_key(
    *,
    system: str,
    user: str,
    model: str,
    json_mode: bool,
    max_tokens: int,
    temperature: float,
    agent_name: str,
) -> str:
    payload = json.dumps(
        {
            "system": system,
            "user": user,
            "model": model,
            "json_mode": json_mode,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "agent": agent_name,
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _cache_path(key: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return CACHE_DIR / f"{key}.json"


def _read_cache(key: str) -> dict[str, Any] | None:
    path = _cache_path(key)
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _write_cache(key: str, record: dict[str, Any]) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    _cache_path(key).write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _record_usage(row: dict[str, Any]) -> None:
    global _last_call_meta
    _last_call_meta = dict(row)
    _episode_usage.append(row)
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    with USAGE_FILE.open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def _dry_mode() -> bool:
    return os.getenv("LLM_DRY", "").strip().lower() in ("1", "true", "yes")


def _json_from_reasoning(message: Any) -> str:
    """Some reasoning models leave the JSON in reasoning and content empty."""
    reasoning = getattr(message, "reasoning", None) or ""
    extra = getattr(message, "model_extra", None)
    if not reasoning and isinstance(extra, dict):
        reasoning = str(extra.get("reasoning") or extra.get("reasoning_content") or "")
    reasoning = str(reasoning or "")
    start = reasoning.rfind("{")
    end = reasoning.rfind("}")
    if start >= 0 and end > start:
        return reasoning[start : end + 1].strip()
    return ""


def ask_llm(
    system: str,
    user: str,
    *,
    json_mode: bool = True,
    max_tokens: int | None = None,
    temperature: float = 0.4,
    agent_name: str = "unknown",
    model: Optional[str] = None,
    timeout: float | None = None,
) -> str:
    """Call the shared LLM with provider fallback + cache. Never logs the API key."""
    budget = default_max_tokens(agent_name, max_tokens)
    # Cache key uses the primary resolved model (stable for same logical call)
    primary_model = resolve_agent_model(agent_name, model)
    key = _cache_key(
        system=system,
        user=user,
        model=primary_model,
        json_mode=json_mode,
        max_tokens=budget,
        temperature=temperature,
        agent_name=agent_name,
    )
    cached = _read_cache(key)
    if cached and cached.get("text"):
        row = {
            "agent": agent_name,
            "provider": cached.get("provider") or "cache",
            "model": cached.get("model") or primary_model,
            "prompt_tokens": int(cached.get("prompt_tokens") or 0),
            "completion_tokens": int(cached.get("completion_tokens") or 0),
            "total_tokens": int(
                cached.get("total_tokens")
                or (
                    int(cached.get("prompt_tokens") or 0)
                    + int(cached.get("completion_tokens") or 0)
                )
            ),
            "cached": True,
            "ok": True,
        }
        _record_usage(row)
        _log(
            f"agent={agent_name} provider=cache model={row['model']} "
            f"ok=true cached=true tokens={row['total_tokens']}"
        )
        return str(cached["text"])

    if _dry_mode():
        raise LLMError(
            f"LLM_DRY=1 and no cache hit for agent={agent_name}. "
            "Run once with live providers to seed agent/data/llm_cache/."
        )

    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]
    last_error: BaseException | None = None
    started = time.time()
    tried: list[str] = []

    for provider in _provider_order():
        try:
            cfg = _cfg_for(provider, agent_name=agent_name, explicit_model=model if provider == "groq" else None)
        except LLMError as e:
            _log(f"agent={agent_name} provider={provider} skip={e}")
            continue

        use_model = cfg["model"]
        tried.append(f"{provider}:{use_model}")
        dropped_json = False

        for attempt in range(1, 3):
            try:
                if provider == "gemini":
                    text, prompt_t, completion_t, total_t = _gemini_native(
                        api_key=cfg["api_key"],
                        model=use_model,
                        system=system,
                        user=user,
                        max_tokens=budget,
                        temperature=temperature,
                        json_mode=json_mode and not dropped_json,
                        timeout=timeout,
                    )
                    if json_mode:
                        _parse_json(text)
                else:
                    client = _client(cfg, timeout=timeout)
                    kwargs: dict[str, Any] = {
                        "model": use_model,
                        "messages": messages,
                        "max_tokens": budget,
                        "temperature": temperature,
                    }
                    if json_mode and not dropped_json:
                        kwargs["response_format"] = {"type": "json_object"}
                    reply = client.chat.completions.create(**kwargs)
                    message = reply.choices[0].message
                    text = (message.content or "").strip()
                    if not text:
                        text = _json_from_reasoning(message)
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
                                f"{text[:1200]}\n\n"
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
                            reply = fix_reply

                    usage = getattr(reply, "usage", None)
                    prompt_t = int(getattr(usage, "prompt_tokens", 0) or 0) or _est_tokens(
                        system + user
                    )
                    completion_t = int(getattr(usage, "completion_tokens", 0) or 0) or _est_tokens(
                        text
                    )
                    total_t = int(getattr(usage, "total_tokens", 0) or 0) or (
                        prompt_t + completion_t
                    )

                row = {
                    "agent": agent_name,
                    "provider": provider,
                    "model": use_model,
                    "prompt_tokens": prompt_t,
                    "completion_tokens": completion_t,
                    "total_tokens": total_t,
                    "cached": False,
                    "ok": True,
                    "secs": round(time.time() - started, 2),
                }
                _record_usage(row)
                _write_cache(
                    key,
                    {
                        "text": text,
                        "provider": provider,
                        "model": use_model,
                        "prompt_tokens": prompt_t,
                        "completion_tokens": completion_t,
                        "total_tokens": total_t,
                        "agent": agent_name,
                    },
                )
                _log(
                    f"agent={agent_name} provider={provider} model={use_model} "
                    f"attempt={attempt} ok=true tokens={total_t} secs={row['secs']}"
                )
                return text
            except Exception as e:
                last_error = e
                err_preview = str(e).replace("\n", " ")[:240]
                err_l = str(e).lower()
                _log(
                    f"agent={agent_name} provider={provider} model={use_model} "
                    f"attempt={attempt} ok=false status={_status_code(e)} "
                    f"error={type(e).__name__}: {err_preview}"
                )

                if (
                    json_mode
                    and not dropped_json
                    and (
                        "failed to validate json" in err_l
                        or "failed to generate json" in err_l
                        or "json_validate" in err_l
                    )
                ):
                    dropped_json = True
                    continue

                if _is_429(e) and attempt == 1 and not _is_daily_limit(e):
                    time.sleep(_retry_after_seconds(e))
                    continue

                # Move to next provider on 429 / daily limit / hard errors
                if _is_429(e) or _is_daily_limit(e) or not _retryable(e):
                    break
                if attempt < 2 and _retryable(e):
                    time.sleep(min(2 ** (attempt - 1), MAX_RETRY_AFTER_SECONDS))
                    continue
                break

    elapsed = time.time() - started
    _log(
        f"agent={agent_name} providers_tried={tried} ok=false secs={elapsed:.2f} "
        f"error={type(last_error).__name__}: {last_error}"
    )
    raise LLMError(
        f"LLM call failed for agent={agent_name} after providers {tried}: {last_error}"
    )


def ask_gemini_vision(
    system: str,
    user: str,
    image_b64: str,
    *,
    mime: str = "image/jpeg",
    timeout: float = 8.0,
    json_mode: bool = True,
) -> str:
    """Gemini vision for one photo. The image is not cached and not written to disk."""
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        raise LLMError("GEMINI_API_KEY is missing")
    if _dry_mode():
        raise LLMError("LLM_DRY and vision is not cached")
    model = (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
    model_id = model if model.startswith("models/") else f"models/{model}"
    raw = (image_b64 or "").strip()
    if raw.startswith("data:") and "," in raw[:80]:
        header, raw = raw.split(",", 1)
        if "image/png" in header:
            mime = "image/png"
        elif "image/webp" in header:
            mime = "image/webp"
    raw = "".join(raw.split())
    if not raw:
        raise LLMError("empty image")
    url = f"https://generativelanguage.googleapis.com/v1beta/{model_id}:generateContent?key={api_key}"
    body: dict[str, Any] = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": user},
                    {"inline_data": {"mime_type": mime, "data": raw}},
                ],
            }
        ],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 300},
    }
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"
    data = json.dumps(body).encode("utf-8")
    # Drop the local copy of the photo before the request returns to the caller.
    raw = ""
    import urllib.error
    import urllib.request

    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise LLMError(f"gemini vision HTTP {exc.code}") from exc
    except (TimeoutError, OSError) as exc:
        raise LLMError("gemini vision timed out") from exc
    text = ""
    for cand in payload.get("candidates") or []:
        content = cand.get("content") or {}
        for part in content.get("parts") or []:
            if part.get("text"):
                text += part["text"]
    text = text.strip()
    if not text:
        raise LLMError("gemini vision returned empty content")
    return text
