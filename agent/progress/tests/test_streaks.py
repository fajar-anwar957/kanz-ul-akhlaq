"""Streak rules: first day, consecutive days, a missed day, same-day duplicate."""

from __future__ import annotations

from datetime import date, timedelta

from progress.streaks import next_streak


def test_first_day_starts_at_one() -> None:
    played = date(2026, 3, 1)
    current, best, last, changed = next_streak(0, 0, None, played)
    assert changed is True
    assert current == 1
    assert best == 1
    assert last == played


def test_consecutive_days_grow_the_streak() -> None:
    first = date(2026, 3, 1)
    current, best, last, _changed = next_streak(0, 0, None, first)
    current, best, last, changed = next_streak(current, best, last, first + timedelta(days=1))
    assert changed is True
    assert current == 2
    assert best == 2
    assert last == first + timedelta(days=1)


def test_missed_day_resets_current_and_keeps_best() -> None:
    first = date(2026, 3, 1)
    current, best, last = 0, 0, None
    for offset in range(5):
        current, best, last, _changed = next_streak(current, best, last, first + timedelta(days=offset))
    assert current == 5
    assert best == 5
    # Day 6 is missing; the next play is day 7.
    current, best, last, changed = next_streak(current, best, last, first + timedelta(days=6))
    assert changed is True
    assert current == 1
    assert best == 5


def test_same_day_duplicate_does_not_change_the_streak() -> None:
    played = date(2026, 3, 1)
    current, best, last, _changed = next_streak(0, 0, None, played)
    again_current, again_best, again_last, changed = next_streak(current, best, last, played)
    assert changed is False
    assert again_current == 1
    assert again_best == 1
    assert again_last == played
