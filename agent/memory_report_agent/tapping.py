"""Deterministic random-tapping detector.

Random tapping is decided in code, never by the LLM.
"""

from __future__ import annotations

from typing import Sequence

# Configurable thresholds
MIN_TAPS_FOR_RANDOM = 6
MAX_GAP_MS = 1000
# Fraction of consecutive gaps that must be under MAX_GAP_MS
FAST_GAP_RATIO = 0.6


def _follows_expected_order(
    action_ids: Sequence[str],
    expected_order: Sequence[str],
) -> bool:
    """True if the played sequence is a subsequence of expected_order (order preserved)."""
    if not expected_order or not action_ids:
        return False
    expected = list(expected_order)
    idx = 0
    for action in action_ids:
        while idx < len(expected) and expected[idx] != action:
            idx += 1
        if idx >= len(expected):
            return False
        idx += 1
    return True


def _is_sensible_sequence(
    action_ids: Sequence[str],
    expected_order: Sequence[str],
    known_good: set[str],
    known_wrong: set[str],
) -> bool:
    """A sequence is sensible if it follows expected order, or mostly touches known recipe actions in a short coherent path."""
    if expected_order and _follows_expected_order(action_ids, expected_order):
        return True

    known = known_good | known_wrong
    if not known:
        return False

    # Mostly recipe-related and not jumping wildly across many unique unrelated taps
    related = sum(1 for a in action_ids if a in known)
    if related / max(len(action_ids), 1) >= 0.7 and len(set(action_ids)) <= max(len(known), 3):
        # Check approximate order among good actions only
        goods_played = [a for a in action_ids if a in known_good]
        if not expected_order:
            return True
        if _follows_expected_order(goods_played, [a for a in expected_order if a in known_good]):
            return True
        # Still sensible if few unique actions and they are all known
        return len(set(action_ids) - known) == 0 and len(set(action_ids)) <= 4

    return False


def detect_random_tapping(
    play_log: Sequence[dict],
    *,
    expected_order: Sequence[str] | None = None,
    known_good_ids: Sequence[str] | None = None,
    known_wrong_ids: Sequence[str] | None = None,
    min_taps: int = MIN_TAPS_FOR_RANDOM,
    max_gap_ms: int = MAX_GAP_MS,
    fast_gap_ratio: float = FAST_GAP_RATIO,
) -> bool:
    """Return True if the play log looks like random fast tapping.

    Criteria (all must hold):
    1. At least `min_taps` taps
    2. Most consecutive gaps are under `max_gap_ms`
    3. Sequence is not a sensible recipe order / logical sequence
    """
    if len(play_log) < min_taps:
        return False

    timestamps = [int(e["timestamp_ms"]) for e in play_log]
    actions = [str(e["action"]) for e in play_log]

    gaps = [timestamps[i + 1] - timestamps[i] for i in range(len(timestamps) - 1)]
    if not gaps:
        return False

    fast_gaps = sum(1 for g in gaps if g < max_gap_ms)
    if fast_gaps / len(gaps) < fast_gap_ratio:
        return False

    expected = list(expected_order or [])
    good = set(known_good_ids or [])
    wrong = set(known_wrong_ids or [])

    if _is_sensible_sequence(actions, expected, good, wrong):
        return False

    return True
