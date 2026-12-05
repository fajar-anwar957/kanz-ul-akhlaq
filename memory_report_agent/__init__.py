"""Memory and Report Agent — scores play, remembers progress, writes parent reports."""

from .agent import handle, handle_json
from .memory import MemoryStore, get_coach_hints

__all__ = ["handle", "handle_json", "MemoryStore", "get_coach_hints"]
__version__ = "1.0.0"
