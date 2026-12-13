"""Telegram parent channel. Long polling, so no public URL is required."""

from __future__ import annotations

import json
import os
import secrets
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from kids.guardian import guard_text
from kids.planner import value_hint
from kids.store import append_log, load_child, save_child
import kids.store as store

ROOT = Path(__file__).resolve().parent.parent
OUTBOX = ROOT / "output" / "telegram_outbox"
_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_HELP = (
    "Kanz AI parent commands:\n"
    "/report — this week's PDF\n"
    "/stop — pause messages\n"
    "/start — turn messages on\n"
    "/help — this list\n"
    "Or send a note about tomorrow."
)

BOT_USERNAME = ""
_missing_logged = False
_lock = threading.Lock()
_stop = threading.Event()
_thread: threading.Thread | None = None
_client: Any = None


def dry_run() -> bool:
    flag = (os.getenv("TELEGRAM_DRY_RUN") or "").strip().lower()
    if flag in {"1", "true", "yes", "on"}:
        return True
    if flag in {"0", "false", "no", "off"}:
        return False
    return not (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()


def _token() -> str:
    return (os.getenv("TELEGRAM_BOT_TOKEN") or "").strip()


def _poller_enabled() -> bool:
    flag = (os.getenv("TELEGRAM_POLLER") or "1").strip().lower()
    return flag not in {"0", "false", "no", "off"}


def _log(child: dict[str, Any] | None, text: str) -> None:
    if child is None:
        return
    append_log(child, "Telegram", text)
    try:
        save_child(child)
    except Exception:
        pass


def _quiet(text: str) -> str:
    raw = (text or "").replace("\n", " ")
    token = _token()
    if token and token in raw:
        raw = raw.replace(token, "…")
    return raw[:160]


def _outbox_write(record: dict[str, Any]) -> None:
    OUTBOX.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    path = OUTBOX / f"{stamp}.json"
    path.write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _http():
    global _client
    if _client is None:
        import httpx

        _client = httpx.Client()
    return _client


def api_call(
    method: str,
    *,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
    data: dict[str, Any] | None = None,
    files: dict[str, Any] | None = None,
    timeout: float = 20.0,
) -> dict[str, Any]:
    """One Telegram Bot API call. Errors come back as ok:false and never raise."""
    token = _token()
    if not token:
        return {"ok": False, "description": "no_token"}
    url = f"https://api.telegram.org/bot{token}/{method}"
    try:
        client = _http()
        if files is not None:
            response = client.post(url, data=data, files=files, timeout=timeout)
        elif params is not None:
            response = client.get(url, params=params, timeout=timeout)
        else:
            response = client.post(url, json=json_body or {}, timeout=timeout)
        try:
            payload = response.json()
        except Exception:
            payload = {}
        if response.status_code >= 400 or not (isinstance(payload, dict) and payload.get("ok")):
            detail = payload.get("description") if isinstance(payload, dict) else ""
            return {"ok": False, "description": _quiet(str(detail or response.status_code))}
        return payload if isinstance(payload, dict) else {"ok": False, "description": "bad_payload"}
    except Exception as exc:
        return {"ok": False, "description": exc.__class__.__name__}


def refresh_username() -> str:
    """Bot username from getMe. Empty when the token is missing or Telegram is down."""
    global BOT_USERNAME
    if BOT_USERNAME:
        return BOT_USERNAME
    payload = api_call("getMe", timeout=8.0)
    result = payload.get("result") if isinstance(payload.get("result"), dict) else {}
    name = str(result.get("username") or "").strip().lstrip("@")
    if name:
        BOT_USERNAME = name
    return BOT_USERNAME


def _children() -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    try:
        paths = list(store.OUTPUT_DIR.glob("*.json"))
    except OSError:
        return found
    for path in paths:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(data, dict):
            found.append(data)
    return found


def child_for_chat(chat_id: str) -> dict[str, Any] | None:
    want = str(chat_id or "").strip()
    if not want:
        return None
    for data in _children():
        saved = str((data.get("telegram") or {}).get("chat_id") or "")
        if saved and saved == want:
            return load_child(str(data.get("child_id") or ""))
    return None


def child_for_code(code: str) -> dict[str, Any] | None:
    want = (code or "").strip().upper()
    if len(want) != 6:
        return None
    for data in _children():
        saved = str((data.get("telegram") or {}).get("link_code") or "").strip().upper()
        if saved and saved == want:
            return load_child(str(data.get("child_id") or ""))
    return None


def _new_code() -> str:
    for _ in range(6):
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
        if child_for_code(code) is None:
            return code
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))


