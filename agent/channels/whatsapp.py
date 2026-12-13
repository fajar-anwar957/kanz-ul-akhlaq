"""WhatsApp Cloud API, with a dry-run outbox when Meta is not configured."""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import Response

from kids.guardian import guard_text
from kids.planner import value_hint
from kids.store import OUTPUT_DIR, append_log, day_key, ensure_day, load_child, save_child

ROOT = Path(__file__).resolve().parent.parent
OUTBOX = ROOT / "output" / "whatsapp_outbox"

router = APIRouter(tags=["whatsapp"])


def dry_run() -> bool:
    flag = (os.getenv("WHATSAPP_DRY_RUN") or "1").strip().lower()
    missing = not (os.getenv("WHATSAPP_TOKEN") or "").strip() or not (os.getenv("WHATSAPP_PHONE_NUMBER_ID") or "").strip()
    return missing or flag in {"1", "true", "yes", "on"}


def _digits(value: str) -> str:
    return "".join(ch for ch in (value or "") if ch.isdigit())


def _log(child: dict[str, Any] | None, text: str) -> None:
    if child is None:
        return
    append_log(child, "WhatsApp", text)
    try:
        save_child(child)
    except Exception:
        pass


def _outbox_write(record: dict[str, Any]) -> None:
    OUTBOX.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    path = OUTBOX / f"{stamp}.json"
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def send_text(to: str, text: str, child: dict[str, Any] | None = None, *, kind: str = "text") -> dict[str, Any]:
    """Send one Guardian-checked message, or file it in the outbox."""
    safe = guard_text(text, "whatsapp", child)
    number = _digits(to)
    if child and isinstance(child.get("whatsapp"), dict) and child["whatsapp"].get("stopped") and kind != "system":
        _log(child, "WhatsApp skipped a message because this number is stopped.")
        return {"ok": False, "skipped": "stopped"}
    record = {
        "at": datetime.now(timezone.utc).isoformat(),
        "to": number,
        "kind": kind,
        "text": safe,
        "child_id": (child or {}).get("child_id") or "",
    }
    if dry_run():
        try:
            _outbox_write(record)
        except OSError as exc:
            _log(child, f"WhatsApp could not write the outbox: {exc.__class__.__name__}.")
            return {"ok": False, "error": "outbox"}
        _log(child, f"WhatsApp dry-run saved a {kind} message.")
        return {"ok": True, "dry_run": True, "text": safe}
    phone_id = (os.getenv("WHATSAPP_PHONE_NUMBER_ID") or "").strip()
    token = (os.getenv("WHATSAPP_TOKEN") or "").strip()
    url = f"https://graph.facebook.com/v21.0/{phone_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "to": number,
        "type": "text",
        "text": {"body": safe[:1000]},
    }
    try:
        import httpx

        response = httpx.post(url, headers={"Authorization": f"Bearer {token}"}, json=payload, timeout=8.0)
        if response.status_code >= 400:
            _log(child, f"WhatsApp could not send ({response.status_code}). The app kept going.")
            return {"ok": False, "error": f"http_{response.status_code}"}
    except Exception as exc:
        _log(child, f"WhatsApp error: {exc.__class__.__name__}. Nothing crashed.")
        return {"ok": False, "error": exc.__class__.__name__}
    _log(child, f"WhatsApp sent a {kind} message.")
    return {"ok": True, "text": safe}


