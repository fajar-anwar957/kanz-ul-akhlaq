"""Turn the game generator toward an onboarded child's values.

Imported by the orchestrator. If this child was never onboarded, returns None
and the existing value picker is left alone.
"""

from __future__ import annotations

from progress.db import get_child
from progress.sessions import least_played_target
from progress.value_map import to_game_value


def preferred_game_value(child_id: str, menu_values: list[str]) -> str | None:
    """Menu value id to practise next, or None when this child is not tracked."""
    child = get_child(child_id)
    if not child:
        return None
    targets = [str(v) for v in (child.get("target_values") or [])]
    if not targets:
        return None
    ordered = sorted(targets, key=lambda value: (0 if to_game_value(value) in menu_values else 1))
    playable = [value for value in ordered if to_game_value(value) in menu_values]
    if not playable:
        return None
    chosen = least_played_target(child_id, playable)
    return to_game_value(chosen)
