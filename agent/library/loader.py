"""Load and validate authored library episodes + hadith bank at startup."""

from __future__ import annotations

import json
import logging
import re
from copy import deepcopy
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from shared.episode_v3 import ensure_ids, v3_schema_problems
from shared.validate_world import load_characters, load_world_index, validate_world

log = logging.getLogger("kanz.library")

ROOT = Path(__file__).resolve().parent
EPISODES_DIR = ROOT / "episodes"
HADITH_PATH = ROOT / "hadith_bank.json"
EXAMPLE_DIR = Path(__file__).resolve().parent.parent / "shared" / "example_episodes"

# Close values: planner may use a neighbour library story (e.g. kindness → animals/sharing).
VALUE_NEIGHBORS: dict[str, tuple[str, ...]] = {
    "kindness": ("kindness_to_animals", "sharing", "helping"),
    "kindness_to_animals": ("kindness", "helping"),
    "sharing": ("kindness", "gratitude"),
    "helping": ("kindness", "respect_for_elders"),
    "honesty": ("keeping_promises",),
    "keeping_promises": ("honesty", "responsibility"),
    "respect_for_elders": ("kindness", "helping", "patience"),
    "gratitude": ("sharing", "kindness"),
    "patience": ("kindness", "respect_for_elders"),
    "staying_safe": ("honesty", "helping"),
}


def _norm_value(raw: str | None) -> str:
    return str(raw or "").strip().lower().replace(" ", "_")


def _expanded_preferred(preferred: list[str]) -> list[str]:
    """Exact values first, then close neighbours (deduped, order kept)."""
    out: list[str] = []
    for pref in preferred:
        if pref and pref not in out:
            out.append(pref)
    for pref in list(out):
        for near in VALUE_NEIGHBORS.get(pref, ()):
            key = _norm_value(near)
            if key and key not in out:
                out.append(key)
    return out


# Same-story families: child plays at most one per week (library OR gold example).
STORY_FAMILIES: dict[str, str] = {
    "lib_001_missing_pencil": "missing_pencil",
    "lib_002_billu_bookcase": "billu_bookcase",
    "lib_003_dada_glasses": "dada_glasses",
    "lib_004_too_much_change": "too_much_change",
    "lib_005_missing_eggs": "missing_eggs",
    "lib_006_thirsty_calf": "thirsty_calf",
    "lib_007_last_slice": "last_slice",
    "lib_008_lost_wallet": "lost_wallet",
    "lib_009_quiet_masjid": "quiet_masjid",
    "lib_010_masked_man": "masked_man",
}

# Map gold example titles / filenames into the same families when obvious.
_GOLD_FAMILY_HINTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"pencil", re.I), "missing_pencil"),
    (re.compile(r"billu|bookcase|bookshelf", re.I), "billu_bookcase"),
    (re.compile(r"glasses|dada", re.I), "dada_glasses"),
    (re.compile(r"change|coins|baqala", re.I), "too_much_change"),
    (re.compile(r"egg", re.I), "missing_eggs"),
    (re.compile(r"calf|thirst|water.*bowl|promise", re.I), "thirsty_calf"),
    (re.compile(r"slice|cake|share", re.I), "last_slice"),
    (re.compile(r"wallet", re.I), "lost_wallet"),
    (re.compile(r"masjid|mosque|quiet|prayer", re.I), "quiet_masjid"),
    (re.compile(r"masked|thief|safe", re.I), "masked_man"),
]

_episodes: dict[str, dict[str, Any]] = {}
_hadith: dict[str, dict[str, Any]] = {}
_loaded = False

# Phrases that look like invented sacred text — strip from model output.
_HADITH_TEXT_MARKERS = re.compile(
    r"("
    r"قال\s+رسول|"
    r"عن\s+النبي|"
    r"صلى\s+الله|"
    r"ﷺ|"
    r"the\s+prophet\s+(?:said|pbuh)|"
    r"messenger\s+of\s+allah|"
    r"sahih\s+(?:al-)?(?:bukhari|muslim)|"
    r"jami[\'ʼ]?\s*at-?tirmidhi|"
    r"sunan\s+"
    r")",
    re.I,
)


def _story_family(episode_id: str, title: str = "") -> str:
    if episode_id in STORY_FAMILIES:
        return STORY_FAMILIES[episode_id]
    blob = f"{episode_id} {title}"
    for pat, fam in _GOLD_FAMILY_HINTS:
        if pat.search(blob):
            return fam
    return episode_id


def _prepare_episode(raw: dict[str, Any]) -> dict[str, Any]:
    """Ensure dual ids and light client-facing aliases without rewriting story content."""
    out = deepcopy(raw)
    out["version"] = int(out.get("version") or 3)
    ensure_ids(out)
    # Cast: EpisodePlayer prefers name; library uses id
    cast = []
    for c in out.get("cast") or []:
        if not isinstance(c, dict):
            continue
        row = dict(c)
        row.setdefault("name", row.get("id"))
        row.setdefault("id", row.get("name"))
        cast.append(row)
    out["cast"] = cast
    return out


