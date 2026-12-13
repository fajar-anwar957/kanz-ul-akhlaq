"""Agentic behaviour: context, adaptation, photos, guardian, PDF, WhatsApp."""

from __future__ import annotations

import json
from datetime import date, datetime
from zoneinfo import ZoneInfo

import kids.store as store
from kids.adaptive import choose_method
from kids.checker import check_photo
from kids.context import gather_context
from kids.guardian import guard_text


class _Body:
    def __init__(self, payload: bytes):
        self._payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return self._payload


def test_choose_method_ladder():
    assert choose_method(3, 0, "normal") == "story"
    assert choose_method(3, 0, "story") == "easy"
    assert choose_method(3, 0, "easy") == "family"
    assert choose_method(3, 0, "family") == "family"
    assert choose_method(0, 3, "normal") == "harder"
    assert choose_method(1, 0, "normal") == "normal"


def test_weather_rain_and_timeout(monkeypatch):
    monkeypatch.setattr(
        "kids.context.urlopen",
        lambda *_a, **_k: _Body(b'{"current":{"temperature_2m":22,"precipitation":4,"weather_code":61}}'),
    )
    child = store.default_record("rain-child", name="Ayaan", family=["ammi", "dadi"], animals=["cat"])
    ctx = gather_context(child, date(2026, 12, 13), lat=32.18, lon=74.19, city="Gujranwala")
    assert ctx["weather"]["condition"] == "rain"
    assert any("rain in Gujranwala" in item["text"] for item in child["log"])

    def _boom(*_a, **_k):
        raise TimeoutError("slow")

    monkeypatch.setattr("kids.context.urlopen", _boom)
    calm = store.default_record("calm-child", name="Ayaan")
    missed = gather_context(calm, date(2026, 12, 13), lat=1, lon=2, city="Lahore")
    assert missed["weather"]["condition"] == "normal"
    assert missed["weather"]["ok"] is False


def test_photo_check_fallback_drops_bytes():
    child = store.default_record("photo-child", name="Ayaan")
    secret = "not-a-real-photo"
    result = check_photo(secret, "Water the plants", child)
    assert result["verdict"] == "yes"
    assert result["parent_can_confirm"] is True
    assert secret not in json.dumps(result)
    assert any(item["role"] == "Checker" for item in child["log"])


def test_guardian_blocks_a_link():
    child = store.default_record("guard-child", name="Ayaan")
    safe = guard_text("Go to http://example.com and see this", "story", child)
    assert "http" not in safe
    assert any(item["role"] == "Guardian" for item in child["log"])


def test_pdf_endpoint(client, sample_profile):
    res = client.get("/kids/report.pdf", params={"child_id": "test_child_1", "days": 7})
    assert res.status_code == 200
    assert res.content.startswith(b"%PDF")
    assert "application/pdf" in res.headers.get("content-type", "")


def test_whatsapp_dry_run_and_webhook(client, sample_profile, kids_dir, monkeypatch, tmp_path):
    import channels.whatsapp as wa

    monkeypatch.setenv("WHATSAPP_DRY_RUN", "1")
    monkeypatch.setenv("WHATSAPP_VERIFY_TOKEN", "kanz-test")
    monkeypatch.setattr(wa, "OUTBOX", tmp_path)
    monkeypatch.setattr(wa, "OUTPUT_DIR", kids_dir)
    monkeypatch.setattr("director.jobs.start_job", lambda *_a, **_k: "job")

    child = store.load_child("test_child_1")
    assert child is not None
    child["whatsapp"] = {
        "number": "923001112233",
        "consent": True,
        "stopped": False,
        "timezone": "Asia/Karachi",
    }
    store.save_child(child)

    verify = client.get(
        "/whatsapp/webhook",
        params={"hub.mode": "subscribe", "hub.verify_token": "kanz-test", "hub.challenge": "abc"},
    )
    assert verify.status_code == 200
    assert verify.text == "abc"

    posted = client.post(
        "/whatsapp/webhook",
        json={
            "entry": [
                {
                    "changes": [
                        {
                            "value": {
                                "messages": [
                                    {"from": "923001112233", "type": "text", "text": {"body": "He told a lie today"}}
                                ]
                            }
                        }
                    ]
                }
            ]
        },
    )
    assert posted.status_code == 200
    files = list(tmp_path.glob("*.json"))
    assert files
    saved = json.loads(files[-1].read_text(encoding="utf-8"))
    assert "honesty" in saved["text"].lower()
    updated = store.load_child("test_child_1")
    assert updated is not None
    assert any(item["role"] == "WhatsApp" for item in updated.get("log") or [])

    local = datetime(2026, 12, 13, 18, 10, tzinfo=ZoneInfo("Asia/Karachi"))
    made = wa.nudge_and_weekly(local)
    assert made["nudge"] >= 1
