"""Connects Aneeqa's Spot agent to Gamist (test_agent.py / router)."""

from __future__ import annotations

import json

from .agent import run


def respond(message: str) -> str:
    """Gamist calls this function. Return your agent's answer as JSON text."""
    result = run(message)
    return json.dumps(result, ensure_ascii=False)
