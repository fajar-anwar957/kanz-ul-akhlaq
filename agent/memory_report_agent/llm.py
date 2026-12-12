"""Shared-LLM wrapper (keeps GeminiClient name for existing call sites/tests)."""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from pathlib import Path
from typing import Any, Optional, Type, TypeVar

from dotenv import load_dotenv
from pydantic import BaseModel, ValidationError

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

TEMPERATURE = 0.2

_fence_re = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE | re.MULTILINE)

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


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


def strip_json_fences(text: str) -> str:
    """Remove accidental ```json fences before parsing."""
    if not text:
        return ""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = _fence_re.sub("", cleaned).strip()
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
    """Thin wrapper around shared.llm.ask_llm (name kept for compatibility)."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
    ) -> None:
        load_env()
        self.api_key = (
            api_key
            or os.getenv("GROQ_API_KEY")
            or os.getenv("XAI_API_KEY")
            or os.getenv("GEMINI_API_KEY")
            or ""
        )
        self.model = (
            model
            or os.getenv("GROQ_MODEL")
            or os.getenv("XAI_MODEL")
            or os.getenv("GEMINI_MODEL")
            or ""
        )

    @property
    def available(self) -> bool:
        return bool(self.api_key)

    def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: Type[T],
        temperature: float = TEMPERATURE,
        max_attempts: int = 3,
        parse_retries: int = 2,
    ) -> T:
        """Call shared LLM in JSON mode and validate with a Pydantic schema."""
        from shared.llm import ask_llm

        del max_attempts, parse_retries  # retries live inside ask_llm
        try:
            text = ask_llm(
                system,
                user,
                json_mode=True,
                temperature=temperature,
                agent_name="khadija_memory",
                model=self.model or None,
            )
            data = parse_json_text(text)
            return schema.model_validate(data)
        except (json.JSONDecodeError, ValidationError) as e:
            raise RuntimeError(f"LLM unavailable or returned invalid JSON: {e}") from e
        except Exception as e:
            raise RuntimeError(f"LLM unavailable or returned invalid JSON: {e}") from e

    def generate_text(
        self,
        *,
        system: str,
        user: str,
        temperature: float = 0.4,
        max_attempts: int = 3,
    ) -> str:
        """Call shared LLM for plain text (interactive Q&A)."""
        from shared.llm import ask_llm

        del max_attempts
        try:
            text = ask_llm(
                system,
                user,
                json_mode=False,
                temperature=temperature,
                agent_name="khadija_memory",
                model=self.model or None,
            ).strip()
            if not text:
                raise RuntimeError("empty LLM response")
            return text
        except Exception as e:
            raise RuntimeError(f"LLM unavailable: {e}") from e


def fallback_notes(
    *,
    random_tapping: bool,
    points: int,
    max_points: int,
    language: str = "en",
    child_name: str = "",
) -> str:
    """Deterministic English template notes when LLM is unavailable."""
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
    """Deterministic English template report when LLM is unavailable."""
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
