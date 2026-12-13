"""Telegram parent channel: link codes, notes, reports, and ignored chats."""

from __future__ import annotations

import json

import kids.store as store


def _link(client, monkeypatch):
    import channels.telegram as tg

    monkeypatch.setattr(tg, "BOT_USERNAME", "KanzTestBot")
    res = client.post("/kids/telegram/link", json={"child_id": "test_child_1", "consent": True})
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert len(body["code"]) == 6
    assert body["url"] == f"https://t.me/KanzTestBot?start={body['code']}"
    tg.handle_update(
        {
            "update_id": 1,
            "message": {"chat": {"id": 4242, "type": "private"}, "text": f"/start {body['code']}"},
        }
    )
    return body["code"]


def test_link_code_flow(client, sample_profile, monkeypatch, tmp_path):
    import channels.telegram as tg

    monkeypatch.setattr(tg, "OUTBOX", tmp_path)
    refused = client.post("/kids/telegram/link", json={"child_id": "test_child_1", "consent": False})
    assert refused.json().get("ok") is False

    _link(client, monkeypatch)
    child = store.load_child("test_child_1")
    assert child is not None
    assert child["telegram"]["chat_id"] == "4242"
    assert child["telegram"]["consent"] is True
    assert child["channel"] == "telegram"
    assert child["telegram"]["link_code"] == ""
    saved = json.loads(next(tmp_path.glob("*.json")).read_text(encoding="utf-8"))
    assert "Assalamu alaikum" in saved["text"]
    assert "Ayaan" in saved["text"]
    assert any(item["role"] == "Telegram" for item in child["log"])


def test_parent_note_is_used_for_tomorrow(client, sample_profile, monkeypatch, tmp_path):
    import channels.telegram as tg
    from kids.planner import plan_day

    monkeypatch.setattr(tg, "OUTBOX", tmp_path)
    monkeypatch.setattr("director.jobs.start_job", lambda *_a, **_k: "job")
    _link(client, monkeypatch)
    tg.handle_update(
        {
            "update_id": 2,
            "message": {"chat": {"id": 4242, "type": "private"}, "text": "He told a lie today"},
        }
    )
    child = store.load_child("test_child_1")
    assert child is not None
    note = child["parent_messages"][-1]
    assert "lie" in note["text"]
    assert note["handled"] is False
    plan = plan_day(child, "2026-12-14")
    assert child["parent_messages"][-1]["handled"] is True
    assert any(str(item.get("value")) == "honesty" for item in plan["missions"])
    replies = [json.loads(path.read_text(encoding="utf-8"))["text"] for path in tmp_path.glob("*.json")]
    assert any("honesty" in text.lower() for text in replies)


def test_report_sends_a_document(client, sample_profile, monkeypatch):
    import channels.telegram as tg

    monkeypatch.setenv("TELEGRAM_DRY_RUN", "0")
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "test-token")
    calls: list[str] = []

    def fake(method, **kwargs):
        calls.append(method)
        if method == "sendDocument":
            filename, payload, _mime = kwargs["files"]["document"]
            assert filename == "kanz-week.pdf"
            assert payload.startswith(b"%PDF")
        return {"ok": True, "result": {}}

    monkeypatch.setattr(tg, "api_call", fake)
    _link(client, monkeypatch)
    tg.handle_update(
        {"update_id": 3, "message": {"chat": {"id": 4242, "type": "private"}, "text": "/report"}}
    )
    assert "sendDocument" in calls


def test_dry_run_outbox(client, sample_profile, monkeypatch, tmp_path):
    import channels.telegram as tg

    monkeypatch.setenv("TELEGRAM_DRY_RUN", "1")
    monkeypatch.setattr(tg, "OUTBOX", tmp_path)
    _link(client, monkeypatch)
    files = list(tmp_path.glob("*.json"))
    assert files
    saved = json.loads(files[-1].read_text(encoding="utf-8"))
    assert saved["kind"] == "system"
    assert saved["chat_id"] == "4242"
    assert saved["child_id"] == "test_child_1"
    assert "test-token" not in files[-1].read_text(encoding="utf-8")


def test_unlinked_chats_are_ignored(client, sample_profile, monkeypatch, tmp_path):
    import channels.telegram as tg

    monkeypatch.setattr(tg, "OUTBOX", tmp_path)
    _link(client, monkeypatch)
    before = sorted(path.name for path in tmp_path.glob("*.json"))
    child_before = store.load_child("test_child_1")
    assert child_before is not None
    notes_before = len(child_before.get("parent_messages") or [])
    for text in ("hello from someone else", "/report", "/start NOTA11"):
        tg.handle_update(
            {"update_id": 9, "message": {"chat": {"id": 999, "type": "private"}, "text": text}}
        )
    after = sorted(path.name for path in tmp_path.glob("*.json"))
    child = store.load_child("test_child_1")
    assert child is not None
    assert after == before
    assert child["telegram"]["chat_id"] == "4242"
    assert len(child.get("parent_messages") or []) == notes_before
