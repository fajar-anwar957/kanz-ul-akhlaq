"""Mascot lines and weekly parent report."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from kids.guardian import guard_text
from kids.store import FOCUS_VALUES, append_log, recent_days
from shared.llm import LLMError, ask_llm

LINES_PATH = Path(__file__).resolve().parent / "lines.json"

_MOMENTS = ("morning", "mission_done", "all_done", "streak_lost", "night")


def _load_lines() -> dict[str, Any]:
    try:
        return json.loads(LINES_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"moments": {}}


def _lang_key(language: str) -> str:
    lang = (language or "en").strip().lower()
    if lang.startswith("ur"):
        return "ur"
    if lang.startswith("roman"):
        return "roman"
    return "en"


def mascot_lines(child: dict[str, Any], moment: str) -> str:
    """Return one short kind line for a moment."""
    moment = (moment or "morning").strip().lower()
    if moment not in _MOMENTS:
        moment = "morning"
    language = _lang_key(str(child.get("language") or "en"))
    name = str(child.get("name") or "Friend")

    try:
        raw = ask_llm(
            system=(
                "Write ONE short kind line for a child mascot (Yusuf). "
                'JSON only: {"line": str}. Max 110 characters. No hadith.'
            ),
            user=json.dumps(
                {"name": name, "moment": moment, "language": language},
                ensure_ascii=False,
            ),
            json_mode=True,
            agent_name="kids_coach",
            temperature=0.5,
            max_tokens=80,
            timeout=6.0,
        )
        data = json.loads(raw)
        line = guard_text(str(data.get("line") or "").strip(), "coach", child)
        if line:
            append_log(child, "Coach", f"Line for {moment}: {line[:60]}")
            return line[:140]
    except (LLMError, json.JSONDecodeError, TypeError, ValueError):
        pass

    bank = _load_lines().get("moments") or {}
    bucket = (bank.get(moment) or {}).get(language) or (bank.get(moment) or {}).get("en") or []
    if not bucket:
        fallback = {
            "morning": f"Salam {name}! Ready for a kind day?",
            "mission_done": f"MashaAllah {name}! Mission done.",
            "all_done": f"All done, {name}. Beautiful work today.",
            "streak_lost": f"It's okay {name}. We can start a new streak.",
            "night": f"Good night {name}. Sleep with a soft heart.",
        }
        return fallback.get(moment, f"Salam {name}!")
    # stable-ish pick from child id + moment
    seed = f"{child.get('child_id')}:{moment}:{language}"
    idx = abs(hash(seed)) % len(bucket)
    line = str(bucket[idx])
    if "{name}" in line:
        line = line.replace("{name}", name)
    return guard_text(line, "coach", child)


def week_report(child: dict[str, Any]) -> dict[str, Any]:
    """Plain parent report: what grew, what is weak, 2 tips."""
    scores = child.get("value_scores") or {}
    ranked = sorted(
        ((v, float(scores.get(v, 0.5))) for v in FOCUS_VALUES),
        key=lambda t: t[1],
        reverse=True,
    )
    strong = ranked[0][0] if ranked else "kindness"
    weak = ranked[-1][0] if ranked else "patience"
    days = recent_days(child, n=7)
    missions_done = 0
    for _k, day in days:
        missions_done += len(day.get("done") or [])

    try:
        raw = ask_llm(
            system=(
                "Write a plain parent week report for a kids akhlaq app. "
                'JSON: {"summary":str,"grew":str,"weak":str,"tips":[str,str]}. '
                "No hadith. Keep each string under 140 chars."
            ),
            user=json.dumps(
                {
                    "name": child.get("name"),
                    "strong": strong,
                    "weak": weak,
                    "missions_done": missions_done,
                    "scores": {v: round(float(scores.get(v, 0.5)), 2) for v in FOCUS_VALUES},
                },
                ensure_ascii=False,
            ),
            json_mode=True,
            agent_name="kids_coach_report",
            temperature=0.3,
            max_tokens=300,
            timeout=8.0,
        )
        data = json.loads(raw)
        tips = [guard_text(str(t), "coach", child) for t in (data.get("tips") or []) if str(t).strip()][:2]
        while len(tips) < 2:
            tips.append("Notice one good deed out loud each evening.")
        report = {
            "summary": guard_text(str(data.get("summary") or f"{child.get('name')} practised {missions_done} missions this week."), "pdf", child),
            "grew": str(data.get("grew") or strong),
            "weak": str(data.get("weak") or weak),
            "tips": tips,
            "missions_done": missions_done,
            "scores": {v: round(float(scores.get(v, 0.5)), 3) for v in FOCUS_VALUES},
        }
        append_log(child, "Coach", f"Week report: grew={report['grew']} weak={report['weak']}.")
        return report
    except (LLMError, json.JSONDecodeError, TypeError, ValueError):
        pass

    tips = [
        guard_text(f"Practise a tiny daily act for {weak.replace('_', ' ')} together.", "coach", child),
        guard_text(f"Praise {child.get('name')}'s progress in {strong.replace('_', ' ')} when you notice it.", "coach", child),
    ]
    report = {
        "summary": guard_text(f"{child.get('name')} completed {missions_done} missions across the last days.", "pdf", child),
        "grew": strong.replace("_", " "),
        "weak": weak.replace("_", " "),
        "tips": tips,
        "missions_done": missions_done,
        "scores": {v: round(float(scores.get(v, 0.5)), 3) for v in FOCUS_VALUES},
    }
    append_log(child, "Coach", f"Week report fallback: grew={strong} weak={weak}.")
    return report
