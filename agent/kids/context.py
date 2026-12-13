"""Small context tools the Planner calls before choosing missions.

Each tool has a short timeout and a safe fallback so a missing network
never stops the day plan.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any
from urllib.error import URLError
from urllib.request import urlopen

from kids.store import append_log

TOOL_TIMEOUT = 3.0

# Tabular civil Hijri conversion (no network). The app may send a Umm al-Qura date.
_HIJRI_MONTHS = (
    "",
    "Muharram",
    "Safar",
    "Rabi al-Awwal",
    "Rabi al-Thani",
    "Jumada al-Awwal",
    "Jumada al-Thani",
    "Rajab",
    "Shaban",
    "Ramadan",
    "Shawwal",
    "Dhul Qadah",
    "Dhul Hijjah",
)


def _julian_day(d: date) -> int:
    year, month, day = d.year, d.month, d.day
    a = (14 - month) // 12
    y = year + 4800 - a
    m = month + 12 * a - 3
    return day + (153 * m + 2) // 5 + 365 * y + y // 4 - y // 100 + y // 400 - 32045


def hijri_from_gregorian(d: date) -> tuple[int, int, int]:
    """Return (year, month, day) on the tabular Islamic calendar."""
    jd = _julian_day(d)
    cycle = jd - 1948440 + 10632
    n = (cycle - 1) // 10631
    rest = cycle - 10631 * n + 354
    j = ((10985 - rest) // 5316) * ((50 * rest) // 17719) + (rest // 5670) * ((43 * rest) // 15238)
    rest = rest - ((30 - j) // 15) * ((17719 * j) // 50) - (j // 16) * ((15238 * j) // 43) + 29
    month = (24 * rest) // 709
    day = rest - (709 * month) // 24
    year = 30 * n + j - 30
    return int(year), int(month), int(day)


def parse_hijri(raw: str | None, fallback: date) -> tuple[int, int, int]:
    text = (raw or "").strip()
    parts = [p for p in text.replace("/", "-").split("-") if p.strip().isdigit()]
    if len(parts) == 3:
        nums = [int(p) for p in parts]
        # Year is the large number, whether the app sends year-month-day or day-month-year.
        if nums[0] > 1300:
            return nums[0], min(12, max(1, nums[1])), min(30, max(1, nums[2]))
        if nums[2] > 1300:
            return nums[2], min(12, max(1, nums[1])), min(30, max(1, nums[0]))
    return hijri_from_gregorian(fallback)


def tool_today(d: date, hijri_raw: str | None = None) -> dict[str, Any]:
    try:
        year, month, day = parse_hijri(hijri_raw, d)
        name = _HIJRI_MONTHS[month] if 1 <= month <= 12 else "Hijri"
        return {
            "ok": True,
            "date": d.isoformat(),
            "weekday": d.strftime("%A"),
            "hijri": f"{day} {name} {year}",
            "hijri_year": year,
            "hijri_month": month,
            "hijri_day": day,
        }
    except Exception:
        return {
            "ok": False,
            "date": d.isoformat(),
            "weekday": d.strftime("%A"),
            "hijri": "",
            "hijri_month": 0,
            "hijri_day": 0,
        }


def tool_islamic_moments(today: dict[str, Any], d: date) -> dict[str, Any]:
    month = int(today.get("hijri_month") or 0)
    day = int(today.get("hijri_day") or 0)
    moments: list[str] = []
    from kids.faith import faith_on

    if not faith_on():
        return {"ok": True, "moments": moments}
    try:
        if d.weekday() == 4:
            moments.append("jummah")
        if month == 9:
            moments.append("ramadan")
        if month == 9 and day >= 27:
            moments.append("eid_fitr_eve")
        if month == 12 and day >= 8:
            moments.append("eid_adha_eve")
        if month == 1 and day <= 3:
            moments.append("islamic_new_year")
    except Exception:
        moments = []
    return {"ok": True, "moments": moments}


def tool_prayers(prayers: dict[str, Any] | None, city: str) -> dict[str, Any]:
    clean: dict[str, str] = {}
    if isinstance(prayers, dict):
        for name in ("fajr", "dhuhr", "asr", "maghrib", "isha"):
            value = prayers.get(name)
            if value:
                clean[name] = str(value)[:16]
    if clean:
        return {"ok": True, "city": city or "home", "prayers": clean}
    return {"ok": False, "city": city or "home", "prayers": {}}


def tool_weather(lat: float | None, lon: float | None, city: str) -> dict[str, Any]:
    """Rain, very hot (above 40 C), or normal. Open-Meteo needs no key."""
    fallback = {"ok": False, "condition": "normal", "city": city or "home", "temp_c": None, "reason": "unavailable"}
    if lat is None or lon is None:
        fallback["reason"] = "no location"
        return fallback
    url = (
        "https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lon}&current=temperature_2m,precipitation,weather_code"
    )
    try:
        with urlopen(url, timeout=TOOL_TIMEOUT) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        current = payload.get("current") or {}
        temp = current.get("temperature_2m")
        rain_mm = float(current.get("precipitation") or 0)
        code = int(current.get("weather_code") or 0)
        condition = "normal"
        if rain_mm > 0 or code >= 51:
            condition = "rain"
        elif temp is not None and float(temp) > 40:
            condition = "very_hot"
        return {
            "ok": True,
            "condition": condition,
            "city": city or "home",
            "temp_c": None if temp is None else round(float(temp), 1),
            "reason": condition,
        }
    except (URLError, TimeoutError, OSError, ValueError, TypeError, json.JSONDecodeError):
        return fallback


def gather_context(
    child: dict[str, Any],
    d: date,
    *,
    hijri: str | None = None,
    lat: float | None = None,
    lon: float | None = None,
    city: str | None = None,
    prayers: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Call every tool, log the result in plain English, and never raise."""
    place = (city or str(child.get("city") or "") or "home").strip()
    today = tool_today(d, hijri)
    moments = tool_islamic_moments(today, d)
    salah = tool_prayers(prayers, place)
    weather = tool_weather(lat, lon, place)

    if today.get("hijri"):
        append_log(child, "Tools", f"Planner used Today: {today['weekday']} {today['date']}, Hijri {today['hijri']}.")
    else:
        append_log(child, "Tools", f"Planner used Today: {today['weekday']} {today['date']}. Hijri date was unavailable.")

    named = moments.get("moments") or []
    if named:
        append_log(child, "Tools", "Planner used Islamic moments: " + ", ".join(named) + ".")
    else:
        append_log(child, "Tools", "Planner used Islamic moments: an ordinary day, so the usual values stay.")

    if salah.get("ok"):
        brief = ", ".join(f"{name} {value}" for name, value in salah["prayers"].items())
        append_log(child, "Tools", f"Planner used Prayer times for {place}: {brief}.")
    else:
        append_log(child, "Tools", "Planner used Prayer times: none were sent, so the plan does not move around salah.")

    condition = str(weather.get("condition") or "normal")
    if weather.get("ok") and condition == "rain":
        append_log(child, "Tools", f"Planner used Weather: rain in {place}, so all missions are indoors today.")
    elif weather.get("ok") and condition == "very_hot":
        append_log(child, "Tools", f"Planner used Weather: very hot in {place}, so all missions are indoors today.")
    elif weather.get("ok"):
        append_log(child, "Tools", f"Planner used Weather: normal in {place}, so indoor and outdoor missions can both be used.")
    else:
        append_log(child, "Tools", f"Planner used Weather: unavailable for {place}, so missions stay as planned.")

    return {"today": today, "moments": named, "prayers": salah.get("prayers") or {}, "weather": weather, "city": place}


def context_from_request(
    child: dict[str, Any],
    d: date,
    *,
    hijri: str | None = None,
    lat: float | None = None,
    lon: float | None = None,
    city: str | None = None,
    prayers_raw: str | None = None,
) -> dict[str, Any]:
    prayers: dict[str, Any] | None = None
    if prayers_raw:
        try:
            parsed = json.loads(prayers_raw)
            if isinstance(parsed, dict):
                prayers = parsed
        except json.JSONDecodeError:
            prayers = None
    try:
        return gather_context(child, d, hijri=hijri, lat=lat, lon=lon, city=city, prayers=prayers)
    except Exception:
        append_log(child, "Tools", "Planner used context tools, and they fell back to an ordinary day.")
        return {"today": tool_today(d, None), "moments": [], "prayers": {}, "weather": {"condition": "normal", "ok": False}, "city": city or "home"}