def _validate_episode(ep: dict[str, Any]) -> list[str]:
    problems = v3_schema_problems(ep)
    # Library acts use hiding_spots/reveal_text — allow those as valid schema
    soft = []
    for p in problems:
        if "version must be 3" in p and int(ep.get("version") or 0) == 3:
            continue
        soft.append(p)
    world_probs = validate_world(ep, index=load_world_index(), characters=load_characters())
    # Character focus / go_to targets are not world spots — filter noisy misses for cast names
    cast_names = {
        str(c.get("id") or c.get("name") or "").lower()
        for c in (ep.get("cast") or [])
        if isinstance(c, dict)
    }
    cast_names |= {"hero", "the thief", "masked man"}
    filtered = []
    for p in world_probs:
        low = p.lower()
        skip = False
        for name in cast_names:
            if name and name in low and ("unknown spot" in low or "unknown object" in low):
                skip = True
                break
        if skip:
            continue
        filtered.append(p)
    return list(dict.fromkeys(soft + filtered))


def load_library(*, force: bool = False) -> dict[str, Any]:
    """Read episodes + hadith bank once. Invalid episodes are logged and skipped."""
    global _loaded, _episodes, _hadith
    if _loaded and not force:
        return {"episodes": len(_episodes), "hadith": len(_hadith)}

    _episodes = {}
    _hadith = {}

    if HADITH_PATH.exists():
        try:
            bank = json.loads(HADITH_PATH.read_text(encoding="utf-8"))
            for entry in bank.get("entries") or []:
                if isinstance(entry, dict) and entry.get("id"):
                    _hadith[str(entry["id"])] = entry
        except Exception as exc:
            log.exception("hadith_bank load failed: %s", exc)

    if not EPISODES_DIR.exists():
        log.warning("library episodes dir missing: %s", EPISODES_DIR)
        _loaded = True
        return {"episodes": 0, "hadith": len(_hadith)}

    for path in sorted(EPISODES_DIR.glob("*.json")):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except Exception as exc:
            log.error("skip %s: JSON error %s", path.name, exc)
            continue
        if not isinstance(raw, dict):
            log.error("skip %s: not an object", path.name)
            continue
        ep = _prepare_episode(raw)
        eid = str(ep.get("episode_id") or ep.get("recipe_id") or path.stem)
        problems = _validate_episode(ep)
        # Soft-fail: keep episode if core fields exist; log world issues
        core_missing = [p for p in problems if p.startswith("missing ")]
        if core_missing:
            log.error("skip %s: %s", eid, "; ".join(core_missing[:6]))
            continue
        if problems:
            log.warning(
                "library episode %s loaded with warnings: %s",
                eid,
                "; ".join(problems[:8]),
            )
        else:
            log.info("library episode loaded: %s", eid)
        _episodes[eid] = ep

    _loaded = True
    log.info(
        "library ready: %d episodes, %d hadith entries",
        len(_episodes),
        len(_hadith),
    )
    return {"episodes": len(_episodes), "hadith": len(_hadith)}


def list_episodes() -> list[dict[str, str]]:
    load_library()
    rows = []
    for eid, ep in sorted(_episodes.items()):
        rows.append(
            {
                "id": eid,
                "title": str(ep.get("title") or eid),
                "value": str(ep.get("value") or ""),
                "place": str(ep.get("place") or ""),
            }
        )
    return rows


def get_episode(episode_id: str) -> dict[str, Any] | None:
    load_library()
    ep = _episodes.get(episode_id)
    return deepcopy(ep) if ep else None


def get_hadith(hadith_id: str, *, require_verified: bool = True) -> dict[str, Any] | None:
    load_library()
    entry = _hadith.get(hadith_id)
    if not entry:
        return None
    if require_verified and not entry.get("verified"):
        return None
    return {
        "id": entry.get("id"),
        "type": entry.get("type"),
        "arabic": entry.get("arabic"),
        "english": entry.get("english"),
        "reference": entry.get("reference"),
        "values": list(entry.get("values") or []),
        "verified": bool(entry.get("verified")),
    }


def first_verified_hadith(hadith_ids: list[Any] | None) -> dict[str, Any] | None:
    load_library()
    for hid in hadith_ids or []:
        hit = get_hadith(str(hid), require_verified=True)
        if hit:
            return hit
    return None


def _played_families_this_week(memory: dict[str, Any] | None) -> set[str]:
    """Ids / titles played in the last 7 days → story families."""
    out: set[str] = set()
    if not isinstance(memory, dict):
        return out
    cutoff = date.today() - timedelta(days=7)
    for s in memory.get("sessions") or []:
        if not isinstance(s, dict):
            continue
        when = str(s.get("date") or s.get("ended_at") or s.get("started_at") or "")[:10]
        try:
            d = date.fromisoformat(when) if when else date.today()
        except ValueError:
            d = date.today()
        if d < cutoff:
            continue
        rid = str(s.get("recipe_id") or s.get("episode_id") or "")
        title = str(s.get("title") or "")
        out.add(_story_family(rid, title))
    for title in memory.get("recent_titles") or []:
        out.add(_story_family("", str(title)))
    for rid in memory.get("library_played") or []:
        out.add(_story_family(str(rid)))
    return out


