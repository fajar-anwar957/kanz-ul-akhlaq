"""Cast, places, props, hadith ids, and library episodes used only as style."""

from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from shared.validate_world import PLACE_ALIASES, load_world_index, resolve_place

ROOT = Path(__file__).resolve().parent.parent
EPISODES_DIR = ROOT / "library" / "episodes"
HADITH_PATH = ROOT / "library" / "hadith_bank.json"
PROPS_PATH = ROOT.parent / "public" / "props" / "props.json"
MENU_PATH = ROOT / "shared" / "menu.json"

_STOP = frozenset(
    "the a an and or to of his her their them was were is are be he she they it in on at for with from".split()
)


@lru_cache(maxsize=1)
def load_catalog() -> dict[str, Any]:
    world = load_world_index()
    places = []
    for place in world.get("places") or []:
        if isinstance(place, dict) and place.get("id") and isinstance(place.get("spots"), dict):
            places.append(place)
    characters = json.loads((ROOT / "shared" / "characters.json").read_text(encoding="utf-8"))
    menu = json.loads(MENU_PATH.read_text(encoding="utf-8"))
    props = []
    if PROPS_PATH.exists():
        raw_props = json.loads(PROPS_PATH.read_text(encoding="utf-8"))
        for row in raw_props.get("props") or []:
            if isinstance(row, dict) and row.get("id"):
                props.append({"id": row["id"], "name": row.get("name") or row["id"]})
    hadith = []
    if HADITH_PATH.exists():
        bank = json.loads(HADITH_PATH.read_text(encoding="utf-8"))
        for row in bank.get("entries") or []:
            if isinstance(row, dict) and row.get("id"):
                hadith.append(
                    {
                        "id": str(row["id"]),
                        "values": [str(v) for v in (row.get("values") or [])],
                        "verified": bool(row.get("verified")),
                    }
                )
    style = _style_bank()
    values = []
    for key, row in (menu.get("values") or {}).items():
        meaning = row.get("meaning") if isinstance(row, dict) else ""
        values.append({"id": key, "meaning": meaning})
    from kids.faith import FAITH_PLACES, faith_on

    if not faith_on():
        places = [p for p in places if str(p.get("id") or "") not in FAITH_PLACES]
    return {
        "places": places,
        "place_ids": [p["id"] for p in places],
        "characters": [c for c in (characters.get("characters") or []) if isinstance(c, dict) and c.get("id")],
        "values": values,
        "props": props,
        "hadith": hadith,
        "style": style,
    }


def _style_bank() -> dict[str, Any]:
    files = sorted(EPISODES_DIR.glob("*.json"))
    episodes: list[dict[str, Any]] = []
    titles: set[str] = set()
    lines: set[str] = set()
    reflections: set[str] = set()
    notes: set[str] = set()
    for path in files:
        try:
            ep = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(ep, dict):
            continue
        episodes.append(ep)
        if ep.get("title"):
            titles.add(str(ep["title"]).strip().lower())
        if ep.get("reflection_question"):
            reflections.add(str(ep["reflection_question"]).strip().lower())
        if ep.get("parent_note"):
            notes.add(str(ep["parent_note"]).strip().lower())
        _collect_lines(ep, lines)
    return {
        "episodes": episodes,
        "titles": titles,
        "lines": lines,
        "reflections": reflections,
        "notes": notes,
    }


def _collect_lines(ep: dict[str, Any], into: set[str]) -> None:
    def take(text: Any) -> None:
        t = str(text or "").strip().lower()
        if len(t) >= 40:
            into.add(t)

    intro = (ep.get("intro_cutscene") or {}).get("shots") or []
    for shot in intro:
        if isinstance(shot, dict):
            for line in shot.get("lines") or []:
                if isinstance(line, dict):
                    take(line.get("text"))
    for scene in ep.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            for line in step.get("lines") or []:
                if isinstance(line, dict):
                    take(line.get("text"))
            for opt in step.get("options") or []:
                if isinstance(opt, dict):
                    take(opt.get("text") or opt.get("label"))
    for ending in ep.get("endings") or []:
        if not isinstance(ending, dict):
            continue
        for shot in ((ending.get("outro_cutscene") or {}).get("shots") or []):
            if isinstance(shot, dict):
                for line in shot.get("lines") or []:
                    if isinstance(line, dict):
                        take(line.get("text"))


def style_examples(pair_index: int) -> str:
    """Two library episodes at a time. Style only — never the plot to return."""
    episodes = load_catalog()["style"]["episodes"]
    if not episodes:
        return ""
    i = max(0, pair_index) % 5
    left = episodes[(2 * i) % len(episodes)]
    right = episodes[(2 * i + 1) % len(episodes)]
    chunks = [_excerpt(left), _excerpt(right)]
    return (
        "STYLE EXAMPLES (voice, camera, short lines). "
        "Do NOT copy their plot, title, or sentences. Do NOT return these episodes.\n"
        + "\n".join(chunks)
    )


