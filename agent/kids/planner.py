"""Daily planner: 3 home-fitting missions + story/game hints + mascot lines."""

from __future__ import annotations

import json
import hashlib
from datetime import date
from pathlib import Path
from typing import Any

from kids import coach
from kids.store import FOCUS_VALUES, append_log, day_key, recent_days
from shared.llm import LLMError, ask_llm

BANK_PATH = Path(__file__).resolve().parent / "mission_bank.json"

AGE_ALIASES = {
    "5 to 6": "5-6",
    "5-6": "5-6",
    "7 to 8": "7-8",
    "7-8": "7-8",
    "9 to 10": "9-10",
    "9-10": "9-10",
    "11 to 12": "11-12",
    "11-12": "11-12",
}

# needs tags that map from profile animals/family
NEED_ALIASES = {
    "ammi": "ammi",
    "abbu": "abbu",
    "dada": "dada",
    "dadi": "dadi",
    "nana": "nana",
    "nani": "nani",
    "brothers": "brothers",
    "sisters": "sisters",
    "cat": "cat",
    "goat": "goat",
    "hens": "hens",
    "cow": "cow",
    "parrot": "parrot",
    "plants": "plants",
    "garden": "garden",
    "none": "none",
}

GAMES_BY_AGE = {
    "5-6": ["find_billu", "good_or_not", "letter_trace"],
    "7-8": ["find_billu", "good_or_not", "wudu_steps", "kitchen_helper"],
    "9-10": ["good_or_not", "salah_steps", "dua_memory", "lost_and_found"],
    "11-12": ["good_deeds_run", "dua_memory", "farm_friends", "lost_and_found"],
}