def create_link(child: dict[str, Any]) -> dict[str, Any]:
    """One-time 6-character code, valid for 30 minutes."""
    username = refresh_username()
    code = _new_code()
    expires = (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat()
    telegram = dict(child.get("telegram") or {})
    whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
    telegram["link_code"] = code
    telegram["link_expires"] = expires
    zone = str(whatsapp.get("timezone") or telegram.get("timezone") or "Asia/Karachi")
    if zone not in {"Asia/Karachi", "Asia/Dubai"}:
        zone = "Asia/Karachi"
    telegram["timezone"] = zone
    child["telegram"] = telegram
    append_log(child, "Telegram", "Telegram made a link code for the parent. It lasts 30 minutes.")
    save_child(child)
    url = f"https://t.me/{username}?start={code}" if username else ""
    return {"ok": True, "code": code, "username": username, "url": url}


def disconnect(child: dict[str, Any]) -> dict[str, Any]:
    telegram = dict(child.get("telegram") or {})
    telegram["chat_id"] = ""
    telegram["consent"] = False
    telegram["stopped"] = False
    telegram["link_code"] = ""
    telegram["link_expires"] = ""
    child["telegram"] = telegram
    if str(child.get("channel") or "") == "telegram":
        whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
        child["channel"] = "whatsapp" if whatsapp.get("consent") and whatsapp.get("number") else ""
    append_log(child, "Telegram", "Telegram disconnected this parent.")
    save_child(child)
    return {"ok": True}


def public_status(child: dict[str, Any] | None) -> dict[str, Any]:
    telegram = (child or {}).get("telegram") if isinstance((child or {}).get("telegram"), dict) else {}
    whatsapp = (child or {}).get("whatsapp") if isinstance((child or {}).get("whatsapp"), dict) else {}
    return {
        "channel": str((child or {}).get("channel") or ""),
        "telegram_connected": bool(telegram.get("consent") and telegram.get("chat_id")),
        "telegram_username": BOT_USERNAME,
        "whatsapp_connected": bool(whatsapp.get("consent") and whatsapp.get("number")),
    }


def send_text(chat_id: str, text: str, child: dict[str, Any] | None = None, *, kind: str = "text") -> dict[str, Any]:
    safe = guard_text(text, "telegram", child)
    telegram = child.get("telegram") if isinstance(child, dict) and isinstance(child.get("telegram"), dict) else {}
    if child and telegram.get("stopped") and kind != "system":
        _log(child, "Telegram skipped a message because this chat is stopped.")
        return {"ok": False, "skipped": "stopped"}
    record = {
        "at": datetime.now(timezone.utc).isoformat(),
        "chat_id": str(chat_id or ""),
        "kind": kind,
        "text": safe,
        "child_id": (child or {}).get("child_id") or "",
    }
    if dry_run():
        try:
            _outbox_write(record)
        except OSError as exc:
            _log(child, f"Telegram could not write the outbox: {exc.__class__.__name__}.")
            return {"ok": False, "error": "outbox"}
        _log(child, f"Telegram dry-run saved a {kind} message.")
        return {"ok": True, "dry_run": True, "text": safe}
    result = api_call("sendMessage", json_body={"chat_id": str(chat_id), "text": safe[:1000]}, timeout=8.0)
    if not result.get("ok"):
        _log(child, f"Telegram could not send ({_quiet(str(result.get('description') or 'error'))}). The app kept going.")
        return {"ok": False, "error": "send"}
    _log(child, f"Telegram sent a {kind} message.")
    return {"ok": True, "text": safe}


def send_document(
    chat_id: str,
    filename: str,
    pdf: bytes,
    caption: str,
    child: dict[str, Any] | None = None,
) -> dict[str, Any]:
    safe = guard_text(caption, "telegram", child)
    record = {
        "at": datetime.now(timezone.utc).isoformat(),
        "chat_id": str(chat_id or ""),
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
        _log(child, "Telegram dry-run saved the weekly report.")
        return {"ok": True, "dry_run": True}
    if not (pdf or b"").startswith(b"%PDF"):
        _log(child, "Telegram could not send the report because the PDF was not ready.")
        return {"ok": False, "error": "pdf"}
    result = api_call(
        "sendDocument",
        data={"chat_id": str(chat_id), "caption": safe[:900]},
        files={"document": (filename or "kanz-week.pdf", pdf, "application/pdf")},
        timeout=30.0,
    )
    if not result.get("ok"):
        _log(child, f"Telegram could not send the report ({_quiet(str(result.get('description') or 'error'))}).")
        return {"ok": False, "error": "send"}
    _log(child, "Telegram sent the weekly report.")
    return {"ok": True}


def _split_command(text: str) -> tuple[str, str]:
    raw = (text or "").strip()
    if not raw.startswith("/"):
        return "", raw
    head, _, rest = raw.partition(" ")
    name = head.split("@", 1)[0].lower()
    return name, rest.strip()


def _expired(stamp: str) -> bool:
    try:
        moment = datetime.fromisoformat(stamp)
    except ValueError:
        return True
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) > moment


def _link_chat(chat_id: str, code: str) -> None:
    child = child_for_code(code)
    if child is None:
        return
    telegram = dict(child.get("telegram") or {})
    if _expired(str(telegram.get("link_expires") or "")):
        append_log(child, "Telegram", "Telegram link code had expired.")
        save_child(child)
        return
    telegram["chat_id"] = str(chat_id)
    telegram["consent"] = True
    telegram["stopped"] = False
    telegram["link_code"] = ""
    telegram["link_expires"] = ""
    child["telegram"] = telegram
    child["channel"] = "telegram"
    name = str(child.get("name") or "your child").strip() or "your child"
    append_log(child, "Telegram", f"Telegram linked the parent for {name}.")
    save_child(child)
    send_text(
        str(chat_id),
        f"Assalamu alaikum! You will now get Kanz AI updates about {name}.",
        child,
        kind="system",
    )


def _set_stopped(child: dict[str, Any], stopped: bool) -> dict[str, Any]:
    telegram = dict(child.get("telegram") or {})
    telegram["stopped"] = stopped
    child["telegram"] = telegram
    save_child(child)
    return child


def _save_note(child: dict[str, Any], text: str) -> None:
    raw = text.strip()[:2000]
    if not raw:
        return
    messages = list(child.get("parent_messages") or [])
    messages.append({"at": datetime.now(timezone.utc).isoformat(), "text": raw, "handled": False})
    child["parent_messages"] = messages[-50:]
    value = value_hint(raw)
    label = value.replace("_", " ")
    append_log(child, "Telegram", f"Telegram parent note saved for {label}.")
    append_log(child, "Planner", "Parent message received. The writers' room is making tomorrow's story.")
    save_child(child)
    try:
        from director.jobs import start_job

        start_job(str(child.get("child_id") or ""), str(child.get("hero") or "yusuf"), raw)
    except Exception as exc:
        append_log(child, "Telegram", f"Telegram could not start the writers' room ({exc.__class__.__name__}). The note is saved.")
        save_child(child)
    chat_id = str((child.get("telegram") or {}).get("chat_id") or "")
    send_text(chat_id, f"Thank you. Tomorrow's story and missions will help with {label}.", child, kind="reply")


def _send_report(child: dict[str, Any]) -> None:
    from channels.notify import send_weekly_report

    send_weekly_report(child)


def handle_update(update: dict[str, Any]) -> None:
    """One incoming update. Unlinked chats are ignored except a valid /start code."""
    try:
        message = update.get("message") if isinstance(update, dict) else None
        if not isinstance(message, dict):
            return
        chat = message.get("chat") if isinstance(message.get("chat"), dict) else {}
        if chat.get("type") not in (None, "", "private"):
            return
        chat_id = str(chat.get("id") or "").strip()
        text = str(message.get("text") or "").strip()
        if not chat_id or not text:
            return
        command, arg = _split_command(text)
        if command == "/start" and arg:
            _link_chat(chat_id, arg)
            return
        child = child_for_chat(chat_id)
        if child is None:
            return
        telegram = child.get("telegram") if isinstance(child.get("telegram"), dict) else {}
        if not telegram.get("consent"):
            return
        if command == "/start":
            child = _set_stopped(child, False)
            send_text(chat_id, "Messages are on again.", child, kind="system")
            _log(child, "Telegram start: messages are on again.")
            return
        if command == "/stop":
            child = _set_stopped(child, True)
            send_text(chat_id, "Messages are paused. Reply /start when you want them again.", child, kind="system")
            _log(child, "Telegram stop: messages paused for this chat.")
            return
        if command == "/report":
            _send_report(child)
            _log(child, "Telegram report: the weekly PDF was requested.")
            return
        if command == "/help":
            send_text(chat_id, _HELP, child, kind="help")
            _log(child, "Telegram help: commands were listed.")
            return
        if command:
            send_text(chat_id, _HELP, child, kind="help")
            return
        _save_note(child, text)
    except Exception as exc:
        _log(None, f"Telegram update error: {exc.__class__.__name__}.")


def _loop() -> None:
    try:
        refresh_username()
        api_call("deleteWebhook", json_body={"drop_pending_updates": False}, timeout=8.0)
    except Exception:
        pass
    name = f" @{BOT_USERNAME}" if BOT_USERNAME else ""
    print(f"[telegram] listening with getUpdates{name}")
    offset = 0
    while not _stop.is_set():
        result = api_call(
            "getUpdates",
            params={"offset": offset, "timeout": 20},
            timeout=30.0,
        )
        if _stop.is_set():
            break
        if not result.get("ok"):
            _stop.wait(3)
            continue
        for update in result.get("result") or []:
            if not isinstance(update, dict):
                continue
            try:
                offset = int(update.get("update_id") or offset) + 1
            except (TypeError, ValueError):
                offset += 1
            handle_update(update)


def start_poller() -> None:
    """One getUpdates loop. Missing token: log once and do nothing."""
    global _thread, _missing_logged
    if not _poller_enabled():
        return
    if not _token():
        if not _missing_logged:
            _missing_logged = True
            print("[telegram] bot token is missing, so the bot is off.")
        return
    with _lock:
        if _thread is not None and _thread.is_alive():
            return
        _stop.clear()
        _thread = threading.Thread(target=_loop, name="telegram-poll", daemon=True)
        _thread.start()


def stop_poller() -> None:
    """Close the long poll so shutdown does not wait on Telegram."""
    global _thread, _client
    _stop.set()
    client = _client
    _client = None
    if client is not None:
        try:
            client.close()
        except Exception:
            pass
    thread = _thread
    if thread is not None and thread.is_alive() and thread is not threading.current_thread():
        thread.join(timeout=3)
    _thread = None