def _excerpt(ep: dict[str, Any]) -> str:
    shots_out = []
    for shot in ((ep.get("intro_cutscene") or {}).get("shots") or [])[:3]:
        if not isinstance(shot, dict):
            continue
        line = ""
        for row in shot.get("lines") or []:
            if isinstance(row, dict) and row.get("text"):
                line = str(row["text"])[:90]
                break
        actors = []
        for actor in (shot.get("actors") or [])[:2]:
            if isinstance(actor, dict):
                actors.append(f"{actor.get('id')}:{actor.get('anim')}")
        shots_out.append({"shot": shot.get("shot"), "actors": actors, "line": line})
    options = []
    for scene in ep.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if isinstance(step, dict) and step.get("type") == "choice":
                for opt in (step.get("options") or [])[:3]:
                    if isinstance(opt, dict):
                        options.append(str(opt.get("text") or opt.get("label") or "")[:80])
                break
        if options:
            break
    blob = {
        "do_not_copy_title": ep.get("title"),
        "value": ep.get("value"),
        "place": ep.get("place"),
        "opening_shots": shots_out,
        "choice_style": options,
    }
    return json.dumps(blob, ensure_ascii=False)


def character_ids(catalog: dict[str, Any]) -> list[str]:
    return [str(c["id"]) for c in catalog["characters"]]


def match_character(raw: str, ids: list[str]) -> str | None:
    n = re.sub(r"[^a-z0-9]+", " ", (raw or "").lower()).strip()
    if not n:
        return None
    for cid in ids:
        if re.sub(r"[^a-z0-9]+", " ", cid.lower()).strip() == n:
            return cid
    words = [w for w in n.split() if len(w) >= 4] or [w for w in n.split() if len(w) >= 3]
    best: str | None = None
    best_score = 0
    tied = False
    for cid in ids:
        iwords = re.sub(r"[^a-z0-9]+", " ", cid.lower()).split()
        score = sum(1 for w in words if w in iwords)
        if score > best_score:
            best, best_score, tied = cid, score, False
        elif score and score == best_score:
            tied = True
    if tied or best_score == 0:
        return None
    return best


def match_value(raw: str, catalog: dict[str, Any]) -> str | None:
    ids = [v["id"] for v in catalog["values"]]
    n = re.sub(r"[\s\-]+", "_", (raw or "").strip().lower())
    if n in ids:
        return n
    hits = [v for v in ids if n and (n in v or v in n)]
    if len(hits) == 1:
        return hits[0]
    return None


def _has_phrase(text: str, phrase: str) -> bool:
    phrase = re.sub(r"[^a-z0-9]+", " ", phrase.lower()).strip()
    if len(phrase) < 4:
        return False
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text))


def named_place(message: str, catalog: dict[str, Any]) -> tuple[str | None, str | None]:
    """Place and room the parent named. Living room is home, not the hall."""
    text = re.sub(r"[^a-z0-9]+", " ", (message or "").lower())
    hits: list[tuple[int, str, str | None]] = []

    def add(phrase: str, place: str, zone: str | None) -> None:
        cleaned = re.sub(r"[^a-z0-9]+", " ", phrase.lower()).strip()
        if _has_phrase(text, cleaned):
            hits.append((len(cleaned), place, zone))

    for alias, place in PLACE_ALIASES.items():
        if place in set(catalog["place_ids"]):
            add(alias.replace("_", " "), place, None)
    for place in catalog["places"]:
        pid = str(place.get("id") or "")
        if not pid:
            continue
        add(pid.replace("_", " "), pid, None)
        add(str(place.get("name") or ""), pid, None)
        for zone in place.get("activity_zones") or []:
            if not isinstance(zone, dict):
                continue
            label = str(zone.get("label") or "")
            zid = str(zone.get("id") or "") or None
            add(label, pid, zid)
            words = re.sub(r"[^a-z0-9]+", " ", label.lower()).split()
            if len(words) >= 3:
                add(" ".join(words[:2]), pid, zid)
    if not hits:
        return None, None
    hits.sort(key=lambda row: (row[0], 1 if row[2] else 0), reverse=True)
    best_len = hits[0][0]
    top = [row for row in hits if row[0] == best_len]
    place_id = top[0][1]
    zones = [row[2] for row in top if row[2] and row[1] == place_id]
    return place_id, zones[0] if zones else None


def room_guide(catalog: dict[str, Any]) -> str:
    """Short map so a named room stays on the place that actually has that room."""
    rows: list[str] = []
    seen: set[tuple[str, str]] = set()
    for place in catalog["places"]:
        pid = str(place.get("id") or "")
        for zone in place.get("activity_zones") or []:
            if not isinstance(zone, dict):
                continue
            label = str(zone.get("label") or "").strip()
            if not label or (label.lower(), pid) in seen:
                continue
            seen.add((label.lower(), pid))
            rows.append(f"{label} → {pid}")
    return "ROOMS (keep the room the parent names): " + "; ".join(rows)


