"""Turn model shots into the v3 cutscene shape."""

from __future__ import annotations

import re
from typing import Any

from shared.episode_v3 import ANIMS, SHOT_KINDS

EMOTIONS = ("cry", "worried", "happy", "angry", "thinking", "surprised", "sad", "laugh")
_ANIM_MAP = {
    "confused": "worried",
    "nervous": "worried",
    "afraid": "worried",
    "scared": "worried",
    "upset": "sad",
    "tearful": "cry",
    "crying": "cry",
    "smile": "happy",
    "joy": "happy",
    "proud": "happy",
    "mad": "angry",
    "cross": "angry",
    "wonder": "thinking",
    "wondering": "thinking",
    "shock": "surprised",
    "shocked": "surprised",
    "giggle": "laugh",
    "laughing": "laugh",
    "talking": "talk",
    "standing": "idle",
    "walking": "walk",
}


def _kind(raw: Any) -> str:
    text = str(raw or "").strip().lower().replace(" ", "_").replace("-", "_")
    if text in SHOT_KINDS:
        return text
    if "close" in text:
        return "closeup"
    if "over" in text or "shoulder" in text:
        return "over_shoulder"
    if "two" in text:
        return "two_shot"
    if "pan" in text:
        return "pan"
    return "wide"


def _anim(raw: Any) -> str:
    text = str(raw or "").strip().lower()
    if text in ANIMS:
        return text
    return _ANIM_MAP.get(text, "worried")


# "Yusuf sits on the sofa while Dada Jan looks at his book" is a camera note, not speech.
_STAGE_DIRECTION = re.compile(
    r"^(?:[A-Z][\w'’]*(?:\s+[A-Z][\w'’]*){0,3})\s+"
    r"(?:sits?|stands?|walks?|looks?|goes?|runs?|holds?|picks?|turns?|watches?|"
    r"enters?|leaves?|gives?|puts?|nods?|waves?|cries|smiles?|shouts?|yells?|"
    r"reads?|opens?|closes?|prepares?)\b"
)


def is_stage_direction(text: str) -> bool:
    """True when the sentence describes what people do, instead of what they say."""
    line = re.sub(r"\s+", " ", str(text or "")).strip()
    if not line:
        return False
    if re.match(r"^(i|i'm|i am|we|let's|please|oh|no|wait)\b", line, re.I):
        return False
    return bool(_STAGE_DIRECTION.match(line))


def _emotion(raw: Any) -> str:
    text = str(raw or "").strip().lower()
    if text in EMOTIONS:
        return text
    mapped = _ANIM_MAP.get(text)
    if mapped in EMOTIONS:
        return mapped
    return "worried"


def _duration(raw: Any) -> float:
    """Silent-hold fallback only — voiced shots advance when the clip ends."""
    try:
        value = float(raw)
    except (TypeError, ValueError):
        value = 2.8
    return max(2.0, min(4.0, value))


VAGUE_FOCUS = frozenset(
    {
        "center",
        "centre",
        "all",
        "family",
        "everyone",
        "everybody",
        "room",
        "group",
        "both",
        "scene",
        "middle",
    }
)


def _hero_id(raw: str, hero_name: str) -> str:
    token = (raw or "").strip()
    if token.lower() in {"hero", "player", hero_name.lower(), "yusuf", "mariyam"}:
        return "hero"
    return token


