"""Listener: what happened, who, where, and which value — only from our world."""

from __future__ import annotations

import re
from typing import Any

from director.catalog import (
    best_place,
    character_ids,
    load_catalog,
    match_character,
    match_place,
    match_value,
    named_place,
    person_fits,
    room_guide,
    style_examples,
)
from director.llm_call import ask_json, thinking_line, unwrap

_SYSTEM = """You are the Listener in a children's writers' room (ages 8 to 12).
From a parent's message, extract only what happened. Reply with one JSON object.
Use ONLY character ids and place ids from the lists you are given.
If the parent names a room or a place, keep that place. Living room is the home place, the one with the living room, not the hall. Hall is home_rooms.
Only choose a place yourself when the parent did not name one.
Use each person's role (a grandfather is he, a grandmother is she).
Do not invent people, places, or a moral lecture.
Do not copy the style examples. Do not write a hadith.
JSON keys:
{
  "thinking": "Listener: this is about <value> because <one short reason from the message>",
  "what_happened": "one or two sentences, only what the parent said",
  "who": ["Character id", "..."],
  "place": "place id",
  "value": "value id",
  "hurt_or_sad": "who is hurt or sad, and why"
}
"""


def listen(parent_message: str, *, repair_note: str = "") -> dict[str, Any]:
    catalog = load_catalog()
    people = []
    for row in catalog["characters"]:
        people.append(
            {
                "id": row["id"],
                "role": row.get("role"),
                "normally_in": row.get("normally_in") or [],
                "may_visit": row.get("may_visit") or [],
                "never_in": row.get("never_in") or [],
            }
        )
    user = "\n".join(
        [
            style_examples(0),
            "PLACES: " + ", ".join(catalog["place_ids"]),
            room_guide(catalog),
            "VALUES: " + "; ".join(f"{v['id']} — {v['meaning']}" for v in catalog["values"]),
            "CAST: " + json_cast(people),
            "PARENT MESSAGE:\n" + parent_message.strip(),
            "Name every person from CAST who is part of this message. "
            "If the parent names a room, use the place in ROOMS. "
            "Only pick a place yourself when the parent did not name one.",
        ]
    )
    data = unwrap(
        ask_json(
            agent_name="director_listener",
            system=_SYSTEM,
            user=user,
            max_tokens=900,
            temperature=0.2,
            timeout=70,
            repair_note=repair_note,
        ),
        "what_happened",
        "who",
        "value",
    )
    return _ground(data, parent_message, catalog)


def json_cast(people: list[dict[str, Any]]) -> str:
    import json

    return json.dumps(people, ensure_ascii=False)


def _named_in_message(person: str, message: str) -> bool:
    words = [w for w in re.findall(r"[a-z0-9]+", person.lower()) if len(w) >= 4]
    if not words:
        words = [w for w in re.findall(r"[a-z0-9]+", person.lower()) if len(w) >= 3]
    return any(re.search(rf"\b{re.escape(word)}\b", message, re.I) for word in words)


def _who_list(raw: Any) -> list[str]:
    if isinstance(raw, str):
        parts = re.split(r",| and | & ", raw)
    elif isinstance(raw, list):
        parts = []
        for item in raw:
            if isinstance(item, str):
                parts.extend(re.split(r",| and | & ", item))
            elif isinstance(item, dict):
                parts.append(str(item.get("id") or item.get("name") or ""))
    else:
        parts = []
    return [p.strip() for p in parts if p and p.strip()]


def _ground(data: dict[str, Any], parent_message: str, catalog: dict[str, Any]) -> dict[str, Any]:
    ids = character_ids(catalog)
    who: list[str] = []
    for part in _who_list(data.get("who")):
        hit = match_character(part, ids)
        if hit and hit not in who:
            who.append(hit)
    # Also catch names the parent wrote even if the model skipped them.
    for cid in ids:
        token = cid.lower()
        if token in parent_message.lower() and cid not in who:
            who.append(cid)
        else:
            for word in token.split():
                if len(word) >= 4 and re.search(rf"\b{re.escape(word)}\b", parent_message, re.I):
                    if cid not in who:
                        who.append(cid)
                    break
    hero_names = {"yusuf", "mariyam", "hero"}
    who = [w for w in who if w.lower() not in hero_names and _named_in_message(w, parent_message)]
    if len(who) < 1:
        raise ValueError("Listener found no cast member from characters.json in this message.")
    named, named_zone = named_place(parent_message, catalog)
    if named:
        place = named
    else:
        place = match_place(str(data.get("place") or ""), catalog)
        place = best_place(who, catalog, place)
    if not place:
        raise ValueError("Listener could not find a place in world_index for these people.")
    who = [w for w in who if person_fits(w, place, catalog)]
    if len(who) < 2:
        raise ValueError(
            "Listener needs at least two people from the cast who can share one place. "
            f"Found: {who or 'nobody'}."
        )
    value = match_value(str(data.get("value") or ""), catalog)
    if not value:
        raise ValueError(
            "Listener value must be one of: " + ", ".join(v["id"] for v in catalog["values"])
        )
    what = re.sub(r"\s+", " ", str(data.get("what_happened") or "")).strip()
    if len(what) < 8:
        what = re.sub(r"\s+", " ", parent_message).strip()
    hurt = re.sub(r"\s+", " ", str(data.get("hurt_or_sad") or "")).strip()
    if "Dadi Jan" not in who and "Dada Jan" in who:
        what = what.replace("Dadi Jan", "Dada Jan")
        hurt = hurt.replace("Dadi Jan", "Dada Jan")
    thinking = thinking_line(
        "Listener",
        data.get("thinking"),
        f"Listener: this is about {value.replace('_', ' ')} because {what}",
    )
    out = {
        "thinking": thinking,
        "what_happened": what,
        "parent_message": re.sub(r"\s+", " ", parent_message).strip(),
        "who": who,
        "place": place,
        "value": value,
        "hurt_or_sad": hurt or what,
    }
    if named_zone:
        out["zone"] = named_zone
    return out
