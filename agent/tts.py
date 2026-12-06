"""Natural TTS via edge-tts with on-disk cache."""

from __future__ import annotations

import asyncio
import hashlib
import re
from pathlib import Path

CACHE_DIR = Path(__file__).resolve().parent / "data" / "tts_cache"

# Character → edge-tts ShortName (en-IN / en-GB neural, South Asian feel where possible)
VOICE_MAP: dict[str, str] = {
    "yusuf": "en-GB-MaisieNeural",  # young child
    "mariyam": "en-GB-MaisieNeural",  # young girl
    "hero": "en-GB-MaisieNeural",
    "bilal": "en-GB-ThomasNeural",
    "shamma": "en-GB-MaisieNeural",
    "hamza": "en-GB-MaisieNeural",
    "hiba": "en-GB-MaisieNeural",
    "ammi": "en-IN-NeerjaNeural",
    "abbu": "en-IN-PrabhatNeural",
    "dada jan": "en-GB-RyanNeural",
    "dadi jan": "en-IN-NeerjaNeural",
    "aunty amina": "en-IN-NeerjaNeural",
    "uncle saeed": "en-IN-PrabhatNeural",
    "uncle jameel": "en-IN-PrabhatNeural",
    "professor aslam": "en-GB-RyanNeural",
    "ahmed bhai": "en-IN-PrabhatNeural",
}

DEFAULT_VOICE = "en-IN-NeerjaNeural"


def resolve_voice(speaker: str | None, voice: str | None = None) -> str:
    if voice and voice.strip():
        return voice.strip()
    key = (speaker or "").strip().lower()
    if key in VOICE_MAP:
        return VOICE_MAP[key]
    for needle, name in VOICE_MAP.items():
        if needle in key:
            return name
    return DEFAULT_VOICE


def _cache_key(text: str, voice: str) -> str:
    raw = f"{voice}\n{text.strip()}".encode("utf-8")
    return hashlib.sha1(raw).hexdigest()


def cache_path(text: str, voice: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return CACHE_DIR / f"{_cache_key(text, voice)}.mp3"


async def synthesize(text: str, voice: str) -> Path:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        raise ValueError("empty text")
    path = cache_path(cleaned, voice)
    if path.exists() and path.stat().st_size > 0:
        return path

    try:
        import edge_tts
    except ImportError as exc:
        raise RuntimeError("edge-tts is not installed") from exc

    tmp = path.with_suffix(".tmp.mp3")
    communicate = edge_tts.Communicate(cleaned, voice)
    await communicate.save(str(tmp))
    tmp.replace(path)
    return path


def synthesize_sync(text: str, voice: str) -> Path:
    return asyncio.run(synthesize(text, voice))
