"""Daily parent email over Gmail SMTP, with a signed feedback link."""

from __future__ import annotations

import base64
import hashlib
import hmac
import html
import json
import os
import secrets
import smtplib
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from kids.faith import faith_on
from kids.guardian import guard_many, guard_text
from kids.store import FOCUS_VALUES, append_log, ensure_day, load_child, save_child
import kids.store as store

ROOT = Path(__file__).resolve().parent.parent
OUTBOX = ROOT / "output" / "email_outbox"
SECRET_FILE = ROOT / "data" / "feedback_secret.txt"
_ZONES = {"Asia/Karachi", "Asia/Dubai"}
_BAR_COLOURS = ("#e0567a", "#e0a100", "#2fbf71", "#2b7eb8", "#7a3db5", "#c45c26")


def _app_password() -> str:
    """Gmail shows app passwords in groups of four. Spaces are removed here."""
    return "".join((os.getenv("GMAIL_APP_PASSWORD") or "").split())


def dry_run() -> bool:
    flag = (os.getenv("EMAIL_DRY_RUN") or "").strip().lower()
    if flag in {"1", "true", "yes", "on"}:
        return True
    if flag in {"0", "false", "no", "off"}:
        return False
    missing = not (os.getenv("GMAIL_ADDRESS") or "").strip() or not _app_password()
    return missing


def public_url() -> str:
    return (os.getenv("APP_PUBLIC_URL") or "http://localhost:5180").strip().rstrip("/")


def daily_hour() -> int:
    raw = (os.getenv("DAILY_EMAIL_HOUR") or "20").strip()
    try:
        hour = int(raw)
    except ValueError:
        hour = 20
    return min(23, max(0, hour))


def feedback_secret() -> str:
    """Env secret, or one file created once under agent/data/."""
    env = (os.getenv("FEEDBACK_SECRET") or "").strip()
    if env:
        return env
    try:
        if SECRET_FILE.is_file():
            saved = SECRET_FILE.read_text(encoding="utf-8").strip()
            if saved:
                return saved
        SECRET_FILE.parent.mkdir(parents=True, exist_ok=True)
        token = secrets.token_urlsafe(32)
        SECRET_FILE.write_text(token + "\n", encoding="utf-8")
        return token
    except OSError:
        return "kanz-local-feedback"


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64_decode(text: str) -> bytes:
    pad = text + "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(pad.encode("ascii"))


def make_token(child_id: str, day: str, *, ttl_seconds: int = 48 * 3600) -> str:
    exp = int(datetime.now(timezone.utc).timestamp()) + int(ttl_seconds)
    payload = json.dumps({"c": child_id, "d": day, "e": exp}, separators=(",", ":")).encode("utf-8")
    body = _b64(payload)
    sig = hmac.new(feedback_secret().encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64(sig)}"


