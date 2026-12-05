"""Score mode: deterministic points + LLM for matching and kind notes."""

from __future__ import annotations

import logging
import re
from typing import Any, Optional

from . import prompts
from .llm import GeminiClient, fallback_notes
from .schemas import (
    ActionMatchResult,
    NotesResult,
    ScoreRequest,
    ScoreResponse,
)
from .tapping import detect_random_tapping

logger = logging.getLogger(__name__)

_ACTION_STOP = frozenset(
    {"a", "an", "the", "to", "for", "with", "of", "in", "on", "and", "or", "i", "am", "is"}
)
_MANNER_DURATION_RE = re.compile(
    r"\b(for a moment|carefully|with kindness|took time|took a moment|thoughtfully)\b",
    re.IGNORECASE,
)
_COMPARE_RE = re.compile(r"\b(better than|worse than|compared to)\b", re.IGNORECASE)


def _exact_map_actions(
    play_actions: list[str],
    recipe_ids: set[str],
) -> dict[str, str]:
    """Map log actions that exactly match a recipe id (case-insensitive)."""
    lower_map = {rid.lower(): rid for rid in recipe_ids}
    mapping: dict[str, str] = {}
    for action in play_actions:
        key = action.lower().strip()
        if key in lower_map:
            mapping[action] = lower_map[key]
        elif action in recipe_ids:
            mapping[action] = action
    return mapping


def _llm_match_actions(
    client: Optional[GeminiClient],
    play_actions: list[str],
    good_ids: list[str],
    wrong_ids: list[str],
    descriptions: dict[str, str],
) -> dict[str, str]:
    """Use LLM only for unmatched free-form actions."""
    if client is None or not client.available:
        return {}

    unmatched = [a for a in play_actions if a not in good_ids and a not in wrong_ids
                 and a.lower() not in {g.lower() for g in good_ids}
                 and a.lower() not in {w.lower() for w in wrong_ids}]
    if not unmatched:
        return {}

    user = (
        "Match each play-log action to a recipe action id when they mean the same thing.\n"
        f"Good recipe ids: {good_ids}\n"
        f"Wrong recipe ids: {wrong_ids}\n"
        f"Descriptions: {descriptions}\n"
        f"Play-log actions to match: {unmatched}\n"
        'Return JSON: {"matches": [{"log_action": "...", "recipe_id": "..."}]}'
    )
    try:
        result = client.generate_json(
            system=prompts.SCORE_MATCH_SYSTEM,
            user=user,
            schema=ActionMatchResult,
        )
        allowed = set(good_ids) | set(wrong_ids)
        mapping: dict[str, str] = {}
        for item in result.matches:
            log_a = (item.get("log_action") or "").strip()
            rid = (item.get("recipe_id") or "").strip()
            if log_a and rid and rid in allowed:
                mapping[log_a] = rid
        return mapping
    except Exception as e:
        logger.warning("Action matching LLM failed, using exact matches only: %s", e)
        return {}


def _action_cues(action_id: str) -> list[str]:
    parts = [
        p
        for p in action_id.lower().split("_")
        if p and p not in _ACTION_STOP and len(p) >= 3
    ]
    return parts or [action_id.lower().replace("_", "")]


def _first_action_mention(notes_lower: str, action_id: str) -> int:
    """Index of the first cue for this action in the note, or -1."""
    cues = _action_cues(action_id)
    # Prefer the first part (usually the verb); fall back to later parts for soft wording
    for cue in cues:
        pos = notes_lower.find(cue)
        if pos >= 0:
            return pos
    return -1


def _note_wrong_before_earlier_good(
    notes: str,
    log_order: list[str],
    good_ids: set[str],
    wrong_ids: set[str],
) -> bool:
    """True if a wrong action is mentioned before a good action that came earlier in the log."""
    lower = (notes or "").lower()
    for i, earlier in enumerate(log_order):
        if earlier not in good_ids:
            continue
        pos_g = _first_action_mention(lower, earlier)
        if pos_g < 0:
            continue
        for later in log_order[i + 1 :]:
            if later not in wrong_ids:
                continue
            pos_w = _first_action_mention(lower, later)
            if pos_w >= 0 and pos_w < pos_g:
                return True
    return False


