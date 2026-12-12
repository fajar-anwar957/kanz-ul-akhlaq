"""Natural TTS via edge-tts with on-disk cache.

Each character has a neural voice plus a small rate, pitch, and volume shift
so children sound young, grandparents sound older and gentle, parents sound
warm, and Teacher Amina sounds like a kind teacher. Sad and cry lines slow down
and get quieter. Happy lines get a little brighter. Nothing here is music.
"""

from __future__ import annotations

import asyncio
import contextvars
import hashlib
import json
import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

CACHE_DIR = Path(__file__).resolve().parent / "data" / "tts_cache"
_MOOD_FILE = CACHE_DIR / "line_moods.json"

# English edge-tts has no dedicated boy-child neural voice (Thomas is an adult man).
# Boys share Maisie/Ana with a mild pitch drop only — never a fast rate, and never
# the slow/low “weeping” delivery. Sisters stay a touch higher and softer.
_CHILD_BOY_GB = "en-GB-MaisieNeural"
_CHILD_BOY_US = "en-US-AnaNeural"
_CHILD_GIRL_GB = "en-GB-MaisieNeural"
_CHILD_GIRL_US = "en-US-AnaNeural"


@dataclass(frozen=True)
class VoiceStyle:
    """edge-tts voice plus percent rate, Hz pitch, and percent volume."""

    voice: str
    rate: int = 0
    pitch: int = 0
    volume: int = 0

    def shifted(self, mood: str | None) -> VoiceStyle:
        delta = _MOOD_SHIFT.get(mood or "", (0, 0, 0))
        return VoiceStyle(
            self.voice,
            _clamp(self.rate + delta[0], -18, 35),
            _clamp(self.pitch + delta[1], -8, 12),
            _clamp(self.volume + delta[2], -18, 8),
        )


def _clamp(value: int, low: int, high: int) -> int:
    return max(low, min(high, value))


# rate %, pitch Hz, volume % added on top of the character's base delivery.
# Keep mood shifts light — heavy slow/low made kids sound like they were weeping.
_MOOD_SHIFT: dict[str, tuple[int, int, int]] = {
    "cry": (-2, -1, -4),
    "sad": (0, 0, -2),
    "happy": (3, 2, 2),
}

_HAPPY_LABELS = {"happy", "laugh", "laughing", "joyful", "giggle", "excited"}
_SAD_LABELS = {"sad", "upset", "ashamed", "unhappy"}
_CRY_LABELS = {"cry", "crying", "sob", "sobbing", "tears"}

_CRY_WORDS = re.compile(
    r"\b(cry|cries|crying|cried|sob|sobbing|tears|weep|weeping)\b",
    re.IGNORECASE,
)
_SAD_WORDS = re.compile(
    r"\b(sad|upset|unhappy|heartbroken|ashamed|sorry)\b",
    re.IGNORECASE,
)
_HAPPY_WORDS = re.compile(
    r"\b(happy|glad|joy|yay|hooray|wonderful|laugh|laughing|giggle|hehe|haha|masha'?allah)\b|ha ha",
    re.IGNORECASE,
)

# speaker id (lowercase) → base delivery, before mood.
STYLES: dict[str, VoiceStyle] = {
    # Children — clear and unhurried, easy to tell apart. Pitch keeps them young.
    "yusuf": VoiceStyle(_CHILD_BOY_GB, rate=14, pitch=-2, volume=3),
    "mariyam": VoiceStyle(_CHILD_GIRL_GB, rate=0, pitch=4, volume=1),
    "shamma": VoiceStyle(_CHILD_GIRL_US, rate=0, pitch=4, volume=3),
    "bilal": VoiceStyle(_CHILD_BOY_US, rate=14, pitch=-1, volume=5),
    "hamza": VoiceStyle(_CHILD_BOY_US, rate=12, pitch=-3, volume=3),
    "zara": VoiceStyle(_CHILD_GIRL_US, rate=0, pitch=2, volume=0),
    "ali": VoiceStyle(_CHILD_BOY_GB, rate=14, pitch=-3, volume=2),
    "hiba": VoiceStyle(_CHILD_GIRL_GB, rate=0, pitch=6, volume=2),
    "zuzu": VoiceStyle(_CHILD_GIRL_US, rate=2, pitch=4, volume=3),
    # Story ending storyteller — ElevenLabs Blondie when keyed; else soft narrative neural.
    "blondie": VoiceStyle("en-GB-SoniaNeural", rate=-2, pitch=2, volume=2),
    "storyteller": VoiceStyle("en-GB-SoniaNeural", rate=-2, pitch=2, volume=2),
    "ending": VoiceStyle("en-GB-SoniaNeural", rate=-2, pitch=2, volume=2),
    # Parents — warm adults, unhurried.
    "ammi": VoiceStyle("en-IN-NeerjaNeural", rate=-4, pitch=3, volume=0),
    "abbu": VoiceStyle("en-IN-PrabhatNeural", rate=-4, pitch=-2, volume=0),
    # Grandparents — slower, softer, a little lower.
    "dada jan": VoiceStyle("en-GB-RyanNeural", rate=-14, pitch=-6, volume=-8),
    "dadi jan": VoiceStyle("en-GB-SoniaNeural", rate=-12, pitch=-4, volume=-6),
    # Kind teacher — clear, steady, not rushed.
    "teacher amina": VoiceStyle("en-GB-LibbyNeural", rate=-6, pitch=1, volume=4),
    "uncle saeed": VoiceStyle("en-US-DavisNeural", rate=-6, pitch=-4, volume=0),
    "uncle jameel": VoiceStyle("en-IE-ConnorNeural", rate=-6, pitch=-3, volume=0),
    "professor aslam": VoiceStyle("en-US-ChristopherNeural", rate=-8, pitch=-2, volume=2),
    "ahmed bhai": VoiceStyle("en-US-BrianNeural", rate=2, pitch=1, volume=0),
    "the thief": VoiceStyle("en-US-SteffanNeural", rate=-2, pitch=-6, volume=-6),
}

