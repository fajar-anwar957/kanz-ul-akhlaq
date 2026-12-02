"""
adapter.py: connects your agent to the main assistant (router.py and main.py).

Keep this exact function: respond(message: str) -> str
You do NOT need to change this file.
"""

import json

try:
    from .agent import run
except ImportError:          # when run directly, not as part of a package
    from agent import run


def respond(message: str) -> str:
    """Takes one message, returns your agent's answer as JSON text."""
    return json.dumps(run(message), ensure_ascii=False, indent=2)
