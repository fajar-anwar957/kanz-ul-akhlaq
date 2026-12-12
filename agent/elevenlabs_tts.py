"""ElevenLabs TTS for story endings (Blondie storyteller voice).

Voice: https://elevenlabs.io/voices/XXphLKNRxvJ1Qa95KBhX
Requires ELEVENLABS_API_KEY in agent/.env.
"""

from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

import httpx

CACHE_DIR = Path(__file__).resolve().parent / "data" / "tts_cache"

# Blondie — Dynamic Children’s Storyteller
DEFAULT_VOICE_ID = "XXphLKNRxvJ1Qa95KBhX"
MODEL_ID = "eleven_multilingual_v2"

# Speakers that should use ElevenLabs Blondie (story endings / storyteller).
ELEVEN_SPEAKERS = frozenset({"blondie", "storyteller", "ending"})


def _norm(speaker: str | None) -> str:
    return re.sub(r"\s+", " ", (speaker or "").strip().lower())


def elevenlabs_api_key() -> str:
    return (os.getenv("ELEVENLABS_API_KEY") or "").strip()


def elevenlabs_voice_id() -> str:
    return (os.getenv("ELEVENLABS_VOICE_ID") or DEFAULT_VOICE_ID).strip() or DEFAULT_VOICE_ID


def is_elevenlabs_speaker(speaker: str | None) -> bool:
    return _norm(speaker) in ELEVEN_SPEAKERS


def elevenlabs_ready() -> bool:
    return bool(elevenlabs_api_key())


def cache_path(text: str, voice_id: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    raw = f"elevenlabs\n{voice_id}\n{MODEL_ID}\n{text}".encode("utf-8")
    digest = hashlib.sha1(raw).hexdigest()
    return CACHE_DIR / f"el_{digest}.mp3"


def synthesize_elevenlabs_sync(text: str, *, voice_id: str | None = None) -> Path:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        raise ValueError("empty text")
    key = elevenlabs_api_key()
    if not key:
        raise RuntimeError("ELEVENLABS_API_KEY is not set")

    vid = (voice_id or elevenlabs_voice_id()).strip()
    path = cache_path(cleaned, vid)
    if path.exists() and path.stat().st_size > 0:
        return path

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{vid}"
    headers = {
        "xi-api-key": key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": cleaned,
        "model_id": MODEL_ID,
        "voice_settings": {
            "stability": 0.42,
            "similarity_boost": 0.82,
            "style": 0.35,
            "use_speaker_boost": True,
        },
    }
    tmp = path.with_suffix(".tmp.mp3")
    with httpx.Client(timeout=60.0) as client:
        res = client.post(url, headers=headers, json=payload)
        if res.status_code >= 400:
            detail = res.text[:240]
            raise RuntimeError(f"ElevenLabs TTS failed ({res.status_code}): {detail}")
        tmp.write_bytes(res.content)
    if tmp.stat().st_size <= 0:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("ElevenLabs returned empty audio")
    tmp.replace(path)
    return path
