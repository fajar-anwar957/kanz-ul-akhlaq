"""Send a parent message on the channel saved for that child."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

from kids.guardian import guard_text
from kids.store import append_log, ensure_day, load_child, save_child
import kids.store as store

_ZONES = {"Asia/Karachi", "Asia/Dubai"}


def _box(child: dict[str, Any], name: str) -> dict[str, Any]:
    raw = child.get(name)
    return raw if isinstance(raw, dict) else {}


def _ready(box: dict[str, Any], key: str) -> bool:
    return bool(box.get("consent") and str(box.get(key) or "").strip() and not box.get("stopped"))


def active_channel(child: dict[str, Any] | None) -> str | None:
    """telegram or whatsapp when that channel is allowed to send."""
    if not isinstance(child, dict):
        return None
    saved = str(child.get("channel") or "").strip().lower()
    telegram = _box(child, "telegram")
    whatsapp = _box(child, "whatsapp")
    if saved == "telegram" and _ready(telegram, "chat_id"):
        return "telegram"
    if saved == "whatsapp" and _ready(whatsapp, "number"):
        return "whatsapp"
    if saved in {"telegram", "whatsapp"}:
        return None
    if _ready(telegram, "chat_id"):
        return "telegram"
    if _ready(whatsapp, "number"):
        return "whatsapp"
    return None


def _address(child: dict[str, Any], channel: str) -> str:
    if channel == "telegram":
        return str(_box(child, "telegram").get("chat_id") or "")
    return str(_box(child, "whatsapp").get("number") or "")


def _timezone(child: dict[str, Any], channel: str) -> str:
    name = str(_box(child, channel).get("timezone") or _box(child, "whatsapp").get("timezone") or "Asia/Karachi")
    return name if name in _ZONES else "Asia/Karachi"


def _stamp(child: dict[str, Any], channel: str, key: str) -> str:
    shared = _box(child, "notify")
    own = _box(child, channel)
    return str(own.get(key) or shared.get(key) or "")


def _mark(child: dict[str, Any], channel: str, key: str, today: str) -> None:
    shared = dict(_box(child, "notify"))
    own = dict(_box(child, channel))
    shared[key] = today
    own[key] = today
    child["notify"] = shared
    child[channel] = own


def send_text(child: dict[str, Any], text: str, *, kind: str = "text") -> dict[str, Any]:
    """Guardian-checked text on the child's saved channel."""
    channel = active_channel(child)
    if channel is None:
        return {"ok": False, "error": "no_channel"}
    kind_name = "telegram" if channel == "telegram" else "whatsapp"
    safe = guard_text(text, kind_name, child)
    address = _address(child, channel)
    if channel == "telegram":
        from channels.telegram import send_text as deliver

        return deliver(address, safe, child, kind=kind)
    from channels.whatsapp import send_text as deliver

    return deliver(address, safe, child, kind=kind)


def send_pdf(child: dict[str, Any], pdf: bytes, filename: str, caption: str) -> dict[str, Any]:
    """Guardian-checked PDF on the child's saved channel."""
    channel = active_channel(child)
    if channel is None:
        return {"ok": False, "error": "no_channel"}
    kind_name = "telegram" if channel == "telegram" else "whatsapp"
    safe = guard_text(caption, kind_name, child)
    address = _address(child, channel)
    if channel == "telegram":
        from channels.telegram import send_document as deliver

        return deliver(address, filename, pdf, safe, child)
    from channels.whatsapp import send_document as deliver

    return deliver(address, filename, pdf, safe, child)


def _family_idea(child: dict[str, Any]) -> str:
    name = str(child.get("name") or "your child")
    return f"A family idea for {name}: wipe the table together after dinner and say one kind sentence."


def send_weekly_report(child: dict[str, Any]) -> dict[str, Any]:
    from kids.report_pdf import build_pdf

    try:
        pdf = build_pdf(child, 7)
    except Exception:
        pdf = b""
    name = str(child.get("name") or "your child")
    return send_pdf(child, pdf, "kanz-week.pdf", f"{name}'s week with Kanz AI is ready.")


def nudge_and_weekly(now: datetime | None = None) -> dict[str, int]:
    """Sunday 8 pm report, and a 6 pm nudge when today has no finished mission."""
    made = {"weekly": 0, "nudge": 0}
    try:
        paths = list(store.OUTPUT_DIR.glob("*.json"))
    except OSError:
        return made
    for path in paths:
        try:
            child = load_child(path.stem)
            if not child:
                continue
            channel = active_channel(child)
            if channel is None:
                continue
            local = (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(_timezone(child, channel)))
            today = local.date().isoformat()
            day = ensure_day(child, today)
            if local.weekday() == 6 and local.hour == 20 and _stamp(child, channel, "last_weekly") != today:
                send_weekly_report(child)
                child = load_child(str(child.get("child_id") or path.stem)) or child
                _mark(child, channel, "last_weekly", today)
                append_log(child, "Telegram" if channel == "telegram" else "WhatsApp", "Sunday report sent on the parent channel.")
                save_child(child)
                made["weekly"] += 1
            if local.hour == 18 and _stamp(child, channel, "last_nudge") != today and not (day.get("done") or []):
                send_text(child, _family_idea(child), kind="nudge")
                child = load_child(str(child.get("child_id") or path.stem)) or child
                _mark(child, channel, "last_nudge", today)
                append_log(
                    child,
                    "Telegram" if channel == "telegram" else "WhatsApp",
                    "Evening family nudge sent on the parent channel.",
                )
                save_child(child)
                made["nudge"] += 1
        except Exception:
            continue
    try:
        from channels.email_channel import send_due

        made["email"] = send_due(now)
    except Exception:
        made["email"] = 0
    return made