DEFAULT_STYLE = VoiceStyle("en-IN-NeerjaNeural", rate=0, pitch=0, volume=0)
DEFAULT_VOICE = DEFAULT_STYLE.voice

# Character → neural ShortName. Rate and pitch live on STYLES.
VOICE_MAP: dict[str, str] = {name: style.voice for name, style in STYLES.items()}
VOICE_MAP["hero"] = STYLES["yusuf"].voice

_ZUZU_URDU = VoiceStyle("ur-PK-UzmaNeural", rate=10, pitch=8, volume=0)
_URDU_RE = re.compile(r"[\u0600-\u06FF]")

_NEEDLES = tuple(sorted(STYLES, key=len, reverse=True))
_CURRENT_STYLE: contextvars.ContextVar[VoiceStyle | None] = contextvars.ContextVar(
    "tts_style",
    default=None,
)
_mood_lock = threading.Lock()
_moods: dict[str, str] | None = None


def _norm_speaker(speaker: str | None) -> str:
    return re.sub(r"\s+", " ", (speaker or "").strip().lower())


def clean_text(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


def canonical_emotion(label: str | None) -> str | None:
    """Map a line emotion onto sad, cry, or happy. Other feelings stay neutral."""
    key = re.sub(r"\s+", " ", (label or "").strip().lower())
    if not key:
        return None
    if key in _CRY_LABELS:
        return "cry"
    if key in _SAD_LABELS:
        return "sad"
    if key in _HAPPY_LABELS:
        return "happy"
    return None


def infer_mood(text: str) -> str | None:
    """Guess sad / cry / happy from the words when a line has no saved mood."""
    if _CRY_WORDS.search(text):
        return "cry"
    if re.search(r"\bnot happy\b", text, re.IGNORECASE):
        return "sad"
    if _SAD_WORDS.search(text):
        return "sad"
    if _HAPPY_WORDS.search(text):
        return "happy"
    return None


def _mood_key(text: str) -> str:
    return hashlib.sha1(clean_text(text).encode("utf-8")).hexdigest()


def _load_moods() -> dict[str, str]:
    global _moods
    if _moods is not None:
        return _moods
    if _MOOD_FILE.exists():
        try:
            loaded = json.loads(_MOOD_FILE.read_text(encoding="utf-8"))
            _moods = loaded if isinstance(loaded, dict) else {}
        except (OSError, json.JSONDecodeError):
            _moods = {}
    else:
        _moods = {}
    return _moods


def _write_moods(data: dict[str, str]) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = _MOOD_FILE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=True, sort_keys=True), encoding="utf-8")
    tmp.replace(_MOOD_FILE)


def remember_line_moods(lines: list[tuple[str, str | None]]) -> None:
    """Remember each line's authored emotion so a later /tts call matches prewarm."""
    global _moods
    with _mood_lock:
        data = _load_moods()
        changed = False
        for text, emotion in lines:
            if emotion is None:
                continue
            cleaned = clean_text(text)
            if not cleaned:
                continue
            stored = canonical_emotion(emotion) or ""
            key = _mood_key(cleaned)
            if data.get(key) != stored:
                data[key] = stored
                changed = True
        if changed:
            _write_moods(data)
            _moods = data


