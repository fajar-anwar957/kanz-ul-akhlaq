"""One or two cream A4 pages for the parent weekly report."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from kids import coach, hadith
from kids.faith import faith_on
from kids.guardian import guard_text
from kids.store import FOCUS_VALUES, append_log, recent_days

CREAM = (1, 0.97, 0.93)
NAVY = (0.10, 0.15, 0.27)
PINK = (0.88, 0.34, 0.48)
GOLD = (0.77, 0.54, 0.07)
GREEN = (0.18, 0.75, 0.44)


def _past_scores(child: dict[str, Any], start: str) -> dict[str, float]:
    hist = [item for item in (child.get("score_history") or []) if isinstance(item, dict) and str(item.get("date") or "") <= start]
    if hist:
        scores = hist[-1].get("scores") or {}
        return {key: float(scores.get(key, 0.5)) for key in FOCUS_VALUES}
    return {key: 0.5 for key in FOCUS_VALUES}


def _now_scores(child: dict[str, Any]) -> dict[str, float]:
    scores = child.get("value_scores") or {}
    return {key: float(scores.get(key, 0.5)) for key in FOCUS_VALUES}


def _prayer_streak(child: dict[str, Any], end: date) -> int:
    days = child.get("days") or {}
    streak = 0
    cursor = end
    for _ in range(30):
        day = days.get(cursor.isoformat())
        prayers = (day or {}).get("prayers") if isinstance(day, dict) else None
        if not prayers:
            if streak == 0 and cursor == end:
                cursor = cursor - timedelta(days=1)
                continue
            break
        streak += 1
        cursor = cursor - timedelta(days=1)
    return streak


def report_facts(child: dict[str, Any], days: int = 7) -> dict[str, Any]:
    days = max(1, min(int(days or 7), 30))
    end = date.today()
    start = end - timedelta(days=days - 1)
    rows = [(key, day) for key, day in recent_days(child, n=days) if key >= start.isoformat()]
    missions_done = 0
    stories = 0
    highlights: list[str] = []
    screen: list[tuple[str, int]] = []
    for key, day in rows:
        done_ids = {str(item) for item in (day.get("done") or [])}
        missions_done += len(done_ids)
        if day.get("story_done"):
            stories += 1
        screen.append((key[5:], int(day.get("screen_minutes") or 0)))
        missions = {str(m.get("id")): m for m in (day.get("missions") or []) if isinstance(m, dict)}
        for mid in done_ids:
            mission = missions.get(mid)
            if mission and len(highlights) < 3:
                highlights.append(str(mission.get("title") or mid)[:80])
    while len(highlights) < 3:
        highlights.append("A quiet day of practice at home.")
    tip_report = coach.parent_tip(child) if hasattr(coach, "parent_tip") else None
    if not tip_report:
        full = coach.week_report(child)
        tip = str((full.get("tips") or ["Notice one good deed out loud."])[0])
    else:
        tip = str(tip_report)
    tip = guard_text(tip, "pdf", child)
    strong = max(FOCUS_VALUES, key=lambda key: _now_scores(child).get(key, 0.5))
    verse = hadith.verified_for_value(strong) or hadith.verified_for_value("")
    if not isinstance(verse, dict) or not verse.get("verified"):
        verse = None
    name = guard_text(str(child.get("name") or "Friend"), "mission", child)
    return {
        "name": name,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "then": _past_scores(child, start.isoformat()),
        "now": _now_scores(child),
        "missions_done": missions_done,
        "stories": stories,
        "prayer_streak": _prayer_streak(child, end),
        "screen": screen,
        "highlights": [guard_text(item, "pdf", child) for item in highlights[:3]],
        "tip": tip,
        "hadith": verse,
    }


def _fallback_pdf(facts: dict[str, Any]) -> bytes:
    from parent.pdf_util import lines_to_pdf

    lines = [
        f"{facts['name']}",
        f"{facts['start']} to {facts['end']}",
        f"Missions done: {facts['missions_done']}",
        f"Stories played: {facts['stories']}",
        *([f"Prayer streak: {facts['prayer_streak']}"] if faith_on() else []),
        "Screen time: " + ", ".join(f"{day} {mins}m" for day, mins in facts["screen"]),
        "Highlights:",
        *facts["highlights"],
        f"Tip: {facts['tip']}",
    ]
    verse = facts.get("hadith")
    if isinstance(verse, dict) and verse.get("verified") and verse.get("english"):
        lines.append(str(verse.get("english")))
        lines.append(str(verse.get("reference") or ""))
    lines.append("Made by Kanz AI")
    return lines_to_pdf("Kanz AI weekly report", lines)


def build_pdf(child: dict[str, Any], days: int = 7) -> bytes:
    facts = report_facts(child, days)
    append_log(child, "Coach", f"Weekly PDF for {facts['name']} from {facts['start']} to {facts['end']}.")
    try:
        return _reportlab_pdf(facts)
    except Exception:
        return _fallback_pdf(facts)


def _reportlab_pdf(facts: dict[str, Any]) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    buffer = __import__("io").BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    pdf.setFillColorRGB(*CREAM)
    pdf.rect(0, 0, width, height, fill=1, stroke=0)
    pdf.setFillColorRGB(*NAVY)
    pdf.setFont("Times-Bold", 22)
    pdf.drawString(40, height - 52, "Kanz AI")
    pdf.setFont("Times-Roman", 12)
    pdf.drawString(40, height - 74, f"{facts['name']}  ·  {facts['start']} to {facts['end']}")

    y = height - 110
    pdf.setFont("Times-Bold", 12)
    pdf.drawString(40, y, "Values, then and now")
    y -= 18
    label_w = 110
    bar_w = 150
    for key in FOCUS_VALUES:
        then = max(0.0, min(1.0, facts["then"].get(key, 0.5)))
        now = max(0.0, min(1.0, facts["now"].get(key, 0.5)))
        pdf.setFont("Times-Roman", 8)
        pdf.setFillColorRGB(*NAVY)
        pdf.drawString(40, y, key.replace("_", " ")[:18])
        pdf.setFillColorRGB(0.9, 0.9, 0.92)
        pdf.roundRect(40 + label_w, y - 2, bar_w, 8, 3, fill=1, stroke=0)
        pdf.setFillColorRGB(*GOLD)
        pdf.roundRect(40 + label_w, y - 2, bar_w * then, 8, 3, fill=1, stroke=0)
        pdf.setFillColorRGB(0.9, 0.9, 0.92)
        pdf.roundRect(40 + label_w + bar_w + 16, y - 2, bar_w, 8, 3, fill=1, stroke=0)
        pdf.setFillColorRGB(*PINK)
        pdf.roundRect(40 + label_w + bar_w + 16, y - 2, bar_w * now, 8, 3, fill=1, stroke=0)
        y -= 16
        if y < 160:
            pdf.showPage()
            pdf.setFillColorRGB(*CREAM)
            pdf.rect(0, 0, width, height, fill=1, stroke=0)
            y = height - 48
            pdf.setFillColorRGB(*NAVY)

    pdf.setFillColorRGB(*NAVY)
    pdf.setFont("Times-Bold", 12)
    y -= 10
    pdf.drawString(40, y, "This week")
    y -= 16
    pdf.setFont("Times-Roman", 11)
    screen_bits = ", ".join(f"{day} {mins} min" for day, mins in facts["screen"]) or "No screen time recorded"
    for line in (
        f"Missions done: {facts['missions_done']}",
        f"Stories played: {facts['stories']}",
        *([f"Prayer streak: {facts['prayer_streak']}"] if faith_on() else []),
        f"Daily screen time: {screen_bits}",
    ):
        pdf.drawString(40, y, line[:110])
        y -= 14

    y -= 8
    pdf.setFillColorRGB(*GREEN)
    pdf.roundRect(36, y - 62, width - 72, 74, 10, fill=1, stroke=0)
    pdf.setFillColorRGB(1, 1, 1)
    pdf.setFont("Times-Bold", 11)
    pdf.drawString(48, y, "Highlights")
    pdf.setFont("Times-Roman", 10)
    for index, line in enumerate(facts["highlights"]):
        pdf.drawString(48, y - 16 - index * 14, f"• {line[:90]}")
    y -= 84

    pdf.setFillColorRGB(*NAVY)
    pdf.setFont("Times-Bold", 11)
    pdf.drawString(40, y, "A note for parents")
    y -= 14
    pdf.setFont("Times-Roman", 10)
    pdf.drawString(40, y, str(facts["tip"])[:110])
    y -= 28

    verse = facts.get("hadith")
    if isinstance(verse, dict) and verse.get("verified") and verse.get("english"):
        pdf.setFillColorRGB(0.93, 0.9, 1)
        pdf.roundRect(36, y - 46, width - 72, 58, 10, fill=1, stroke=0)
        pdf.setFillColorRGB(*NAVY)
        pdf.setFont("Times-Italic", 10)
        pdf.drawString(48, y, str(verse.get("english"))[:110])
        pdf.setFont("Times-Roman", 9)
        pdf.drawString(48, y - 16, str(verse.get("reference") or "")[:80])
        y -= 70

    pdf.setFont("Times-Roman", 9)
    pdf.drawString(40, 36, "Made by Kanz AI")
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
