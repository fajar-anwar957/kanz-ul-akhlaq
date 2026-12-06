"""
adapter.py: connects your agent to the main assistant (router.py and main.py).

Keep this exact function: respond(message: str) -> str
You do NOT need to change this file.
"""

import json
import re

try:
    from .agent import run
except ImportError:          # when run directly, not as part of a package
    from agent import run


# Read difficulty and hero from the message, call run, drop private keys, return JSON.
def respond(message: str) -> str:
    """Takes one message, returns your agent's answer as JSON text."""
    lower = message.lower()
    difficulty = "easy"
    for level in ("easy", "medium", "hard"):
        if re.search(rf"\b{level}\b", lower):
            difficulty = level
    if re.search(r"\bmariyam\b", lower):
        hero_id = "hero_mariyam"
    elif re.search(r"\byusuf\b", lower):
        hero_id = "hero_yusuf"
    else:
        hero_id = "hero_yusuf"
    result = run(message, difficulty, hero_id)
    result.pop("_self_check_problems", None)
    return json.dumps(result, ensure_ascii=False, indent=2)