def send_document(to: str, filename: str, pdf: bytes, caption: str, child: dict[str, Any] | None = None) -> dict[str, Any]:
    """Upload a PDF then send it. Dry-run stores the caption only, never the child's photo."""
    safe = guard_text(caption, "whatsapp", child)
    number = _digits(to)
    record = {
        "at": datetime.now(timezone.utc).isoformat(),
        "to": number,
        "kind": "document",
        "text": safe,
        "filename": filename,
        "pdf_bytes": len(pdf or b""),
        "child_id": (child or {}).get("child_id") or "",
    }
    if dry_run():
        try:
            _outbox_write(record)
        except OSError:
            return {"ok": False, "error": "outbox"}
        _log(child, "WhatsApp dry-run saved the weekly report message.")
        return {"ok": True, "dry_run": True}
    phone_id = (os.getenv("WHATSAPP_PHONE_NUMBER_ID") or "").strip()
    token = (os.getenv("WHATSAPP_TOKEN") or "").strip()
    try:
        import httpx

        media = httpx.post(
            f"https://graph.facebook.com/v21.0/{phone_id}/media",
            headers={"Authorization": f"Bearer {token}"},
            data={"messaging_product": "whatsapp", "type": "application/pdf"},
            files={"file": (filename, pdf, "application/pdf")},
            timeout=20.0,
        )
        if media.status_code >= 400:
            _log(child, f"WhatsApp could not upload the report ({media.status_code}).")
            return {"ok": False, "error": "upload"}
        media_id = (media.json() or {}).get("id")
        message = httpx.post(
            f"https://graph.facebook.com/v21.0/{phone_id}/messages",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "messaging_product": "whatsapp",
                "to": number,
                "type": "document",
                "document": {"id": media_id, "filename": filename, "caption": safe[:900]},
            },
            timeout=15.0,
        )
        if message.status_code >= 400:
            _log(child, f"WhatsApp could not send the report ({message.status_code}).")
            return {"ok": False, "error": "send"}
    except Exception as exc:
        _log(child, f"WhatsApp report error: {exc.__class__.__name__}. Nothing crashed.")
        return {"ok": False, "error": exc.__class__.__name__}
    _log(child, "WhatsApp sent the weekly report.")
    return {"ok": True}


def child_for_number(number: str) -> dict[str, Any] | None:
    digits = _digits(number)
    if not digits:
        return None
    tail = digits[-10:]
    try:
        paths = list(OUTPUT_DIR.glob("*.json"))
    except OSError:
        return None
    for path in paths:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(data, dict):
            continue
        saved = _digits(str((data.get("whatsapp") or {}).get("number") or ""))
        if saved and (saved.endswith(tail) or tail.endswith(saved[-10:])):
            loaded = load_child(str(data.get("child_id") or path.stem))
            return loaded
    return None


def _family_idea(child: dict[str, Any]) -> str:
    name = str(child.get("name") or "your child")
    return f"A family idea for {name}: wipe the table together after dinner and say one kind sentence."


def handle_text(child: dict[str, Any], text: str) -> str:
    raw = (text or "").strip()
    command = raw.lower()
    whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
    number = str(whatsapp.get("number") or "")
    if command == "stop":
        whatsapp["stopped"] = True
        child["whatsapp"] = whatsapp
        save_child(child)
        send_text(number, "Messages are paused. Reply start when you want them again.", child, kind="system")
        _log(child, "WhatsApp stop: messages paused for this number.")
        return "stopped"
    if command == "start":
        whatsapp["stopped"] = False
        child["whatsapp"] = whatsapp
        save_child(child)
        send_text(number, "Messages are on again.", child, kind="system")
        _log(child, "WhatsApp start: messages are on again.")
        return "started"
    if command == "report":
        _send_report(child)
        return "report"
    messages = list(child.get("parent_messages") or [])
    messages.append({"at": datetime.now(timezone.utc).isoformat(), "text": raw[:2000], "handled": False})
    child["parent_messages"] = messages[-50:]
    value = value_hint(raw)
    append_log(child, "WhatsApp", f"WhatsApp parent note saved for {value.replace('_', ' ')}.")
    append_log(child, "Planner", "Parent message received. The writers' room is making tomorrow's story.")
    save_child(child)
    try:
        from director.jobs import start_job

        start_job(str(child.get("child_id") or ""), str(child.get("hero") or "yusuf"), raw[:2000])
    except Exception as exc:
        append_log(child, "WhatsApp", f"WhatsApp could not start the writers' room ({exc.__class__.__name__}). The note is saved.")
        save_child(child)
    reply = f"Thank you. Tomorrow's story and missions will help with {value.replace('_', ' ')}."
    send_text(number, reply, child, kind="reply")
    return "note"