def match_place(raw: str, catalog: dict[str, Any]) -> str | None:
    ids = set(catalog["place_ids"])
    key = re.sub(r"[\s\-]+", "_", (raw or "").strip().lower())
    if key in ids:
        return key
    resolved = resolve_place(key)
    if resolved in ids:
        return resolved
    for pid in catalog["place_ids"]:
        if key and (key in pid or pid in key):
            return pid
    return None


def person_fits(person: str, place: str, catalog: dict[str, Any]) -> bool:
    rule = next((c for c in catalog["characters"] if c.get("id") == person), None)
    if not rule:
        return False
    if place in set(rule.get("never_in") or []):
        return False
    allowed = set(rule.get("normally_in") or []) | set(rule.get("may_visit") or [])
    return place in allowed


def best_place(people: list[str], catalog: dict[str, Any], prefer: str | None) -> str | None:
    if prefer and people and all(person_fits(p, prefer, catalog) for p in people):
        return prefer
    rank = {
        "school": 0,
        "home": 1,
        "kitchen": 2,
        "home_rooms": 3,
        "bedroom": 4,
        "mosque": 5,
        "city": 6,
        "outdoor": 7,
    }
    best = prefer
    best_score = -1
    best_rank = 99
    for pid in catalog["place_ids"]:
        score = 0
        for person in people:
            rule = next((c for c in catalog["characters"] if c.get("id") == person), None)
            if not rule or pid in set(rule.get("never_in") or []):
                continue
            if pid in set(rule.get("normally_in") or []):
                score += 2
            elif pid in set(rule.get("may_visit") or []):
                score += 1
        place_rank = rank.get(pid, 50)
        if score > best_score or (score == best_score and score > 0 and place_rank < best_rank):
            best, best_score, best_rank = pid, score, place_rank
    return best


def place_slice(place_id: str, catalog: dict[str, Any]) -> dict[str, Any]:
    place = next(p for p in catalog["places"] if p["id"] == place_id)
    zones = []
    for zone in place.get("activity_zones") or []:
        if not isinstance(zone, dict) or not zone.get("id"):
            continue
        spot_keys = [s for s in (zone.get("spots") or []) if s in (place.get("spots") or {})]
        objects = []
        known = {o.get("id"): o for o in (place.get("objects") or []) if isinstance(o, dict)}
        for oid in zone.get("object_ids") or []:
            row = known.get(oid)
            if row:
                objects.append({"id": oid, "type": row.get("type") or ""})
        zones.append(
            {
                "id": zone["id"],
                "label": zone.get("label") or zone["id"],
                "stand_spots": spot_keys,
                "objects": objects,
            }
        )
    if not zones:
        zones.append(
            {
                "id": f"{place_id}_main",
                "label": place_id,
                "stand_spots": list((place.get("spots") or {}).keys()),
                "objects": [
                    {"id": o.get("id"), "type": o.get("type") or ""}
                    for o in (place.get("objects") or [])
                    if isinstance(o, dict) and o.get("id")
                ],
            }
        )
    return {"id": place_id, "name": place.get("name") or place_id, "zones": zones}


def zone_by_id(slice_: dict[str, Any], zone_id: str | None) -> dict[str, Any]:
    zones = slice_.get("zones") or []
    for zone in zones:
        if zone.get("id") == zone_id:
            return zone
    return zones[0]


def allowed_look(zone: dict[str, Any]) -> list[str]:
    ids = list(zone.get("stand_spots") or [])
    for obj in zone.get("objects") or []:
        if obj.get("id") and obj["id"] not in ids:
            ids.append(obj["id"])
    return ids


def content_words(text: str) -> list[str]:
    words = re.findall(r"[a-zA-Z']{3,}", (text or "").lower())
    return [w for w in words if w not in _STOP]


def pick_hadith_ids(value: str, catalog: dict[str, Any]) -> list[str]:
    """Verified lines from ahadees.pdf only. The model never writes the text."""
    from kids.faith import faith_on

    if not faith_on():
        return []
    rows = [r for r in (catalog.get("hadith") or []) if r.get("verified")]
    value = (value or "").lower()
    exact = [r["id"] for r in rows if value in [v.lower() for v in r.get("values") or []]]
    if exact:
        return exact[:1]
    stem = value.split("_")[0]
    loose = [
        r["id"]
        for r in rows
        if any(stem and stem in v.lower() for v in (r.get("values") or []))
    ]
    if loose:
        return loose[:1]
    return []


def voice_hint(person: str, catalog: dict[str, Any]) -> str:
    rule = next((c for c in catalog["characters"] if c.get("id") == person), None)
    if not rule:
        return ""
    style = (rule.get("voice") or {}).get("style") or ""
    return f"{person}: {style}" if style else person
