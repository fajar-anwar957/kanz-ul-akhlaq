"""Optional family faith features (prayers, hadith, mosque, Jummah, Ramadan, Eid).

The code stays, but it is off unless KANZ_FAITH=1 is set. With it off, the agents
plan, write and report with universal values only.
"""

from __future__ import annotations

import os
import re
from typing import Any

FAITH_MISSION_IDS = frozenset(
    {
        "kin_salam_first",
        "res_salam_dada",
        "res_salam_dadi",
        "res_salam_nana",
        "res_salam_nani",
        "res_ask_dua",
        "gra_dua_food",
        "gra_notice_weather",
        "tog_salah_one",
        "tog_dua_night",
        "ctx_jummah_ready",
        "ctx_ramadan_suhoor",
        "ctx_ramadan_iftar",
        "ctx_ramadan_share",
        "ctx_eid_card_dadi",
        "ctx_eid_card_home",
        "ctx_new_year_thanks",
    }
)
FAITH_GAME_IDS = frozenset({"wudu_steps", "salah_steps", "dua_memory"})
FAITH_PLACES = frozenset({"mosque", "masjid", "masjid_courtyard"})

_FAITH_WORDS = re.compile(
    r"\b(salah|salat|namaz|prayer|pray|wudu|dua|mosque|masjid|jummah|quran|hadith|"
    r"bismillah|alhamdulillah|mashaallah|inshaallah|ramadan|iftar|suhoor|eid|islamic)\b",
    re.I,
)


def faith_on() -> bool:
    return os.getenv("KANZ_FAITH", "0").strip().lower() in {"1", "true", "yes", "on"}


def is_faith_mission(mission: dict[str, Any]) -> bool:
    if str(mission.get("id") or "") in FAITH_MISSION_IDS:
        return True
    text = f"{mission.get('title_en') or ''} {mission.get('why_en') or ''}"
    return bool(_FAITH_WORDS.search(text))


def allowed_missions(missions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if faith_on():
        return missions
    return [m for m in missions if not is_faith_mission(m)]


def allowed_games(game_ids: list[str]) -> list[str]:
    if faith_on():
        return game_ids
    return [g for g in game_ids if g not in FAITH_GAME_IDS]