def coerce_shot(raw: Any, hero_name: str) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    kind = _kind(raw.get("shot") or raw.get("camera"))
    actors = []
    raw_actors = raw.get("actors") or []
    if isinstance(raw_actors, str):
        raw_actors = [raw_actors]
    for actor in raw_actors:
        if isinstance(actor, str):
            if ":" in actor:
                cid_raw, anim_raw = actor.split(":", 1)
            else:
                cid_raw, anim_raw = actor, "worried"
            cid = _hero_id(cid_raw.strip(), hero_name)
            if cid:
                actors.append({"id": cid, "anim": _anim(anim_raw)})
            continue
        if not isinstance(actor, dict):
            continue
        cid = _hero_id(str(actor.get("id") or actor.get("name") or ""), hero_name)
        if not cid:
            continue
        row: dict[str, Any] = {"id": cid, "anim": _anim(actor.get("anim") or actor.get("emotion"))}
        if actor.get("spot"):
            row["spot"] = str(actor["spot"])
        actors.append(row)
    lines = []
    source_lines = raw.get("lines")
    if not isinstance(source_lines, list) and isinstance(raw.get("line"), dict):
        source_lines = [raw["line"]]
    if (not isinstance(source_lines, list) or not source_lines) and isinstance(raw.get("line"), str):
        spoken = str(raw.get("line") or "").strip()
        if spoken and actors:
            speaker = hero_name if actors[0]["id"] == "hero" else actors[0]["id"]
            source_lines = [
                {"speaker": speaker, "text": spoken, "emotion": _emotion(actors[0].get("anim"))}
            ]
    for line in source_lines or []:
        if not isinstance(line, dict):
            continue
        text = re.sub(r"\s+", " ", str(line.get("text") or "")).strip()
        if not text or is_stage_direction(text):
            continue
        speaker = str(line.get("speaker") or (actors[0]["id"] if actors else "Narrator"))
        if speaker.lower() in {hero_name.lower(), "player", "hero"}:
            speaker = hero_name
        lines.append({"speaker": speaker, "text": text[:220], "emotion": _emotion(line.get("emotion"))})
    if not actors and lines:
        speaker = lines[0]["speaker"]
        actors.append({"id": _hero_id(speaker, hero_name), "anim": _anim(lines[0]["emotion"])})
    if not actors and not lines:
        return None
    focus_raw = str(raw.get("focus") or "").strip()
    focus = _hero_id(focus_raw, hero_name) if focus_raw else ""
    focus_invalid = ""
    if focus_raw.lower() in VAGUE_FOCUS or focus.lower() in VAGUE_FOCUS:
        focus_invalid = focus_raw or focus
        focus = ""
    if not focus:
        focus = actors[0]["id"] if actors else "hero"
    duration = _duration(raw.get("duration_s") if raw.get("duration_s") is not None else raw.get("duration"))
    shot = {
        "shot": kind,
        "camera": kind,
        "focus": focus,
        "duration_s": duration,
        "duration": duration,
        "actors": actors,
        "lines": lines,
    }
    if focus_invalid:
        shot["focus_invalid"] = focus_invalid
    return shot


def coerce_shots(raw: Any, hero_name: str) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out = []
    for row in raw:
        shot = coerce_shot(row, hero_name)
        if shot:
            out.append(shot)
    return out


def shrink_shots(shots: list[dict[str, Any]], keep: int) -> list[dict[str, Any]]:
    """Keep the model's own shots, dropping extras so the act fits the format."""
    if keep < 1 or len(shots) <= keep:
        return shots
    head = min(4, keep // 3)
    tail = keep - head
    return shots[:head] + shots[-tail:]


def shot_text(shots: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for shot in shots:
        for line in shot.get("lines") or []:
            parts.append(str(line.get("text") or ""))
        for actor in shot.get("actors") or []:
            parts.append(str(actor.get("id") or ""))
            parts.append(str(actor.get("spot") or ""))
    return " ".join(parts)


def hero_spoke(shots: list[dict[str, Any]], hero_name: str) -> bool:
    names = {"hero", hero_name.lower()}
    for shot in shots:
        for line in shot.get("lines") or []:
            if str(line.get("speaker") or "").lower() in names:
                return True
    return False


def hero_reacted(shots: list[dict[str, Any]]) -> bool:
    reactions = {"surprised", "worried", "thinking", "sad", "cry", "happy", "angry", "laugh"}
    for shot in shots:
        for actor in shot.get("actors") or []:
            if actor.get("id") == "hero" and str(actor.get("anim") or "") in reactions:
                return True
    return False