def pick_library_episode(
    *,
    value: str | None,
    weak_values: list[str] | None = None,
    memory: dict[str, Any] | None = None,
    hero: str = "Yusuf",
) -> dict[str, Any] | None:
    """Pick an unplayed library episode for the value or a close neighbour.

    Only returns None when nothing fits — then the planner may invent with AI.
    """
    load_library()
    played = _played_families_this_week(memory)
    preferred: list[str] = []
    for w in weak_values or []:
        key = _norm_value(w)
        if key:
            preferred.append(key)
    if value:
        preferred.append(_norm_value(value))
    preferred = list(dict.fromkeys(preferred))
    # Exact + close values (kindness → kindness_to_animals, sharing, …)
    match_values = _expanded_preferred(preferred) if preferred else []

    candidates = list(_episodes.values())

    def score(ep: dict[str, Any]) -> tuple[int, int]:
        fam = _story_family(str(ep.get("episode_id") or ""), str(ep.get("title") or ""))
        if fam in played:
            return (-100, 0)
        if not match_values:
            return (1, 0)  # no value hint — any unused library story is fine
        v = _norm_value(str(ep.get("value") or ""))
        secs = [_norm_value(x) for x in (ep.get("secondary_values") or [])]
        rank = 0
        for i, pref in enumerate(match_values):
            weight = 20 - i
            if v == pref:
                # Exact preferred value beats a later neighbour
                rank += weight + (10 if pref in preferred else 0)
            elif pref in secs:
                rank += max(1, weight // 2)
        return (rank, 0)

    ranked = sorted(candidates, key=score, reverse=True)
    if not ranked:
        return None
    best = ranked[0]
    best_score = score(best)[0]
    if best_score <= 0:
        # Nothing fits value or close value — invent with AI
        return None

    out = deepcopy(best)
    out["hero"] = hero if hero in ("Yusuf", "Mariyam") else "Yusuf"
    out["source"] = "library"
    ensure_ids(out)
    return out


def adapt_library_episode(
    episode: dict[str, Any],
    *,
    hero: str,
    child_name: str | None = None,
) -> dict[str, Any]:
    """Light name/line tweaks only — keep steps, spots, objects, props identical."""
    out = deepcopy(episode)
    out["hero"] = hero if hero in ("Yusuf", "Mariyam") else "Yusuf"
    ensure_ids(out)

    # Optional gentle hero name swap in spoken lines (not structure).
    other = "Mariyam" if out["hero"] == "Yusuf" else "Yusuf"

    def _swap_hero_text(text: str) -> str:
        if not isinstance(text, str):
            return text
        # Only replace the other hero name if it appears; keep story intact.
        return text.replace(other, out["hero"])

    def walk(node: Any) -> None:
        if isinstance(node, dict):
            for k, v in list(node.items()):
                if k in ("text", "hint", "reveal_text", "prompt", "goal", "title") and isinstance(v, str):
                    node[k] = _swap_hero_text(v)
                elif k == "lines" and isinstance(v, list):
                    for line in v:
                        if isinstance(line, dict) and isinstance(line.get("text"), str):
                            line["text"] = _swap_hero_text(line["text"])
                else:
                    walk(v)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(out)
    if child_name:
        out["_child_name"] = child_name
    out["source"] = "library"
    # Never let adapted content invent hadith bodies — ids only
    out = strip_model_hadith_text(out)
    return out


def strip_model_hadith_text(recipe: dict[str, Any]) -> dict[str, Any]:
    """Remove any Arabic/English hadith bodies produced by a model; keep hadith_ids."""
    out = deepcopy(recipe)
    # Drop free-form sacred text fields models sometimes invent
    for key in ("hadith", "hadith_text", "ayah", "ayah_text", "quran_verse", "sacred_text"):
        out.pop(key, None)

    def scrub(node: Any, path: str = "") -> None:
        if isinstance(node, dict):
            for k, v in list(node.items()):
                low = str(k).lower()
                if low in ("hadith", "ayah", "quran") and isinstance(v, str):
                    node.pop(k, None)
                    continue
                if isinstance(v, str) and _HADITH_TEXT_MARKERS.search(v):
                    # Keep reflection / parent notes unless they look like quoting sacred text
                    if low in ("arabic", "english") or "hadith" in low or "ayah" in low:
                        node[k] = ""
                    elif len(v) > 40 and ("arabic" in low or re.search(r"[\u0600-\u06FF]{20,}", v)):
                        log.warning("stripped model sacred-looking text at %s.%s", path, k)
                        node[k] = "[hadith removed — use hadith_ids only]"
                else:
                    scrub(v, f"{path}.{k}")
        elif isinstance(node, list):
            for i, item in enumerate(node):
                scrub(item, f"{path}[{i}]")

    scrub(out)
    # Ensure hadith_ids only reference the bank
    load_library()
    ids = []
    for hid in out.get("hadith_ids") or []:
        if str(hid) in _hadith:
            ids.append(str(hid))
    if "hadith_ids" in out:
        out["hadith_ids"] = ids
    return out