def read_token(token: str) -> dict[str, Any] | None:
    """Return the payload when the signature matches and the link is still inside 48 hours."""
    try:
        body, sig = (token or "").split(".", 1)
        expect = hmac.new(feedback_secret().encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
        got = _b64_decode(sig)
        if not hmac.compare_digest(expect, got):
            return None
        data = json.loads(_b64_decode(body))
        if not isinstance(data, dict):
            return None
        if int(data.get("e") or 0) < int(datetime.now(timezone.utc).timestamp()):
            return None
        if not str(data.get("c") or "").strip() or not str(data.get("d") or "").strip():
            return None
        return data
    except Exception:
        return None


def _quiet(text: str) -> str:
    raw = (text or "").replace("\n", " ")
    password = _app_password()
    if password and password in raw:
        raw = raw.replace(password, "…")
    return raw[:160]


def _log(child: dict[str, Any] | None, text: str) -> None:
    if child is None:
        return
    append_log(child, "Feedback", text)
    try:
        save_child(child)
    except Exception:
        pass


def _first_name(child: dict[str, Any]) -> str:
    raw = str(child.get("name") or "Friend").strip()
    return raw.split()[0] if raw else "Friend"


def _zone(child: dict[str, Any]) -> str:
    email = child.get("email") if isinstance(child.get("email"), dict) else {}
    whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
    name = str(email.get("timezone") or whatsapp.get("timezone") or "Asia/Karachi")
    return name if name in _ZONES else "Asia/Karachi"


def _pretty(day: date) -> str:
    return day.strftime("%d %b %Y")


def _prayer_streak(child: dict[str, Any], today: date) -> int:
    days = child.get("days") if isinstance(child.get("days"), dict) else {}
    streak = 0
    cursor = today
    while streak < 60:
        day = days.get(cursor.isoformat()) if isinstance(days.get(cursor.isoformat()), dict) else {}
        if not (day.get("prayers") or []):
            break
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _moved(child: dict[str, Any], today: str) -> list[tuple[str, float, float]]:
    now = child.get("value_scores") if isinstance(child.get("value_scores"), dict) else {}
    hist = [item for item in (child.get("score_history") or []) if isinstance(item, dict) and str(item.get("date") or "") < today]
    prev = hist[-1].get("scores") if hist and isinstance(hist[-1].get("scores"), dict) else {}
    rows = []
    for key in FOCUS_VALUES:
        current = float(now.get(key, 0.5))
        before = float(prev.get(key, current))
        rows.append((key, current, round(current - before, 3)))
    return rows


def feedback_link(child_id: str, day: str) -> str:
    token = make_token(child_id, day)
    return f"{public_url()}/feedback?t={token}"


def _digest(child: dict[str, Any], today: date) -> dict[str, str]:
    name = _first_name(child)
    key = today.isoformat()
    day = ensure_day(child, key)
    missions = {str(item.get("id")): item for item in (day.get("missions") or []) if isinstance(item, dict)}
    raw_titles = []
    for mid in day.get("done") or []:
        mission = missions.get(str(mid)) or {}
        title = str(mission.get("title") or mid).strip()
        if title:
            raw_titles.append(title)
    story = "A story is waiting."
    story_raw = ""
    if day.get("story_done"):
        packed = day.get("story") if isinstance(day.get("story"), dict) else {}
        story_raw = str(packed.get("title") or "A story was finished.")
    echo_raw = str(child.get("feedback_echo") or "").strip()
    # One model check for every line that came from the agents or the parent.
    dynamic = raw_titles + ([story_raw] if story_raw else []) + ([echo_raw] if echo_raw else [])
    checked = guard_many(dynamic, "mission", child) if dynamic else []
    done_titles = checked[: len(raw_titles)]
    rest = checked[len(raw_titles):]
    if story_raw:
        story = rest.pop(0)
    echo_safe = rest.pop(0) if echo_raw and rest else ""
    if not done_titles:
        done_titles = ["No mission was finished yet."]
    games = [str(item.get("id") or "game").replace("_", " ") for item in (day.get("games") or []) if isinstance(item, dict)]
    games_line = ", ".join(games) if games else "No game yet."
    streak = _prayer_streak(child, today)
    minutes = int(day.get("screen_minutes") or 0)
    coach = echo_safe or f"{name} had a gentle day. One kind step is enough."
    # Fixed lines written by the app only need the fast rules.
    tip = guard_text("One small honest moment with the family is enough.", "coach", child, use_model=False)
    greeting = guard_text(f"Hello! Here is {name}'s day.", "line", child, use_model=False)
    subject = guard_text(f"Kanz AI: {name}'s day, {_pretty(today)}", "line", child, use_model=False)
    button = guard_text(f"Tell Zuzu how {name} did today", "line", child, use_model=False)
    link = feedback_link(str(child.get("child_id") or ""), key)
    return {
        "subject": subject,
        "greeting": greeting,
        "done": " ".join(done_titles),
        "done_html": "".join(f"<li>{html.escape(title)}</li>" for title in done_titles),
        "story": story,
        "games": games_line,
        "streak": str(streak),
        "minutes": str(minutes),
        "coach": coach,
        "tip": tip,
        "button": button,
        "link": link,
        "name": name,
        "date": _pretty(today),
    }


def _bars(child: dict[str, Any], today: str) -> str:
    chunks = []
    for index, (key, current, delta) in enumerate(_moved(child, today)):
        width = max(6, min(100, int(current * 100)))
        colour = _BAR_COLOURS[index % len(_BAR_COLOURS)]
        change = ""
        if abs(delta) >= 0.01:
            change = f" ({'+' if delta > 0 else ''}{delta:.2f} today)"
        label = html.escape(key.replace("_", " ").capitalize())
        chunks.append(
            "<div style=\"margin:8px 0\">"
            f"<div style=\"font-weight:800;color:#1f3a8a\">{label}{html.escape(change)}</div>"
            "<div style=\"background:#efe6d6;border-radius:999px;height:14px;border:2px solid #1f3a8a\">"
            f"<div style=\"width:{width}%;height:14px;border-radius:999px;background:{colour}\"></div>"
            "</div></div>"
        )
    return "".join(chunks)


def _family_block(family: dict[str, Any] | None) -> tuple[str, str]:
    """HTML card and plain text for tomorrow's family mission, with calendar links."""
    if not family:
        return "", ""
    title = html.escape(str(family.get("title") or "Family time"))
    icon = html.escape(str(family.get("icon") or ""))
    when = html.escape(str(family.get("when") or ""))
    link = html.escape(str(family.get("google") or ""))
    card = f"""
    <div style="background:#fff0ea;border:3px solid #1f3a8a;border-radius:18px;padding:14px;margin:10px 0">
      <strong>Tomorrow's family mission</strong>
      <p style="margin:6px 0 0;font-size:17px;font-weight:800;color:#1f3a8a">{icon} {title}</p>
      <p style="margin:4px 0 10px">{when} · 30 minutes, all together</p>
      <a href="{link}" style="display:inline-block;background:#c45c26;color:#fff;text-decoration:none;font-weight:800;padding:11px 18px;border-radius:999px">Add to Google Calendar</a>
      <p style="margin:8px 0 0;font-size:12px">A calendar invite (invite.ics) is attached too, for iPhone and Outlook.</p>
    </div>"""
    plain = f"Tomorrow's family mission: {family.get('title')} ({family.get('when')}). Add to Google Calendar: {family.get('google')}"
    return card, plain


def render_email(child: dict[str, Any], today: date, family: dict[str, Any] | None = None) -> dict[str, str]:
    parts = _digest(child, today)
    family_html, family_plain = _family_block(family)
    plain = "\n".join(
        [
            parts["greeting"],
            "",
            f"Missions: {parts['done']}",
            f"Story: {parts['story']}",
            f"Games: {parts['games']}",
            *([f"Prayer streak: {parts['streak']}"] if faith_on() else []),
            f"Screen time today: {parts['minutes']} minutes",
            "",
            parts["coach"],
            f"Tomorrow: {parts['tip']}",
            family_plain,
            "",
            f"{parts['button']}: {parts['link']}",
            "",
            "The full report is attached as a PDF.",
            "Made by Kanz AI",
        ]
    )
    body = f"""
<div style="font-family:Nunito,Trebuchet MS,sans-serif;background:#fff6e8;color:#1a2744;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fffdf8;border:4px solid #1f3a8a;border-radius:28px;padding:22px">
    <p style="margin:0 0 8px;font-size:13px;font-weight:800;color:#e0567a">{html.escape(parts['date'])}</p>
    <h1 style="margin:0 0 12px;font-size:26px;color:#1f3a8a">{html.escape(parts['greeting'])}</h1>
    <div style="background:#fff;border:3px solid #1f3a8a;border-radius:18px;padding:12px 14px;margin:10px 0">
      <strong>Missions done</strong><ul style="margin:8px 0 0;padding-left:18px">{parts['done_html']}</ul>
    </div>
    <div style="background:#e7f8ee;border:3px solid #1f3a8a;border-radius:18px;padding:12px 14px;margin:10px 0">
      <strong>Story</strong><p style="margin:6px 0 0">{html.escape(parts['story'])}</p>
      <strong>Games</strong><p style="margin:6px 0 0">{html.escape(parts['games'])}</p>
    </div>
    <div style="background:#fff4d2;border:3px solid #1f3a8a;border-radius:18px;padding:12px 14px;margin:10px 0">
      {f'<p style="margin:0 0 6px">Prayer streak: {html.escape(parts["streak"])}</p>' if faith_on() else ''}
      <p style="margin:0">Screen time today: {html.escape(parts['minutes'])} minutes</p>
    </div>
    <div style="margin:12px 0">{_bars(child, today.isoformat())}</div>
    <div style="background:#f3e8ff;border:3px solid #1f3a8a;border-radius:18px;padding:12px 14px;margin:10px 0">
      <p style="margin:0">{html.escape(parts['coach'])}</p>
      <p style="margin:8px 0 0"><strong>Tomorrow: </strong>{html.escape(parts['tip'])}</p>
    </div>
    {family_html}
    <p style="text-align:center;margin:18px 0">
      <a href="{html.escape(parts['link'])}" style="display:inline-block;background:#1f3a8a;color:#fff;text-decoration:none;font-weight:800;padding:14px 22px;border-radius:999px">{html.escape(parts['button'])}</a>
    </p>
    <div style="background:#e8f3ff;border:3px solid #1f3a8a;border-radius:18px;padding:12px 14px;margin:10px 0">
      <strong>The full report is attached</strong>
      <p style="margin:6px 0 0">Open the PDF at the bottom of this email to see {html.escape(parts['name'])}'s whole week.</p>
    </div>
    <p style="margin:0;text-align:center;font-size:12px;color:#1f3a8a">Made by Kanz AI</p>
  </div>
</div>
"""
    return {"subject": parts["subject"], "plain": plain, "html": body, "link": parts["link"], "name": parts["name"]}


def _outbox_write(record: dict[str, Any], html_body: str) -> None:
    OUTBOX.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    html_name = f"{stamp}.html"
    (OUTBOX / html_name).write_text(html_body, encoding="utf-8")
    record = dict(record)
    record["html_file"] = html_name
    invite = record.pop("_invite", None)
    if invite:
        (OUTBOX / f"{stamp}.ics").write_bytes(invite)
        record["invite_file"] = f"{stamp}.ics"
    (OUTBOX / f"{stamp}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def deliver(
    to: str,
    subject: str,
    plain: str,
    html_body: str,
    child: dict[str, Any] | None = None,
    *,
    pdf: bytes | None = None,
    filename: str = "kanz-week.pdf",
    invite: bytes | None = None,
) -> dict[str, Any]:
    """Send one email, or file it when dry-run or the Gmail settings are missing."""
    record = {
        "at": datetime.now(timezone.utc).isoformat(),
        "to": to,
        "subject": subject,
        "text": plain,
        "pdf_bytes": len(pdf or b""),
        "filename": filename if pdf else "",
        "invite_bytes": len(invite or b""),
        "child_id": (child or {}).get("child_id") or "",
        "_invite": invite or None,
    }
    if dry_run():
        try:
            _outbox_write(record, html_body)
        except OSError as exc:
            _log(child, f"Email could not write the outbox ({exc.__class__.__name__}).")
            return {"ok": False, "error": "outbox"}
        _log(child, "Email dry-run saved today's note.")
        return {"ok": True, "dry_run": True}
    address = (os.getenv("GMAIL_ADDRESS") or "").strip()
    password = _app_password()
    if not address or not password:
        try:
            _outbox_write(record, html_body)
        except OSError:
            return {"ok": False, "error": "outbox"}
        return {"ok": True, "dry_run": True}
    message = EmailMessage()
    message["From"] = address
    message["To"] = to
    message["Subject"] = subject
    message.set_content(plain)
    message.add_alternative(html_body, subtype="html")
    if pdf and pdf.startswith(b"%PDF"):
        message.add_attachment(pdf, maintype="application", subtype="pdf", filename=filename)
    if invite:
        method = "REQUEST" if b"METHOD:REQUEST" in invite else "PUBLISH"
        message.add_attachment(
            invite.decode("utf-8"),
            subtype="calendar",
            filename="invite.ics",
            params={"method": method},
        )
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=20) as smtp:
            smtp.login(address, password)
            smtp.send_message(message)
    except smtplib.SMTPAuthenticationError as exc:
        _log(child, f"Email login failed: Gmail did not accept the app password ({_quiet(str(exc))}).")
        return {"ok": False, "error": "login"}
    except (OSError, smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected) as exc:
        _log(child, f"Email could not reach Gmail ({exc.__class__.__name__}). Check the internet.")
        return {"ok": False, "error": "network"}
    except Exception as exc:
        _log(child, f"Email could not be sent ({exc.__class__.__name__}: {_quiet(str(exc))}). Nothing crashed.")
        return {"ok": False, "error": "send"}
    _log(child, "Email sent today's note.")
    return {"ok": True}