def _send_report(child: dict[str, Any]) -> None:
    from kids.report_pdf import build_pdf

    whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
    number = str(whatsapp.get("number") or "")
    if not number:
        return
    try:
        pdf = build_pdf(child, 7)
    except Exception:
        pdf = b""
    name = str(child.get("name") or "your child")
    caption = f"{name}'s week with Kanz AI is ready."
    send_document(number, "kanz-week.pdf", pdf, caption, child)
    save_child(child)


def _messages_from(payload: dict[str, Any]) -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for entry in payload.get("entry") or []:
        if not isinstance(entry, dict):
            continue
        for change in entry.get("changes") or []:
            value = (change or {}).get("value") if isinstance(change, dict) else None
            if not isinstance(value, dict):
                continue
            for message in value.get("messages") or []:
                if not isinstance(message, dict):
                    continue
                if message.get("type") != "text":
                    continue
                body = ((message.get("text") or {}) if isinstance(message.get("text"), dict) else {}).get("body") or ""
                sender = str(message.get("from") or "")
                if sender and body:
                    found.append((sender, str(body)))
    return found


@router.get("/whatsapp/webhook")
def whatsapp_verify(request: Request) -> Response:
    mode = request.query_params.get("hub.mode") or ""
    token = request.query_params.get("hub.verify_token") or ""
    challenge = request.query_params.get("hub.challenge") or ""
    expected = (os.getenv("WHATSAPP_VERIFY_TOKEN") or "").strip()
    if mode == "subscribe" and expected and token == expected:
        return Response(content=challenge, media_type="text/plain")
    return Response(status_code=403)


@router.post("/whatsapp/webhook")
async def whatsapp_incoming(request: Request) -> dict[str, Any]:
    try:
        payload = await request.json()
    except Exception:
        return {"ok": True}
    if not isinstance(payload, dict):
        return {"ok": True}
    try:
        for sender, text in _messages_from(payload):
            child = child_for_number(sender)
            if child is None:
                continue
            if not (child.get("whatsapp") or {}).get("consent"):
                continue
            handle_text(child, text)
    except Exception as exc:
        # Never crash the webhook. Meta will retry if we fail the HTTP call.
        return {"ok": True, "error": exc.__class__.__name__}
    return {"ok": True}


def nudge_and_weekly(now: datetime | None = None) -> dict[str, int]:
    """Sunday 8 pm report, and a 6 pm nudge when today has no finished mission."""
    from zoneinfo import ZoneInfo

    made = {"weekly": 0, "nudge": 0}
    try:
        paths = list(OUTPUT_DIR.glob("*.json"))
    except OSError:
        return made
    for path in paths:
        child = load_child(path.stem)
        if not child:
            continue
        whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
        if not whatsapp.get("consent") or not whatsapp.get("number") or whatsapp.get("stopped"):
            continue
        tz_name = str(whatsapp.get("timezone") or "Asia/Karachi")
        if tz_name not in {"Asia/Karachi", "Asia/Dubai"}:
            tz_name = "Asia/Karachi"
        local = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(tz_name))
        today = local.date().isoformat()
        day = ensure_day(child, today)
        if local.weekday() == 6 and local.hour == 20 and whatsapp.get("last_weekly") != today:
            _send_report(child)
            child = load_child(str(child.get("child_id") or path.stem)) or child
            whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
            whatsapp["last_weekly"] = today
            child["whatsapp"] = whatsapp
            save_child(child)
            made["weekly"] += 1
        if local.hour == 18 and whatsapp.get("last_nudge") != today and not (day.get("done") or []):
            send_text(str(whatsapp.get("number") or ""), _family_idea(child), child, kind="nudge")
            child = load_child(str(child.get("child_id") or path.stem)) or child
            whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
            whatsapp["last_nudge"] = today
            child["whatsapp"] = whatsapp
            append_log(child, "WhatsApp", "WhatsApp sent the 6 pm family nudge.")
            save_child(child)
            made["nudge"] += 1
    return made
