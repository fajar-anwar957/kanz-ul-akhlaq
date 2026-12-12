"""Streak rules for one behaviour value.

A completed game counts once per calendar day:
- same day already counted → no change
- last active was yesterday → current streak grows by 1
- otherwise (first day, or a gap) → current streak resets to 1
best_streak is always at least current_streak.
"""

from __future__ import annotations

from datetime import date, timedelta


def next_streak(
    current_streak: int,
    best_streak: int,
    last_active: date | None,
    played_on: date,
) -> tuple[int, int, date | None, bool]:
    """Apply one completed session.

    Returns (current_streak, best_streak, last_active, changed).
    `changed` is False when this calendar day was already counted.
    """
    current = int(current_streak or 0)
    best = int(best_streak or 0)
    if last_active == played_on:
        return current, best, last_active, False
    if last_active is not None and last_active == played_on - timedelta(days=1):
        current += 1
    else:
        current = 1
    best = max(best, current)
    return current, best, played_on, True
