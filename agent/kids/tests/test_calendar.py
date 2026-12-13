"""Tomorrow's family mission goes into the parent's calendar."""
from datetime import date

from channels import calendar_invite as ci


def test_friday_picks_jummah_and_invite_is_valid():
    friday = date(2026, 12, 18)
    m = ci.pick_family_mission({"id": "c1", "name": "Ayaan"}, friday)
    assert m and m["id"] == "ctx_jummah_ready"
    assert "DTSTART:20261218T070000Z" in ci.ics_invite(m, friday, "Asia/Karachi", "Ayaan").decode()
    ics = ci.ics_invite(m, friday, "Asia/Karachi", "Ayaan", organizer="a@b.com", attendee="p@q.com").decode()
    assert "BEGIN:VCALENDAR" in ics and "METHOD:REQUEST" in ics
    assert "BEGIN:VALARM" in ics and "END:VCALENDAR" in ics
    assert "calendar.google.com" in ci.google_link(m, friday, "Asia/Karachi", "Ayaan")
