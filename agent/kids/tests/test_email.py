"""Parent email: content, signed feedback links, scores, and the dry-run outbox."""

from __future__ import annotations

import json
from datetime import datetime
from zoneinfo import ZoneInfo

import kids.store as store

MAILBOX = "mailbox@example.test"


def _save_email(client):
    res = client.post(
        "/kids/email/contact",
        json={
            "child_id": "test_child_1",
            "address": MAILBOX,
            "consent": True,
            "timezone": "Asia/Karachi",
        },
    )
    assert res.status_code == 200
    assert res.json().get("ok") is True


def test_token_valid_wrong_and_expired():
    from channels.email_channel import make_token, read_token

    token = make_token("test_child_1", "2026-12-13")
    data = read_token(token)
    assert data is not None
    assert data["c"] == "test_child_1"
    assert data["d"] == "2026-12-13"
    assert read_token("not-a-token") is None
    assert read_token(token + "x") is None
    expired = make_token("test_child_1", "2026-12-13", ttl_seconds=-30)
    assert read_token(expired) is None


def test_daily_email_names_the_child_and_links_feedback(client, sample_profile, monkeypatch, tmp_path):
    import channels.email_channel as mail

    monkeypatch.setattr(mail, "OUTBOX", tmp_path)
    _save_email(client)
    child = store.load_child("test_child_1")
    assert child is not None
    result = mail.send_today(child, datetime(2026, 12, 12, 20, tzinfo=ZoneInfo("Asia/Karachi")))
    assert result.get("ok") is True
    html_files = list(tmp_path.glob("*.html"))
    json_files = list(tmp_path.glob("*.json"))
    assert html_files and json_files
    page = html_files[-1].read_text(encoding="utf-8")
    assert "Ayaan" in page
    assert "/feedback?t=" in page
    assert "Tell Zuzu how Ayaan did today" in page
    assert "Made by Kanz AI" in page
    saved = json.loads(json_files[-1].read_text(encoding="utf-8"))
    assert saved["to"] == MAILBOX
    assert "Ayaan" in saved["subject"]


def test_sunday_email_attaches_the_pdf(client, sample_profile, monkeypatch, tmp_path):
    import channels.email_channel as mail

    monkeypatch.setattr(mail, "OUTBOX", tmp_path)
    _save_email(client)
    child = store.load_child("test_child_1")
    assert child is not None
    sunday = datetime(2026, 12, 13, 20, tzinfo=ZoneInfo("Asia/Karachi"))
    result = mail.send_today(child, sunday)
    assert result.get("ok") is True
    saved = json.loads(list(tmp_path.glob("*.json"))[-1].read_text(encoding="utf-8"))
    assert saved["pdf_bytes"] > 100
    assert saved["filename"] == "kanz-week.pdf"


def test_smtp_is_used_when_not_dry(client, sample_profile, monkeypatch):
    import smtplib

    import channels.email_channel as mail

    sent: list = []

    class FakeSMTP:
        def __init__(self, host, port, timeout=None):
            assert host == "smtp.gmail.com"
            assert port == 465

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def login(self, user, password):
            assert user == MAILBOX
            assert password == "app-password"

        def send_message(self, message):
            sent.append(message)

    monkeypatch.setenv("EMAIL_DRY_RUN", "0")
    monkeypatch.setenv("GMAIL_ADDRESS", MAILBOX)
    monkeypatch.setenv("GMAIL_APP_PASSWORD", "app-password")
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    _save_email(client)
    child = store.load_child("test_child_1")
    assert child is not None
    result = mail.send_today(child, datetime(2026, 12, 12, 20, tzinfo=ZoneInfo("Asia/Karachi")))
    assert result.get("ok") is True
    assert sent
    html_part = ""
    for part in sent[0].walk():
        if part.get_content_type() == "text/html":
            html_part = part.get_content()
    assert "Ayaan" in html_part
    assert "/feedback?t=" in html_part


def test_feedback_changes_scores_and_tomorrow(client, sample_profile, monkeypatch):
    from channels.email_channel import make_token

    monkeypatch.setattr("director.jobs.start_job", lambda *_a, **_k: "job")
    before = store.load_child("test_child_1")
    assert before is not None
    honesty_before = float(before["value_scores"]["honesty"])
    token = make_token("test_child_1", "2026-12-13")
    opened = client.get("/kids/parent/feedback", params={"t": token})
    assert opened.json().get("name") == "Ayaan"
    assert client.get("/kids/parent/feedback", params={"t": "bad.token"}).json().get("error") == "expired"
    saved = client.post(
        "/kids/parent/feedback",
        json={
            "token": token,
            "mood": "hard",
            "values": [{"id": "honesty", "mark": "needs"}],
            "note": "He told a small lie about homework",
        },
    )
    assert saved.status_code == 200
    body = saved.json()
    assert body.get("ok") is True
    assert body.get("value") == "honesty"
    child = store.load_child("test_child_1")
    assert child is not None
    assert float(child["value_scores"]["honesty"]) < honesty_before
    missions = (child.get("days") or {}).get("2026-12-14", {}).get("missions") or []
    honesty = [item for item in missions if item.get("value") == "honesty"]
    assert len(honesty) >= 2
    assert any(item.get("role") == "Feedback" and "Parent feedback:" in item.get("text", "") for item in child["log"])
    assert any("lie" in str(item.get("text") or "") for item in child.get("parent_messages") or [])


def test_every_email_attaches_the_pdf(client, sample_profile, monkeypatch, tmp_path):
    import channels.email_channel as mail

    monkeypatch.setattr(mail, "OUTBOX", tmp_path)
    _save_email(client)
    child = store.load_child("test_child_1")
    assert child is not None
    tuesday = datetime(2026, 12, 15, 20, tzinfo=ZoneInfo("Asia/Karachi"))
    assert mail.send_today(child, tuesday).get("ok") is True
    saved = json.loads(sorted(tmp_path.glob("*.json"))[-1].read_text(encoding="utf-8"))
    assert saved["pdf_bytes"] > 100
    assert mail.send_test(child).get("ok") is True
    saved = json.loads(sorted(tmp_path.glob("*.json"))[-1].read_text(encoding="utf-8"))
    assert saved["pdf_bytes"] > 100


def test_app_password_spaces_and_login_error(client, sample_profile, monkeypatch):
    import smtplib

    import channels.email_channel as mail

    seen: list = []

    class BadLogin:
        def __init__(self, host, port, timeout=None):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def login(self, user, password):
            seen.append(password)
            raise smtplib.SMTPAuthenticationError(535, b"Username and Password not accepted")

        def send_message(self, message):
            raise AssertionError("should not send")

    monkeypatch.setenv("EMAIL_DRY_RUN", "0")
    monkeypatch.setenv("GMAIL_ADDRESS", MAILBOX)
    monkeypatch.setenv("GMAIL_APP_PASSWORD", "abcd efgh ijkl mnop")
    monkeypatch.setattr(smtplib, "SMTP_SSL", BadLogin)
    _save_email(client)
    child = store.load_child("test_child_1")
    assert child is not None
    result = mail.send_test(child)
    assert result == {"ok": False, "error": "login"}
    assert seen == ["abcdefghijklmnop"]
    response = client.post("/kids/email/test", json={"child_id": "test_child_1"})
    assert response.json()["error"] == "login"