def stored_mood(text: str) -> str | None:
    """Saved mood, '' if the line was marked neutral, or None if unknown."""
    with _mood_lock:
        return _load_moods().get(_mood_key(text))


def resolve_mood(text: str, emotion: str | None = None) -> str | None:
    if emotion is not None:
        return canonical_emotion(emotion)
    stored = stored_mood(text)
    if stored is not None:
        return stored or None
    return infer_mood(clean_text(text))


def lookup_style(speaker: str | None) -> VoiceStyle | None:
    key = _norm_speaker(speaker)
    if not key:
        return None
    if key in {"hero", "player"}:
        return STYLES["yusuf"]
    if key in STYLES:
        return STYLES[key]
    for needle in _NEEDLES:
        if re.search(rf"(?<![a-z]){re.escape(needle)}(?![a-z])", key):
            return STYLES[needle]
    return None


def style_for_speaker(speaker: str | None) -> VoiceStyle:
    return lookup_style(speaker) or DEFAULT_STYLE


def resolve_voice(speaker: str | None, voice: str | None = None) -> str:
    """Neural short name for this speaker.

    Also stores the character's rate and pitch for the synthesize() call that
    follows in this context. The /tts route uses that so each person keeps
    their own delivery even when two children share a neural voice.
    """
    key = _norm_speaker(speaker)
    try:
        from elevenlabs_tts import (
            elevenlabs_ready,
            elevenlabs_voice_id,
            is_elevenlabs_speaker,
        )

        if is_elevenlabs_speaker(speaker) and elevenlabs_ready():
            # Marker voice id for cache / response headers; audio comes from ElevenLabs.
            el = f"elevenlabs:{elevenlabs_voice_id()}"
            style = STYLES.get(key) or STYLES["blondie"]
            _CURRENT_STYLE.set(style)
            return el
    except ImportError:
        pass

    if key in {"hero", "player"}:
        wanted = (voice or "").strip()
        style = STYLES["mariyam"] if wanted == STYLES["mariyam"].voice else STYLES["yusuf"]
    elif key and (key in STYLES or lookup_style(speaker) is not None):
        style = lookup_style(speaker) or DEFAULT_STYLE
    elif voice and voice.strip():
        style = VoiceStyle(voice.strip(), 0, 0, 0)
    else:
        style = DEFAULT_STYLE
    _CURRENT_STYLE.set(style)
    return style.voice


def _fmt_rate(percent: int) -> str:
    return f"{percent:+d}%"


def _fmt_pitch(hz: int) -> str:
    return f"{hz:+d}Hz"


def _fmt_volume(percent: int) -> str:
    return f"{percent:+d}%"


def _base_style(voice: str, speaker: str | None) -> VoiceStyle:
    if speaker:
        return style_for_speaker(speaker)
    current = _CURRENT_STYLE.get()
    if current is not None and current.voice == voice:
        return current
    return VoiceStyle(voice or DEFAULT_VOICE, 0, 0, 0)


def _zuzu_delivery(text: str, language: str | None) -> VoiceStyle | None:
    key = _norm_speaker("zuzu")
    if key not in STYLES:
        return None
    lang = (language or "").strip().lower()
    if lang.startswith("ur") or _URDU_RE.search(text):
        return _ZUZU_URDU
    return STYLES["zuzu"]


def _cache_key(text: str, voice: str, rate: str, pitch: str, volume: str) -> str:
    raw = f"{voice}\n{rate}\n{pitch}\n{volume}\n{text}".encode("utf-8")
    return hashlib.sha1(raw).hexdigest()


def cache_path(
    text: str,
    voice: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
    volume: str = "+0%",
) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return CACHE_DIR / f"{_cache_key(text, voice, rate, pitch, volume)}.mp3"


def _is_narration(speaker: str | None) -> bool:
    return _norm_speaker(speaker) in {"", "narrator", "narration"}


def _style_targets(speaker: str) -> list[str]:
    """Hero lines are spoken as Yusuf or Mariyam, so warm both."""
    key = _norm_speaker(speaker)
    if key in {"hero", "player"}:
        return ["yusuf", "mariyam"]
    return [key]


def _iter_lines(node: object) -> list[tuple[str, str, str | None]]:
    found: list[tuple[str, str, str | None]] = []

    def walk(value: object) -> None:
        if isinstance(value, dict):
            speaker = value.get("speaker")
            text = value.get("text")
            if isinstance(speaker, str) and isinstance(text, str):
                emotion = value.get("emotion")
                emo = emotion if isinstance(emotion, str) else None
                found.append((speaker, text, emo))
            for child in value.values():
                if isinstance(child, (dict, list)):
                    walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    walk(node)
    return found


