"""Parsing tests only — never call the real vision API."""

from __future__ import annotations

import base64

from unique_task_verifier.agent import (
    FALLBACK_ALMOST,
    UNCLEAR_MESSAGE,
    decode_image_base64,
    parse_verifier_reply,
    verify_task,
)


def test_parse_verified_true():
    out = parse_verifier_reply(
        '{"verified": true, "message": "MashaAllah — the plants look watered!"}'
    )
    assert out["verified"] is True
    assert "watered" in out["message"].lower() or "mashaallah" in out["message"].lower()


def test_parse_verified_false_encouraging():
    out = parse_verifier_reply(
        '{"verified": false, "message": "Almost! Can you show the plants after watering?"}'
    )
    assert out["verified"] is False
    assert "almost" in out["message"].lower()


def test_parse_fenced_json():
    text = """```json
{"verified": true, "message": "Great job watering!"}
```"""
    out = parse_verifier_reply(text)
    assert out["verified"] is True
    assert "watering" in out["message"].lower() or "great" in out["message"].lower()


def test_parse_string_bool_and_missing_message():
    out = parse_verifier_reply(
        '{"verified": "yes"}',
        task_title="Water the plants",
    )
    assert out["verified"] is True
    assert out["message"]
    assert "plant" in out["message"].lower() or "task" in out["message"].lower()


def test_parse_unclear_garbage():
    out = parse_verifier_reply("sorry I cannot help")
    assert out["verified"] is False
    assert out["message"] == UNCLEAR_MESSAGE


def test_parse_empty():
    out = parse_verifier_reply("")
    assert out["verified"] is False
    assert out["message"] == UNCLEAR_MESSAGE


def test_parse_result_done_alias():
    out = parse_verifier_reply(
        '{"result": "done", "child_message": "Lovely work!"}',
        task_title="Tidy your bedroom",
    )
    assert out["verified"] is True
    assert "lovely" in out["message"].lower()


def test_parse_result_unclear_alias():
    out = parse_verifier_reply('{"result": "unclear"}', task_title="Water the plants")
    assert out["verified"] is False
    assert "plant" in out["message"].lower() or out["message"] == FALLBACK_ALMOST


def test_decode_data_url():
    tiny = base64.b64encode(b"fake-png-bytes").decode("ascii")
    raw, ctype = decode_image_base64(f"data:image/png;base64,{tiny}")
    assert raw == b"fake-png-bytes"
    assert ctype == "image/png"


def test_verify_task_rejects_empty_image_without_api():
    out = verify_task("Water the plants", "")
    assert out["verified"] is False
    assert "photo" in out["message"].lower()
