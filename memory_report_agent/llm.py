"""Gemini client wrapper with retry, JSON fence stripping, and safe fallbacks."""

from __future__ import annotations

import json
import logging
import os
import re
import time
from typing import Any, Optional, Type, TypeVar

from dotenv import load_dotenv
from pydantic import BaseModel, ValidationError

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

DEFAULT_MODEL = "gemini-2.5-flash"
TEMPERATURE = 0.2
MAX_ATTEMPTS = 3
JSON_RETRY_EXTRA = 2  # additional tries after first invalid JSON (total attempts for parse = 1 + 2)


_fence_re = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE | re.MULTILINE)


def load_env() -> None:
    """Load .env from package dir, then cwd, then parent (Gamist root)."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, ".env"),
        os.path.join(os.getcwd(), ".env"),
        os.path.join(os.path.dirname(here), ".env"),
    ]
    for path in candidates:
        if os.path.isfile(path):
            load_dotenv(path)
            return
    load_dotenv()


def get_model_name() -> str:
    load_env()
    return os.getenv("GEMINI_MODEL", DEFAULT_MODEL)


def strip_json_fences(text: str) -> str:
    """Remove accidental ```json fences before parsing."""
    if not text:
        return ""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = _fence_re.sub("", cleaned).strip()
        # Also handle opening fence on first line only
        lines = cleaned.splitlines()
        if lines and lines[0].strip().lower() in ("json",):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return cleaned


def parse_json_text(text: str) -> Any:
    cleaned = strip_json_fences(text)
    return json.loads(cleaned)


class GeminiClient:
    """Thin wrapper around google-genai with exponential backoff."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
    ) -> None:
        load_env()
        self.api_key = api_key or os.getenv("GEMINI_API_KEY") or ""
        self.model = model or get_model_name()
        self._client = None

    @property
    def available(self) -> bool:
        return bool(self.api_key)

    def _get_client(self):
        if self._client is None:
            if not self.api_key:
                raise RuntimeError("GEMINI_API_KEY is not set")
            from google import genai

            self._client = genai.Client(api_key=self.api_key)
        return self._client

    def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: Type[T],
        temperature: float = TEMPERATURE,
        max_attempts: int = MAX_ATTEMPTS,
        parse_retries: int = JSON_RETRY_EXTRA,
    ) -> T:
        """Call Gemini in JSON mode and validate with a Pydantic schema.

        Retries on API/rate-limit errors (exponential backoff, max_attempts).
        If JSON is invalid, retries up to parse_retries extra times, then raises.
        """
        from google.genai import types

        last_error: Exception | None = None
        total_calls = max_attempts + parse_retries
        invalid_json_count = 0

        for attempt in range(total_calls):
            try:
                client = self._get_client()
                config = types.GenerateContentConfig(
                    system_instruction=system,
                    temperature=temperature,
                    response_mime_type="application/json",
                    response_schema=schema,
                )
                response = client.models.generate_content(
                    model=self.model,
                    contents=user,
                    config=config,
                )
                text = getattr(response, "text", None) or ""
                data = parse_json_text(text)
                return schema.model_validate(data)
            except (json.JSONDecodeError, ValidationError) as e:
                invalid_json_count += 1
                last_error = e
                logger.warning("Invalid LLM JSON (attempt %s): %s", attempt + 1, e)
                if invalid_json_count > parse_retries:
                    break
                continue
            except Exception as e:  # API / rate limit / network
                last_error = e
                wait = 2**attempt
                logger.warning(
                    "Gemini API error (attempt %s/%s): %s; sleeping %ss",
                    attempt + 1,
                    max_attempts,
                    e,
                    wait,
                )
                if attempt + 1 >= max_attempts:
                    break
                time.sleep(wait)

        raise RuntimeError(f"Gemini unavailable or returned invalid JSON: {last_error}")

    def generate_text(
        self,
        *,
        system: str,
        user: str,
        temperature: float = 0.4,
        max_attempts: int = MAX_ATTEMPTS,
    ) -> str:
        """Call Gemini for plain text (interactive Q&A)."""
        from google.genai import types

        last_error: Exception | None = None
        for attempt in range(max_attempts):
            try:
                client = self._get_client()
                config = types.GenerateContentConfig(
                    system_instruction=system,
                    temperature=temperature,
                )
                response = client.models.generate_content(
                    model=self.model,
                    contents=user,
                    config=config,
                )
                text = (getattr(response, "text", None) or "").strip()
                if text:
                    return text
                raise RuntimeError("empty Gemini response")
            except Exception as e:
                last_error = e
                wait = 2**attempt
                logger.warning(
                    "Gemini text error (attempt %s/%s): %s; sleeping %ss",
                    attempt + 1,
                    max_attempts,
                    e,
                    wait,
                )
                if attempt + 1 >= max_attempts:
                    break
                time.sleep(wait)

        raise RuntimeError(f"Gemini unavailable: {last_error}")


def fallback_notes(
    *,
    random_tapping: bool,
    points: int,
    max_points: int,
    language: str = "en",
    child_name: str = "",
) -> str:
    """Deterministic English template notes when Gemini is unavailable."""
    who = (child_name or "").strip() or "This child"
    if random_tapping:
        return (
            f"{who} tapped very fast today, "
            "let's try playing slowly together next time."
        )
    if points <= 0:
        return f"{who} is ready to try again together next time."
    if points >= max_points:
        return f"{who} showed thoughtful choices from start to finish."
    return f"{who} reached for a tempting choice first, then made a kind choice."


def fallback_report(
    *,
    child_name: str,
    patterns: dict[str, Any],
    language: str = "en",
) -> dict[str, Any]:
    """Deterministic English template report when Gemini is unavailable."""
    totals = patterns.get("totals") or {}
    learning = totals.get("learning_games", 0)
    random_n = patterns.get("random_tapping_count", 0)
    most_missed = patterns.get("most_frequently_missed")
    presence = patterns.get("action_presence") or {}

    if learning == 0:
        summary = (
            f"There is not enough play yet this week for {child_name}. "
            "A few short games will help us see progress."
        )
        wins: list[str] = []
        working_on = ["getting started with short, calm play sessions"]
        home_challenge = f"Ask {child_name} to share a small snack with someone at home today."
        next_focus = "start with easy sharing games"
    else:
        # Prefer a concrete share-style statistic when available from good_actions_done
        share_key = None
        for key in presence:
            if "share" in key.lower():
                share_key = key
                break
        if share_key:
            done = presence[share_key]["done"]
            attempts = presence[share_key]["attempts"]
            summary = f"{child_name} shared in {done} of {attempts} games."
        elif patterns.get("trend") == "improving":
            summary = f"{child_name} grew steadily from the first day to the last day."
        elif patterns.get("trend") == "declining":
            summary = f"{child_name} needs a little extra practice compared with earlier this week."
        else:
            summary = (
                f"{child_name} played {learning} learning game"
                f"{'s' if learning != 1 else ''} this week"
                f"{' with steady effort' if patterns.get('trend') == 'steady' else ''}."
            )

        wins = []
        for action, stats in presence.items():
            if stats["done"] > 0:
                wins.append(f"Practiced {action.replace('_', ' ')} in {stats['done']} game(s)")
        if not wins:
            if patterns.get("trend") == "improving" and not presence:
                wins = [f"{child_name} grew steadily from the first day to the last day."]
            else:
                wins = ["Showed up to practice"]

        working_on = []
        if most_missed:
            working_on.append(f"Remembering to {most_missed.replace('_', ' ')}")
        wrong = patterns.get("most_frequent_wrong")
        if wrong:
            working_on.append(f"Pausing before {wrong.replace('_', ' ')}")
        if not working_on:
            working_on = ["Keeping a calm pace while playing"]

        if random_n > 0:
            # Mention gently at most once — folded into working_on only if empty space in summary
            summary = summary.rstrip(".") + "; a few games were played very fast."

        home_challenge = f"Ask {child_name} to share a snack with a sibling or friend today."
        next_focus = (
            f"practice {most_missed.replace('_', ' ')}" if most_missed else "practice sharing before grabbing"
        )

    return {
        "mode": "report",
        "summary": summary,
        "wins": wins,
        "working_on": working_on,
        "home_challenge": home_challenge,
        "next_focus_for_coach": next_focus,
    }
