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


def _value_from_message(message: str, catalog: dict[str, Any]) -> str | None:
    """Practice notes name a value, not a classmate. Match the value anyway."""
    text = re.sub(r"[^a-z0-9]+", " ", (message or "").lower())
    ids = sorted((str(v["id"]) for v in catalog["values"]), key=len, reverse=True)
    for vid in ids:
        spaced = vid.replace("_", " ")
        if re.search(rf"\b{re.escape(spaced)}\b", text) or re.search(rf"\b{re.escape(vid)}\b", text):
            return vid
    aliases = {
        "kindness_to_animals": ("animal", "kitten", "cat", "dog", "hen", "calf", "billu", "doggi"),
        "respect_for_elders": ("elder", "grandfather", "grandmother", "grandpa", "grandma", "dada", "dadi"),
        "keeping_promises": ("promise", "promised"),
        "honesty": ("honest", "truth", "lying", "lied", "lie"),
        "cleanliness": ("clean", "messy", "trash", "tidy"),
        "forgiveness": ("forgive", "sorry", "apolog"),
        "gratitude": ("thank", "grateful", "shukriya"),
        "patience": ("patient", "wait"),
        "sharing": ("share", "sharing", "snack"),
        "helping": ("help", "helped"),
        "kindness": ("kind", "gentle"),
    }
    known = set(ids)
    for vid, words in aliases.items():
        if vid not in known:
            continue
        if any(re.search(rf"\b{re.escape(word)}\b", text) for word in words):
            return vid
    return None


# Parent notes say what the child did. These pairs can share one place when no name was written.
_CAST_HINTS: tuple[tuple[tuple[str, ...], str, tuple[str, str]], ...] = (
    (("school", "class", "teacher", "pencil", "homework", "desk", "classmate"), "school", ("Bilal", "Teacher Amina")),
    (("mosque", "prayer", "salah", "wudu"), "mosque", ("Dada Jan", "Abbu")),
    (("shop", "market", "street"), "city", ("Uncle Saeed", "Zara")),
    (("dog", "doggi"), "outdoor", ("Doggi", "Abbu")),
    (("hen", "egg", "eggs", "calf"), "outdoor", ("Hen", "Dadi Jan")),
    (("cat", "kitten", "billu"), "home", ("Billu", "Ammi")),
    (("dada", "grandfather", "grandpa"), "home", ("Dada Jan", "Abbu")),
    (("dadi", "grandmother", "grandma"), "home", ("Dadi Jan", "Ammi")),
    (("father", "dad", "daddy", "abbu"), "home", ("Abbu", "Ammi")),
    (("brother", "sister", "snack", "kitchen", "ammi", "mother"), "home", ("Hamza", "Ammi")),
)

_CAST_BY_VALUE: dict[str, tuple[str, tuple[str, str]]] = {
    "honesty": ("home", ("Hamza", "Ammi")),
    "kindness": ("home", ("Hamza", "Ammi")),
    "kindness_to_animals": ("home", ("Billu", "Ammi")),
    "respect_for_elders": ("home", ("Dada Jan", "Abbu")),
    "cleanliness": ("home", ("Ammi", "Hamza")),
    "sharing": ("home", ("Hamza", "Ammi")),
    "patience": ("home", ("Hamza", "Ammi")),
    "gratitude": ("home", ("Ammi", "Abbu")),
    "helping": ("home", ("Ammi", "Hamza")),
    "keeping_promises": ("school", ("Bilal", "Shamma")),
    "forgiveness": ("home", ("Hamza", "Ammi")),
}


def _pair_for(message: str, value: str) -> tuple[str, list[str]]:
    text = re.sub(r"[^a-z0-9]+", " ", (message or "").lower())
    for words, place, people in _CAST_HINTS:
        if any(re.search(rf"\b{re.escape(word)}\b", text) for word in words):
            return place, list(people)
    place, people = _CAST_BY_VALUE.get(value, ("home", ("Hamza", "Ammi")))
    return place, list(people)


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
    hero_names = {"yusuf", "mariyam", "hero"}
    named: list[str] = []
    for cid in ids:
        if cid.lower() in hero_names or not _named_in_message(cid, parent_message):
            continue
        if cid not in named:
            named.append(cid)
    who = list(named)
    value = match_value(str(data.get("value") or ""), catalog) or _value_from_message(parent_message, catalog)
    if not value:
        raise ValueError(
            "Listener value must be one of: " + ", ".join(v["id"] for v in catalog["values"])
        )
    picked_place, picked_zone = named_place(parent_message, catalog)
    if len(who) < 2:
        prefer_place, fillers = _pair_for(parent_message, value)
        if not picked_place:
            picked_place = prefer_place
        place_try = picked_place or prefer_place
        for person in fillers:
            if person in who or person.lower() in hero_names:
                continue
            if person_fits(person, place_try, catalog):
                who.append(person)
            if len(who) >= 2:
                break
        if len(who) < 2:
            who = [person for person in fillers if person_fits(person, prefer_place, catalog)]
            picked_place = prefer_place
    if picked_place:
        place = picked_place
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
    if picked_zone:
        out["zone"] = picked_zone
    return out
