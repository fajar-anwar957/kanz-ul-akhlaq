"""Shared fixtures for Memory and Report Agent tests."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Type, TypeVar

# Ensure Gamist root is on sys.path when pytest is started from this package.
_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from pydantic import BaseModel

from memory_report_agent.llm import GeminiClient
from memory_report_agent.memory import MemoryStore
from memory_report_agent.schemas import ActionMatchResult, NotesResult, ReportLLMResult

T = TypeVar("T", bound=BaseModel)

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"


class MockGeminiClient(GeminiClient):
    """Deterministic stand-in that never calls the network."""

    def __init__(
        self,
        *,
        notes: str = "Reached for the box first, then made a kind choice.",
        matches: list[dict[str, str]] | None = None,
        report: dict[str, Any] | None = None,
        fail_json_times: int = 0,
        unavailable: bool = False,
    ) -> None:
        super().__init__(api_key="test-key", model="mock")
        self._notes = notes
        self._matches = matches or []
        self._report = report
        self._fail_json_times = fail_json_times
        self._fail_remaining = fail_json_times
        self._unavailable = unavailable
        self.calls = 0

    @property
    def available(self) -> bool:
        return not self._unavailable

    def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: Type[T],
        temperature: float = 0.2,
        max_attempts: int = 3,
        parse_retries: int = 2,
    ) -> T:
        self.calls += 1
        if self._fail_remaining > 0:
            self._fail_remaining -= 1
            raise json.JSONDecodeError("mock invalid", "", 0)

        if schema is NotesResult:
            return schema.model_validate({"notes": self._notes})
        if schema is ActionMatchResult:
            return schema.model_validate({"matches": self._matches})
        if schema is ReportLLMResult:
            payload = self._report or {
                "summary": "Sara shared in 4 of 5 games.",
                "wins": ["Shared kindly in most games"],
                "working_on": ["Remembering to give as well as share"],
                "home_challenge": "Ask her to share her snack with her brother.",
                "next_focus_for_coach": "practice sharing before grabbing",
            }
            return schema.model_validate(payload)
        # Generic empty
        return schema.model_validate({})


@pytest.fixture
def tmp_store(tmp_path: Path) -> MemoryStore:
    return MemoryStore(db_path=tmp_path / "test_memory.db")


@pytest.fixture
def mock_client() -> MockGeminiClient:
    return MockGeminiClient()


@pytest.fixture
def biscuit_request() -> dict:
    return json.loads((EXAMPLES / "sample_score.json").read_text(encoding="utf-8"))