def send_today(child: dict[str, Any], when: datetime | None = None, *, kind: str = "daily") -> dict[str, Any]:
    email = child.get("email") if isinstance(child.get("email"), dict) else {}
    target = str(email.get("address") or "").strip()
    if not email.get("consent") or not target:
        return {"ok": False, "error": "no_email"}
    local = when or datetime.now(ZoneInfo(_zone(child)))
    if local.tzinfo is None:
        local = local.replace(tzinfo=ZoneInfo(_zone(child)))
    zone = _zone(child)
    today = local.astimezone(ZoneInfo(zone)).date()
    family, invite = _family_mission(child, today + timedelta(days=1), zone, target)
    rendered = render_email(child, today, family)
    pdf = _report_pdf(child)
    result = deliver(
        target,
        rendered["subject"],
        rendered["plain"],
        rendered["html"],
        child,
        pdf=pdf or None,
        filename="kanz-week.pdf",
        invite=invite,
    )
    if result.get("ok") and family:
        append_log(
            child,
            "Planner",
            f"Put tomorrow's family mission in the parent's calendar: {family['title']} at {family['when']}. {family['reason']}",
        )
        try:
            save_child(child)
        except Exception:
            pass
    if result.get("ok") and child.get("feedback_echo"):
        child["feedback_echo"] = ""
        try:
            save_child(child)
        except Exception:
            pass
    return result