async def synthesize(
    text: str,
    voice: str,
    *,
    speaker: str | None = None,
    emotion: str | None = None,
    language: str | None = None,
) -> Path:
    cleaned = clean_text(text)
    if not cleaned:
        raise ValueError("empty text")

    # Story endings: Blondie via ElevenLabs when API key is present.
    try:
        from elevenlabs_tts import (
            elevenlabs_ready,
            elevenlabs_voice_id,
            is_elevenlabs_speaker,
            synthesize_elevenlabs_sync,
        )

        if is_elevenlabs_speaker(speaker) and elevenlabs_ready():
            return await asyncio.to_thread(
                synthesize_elevenlabs_sync,
                cleaned,
                voice_id=elevenlabs_voice_id(),
            )
    except ImportError:
        pass

    zuzu = _zuzu_delivery(cleaned, language) if _norm_speaker(speaker) == "zuzu" else None
    style = (zuzu or _base_style(voice, speaker)).shifted(resolve_mood(cleaned, emotion))
    rate = _fmt_rate(style.rate)
    pitch = _fmt_pitch(style.pitch)
    volume = _fmt_volume(style.volume)
    path = cache_path(cleaned, style.voice, rate, pitch, volume)
    if path.exists() and path.stat().st_size > 0:
        return path

    try:
        import edge_tts
    except ImportError as exc:
        raise RuntimeError("edge-tts is not installed") from exc

    tmp = path.with_suffix(".tmp.mp3")
    communicate = edge_tts.Communicate(
        cleaned,
        style.voice,
        rate=rate,
        pitch=pitch,
        volume=volume,
    )
    await communicate.save(str(tmp))
    tmp.replace(path)
    return path


def synthesize_sync(
    text: str,
    voice: str,
    *,
    speaker: str | None = None,
    language: str | None = None,
) -> Path:
    # Re-apply the character delivery inside the new loop. asyncio.run copies
    # context, and we also pass the style in a closure so a shared neural voice
    # still keeps this speaker's rate and pitch.
    style = _CURRENT_STYLE.get()
    sp = speaker
    lang = language

    async def _run() -> Path:
        if style is not None:
            _CURRENT_STYLE.set(style)
        return await synthesize(text, voice, speaker=sp, language=lang)

    return asyncio.run(_run())


async def _prewarm_jobs(jobs: list[tuple[str, str, str | None]]) -> list[Path]:
    semaphore = asyncio.Semaphore(4)

    async def one(speaker: str, text: str, emotion: str | None) -> Path | None:
        async with semaphore:
            try:
                return await synthesize(text, "", speaker=speaker, emotion=emotion)
            except RuntimeError as exc:
                if "not installed" in str(exc):
                    raise
                return None
            except Exception:
                return None

    results = await asyncio.gather(*(one(speaker, text, emotion) for speaker, text, emotion in jobs))
    return [path for path in results if path is not None]


def prewarm_episode_voices(episode: dict[str, Any] | str) -> list[Path]:
    """Generate and cache every spoken line in an episode.

    Narration stays text-only. A hero line is cached for both Yusuf and
    Mariyam. When this returns, /tts can serve those lines from disk.
    """
    if isinstance(episode, str):
        loaded = json.loads(episode)
        if not isinstance(loaded, dict):
            raise TypeError("episode must be a dict")
        episode = loaded
    elif not isinstance(episode, dict):
        raise TypeError("episode must be a dict")

    jobs: list[tuple[str, str, str | None]] = []
    seen: set[tuple[str, str, str]] = set()
    moods: list[tuple[str, str | None]] = []
    for speaker, text, emotion in _iter_lines(episode):
        if _is_narration(speaker):
            continue
        cleaned = clean_text(text)
        if not cleaned:
            continue
        if emotion is not None:
            moods.append((cleaned, emotion))
        for target in _style_targets(speaker):
            mark = (target, cleaned, emotion or "")
            if mark in seen:
                continue
            seen.add(mark)
            jobs.append((target, cleaned, emotion))

    remember_line_moods(moods)
    if not jobs:
        return []

    try:
        asyncio.get_running_loop()
        in_loop = True
    except RuntimeError:
        in_loop = False

    if not in_loop:
        return asyncio.run(_prewarm_jobs(jobs))

    box: list[Path] = []
    errors: list[BaseException] = []

    def _worker() -> None:
        try:
            box.extend(asyncio.run(_prewarm_jobs(jobs)))
        except BaseException as exc:  # noqa: BLE001 — re-raised on the caller thread
            errors.append(exc)

    thread = threading.Thread(target=_worker, name="tts-prewarm")
    thread.start()
    thread.join()
    if errors:
        raise errors[0]
    return box
