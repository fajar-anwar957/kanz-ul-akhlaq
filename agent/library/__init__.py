"""Authored content library: episodes + verified hadith bank."""

from .loader import (
    adapt_library_episode,
    get_episode,
    get_hadith,
    list_episodes,
    load_library,
    pick_library_episode,
    strip_model_hadith_text,
)

__all__ = [
    "adapt_library_episode",
    "get_episode",
    "get_hadith",
    "list_episodes",
    "load_library",
    "pick_library_episode",
    "strip_model_hadith_text",
]
