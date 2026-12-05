"""Memory and Report Agent — main entry: handle(request) -> dict (JSON-serializable)."""

from __future__ import annotations

import json
import logging
from typing import Any, Optional

from pydantic import ValidationError

from .llm import GeminiClient
from .memory import MemoryStore, get_coach_hints
from .report import build_report
from .schemas import ErrorResponse, parse_request
from .scoring import score_play, score_to_memory_kwargs

logger = logging.getLogger(__name__)


def handle(
    request: dict,
    *,
    store: Optional[MemoryStore] = None,
    client: Optional[GeminiClient] = None,
    save: bool = True,
) -> dict:
    """Process a score or report request and return a JSON-ready dict.

    Never raises for bad input; returns {"mode":"error","message":"..."}.
    Logging only — callers/CLI print the final JSON.
    """
    try:
        parsed = parse_request(request)
    except (ValidationError, ValueError, TypeError) as e:
        err = ErrorResponse(message=str(e))
        return err.model_dump()

    store = store or MemoryStore()
    # client=None means "create default"; pass a mock in tests
    if client is None:
        client = GeminiClient()

    if parsed.mode == "score":
        result = score_play(parsed, client=client)
        if save:
            store.save_session(**score_to_memory_kwargs(parsed, result))
        return result.model_dump()

    if parsed.mode == "report":
        result = build_report(parsed, store=store, client=client)
        return result.model_dump()

    return ErrorResponse(message="unknown mode").model_dump()


def handle_json(text: str, **kwargs: Any) -> str:
    """Parse JSON text, handle, return JSON string only (no markdown)."""
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        return json.dumps(ErrorResponse(message=f"invalid JSON input: {e}").model_dump())
    return json.dumps(handle(data, **kwargs), ensure_ascii=False)


__all__ = ["handle", "handle_json", "get_coach_hints", "MemoryStore", "GeminiClient"]