def _write_notes(
    client: Optional[GeminiClient],
    *,
    language: str,
    random_tapping: bool,
    points: int,
    max_points: int,
    good_done: list[str],
    missed: list[str],
    wrong: list[str],
    child_id: str = "",
    log_order: list[str] | None = None,
    good_ids: set[str] | None = None,
    wrong_ids: set[str] | None = None,
    descriptions: dict[str, str] | None = None,
) -> str:
    child_name = (child_id or "").strip().capitalize()
    if client is None or not client.available:
        logger.warning("Notes fallback: Gemini client unavailable")
        return fallback_notes(
            random_tapping=random_tapping,
            points=points,
            max_points=max_points,
            language=language,
            child_name=child_name,
        )

    order = list(log_order or [])
    goods = set(good_ids or good_done)
    wrongs = set(wrong_ids or wrong)
    desc = descriptions or {}
    facts = {
        "language": language,
        "child_id": child_id,
        "child_name": child_name,
        "random_tapping": random_tapping,
        "points": points,
        "max_points": max_points,
        "play_log_order": order,
        "good_actions_done": good_done,
        "missed": missed,
        "wrong_actions": wrong,
        "action_descriptions": {a: desc[a] for a in order if a in desc},
    }
    base_user = (
        "Write one kind parent-facing notes sentence from these facts only.\n"
        "Follow play_log_order exactly when mentioning actions.\n"
        f"{facts}"
    )
    for attempt in range(2):
        user = base_user
        if attempt > 0:
            user = (
                base_user
                + "\n\nRETRY: Keep action order exactly as play_log_order. "
                "Never mention a later wrong action before an earlier good action. "
                "Do not add manner/duration words (for a moment, carefully, with kindness, took time). "
                "Do not compare the child with anyone."
            )
        try:
            result = client.generate_json(
                system=prompts.SCORE_NOTES_SYSTEM,
                user=user,
                schema=NotesResult,
            )
            notes = (result.notes or "").strip()
            if not notes:
                logger.warning("Notes LLM attempt %s returned empty notes", attempt + 1)
                continue
            if _note_wrong_before_earlier_good(notes, order, goods, wrongs):
                logger.warning(
                    "Notes LLM attempt %s rejected by order validator: %r",
                    attempt + 1,
                    notes,
                )
                raise ValueError("wrong action mentioned before earlier good action")
            if _MANNER_DURATION_RE.search(notes):
                raise ValueError("invented manner/duration wording in notes")
            if _COMPARE_RE.search(notes):
                raise ValueError("comparison wording in notes")
            return notes
        except Exception as e:
            logger.warning("Notes LLM attempt %s failed: %s", attempt + 1, e)

    logger.warning("Notes fallback: using named template after LLM/validator failures")
    # Do not use the "tempting choice first" template when a good action came before a wrong one
    for i, action in enumerate(order):
        if action in goods and any(later in wrongs for later in order[i + 1 :]):
            return f"{child_name} made a kind choice today."
    return fallback_notes(
        random_tapping=random_tapping,
        points=points,
        max_points=max_points,
        language=language,
        child_name=child_name,
    )


def score_play(
    request: ScoreRequest,
    client: Optional[GeminiClient] = None,
) -> ScoreResponse:
    """Compute a score. Code decides points; LLM only helps match + notes."""
    recipe = request.recipe
    good_by_id = {g.id: g for g in recipe.good_actions}
    wrong_ids = {w.id for w in recipe.wrong_actions}
    good_ids = set(good_by_id.keys())
    all_ids = good_ids | wrong_ids

    play_entries = [
        {"action": e.action, "timestamp_ms": e.timestamp_ms}
        for e in request.play_log
    ]
    play_actions = [e["action"] for e in play_entries]

    # Deterministic random-tapping check on raw (and later remapped) actions
    random = detect_random_tapping(
        play_entries,
        expected_order=recipe.expected_order,
        known_good_ids=list(good_ids),
        known_wrong_ids=list(wrong_ids),
    )

    # Map free-form actions -> recipe ids
    mapping = _exact_map_actions(play_actions, all_ids)
    descriptions = {
        **{g.id: g.description for g in recipe.good_actions},
        **{w.id: w.description for w in recipe.wrong_actions},
    }
    if not random:
        mapping.update(
            _llm_match_actions(
                client,
                play_actions,
                list(good_ids),
                list(wrong_ids),
                descriptions,
            )
        )

    mapped_sequence: list[str] = []
    for action in play_actions:
        mapped_sequence.append(mapping.get(action, action))

    # Re-check random tapping with mapped ids if mapping changed anything
    if mapping and not random:
        remapped_log = [
            {"action": mapped_sequence[i], "timestamp_ms": play_entries[i]["timestamp_ms"]}
            for i in range(len(play_entries))
        ]
        random = detect_random_tapping(
            remapped_log,
            expected_order=recipe.expected_order,
            known_good_ids=list(good_ids),
            known_wrong_ids=list(wrong_ids),
        )

    if random:
        good_done: list[str] = []
        points = 0
        # Still list wrong actions that appear, and all goods as missed
        wrong_done = []
        seen_wrong: set[str] = set()
        for a in mapped_sequence:
            if a in wrong_ids and a not in seen_wrong:
                wrong_done.append(a)
                seen_wrong.add(a)
        missed = [g.id for g in recipe.good_actions]
    else:
        # Credit each good action at most once, only if present in the log
        done_set: set[str] = set()
        good_done = []
        for a in mapped_sequence:
            if a in good_by_id and a not in done_set:
                good_done.append(a)
                done_set.add(a)

        points = sum(good_by_id[a].points for a in good_done)
        points = max(0, min(points, recipe.max_points))

        missed = [g.id for g in recipe.good_actions if g.id not in done_set]

        wrong_done = []
        seen_wrong = set()
        for a in mapped_sequence:
            if a in wrong_ids and a not in seen_wrong:
                wrong_done.append(a)
                seen_wrong.add(a)

    log_order: list[str] = []
    seen_order: set[str] = set()
    for a in mapped_sequence:
        if a in all_ids and a not in seen_order:
            log_order.append(a)
            seen_order.add(a)

    notes = _write_notes(
        client,
        language=request.language,
        random_tapping=random,
        points=points,
        max_points=recipe.max_points,
        good_done=good_done,
        missed=missed,
        wrong=wrong_done,
        child_id=request.child_id,
        log_order=log_order,
        good_ids=good_ids,
        wrong_ids=wrong_ids,
        descriptions=descriptions,
    )

    return ScoreResponse(
        mode="score",
        points=points,
        max_points=recipe.max_points,
        good_actions_done=good_done,
        missed=missed,
        wrong_actions=wrong_done,
        random_tapping=random,
        notes=notes,
    )


def score_to_memory_kwargs(request: ScoreRequest, result: ScoreResponse) -> dict[str, Any]:
    return {
        "child_id": request.child_id,
        "date": request.date,
        "game_id": request.game_id,
        "points": result.points,
        "max_points": result.max_points,
        "good_actions_done": result.good_actions_done,
        "missed": result.missed,
        "wrong_actions": result.wrong_actions,
        "random_tapping": result.random_tapping,
        "notes": result.notes,
    }
