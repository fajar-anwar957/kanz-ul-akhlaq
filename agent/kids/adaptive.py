"""Change the teaching method when a value is skipped, or make it a little harder."""

from __future__ import annotations

from kids.store import _memory, recent_days

LADDER = ("story", "easy", "family")


def count_misses(child: dict, value: str, before: str, days: int = 7) -> int:
    total = 0
    for _key, day in recent_days(child, n=days, before=before):
        missions = {
            str(m.get("id")): m for m in (day.get("missions") or []) if isinstance(m, dict)
        }
        for mid in day.get("swapped") or []:
            mission = missions.get(str(mid))
            if mission and str(mission.get("value") or "") == value:
                total += 1
        for item in day.get("skipped") or []:
            if isinstance(item, dict) and str(item.get("value") or "") == value:
                total += 1
    return total


def success_streak(child: dict, value: str, before: str) -> int:
    streak = 0
    rows = recent_days(child, n=7, before=before)
    for _key, day in reversed(rows):
        missions = [m for m in (day.get("missions") or []) if isinstance(m, dict) and str(m.get("value") or "") == value]
        if not missions:
            continue
        done = {str(item) for item in (day.get("done") or [])}
        swapped = {str(item) for item in (day.get("swapped") or [])}
        finished = [m for m in missions if str(m.get("id")) in done and str(m.get("id")) not in swapped]
        missed = [m for m in missions if str(m.get("id")) not in done or str(m.get("id")) in swapped]
        if finished and not missed:
            streak += 1
            continue
        if missed:
            break
    return streak


def choose_method(misses: int, streak: int, previous: str = "normal") -> str:
    """Story, then easier, then family after repeated skips. Harder after a run of success."""
    if misses >= 3:
        if previous in LADDER:
            index = LADDER.index(previous)
            return LADDER[min(index + 1, len(LADDER) - 1)]
        return "story"
    if streak >= 3:
        return "harder"
    return "normal"


def method_for(child: dict, value: str, today: str) -> str:
    misses = count_misses(child, value, today)
    streak = success_streak(child, value, today)
    memory = _memory(child)
    adapt = dict(memory.get("adapt") or {})
    prev = adapt.get(value) if isinstance(adapt.get(value), dict) else {}
    previous = str(prev.get("method") or "normal")
    if str(prev.get("date") or "") == today and previous:
        return previous
    method = choose_method(misses, streak, previous if misses >= 3 else "normal")
    adapt[value] = {"method": method, "date": today}
    memory["adapt"] = adapt
    child["memory"] = memory
    return method