def _family_mission(child: dict[str, Any], day: date, zone: str, parent: str) -> tuple[dict[str, Any] | None, bytes | None]:
    """Planner: pick tomorrow's family mission, a time, and build the calendar invite."""
    try:
        from channels.calendar_invite import google_link, ics_invite, pick_family_mission, pretty_time

        mission = pick_family_mission(child, day)
        if not mission:
            return None, None
        mission = dict(mission)
        mission["title"] = guard_text(str(mission.get("title") or ""), "mission", child, use_model=False)
        name = _first_name(child)
        weekday = day.strftime("%A")
        mission["when"] = f"{weekday} {pretty_time(mission['at'])}"
        mission["google"] = google_link(mission, day, zone, name)
        sender = (os.getenv("GMAIL_ADDRESS") or "").strip()
        invite = ics_invite(mission, day, zone, name, organizer=sender, attendee=parent)
        return mission, invite
    except Exception:
        return None, None


def _report_pdf(child: dict[str, Any]) -> bytes:
    """The weekly PDF goes at the bottom of every parent email."""
    try:
        from kids.report_pdf import build_pdf

        return build_pdf(child, 7) or b""
    except Exception:
        return b""


def send_test(child: dict[str, Any]) -> dict[str, Any]:
    email = child.get("email") if isinstance(child.get("email"), dict) else {}
    target = str(email.get("address") or "").strip()
    if not email.get("consent") or not target:
        return {"ok": False, "error": "no_email"}
    name = _first_name(child)
    today = datetime.now(ZoneInfo(_zone(child))).date()
    link = feedback_link(str(child.get("child_id") or ""), today.isoformat())
    subject = guard_text(f"Kanz AI test for {name}", "line", child, use_model=False)
    button = guard_text(f"Tell Zuzu how {name} did today", "line", child, use_model=False)
    plain = f"Hello! This is a test email for {name}.\n{button}: {link}\nMade by Kanz AI"
    html_body = (
        "<div style=\"font-family:Nunito,Trebuchet MS,sans-serif;background:#fff6e8;color:#1a2744;padding:24px\">"
        "<div style=\"max-width:560px;margin:0 auto;background:#fffdf8;border:4px solid #1f3a8a;border-radius:28px;padding:22px\">"
        f"<h1 style=\"color:#1f3a8a\">Hello! This is a test email for {html.escape(name)}.</h1>"
        f"<p style=\"text-align:center\"><a href=\"{html.escape(link)}\" style=\"display:inline-block;background:#1f3a8a;color:#fff;text-decoration:none;font-weight:800;padding:14px 22px;border-radius:999px\">{html.escape(button)}</a></p>"
        "<p style=\"text-align:center;color:#1f3a8a\">Made by Kanz AI</p></div></div>"
    )
    return deliver(target, subject, plain, html_body, child, pdf=_report_pdf(child) or None, filename="kanz-week.pdf")


def send_due(now: datetime | None = None) -> int:
    """Send the daily email when the child's city clock hits DAILY_EMAIL_HOUR."""
    sent = 0
    hour = daily_hour()
    moment = now or datetime.now(timezone.utc)
    try:
        paths = list(store.OUTPUT_DIR.glob("*.json"))
    except OSError:
        return 0
    for path in paths:
        try:
            child = load_child(path.stem)
            if not child:
                continue
            email = child.get("email") if isinstance(child.get("email"), dict) else {}
            if not email.get("consent") or not str(email.get("address") or "").strip() or email.get("stopped"):
                continue
            local = moment.astimezone(ZoneInfo(_zone(child)))
            today = local.date().isoformat()
            if local.hour != hour or str(email.get("last_daily") or "") == today:
                continue
            result = send_today(child, local)
            if not result.get("ok"):
                continue
            child = load_child(str(child.get("child_id") or path.stem)) or child
            email = dict(child.get("email") or {})
            email["last_daily"] = today
            child["email"] = email
            append_log(child, "Feedback", "Email sent the daily note.")
            save_child(child)
            sent += 1
        except Exception:
            continue
    return sent
