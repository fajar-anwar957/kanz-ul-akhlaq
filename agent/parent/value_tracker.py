"""Score each Islamic value 0–100 from play events."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from parent.constants import (
    DELTA_ABANDON,
    DELTA_BAD,
    DELTA_FINISH,
    DELTA_GOOD,
    DELTA_HINT,
    VALUE_KEYS,
    VALUE_LABELS,
)
from parent.store import ensure_value_state, save_value_state

# Heuristic keyword → value + polarity
_GOOD_HINTS: list[tuple[str, str]] = [
    ("truth", "honesty"),
    ("honest", "honesty"),
    ("admit", "honesty"),
    ("wallet", "honesty"),
    ("tell ammi", "honesty"),
    ("respect", "respect_for_elders"),
    ("salaam", "respect_for_elders"),
    ("dada", "respect_for_elders"),
    ("dadi", "respect_for_elders"),
    ("kind", "kindness"),
    ("comfort", "kindness"),
    ("share", "sharing"),
    ("half", "sharing"),
    ("help", "helping"),
    ("carry", "helping"),
    ("wait", "patience"),
    ("patient", "patience"),
    ("promise", "keeping_promises"),
    ("return", "keeping_promises"),
    ("tidy", "cleanliness"),
    ("clean", "cleanliness"),
    ("bin", "cleanliness"),
    ("thank", "gratitude"),
    ("shukr", "gratitude"),
    ("animal", "kindness_to_animals"),
    ("billu", "kindness_to_animals"),
    ("cat", "kindness_to_animals"),
    ("safe", "staying_safe"),
    ("stranger", "staying_safe"),
]

_BAD_HINTS: list[tuple[str, str]] = [
    ("lie", "honesty"),
    ("hide", "honesty"),
    ("blame", "honesty"),
    ("dishonest", "honesty"),
    ("ignore", "kindness"),
    ("rude", "respect_for_elders"),
    ("shout", "respect_for_elders"),
    ("keep all", "sharing"),
    ("refuse", "sharing"),
    ("walk away", "helping"),
    ("push", "patience"),
    ("forget", "keeping_promises"),
    ("leave mess", "cleanliness"),
    ("splash", "kindness_to_animals"),
    ("kick", "kindness_to_animals"),
    ("follow stranger", "staying_safe"),
    ("secret place", "staying_safe"),
]


def _clamp(n: int) -> int:
    return max(0, min(100, int(n)))


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _guess_value_from_text(text: str) -> tuple[str | None, int]:
    low = (text or "").lower()
    for needle, value in _BAD_HINTS:
        if needle in low:
            return value, DELTA_BAD
    for needle, value in _GOOD_HINTS:
        if needle in low:
            return value, DELTA_GOOD
    return None, 0


def _apply_change(
    state: dict[str, Any],
    value: str,
    delta: int,
    reason: str,
    *,
    recipe_id: str | None = None,
    event_type: str | None = None,
) -> dict[str, Any] | None:
    if value not in VALUE_KEYS or delta == 0:
        return None
    scores = state.setdefault("scores", {})
    before = int(scores.get(value, 50))
    after = _clamp(before + delta)
    if after == before and delta != 0:
        # Still record if at floor/ceiling with attempted change
        pass
    scores[value] = after
    entry = {
        "at": _now(),
        "value": value,
        "label": VALUE_LABELS.get(value, value),
        "before": before,
        "after": after,
        "delta": after - before,
        "reason": reason,
        "recipe_id": recipe_id,
        "event_type": event_type,
    }
    state.setdefault("history", []).append(entry)
    # Keep history bounded
    if len(state["history"]) > 500:
        state["history"] = state["history"][-500:]
    return entry


def score_events(
    child_id: str,
    events: list[Any],
    *,
    recipe_id: str | None = None,
    recipe_value: str | None = None,
) -> list[dict[str, Any]]:
    """Update value scores from a batch of play events. Returns change records."""
    state = ensure_value_state(child_id)
    changes: list[dict[str, Any]] = []
    primary = recipe_value if recipe_value in VALUE_KEYS else None

    for ev in events:
        if not isinstance(ev, dict):
            continue
        etype = str(ev.get("type") or ev.get("event") or "").lower()
        text_bits = " ".join(
            str(ev.get(k) or "")
            for k in ("choice_id", "choice", "text", "option", "label", "detail", "target")
        )
        points = ev.get("points")
        try:
            pts = int(points) if points is not None else None
        except (TypeError, ValueError):
            pts = None

        if etype in ("hint", "hint_used"):
            value = primary or "patience"
            ch = _apply_change(
                state,
                value,
                DELTA_HINT,
                "Used a hint during the story.",
                recipe_id=recipe_id,
                event_type=etype or "hint",
            )
            if ch:
                changes.append(ch)
            continue

        if etype in ("choice_made", "choice", "option"):
            guessed, delta = _guess_value_from_text(text_bits)
            value = guessed or primary or "kindness"
            if pts is not None:
                if pts > 0:
                    delta = DELTA_GOOD if delta >= 0 else abs(DELTA_GOOD)
                elif pts < 0:
                    delta = DELTA_BAD
                else:
                    delta = delta or 0
            elif delta == 0:
                # Neutral choice text — small positive on story value
                delta = 4 if primary else 0
                value = primary or value
            reason = f"Chose “{(text_bits or 'an option').strip()[:80]}”."
            if delta < 0:
                reason = f"Chose a weaker option: “{(text_bits or 'an option').strip()[:80]}”."
            ch = _apply_change(
                state, value, delta, reason, recipe_id=recipe_id, event_type=etype
            )
            if ch:
                changes.append(ch)
            continue

        if etype in ("action", "hero_action", "spot", "interact"):
            guessed, delta = _guess_value_from_text(text_bits)
            value = guessed or primary
            if value and delta:
                ch = _apply_change(
                    state,
                    value,
                    delta,
                    f"Action: {(text_bits or etype).strip()[:80]}.",
                    recipe_id=recipe_id,
                    event_type=etype,
                )
                if ch:
                    changes.append(ch)
            elif value and pts and pts > 0:
                ch = _apply_change(
                    state,
                    value,
                    DELTA_GOOD // 2,
                    f"Helpful action in the story ({value.replace('_', ' ')}).",
                    recipe_id=recipe_id,
                    event_type=etype,
                )
                if ch:
                    changes.append(ch)

    save_value_state(state)
    return changes


def score_session_end(
    child_id: str,
    *,
    recipe_id: str | None = None,
    recipe_value: str | None = None,
    finished: bool = True,
    abandoned: bool = False,
    title: str | None = None,
) -> list[dict[str, Any]]:
    state = ensure_value_state(child_id)
    changes: list[dict[str, Any]] = []
    value = recipe_value if recipe_value in VALUE_KEYS else "kindness"
    label = (title or "the story").strip()
    if abandoned:
        ch = _apply_change(
            state,
            value,
            DELTA_ABANDON,
            f"Left “{label}” before finishing.",
            recipe_id=recipe_id,
            event_type="abandoned",
        )
        if ch:
            changes.append(ch)
    elif finished:
        ch = _apply_change(
            state,
            value,
            DELTA_FINISH,
            f"Finished “{label}” practising {VALUE_LABELS.get(value, value)}.",
            recipe_id=recipe_id,
            event_type="finished",
        )
        if ch:
            changes.append(ch)
    save_value_state(state)
    return changes


def recent_dishonest_streak(child_id: str, *, lookback: int = 8) -> int:
    """Count consecutive recent honesty decreases (for concern notifications)."""
    state = ensure_value_state(child_id)
    hist = list(state.get("history") or [])[-lookback:]
    streak = 0
    for entry in reversed(hist):
        if entry.get("value") == "honesty" and int(entry.get("delta") or 0) < 0:
            streak += 1
        else:
            break
    return streak