def _load_bank() -> list[dict[str, Any]]:
    try:
        data = json.loads(BANK_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    missions = data.get("missions") if isinstance(data, dict) else data
    return [m for m in (missions or []) if isinstance(m, dict) and m.get("id")]


def normalize_age(age_group: str) -> str:
    raw = (age_group or "7-8").strip().lower()
    return AGE_ALIASES.get(raw, AGE_ALIASES.get(raw.replace(" ", ""), "7-8"))


def home_tags(child: dict[str, Any]) -> set[str]:
    tags: set[str] = set()
    for item in list(child.get("family") or []) + list(child.get("animals") or []):
        key = str(item).strip().lower().replace(" ", "_")
        if key in NEED_ALIASES:
            tags.add(NEED_ALIASES[key])
        elif key:
            tags.add(key)
    # plants/garden often listed under animals in onboarding
    return tags


def needs_met(mission: dict[str, Any], tags: set[str]) -> bool:
    needs = [str(n).strip().lower() for n in (mission.get("needs") or []) if str(n).strip()]
    if not needs:
        return True
    # OR semantics: any listed need present is enough (goat OR plants etc.)
    return any(n in tags for n in needs)


def age_ok(mission: dict[str, Any], age: str) -> bool:
    groups = [str(g) for g in (mission.get("age_groups") or [])]
    if not groups:
        return True
    return age in groups or any(AGE_ALIASES.get(g, g) == age for g in groups)


def localize_mission(mission: dict[str, Any], language: str) -> dict[str, Any]:
    lang = (language or "en").strip().lower()
    suffix = "en"
    if lang.startswith("ur"):
        suffix = "ur"
    elif lang.startswith("roman"):
        suffix = "roman"
    title = mission.get(f"title_{suffix}") or mission.get("title_en") or mission.get("title") or mission.get("id")
    why = mission.get(f"why_{suffix}") or mission.get("why_en") or mission.get("why") or ""
    out = {
        "id": mission["id"],
        "title": title,
        "why": why,
        "value": mission.get("value") or "kindness",
        "icon": mission.get("icon") or "⭐",
        "coins": int(mission.get("coins") or 10),
        "proof": mission.get("proof") or "self",
        "needs": list(mission.get("needs") or []),
    }
    if mission.get("together"):
        out["together"] = True
    return out


BALANCED_FOCUS = ["kindness", "honesty", "helping", "sharing", "gratitude"]


def _effective_focus(child: dict[str, Any]) -> list[str]:
    raw = child.get("focus_values") or []
    vals = [str(v).replace(" ", "_") for v in raw if str(v).strip()]
    if vals:
        return vals[:3]
    cid = str(child.get("id") or child.get("child_id") or "child")
    start = int(hashlib.sha1(cid.encode("utf-8")).hexdigest(), 16) % len(BALANCED_FOCUS)
    n = len(BALANCED_FOCUS)
    return [BALANCED_FOCUS[(start + i) % n] for i in range(3)]


def _weakest_focus(child: dict[str, Any]) -> str:
    focus = _effective_focus(child)
    scores = child.get("value_scores") or {}
    ranked = sorted(focus, key=lambda v: float(scores.get(v, 0.5)))
    return ranked[0] if ranked else "kindness"


def _variety_value(child: dict[str, Any], weak: str) -> str:
    focus = _effective_focus(child) or [str(v).replace(" ", "_") for v in FOCUS_VALUES]
    for v in focus:
        if v != weak:
            return v
    for v in FOCUS_VALUES:
        if v != weak:
            return v
    return "kindness"


def _recent_mission_ids(child: dict[str, Any], before: str) -> set[str]:
    used: set[str] = set()
    for _k, day in recent_days(child, n=7, before=before):
        for m in day.get("missions") or []:
            if isinstance(m, dict) and m.get("id"):
                used.add(str(m["id"]))
        for mid in day.get("done") or []:
            used.add(str(mid))
    return used


def _stable_pick(seed: str, items: list[dict[str, Any]], n: int) -> list[dict[str, Any]]:
    if not items:
        return []
    scored = []
    for i, item in enumerate(items):
        h = hashlib.sha256(f"{seed}:{item.get('id')}:{i}".encode()).hexdigest()
        scored.append((h, item))
    scored.sort(key=lambda t: t[0])
    return [t[1] for t in scored[:n]]


def _filter_candidates(
    bank: list[dict[str, Any]],
    *,
    child: dict[str, Any],
    value: str | None = None,
    together: bool | None = None,
    exclude: set[str] | None = None,
) -> list[dict[str, Any]]:
    age = normalize_age(str(child.get("age_group") or "7-8"))
    tags = home_tags(child)
    exclude = exclude or set()
    out: list[dict[str, Any]] = []
    for m in bank:
        mid = str(m.get("id"))
        if mid in exclude:
            continue
        if together is True and not m.get("together"):
            continue
        if together is False and m.get("together"):
            continue
        if value and str(m.get("value")) != value:
            continue
        if not age_ok(m, age):
            continue
        if not needs_met(m, tags):
            continue
        out.append(m)
    return out


def _mission_for_parent_message(text: str, bank: list[dict[str, Any]], child: dict[str, Any], exclude: set[str]) -> dict[str, Any] | None:
    lowered = (text or "").lower()
    value_hints = [
        ("fight", "kindness"),
        ("brother", "sharing"),
        ("sister", "sharing"),
        ("lie", "honesty"),
        ("truth", "honesty"),
        ("angry", "patience"),
        ("mess", "cleanliness"),
        ("dirty", "cleanliness"),
        ("elder", "respect_for_elders"),
        ("dada", "respect_for_elders"),
        ("dadi", "respect_for_elders"),
        ("animal", "kindness_to_animals"),
        ("cat", "kindness_to_animals"),
        ("goat", "kindness_to_animals"),
        ("thank", "gratitude"),
        ("promise", "keeping_promises"),
        ("help", "helping"),
    ]
    chosen_value = None
    for needle, val in value_hints:
        if needle in lowered:
            chosen_value = val
            break
    pool = _filter_candidates(bank, child=child, value=chosen_value, together=False, exclude=exclude)
    if not pool:
        pool = _filter_candidates(bank, child=child, together=False, exclude=exclude)
    if not pool:
        return None
    return _stable_pick(f"parent:{text[:40]}", pool, 1)[0]


def _enrich_titles_with_llm(missions: list[dict[str, Any]], child: dict[str, Any]) -> list[dict[str, Any]]:
    language = str(child.get("language") or "en")
    try:
        raw = ask_llm(
            system=(
                "You write short kid-friendly mission titles and one-line why text. "
                "Reply JSON only: {\"items\":[{\"id\":str,\"title\":str,\"why\":str}]}. "
                "No hadith or ayah. Keep each why under 90 characters."
            ),
            user=json.dumps(
                {
                    "name": child.get("name"),
                    "language": language,
                    "missions": [{"id": m["id"], "title": m["title"], "why": m["why"], "value": m["value"]} for m in missions],
                },
                ensure_ascii=False,
            ),
            json_mode=True,
            agent_name="kids_planner",
            temperature=0.3,
            max_tokens=400,
            timeout=8.0,
        )
        data = json.loads(raw)
        by_id = {str(x.get("id")): x for x in (data.get("items") or []) if isinstance(x, dict)}
        out = []
        for m in missions:
            copy = dict(m)
            hit = by_id.get(m["id"])
            if hit:
                title = str(hit.get("title") or "").strip()
                why = str(hit.get("why") or "").strip()
                if title:
                    copy["title"] = title[:80]
                if why:
                    copy["why"] = why[:140]
            out.append(copy)
        return out
    except (LLMError, json.JSONDecodeError, TypeError, ValueError):
        return missions


def plan_day(child: dict[str, Any], d: date | str) -> dict[str, Any]:
    """Plan three missions that fit the home, plus story/game/mascot lines."""
    key = day_key(d)
    bank = _load_bank()
    language = str(child.get("language") or "en")
    weak = _weakest_focus(child)
    variety = _variety_value(child, weak)
    exclude = _recent_mission_ids(child, before=key)
    chosen_raw: list[dict[str, Any]] = []
    logs: list[str] = []

    # Unhandled parent message → one answering mission
    messages = list(child.get("parent_messages") or [])
    unhandled_idx = None
    for i, msg in enumerate(messages):
        if isinstance(msg, dict) and not msg.get("handled"):
            unhandled_idx = i
            break
    if unhandled_idx is not None:
        msg = messages[unhandled_idx]
        hit = _mission_for_parent_message(str(msg.get("text") or ""), bank, child, exclude)
        if hit:
            chosen_raw.append(hit)
            exclude.add(str(hit["id"]))
            messages[unhandled_idx] = dict(msg, handled=True)
            child["parent_messages"] = messages
            logs.append(f"Answered parent note with mission {hit['id']} ({hit.get('value')}).")

    # Together mission (one of the three when possible)
    together_pool = _filter_candidates(bank, child=child, together=True, exclude=exclude)
    together_pick = _stable_pick(f"{key}:together:{child.get('child_id')}", together_pool, 1)
    if together_pick and len(chosen_raw) < 3:
        chosen_raw.append(together_pick[0])
        exclude.add(str(together_pick[0]["id"]))
        logs.append(f"Added together mission {together_pick[0]['id']}.")

    # Two for weakest focus (or fill remaining)
    need_weak = 2 if not any(str(m.get("value")) == weak for m in chosen_raw) else 1
    weak_pool = _filter_candidates(bank, child=child, value=weak, together=False, exclude=exclude)
    for m in _stable_pick(f"{key}:weak:{weak}", weak_pool, need_weak):
        if len(chosen_raw) >= 3:
            break
        chosen_raw.append(m)
        exclude.add(str(m["id"]))
    logs.append(f"Focused on weakest value {weak} (score {float((child.get('value_scores') or {}).get(weak, 0.5)):.2f}).")

    # Variety fill
    if len(chosen_raw) < 3:
        var_pool = _filter_candidates(bank, child=child, value=variety, together=False, exclude=exclude)
        for m in _stable_pick(f"{key}:var:{variety}", var_pool, 3 - len(chosen_raw)):
            chosen_raw.append(m)
            exclude.add(str(m["id"]))
        logs.append(f"Added variety from value {variety}.")

    # Absolute fill from any fitting mission
    if len(chosen_raw) < 3:
        any_pool = _filter_candidates(bank, child=child, together=False, exclude=exclude)
        for m in _stable_pick(f"{key}:any", any_pool, 3 - len(chosen_raw)):
            chosen_raw.append(m)
            exclude.add(str(m["id"]))
        if len(chosen_raw) < 3:
            # last resort: ignore recent exclude but still respect needs/age
            any_pool2 = _filter_candidates(bank, child=child, together=False, exclude={c["id"] for c in chosen_raw})
            for m in _stable_pick(f"{key}:fill", any_pool2, 3 - len(chosen_raw)):
                chosen_raw.append(m)

    chosen_raw = chosen_raw[:3]
    missions = [localize_mission(m, language) for m in chosen_raw]
    missions = _enrich_titles_with_llm(missions, child)

    age = normalize_age(str(child.get("age_group") or "7-8"))
    game_ids = list(GAMES_BY_AGE.get(age, GAMES_BY_AGE["7-8"]))[:2]
    # Friday jumuah hint in story value
    try:
        d_obj = date.fromisoformat(key)
    except ValueError:
        d_obj = date.today()
    story_value = weak
    if d_obj.weekday() == 4:  # Friday
        story_value = "respect_for_elders" if "respect_for_elders" in (child.get("focus_values") or []) else weak
        logs.append("Friday plan leans toward calm respect and Jumuah mood.")

    month = d_obj.month
    season = "mild"
    if month in (12, 1, 2):
        season = "winter"
    elif month in (3, 4, 5):
        season = "spring"
    elif month in (6, 7, 8):
        season = "monsoon"
    else:
        season = "autumn"
    logs.append(f"Season tag {season}; story value {story_value}.")

    mascot_lines = {
        "morning": coach.mascot_lines(child, "morning"),
        "night": coach.mascot_lines(child, "night"),
    }

    for line in logs[:4]:
        append_log(child, "Planner", line)

    return {
        "missions": missions,
        "story": {"value": story_value, "season": season},
        "game_ids": game_ids,
        "mascot_lines": mascot_lines,
    }


def swap_mission(child: dict[str, Any], d: date | str, mission_id: str) -> dict[str, Any] | None:
    """Replace one mission once per day. Returns the new mission or None."""
    key = day_key(d)
    days = child.get("days") or {}
    day = days.get(key)
    if not isinstance(day, dict):
        return None
    swapped = list(day.get("swapped") or [])
    if swapped:
        return None  # only once per day
    missions = list(day.get("missions") or [])
    idx = next((i for i, m in enumerate(missions) if isinstance(m, dict) and m.get("id") == mission_id), None)
    if idx is None:
        return None
    bank = _load_bank()
    exclude = {str(m.get("id")) for m in missions if isinstance(m, dict)} | set(day.get("done") or []) | set(swapped)
    exclude |= _recent_mission_ids(child, before=key)
    old = missions[idx]
    value = str(old.get("value") or "")
    together = bool(old.get("together"))
    pool = _filter_candidates(bank, child=child, value=value or None, together=together if together else False, exclude=exclude)
    if not pool:
        pool = _filter_candidates(bank, child=child, together=False, exclude=exclude)
    if not pool:
        return None
    pick = _stable_pick(f"{key}:swap:{mission_id}", pool, 1)[0]
    language = str(child.get("language") or "en")
    new_m = localize_mission(pick, language)
    missions[idx] = new_m
    day["missions"] = missions
    day["swapped"] = swapped + [mission_id]
    days[key] = day
    child["days"] = days
    append_log(child, "Planner", f"Swapped {mission_id} for {new_m['id']}.")
    return new_m
