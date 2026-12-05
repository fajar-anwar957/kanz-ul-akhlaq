"""Pytest suite for the Memory and Report Agent."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from memory_report_agent.agent import handle
from memory_report_agent.llm import (
    GeminiClient,
    fallback_notes,
    parse_json_text,
    strip_json_fences,
)
from memory_report_agent.memory import MemoryStore, analyze_patterns, get_coach_hints
from memory_report_agent.schemas import NotesResult, ScoreResponse
from memory_report_agent.tapping import detect_random_tapping

from .conftest import MockGeminiClient

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"


# --- 1. Biscuit example ---


def test_biscuit_score_pick_box_then_share(biscuit_request, tmp_store, mock_client):
    result = handle(biscuit_request, store=tmp_store, client=mock_client)
    assert result["mode"] == "score"
    assert result["points"] == 5
    assert result["max_points"] == 10
    assert result["good_actions_done"] == ["share"]
    assert "give" in result["missed"]
    assert result["wrong_actions"] == ["grab_box"]
    assert result["random_tapping"] is False
    assert "bad" not in result["notes"].lower()
    assert "fail" not in result["notes"].lower()
    assert result["notes"]  # kind note present


# --- 2. Random tapping ---


def test_random_tapping_zero_points(tmp_store):
    play_log = [
        {"action": f"tap_{i}", "timestamp_ms": i * 300}
        for i in range(10)
    ]
    request = {
        "mode": "score",
        "child_id": "sara",
        "game_id": "biscuit_game",
        "date": "2025-01-11",
        "language": "en",
        "recipe": {
            "max_points": 10,
            "good_actions": [
                {"id": "share", "description": "Share", "points": 5},
                {"id": "give", "description": "Give", "points": 5},
            ],
            "wrong_actions": [{"id": "grab_box", "description": "Grab box"}],
            "expected_order": ["share", "give"],
        },
        "play_log": play_log,
    }
    client = MockGeminiClient(
        notes="Today was a lot of fast tapping, let's try playing slowly together next time."
    )
    result = handle(request, store=tmp_store, client=client)
    assert result["random_tapping"] is True
    assert result["points"] == 0
    assert result["good_actions_done"] == []
    assert detect_random_tapping(play_log, expected_order=["share", "give"]) is True


# --- 3. Points integrity ---


def test_points_only_for_logged_actions_and_capped(tmp_store, mock_client):
    request = {
        "mode": "score",
        "child_id": "sara",
        "game_id": "biscuit_game",
        "date": "2025-01-12",
        "language": "en",
        "recipe": {
            "max_points": 10,
            "good_actions": [
                {"id": "share", "description": "Share", "points": 5},
                {"id": "give", "description": "Give", "points": 5},
                {"id": "wave", "description": "Wave", "points": 5},
            ],
            "wrong_actions": [],
            "expected_order": ["share", "give", "wave"],
        },
        # Only share appears — must not invent give/wave credit
        "play_log": [{"action": "share", "timestamp_ms": 2000}],
    }
    result = handle(request, store=tmp_store, client=mock_client)
    assert result["points"] == 5
    assert result["good_actions_done"] == ["share"]
    assert set(result["missed"]) == {"give", "wave"}
    assert result["points"] <= result["max_points"]
    assert result["points"] >= 0

    # Cap: even if points would sum over max
    request2 = {
        **request,
        "date": "2025-01-13",
        "recipe": {
            "max_points": 8,
            "good_actions": [
                {"id": "share", "description": "Share", "points": 5},
                {"id": "give", "description": "Give", "points": 5},
            ],
            "wrong_actions": [],
            "expected_order": ["share", "give"],
        },
        "play_log": [
            {"action": "share", "timestamp_ms": 1000},
            {"action": "give", "timestamp_ms": 4000},
        ],
    }
    result2 = handle(request2, store=tmp_store, client=mock_client)
    assert result2["points"] == 8
    assert result2["points"] <= 8


# --- 4. Weekly report ---


def test_report_sara_shared_4_of_5(tmp_store):
    report_req = json.loads((EXAMPLES / "sample_report.json").read_text(encoding="utf-8"))
    # Ensure share appears in 4 of 5 learning games (already true in sample)
    client = MockGeminiClient(
        report={
            "summary": "Sara shared in 4 of 5 games.",
            "wins": ["Shared in most games this week"],
            "working_on": ["Remembering to give as well as share"],
            "home_challenge": "Ask her to share her snack with her brother.",
            "next_focus_for_coach": "practice sharing before grabbing",
        }
    )
    result = handle(report_req, store=tmp_store, client=client)
    assert result["mode"] == "report"
    assert "4 of 5" in result["summary"] or "4/5" in result["summary"]
    assert isinstance(result["home_challenge"], str) and result["home_challenge"].strip()
    # Exactly one home challenge field (string, not a list of many)
    assert "\n" not in result["home_challenge"].strip() or result["home_challenge"].count(".") <= 2

    blob = json.dumps(result).lower()
    for banned in ("other children", "average", "peers", "kids her age", "other kids"):
        assert banned not in blob


def test_report_fallback_mentions_4_of_5_without_llm(tmp_store):
    """Even without LLM, template report uses pattern numbers for share."""
    report_req = json.loads((EXAMPLES / "sample_report.json").read_text(encoding="utf-8"))
    client = MockGeminiClient(unavailable=True)
    result = handle(report_req, store=tmp_store, client=client)
    assert result["mode"] == "report"
    assert "4 of 5" in result["summary"]
    assert result["home_challenge"]
    blob = json.dumps(result).lower()
    assert "other children" not in blob
    assert "average" not in blob
    assert "peers" not in blob


# --- 5. Invalid LLM JSON -> retry -> fallback ---


def test_invalid_llm_json_retries_then_fallback(tmp_store):
    biscuit = json.loads((EXAMPLES / "sample_score.json").read_text(encoding="utf-8"))
    # Client always fails JSON → scoring should use fallback notes
    client = MockGeminiClient(fail_json_times=10)
    result = handle(biscuit, store=tmp_store, client=client)
    assert result["mode"] == "score"
    assert result["points"] == 5
    ScoreResponse.model_validate(result)
    assert result["notes"] == fallback_notes(
        random_tapping=False,
        points=5,
        max_points=10,
        child_name=biscuit.get("child_id", "").capitalize(),
    )


def test_gemini_client_retries_invalid_json_then_raises():
    client = GeminiClient(api_key="fake", model="mock-model")

    bad = MagicMock()
    bad.text = "NOT JSON {{"

    with patch.object(client, "_get_client") as get_client:
        models = MagicMock()
        models.generate_content.return_value = bad
        get_client.return_value.models = models

        with pytest.raises(RuntimeError):
            client.generate_json(
                system="sys",
                user="user",
                schema=NotesResult,
                max_attempts=1,
                parse_retries=2,
            )
        # 1 initial + 2 parse retries = 3 calls
        assert models.generate_content.call_count == 3


def test_strip_json_fences():
    raw = '```json\n{"notes": "hello"}\n```'
    assert parse_json_text(raw) == {"notes": "hello"}
    assert strip_json_fences(raw).startswith("{")


# --- 6. Memory save/load + pattern analysis ---


def test_memory_saves_and_pattern_most_missed(tmp_store, mock_client, biscuit_request):
    handle(biscuit_request, store=tmp_store, client=mock_client)

    # Second session: miss share, do give
    req2 = {
        **biscuit_request,
        "date": "2025-01-11",
        "play_log": [{"action": "give", "timestamp_ms": 2000}],
    }
    handle(req2, store=tmp_store, client=mock_client)

    # Third: miss share again
    req3 = {
        **biscuit_request,
        "date": "2025-01-12",
        "play_log": [{"action": "give", "timestamp_ms": 2500}],
    }
    handle(req3, store=tmp_store, client=mock_client)

    sessions = tmp_store.get_sessions("sara", "2025-01-10", "2025-01-12")
    assert len(sessions) == 3

    patterns = analyze_patterns(sessions)
    assert patterns["most_frequently_missed"] == "share"

    hints = get_coach_hints("sara", store=tmp_store)
    assert isinstance(hints, list)
    assert 1 <= len(hints) <= 2


# --- 7. Output always valid JSON, no extra text ---


def test_output_always_valid_json_object(biscuit_request, tmp_store, mock_client):
    result = handle(biscuit_request, store=tmp_store, client=mock_client)
    text = json.dumps(result)
    parsed = json.loads(text)
    assert isinstance(parsed, dict)
    assert "mode" in parsed
    # No markdown fences in serialization
    assert "```" not in text


def test_bad_input_returns_json_error(tmp_store, mock_client):
    result = handle({"mode": "score"}, store=tmp_store, client=mock_client)
    assert result["mode"] == "error"
    assert "message" in result
    json.dumps(result)  # must serialize


def test_empty_week_gentle_report(tmp_store):
    req = {
        "mode": "report",
        "child_id": "omar",
        "parent_name": "Omar's father",
        "child_name": "Omar",
        "language": "en",
        "week_start": "2025-02-01",
        "week_end": "2025-02-07",
        "results": [],
    }
    client = MockGeminiClient(unavailable=True)
    result = handle(req, store=tmp_store, client=client)
    assert result["mode"] == "report"
    assert "not enough" in result["summary"].lower() or "enough play" in result["summary"].lower()
    assert result["home_challenge"]
