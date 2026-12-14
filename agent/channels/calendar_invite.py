"""Family mission calendar invites.

The Planner picks tomorrow's family mission and a good time for it. The daily
email then carries two ways to put it in the parent's calendar:

1. An "Add to Google Calendar" button (a plain link, no sign-in for the app).
2. An attached invite.ics file, which Gmail, Outlook and iPhone Calendar open.

Nothing here needs a Google account, a key or an approval.
"""

from __future__ import annotations

import hashlib
from datetime import date, datetime, time, timedelta
from typing import Any
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

from kids.planner import _load_bank, _weakest_focus, age_ok, normalize_age

# Evening family time, and the slot before Friday prayer.
FAMILY_TIME = time(19, 30)
JUMMAH_TIME = time(12, 0)
LENGTH_MINUTES = 30


def _together_pool(child: dict[str, Any]) -> list[dict[str, Any]]:
    age = normalize_age(str(child.get("age_group") or "7-8"))
    return [m for m in _load_bank() if m.get("together") and age_ok(m, age)]


def pick_family_mission(child: dict[str, Any], day: date) -> dict[str, Any] | None:
    """Choose tomorrow's family mission and its time, with a reason for the log."""
    days = child.get("days") if isinstance(child.get("days"), dict) else {}
    planned = days.get(day.isoformat()) if isinstance(days.get(day.isoformat()), dict) else {}
    language = str(child.get("language") or "en")
    suffix = "ur" if language.startswith("ur") else ("roman" if language.startswith("roman") else "en")

    def title_of(mission: dict[str, Any]) -> str:
        return str(mission.get(f"title_{suffix}") or mission.get("title_en") or mission.get("title") or "").strip()

    # Friday: get ready for Jummah together, before the prayer.
    from kids.faith import faith_on

    if faith_on() and day.weekday() == 4:
        jummah = next((m for m in _load_bank() if m.get("id") == "ctx_jummah_ready"), None)
        if jummah:
            return {
                "id": "ctx_jummah_ready",
                "title": title_of(jummah) or "Get ready for Jummah together",
                "icon": str(jummah.get("icon") or "🕌"),
                "value": str(jummah.get("value") or "helping"),
                "at": JUMMAH_TIME,
                "reason": "Tomorrow is Friday, so the family gets ready for Jummah before the prayer.",
            }

    # A family mission the Planner already chose for that day.
    for mission in planned.get("missions") or []:
        if isinstance(mission, dict) and mission.get("together"):
            return {
                "id": str(mission.get("id") or "family"),
                "title": str(mission.get("title") or title_of(mission) or "Family time"),
                "icon": str(mission.get("icon") or "🏡"),
                "value": str(mission.get("value") or "kindness"),
                "at": FAMILY_TIME,
                "reason": "The Planner already chose this family mission for tomorrow.",
            }

    pool = _together_pool(child)
    if not pool:
        return None
    weak = _weakest_focus(child)
    matching = [m for m in pool if m.get("value") == weak] or pool
    seed = f"{child.get('child_id')}:{day.isoformat()}"
    pick = matching[int(hashlib.sha256(seed.encode("utf-8")).hexdigest(), 16) % len(matching)]
    weak_label = weak.replace("_", " ")
    reason = (
        f"{weak_label.capitalize()} needs the most care, so the family mission practises it together."
        if pick.get("value") == weak
        else "A calm family mission to end the day together."
    )
    return {
        "id": str(pick.get("id")),
        "title": title_of(pick) or "Family time",
        "icon": str(pick.get("icon") or "🏡"),
        "value": str(pick.get("value") or "kindness"),
        "at": FAMILY_TIME,
        "reason": reason,
    }


def _when(day: date, at: time, zone: str) -> tuple[datetime, datetime]:
    start = datetime.combine(day, at, tzinfo=ZoneInfo(zone))
    return start, start + timedelta(minutes=LENGTH_MINUTES)


def _utc(moment: datetime) -> str:
    return moment.astimezone(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def google_link(mission: dict[str, Any], day: date, zone: str, child_name: str) -> str:
    start, end = _when(day, mission["at"], zone)
    query = urlencode(
        {
            "action": "TEMPLATE",
            "text": f"Kanz AI family mission: {mission['title']}",
            "dates": f"{_utc(start)}/{_utc(end)}",
            "details": f"A small good deed to do together with {child_name}. Chosen by the Kanz AI Planner.",
            "ctz": zone,
        }
    )
    return f"https://calendar.google.com/calendar/render?{query}"


def ics_invite(
    mission: dict[str, Any],
    day: date,
    zone: str,
    child_name: str,
    organizer: str = "",
    attendee: str = "",
) -> bytes:
    """A standard calendar invite (RFC 5545) with a 15-minute reminder."""
    start, end = _when(day, mission["at"], zone)
    stamp = datetime.now(ZoneInfo("UTC")).strftime("%Y%m%dT%H%M%SZ")
    uid = hashlib.sha256(f"{child_name}:{mission['id']}:{day.isoformat()}".encode("utf-8")).hexdigest()[:24]
    summary = _escape(f"Kanz AI family mission: {mission['title']}")
    details = _escape(f"A small good deed to do together with {child_name}. Chosen by the Kanz AI Planner.")
    lines = [
        "BEGIN:VCALENDAR",
        "PRODID:-//Kanz AI//Family missions//EN",
        "VERSION:2.0",
        "CALSCALE:GREGORIAN",
        "METHOD:REQUEST" if organizer and attendee else "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:{uid}@kanz-ai",
        f"DTSTAMP:{stamp}",
        f"DTSTART:{_utc(start)}",
        f"DTEND:{_utc(end)}",
        f"SUMMARY:{summary}",
        f"DESCRIPTION:{details}",
    ]
    if organizer and attendee:
        lines.append(f"ORGANIZER;CN=Kanz AI:mailto:{organizer}")
        lines.append(f"ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:{attendee}")
    lines += [
        "STATUS:CONFIRMED",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:Family mission in 15 minutes",
        "TRIGGER:-PT15M",
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return ("\r\n".join(lines) + "\r\n").encode("utf-8")


def pretty_time(at: time) -> str:
    hour = at.hour % 12 or 12
    suffix = "am" if at.hour < 12 else "pm"
    return f"{hour}:{at.minute:02d} {suffix}"
