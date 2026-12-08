"""Planner: a 3-act beat outline grounded in one place."""

from __future__ import annotations

import json
import re
from typing import Any

from director.catalog import (
    allowed_look,
    load_catalog,
    match_character,
    place_slice,
    style_examples,
    voice_hint,
    zone_by_id,
)
from director.llm_call import ask_json, thinking_line, unwrap

_KINDS = {"kind": "end_kind", "tempting": "end_tempting", "half": "end_half", "half_right": "end_half"}

_SYSTEM = """You are the Planner in a children's writers' room (ages 8 to 12).
Turn the Listener notes into a 3-act outline for a 4 to 5 minute cartoon.
Reply with one JSON object. Use ONLY the zone, stand spots, objects, and props you are given.
Do not copy the style examples. Do not write a hadith or quote scripture.
Never put a spot id or a prop id inside spoken words. Say "the shelf" and "the glasses", not home_shelf_1 or story_glasses.
Islamic phrases, only when they fit: MashaAllah for praise, InshaAllah for the future, JazakAllah for thanks, SubhanAllah for wonder. Never use them about something bad that just happened.
Act 1 beats, in this order. Exactly these four ideas:
1) a normal, warm moment that shows each person's personality
2) the problem happens ON SCREEN, including the key moral action (if someone hid a thing, the audience sees the hiding and the hero noticing)
3) someone is hurt or sad
4) the hero notices and wonders what to do
Act 1 ends on that unresolved problem. Nothing is fixed, confessed, or forgiven. The hero does not decide yet.
Act 2: 2 or 3 clues at real spots. Each clue text is a spoken reaction of 6 to 18 words. Then the hero's own dilemma.
The choice prompt is a question in the hero's voice.
Three options, and they must be three different actions, not three ways to say the same thing:
- kind: the brave honest action
- tempting: the easy wrong pull, such as keeping a secret
- half: a mixed action that is not the kind action and not the tempting one
Shape, only if it fits this parent message: tell the person who was hurt, help the one who did it to speak for himself, or keep the secret.
Act 3: one ending id per option. Each ending shows the real consequence and how everyone feels.
The tempting ending is gentle and sad. It shows what the hero learns. It does not reward the wrong choice.
The hero is the child playing. Do not put the hero in "cast".
Every cast role_in_story names a personality. A little brother can be playful but scared. A grandfather can be gentle and funny.
Use each person's role (a grandfather is he, a little brother is he).
JSON keys: thinking, title, zone, cast, prop, act1, act2, act3, reflection_question, parent_note, real_life_mission.
thinking must start with "Planner:".
cast items: {"id","role_in_story","feeling","secret_or_reason"}.
prop: {"id","prop","at"} where prop is a catalog prop id and at is a real spot or object.
act2.clues: [{"at","text"}] using look spots. act2.correct_spot is where the hidden thing really is.
act2.choice.options: [{"kind":"kind|tempting|half","text":"..."}]. Each text is 6 to 18 words.
act3.endings: [{"id":"end_kind|end_tempting|end_half","title":"...","feelings":"..."}].
The end_tempting feelings must be sad, and say what the hero learns. Not proud, not "good job", not "all is well".
"""


def plan(listener: dict[str, Any], *, hero_name: str, repair_note: str = "") -> dict[str, Any]:
    catalog = load_catalog()
    slice_ = place_slice(listener["place"], catalog)
    voices = []
    for person in listener["who"]:
        rule = next((c for c in catalog["characters"] if c.get("id") == person), {})
        role = rule.get("role") or ""
        voices.append(f"{person} ({role}). {voice_hint(person, catalog)}")
    user = "\n".join(
        [
            style_examples(1),
            "HERO: " + hero_name + " (actor id in shots will be \"hero\")",
            "LISTENER:\n" + json.dumps(
                {k: listener[k] for k in ("what_happened", "who", "place", "value", "hurt_or_sad")},
                ensure_ascii=False,
            ),
            "PLACE:\n" + json.dumps(slice_, ensure_ascii=False),
            "PROPS: " + ", ".join(f"{p['id']} ({p['name']})" for p in catalog["props"]),
            "VOICES: " + " | ".join(v for v in voices if v),
            "The story must follow the parent message, not the style examples.",
        ]
    )
    data = unwrap(
        ask_json(
            agent_name="director_planner",
            system=_SYSTEM,
            user=user,
            max_tokens=2800,
            temperature=0.5,
            timeout=90,
            repair_note=repair_note,
        ),
        "act1",
        "act2",
        "title",
    )
    return _ground_plan(data, listener, slice_, catalog)


def _ground_plan(
    data: dict[str, Any],
    listener: dict[str, Any],
    slice_: dict[str, Any],
    catalog: dict[str, Any],
) -> dict[str, Any]:
    zone = zone_by_id(slice_, str(data.get("zone") or ""))
    look = allowed_look(zone)
    look_set = set(look)
    stand = list(zone.get("stand_spots") or [])
    if len(look) < 3:
        raise ValueError(f"Zone {zone.get('id')} does not have 3 spots or objects to search.")

    cast = []
    allowed = list(listener["who"])
    for row in data.get("cast") or []:
        if not isinstance(row, dict):
            continue
        cid = match_character(str(row.get("id") or row.get("name") or ""), allowed)
        if not cid or any(c["id"] == cid for c in cast):
            continue
        cast.append(
            {
                "id": cid,
                "role_in_story": _clean(row.get("role_in_story"), 160) or f"involved: {listener['what_happened'][:80]}",
                "feeling": _clean(row.get("feeling"), 40) or "worried",
                "secret_or_reason": _clean(row.get("secret_or_reason"), 160),
            }
        )
    for cid in listener["who"]:
        if not any(c["id"] == cid for c in cast):
            cast.append(
                {
                    "id": cid,
                    "role_in_story": f"involved: {listener['what_happened'][:80]}",
                    "feeling": "worried",
                    "secret_or_reason": "",
                }
            )
    if len(cast) < 2 and len(listener["who"]) >= 2:
        raise ValueError("Planner must include every person the Listener named.")

    prop_ids = {p["id"] for p in catalog["props"]}
    prop_raw = data.get("prop")
    if isinstance(prop_raw, list):
        prop_raw = next((row for row in prop_raw if isinstance(row, dict)), {})
    if not isinstance(prop_raw, dict):
        prop_raw = {}
    prop_kind = str(prop_raw.get("prop") or "")
    if prop_kind not in prop_ids:
        prop_kind = _prop_from_text(listener["what_happened"], catalog)
    if prop_kind not in prop_ids:
        raise ValueError("Planner prop must be a prop id from the catalog.")
    at = str(prop_raw.get("at") or "")
    if at not in look_set:
        at = look[0]
    prop = {"id": f"story_{prop_kind}", "prop": prop_kind, "at": at}

    act1_raw = data.get("act1")
    if isinstance(act1_raw, list):
        beat_list = act1_raw
    elif isinstance(act1_raw, dict):
        beat_list = act1_raw.get("beats")
        if isinstance(beat_list, dict):
            beat_list = list(beat_list.values())
    else:
        beat_list = []
    cleaned_beats: list[str] = []
    if isinstance(beat_list, list):
        for beat in beat_list:
            text = str(beat).strip()
            if not text:
                continue
            if re.search(
                r"decides to help|problem is solved|forgives|forgiven|confesses|i fixed|all better",
                text,
                re.I,
            ):
                continue
            cleaned_beats.append(text)
    if len(cleaned_beats) < 4:
        raise ValueError(
            "Planner act 1 needs 4 beats: a warm moment, the problem on screen, someone hurt or sad, "
            "and the hero wondering what to do. Nothing is fixed, confessed, or forgiven."
        )
    joined_beats = " ".join(cleaned_beats).lower()
    if not re.search(r"wonder|what to do|unresolved|not fixed|not confessed", joined_beats):
        cleaned_beats.append(
            "The hero notices and wonders what to do. Nothing is fixed, confessed, or forgiven."
        )
    beat_list = cleaned_beats

    act2 = data.get("act2") if isinstance(data.get("act2"), dict) else {}
    clues = []
    for row in act2.get("clues") or []:
        if not isinstance(row, dict):
            continue
        spot = str(row.get("at") or "")
        text = _clean(row.get("text"), 180)
        if spot in look_set and text:
            clues.append({"at": spot, "text": text})
    # unique spots
    dedup = []
    seen = set()
    for clue in clues:
        if clue["at"] not in seen:
            dedup.append(clue)
            seen.add(clue["at"])
    clues = dedup[:3]
    if len(clues) < 2:
        raise ValueError(
            "Planner needs 2 or 3 clues whose 'at' is one of: " + ", ".join(look[:24])
        )
    correct = str(act2.get("correct_spot") or prop["at"])
    if correct not in look_set:
        correct = prop["at"] if prop["at"] in look_set else clues[0]["at"]

    choice = act2.get("choice") if isinstance(act2.get("choice"), dict) else {}
    options = _options(choice.get("options") or act2.get("options"), listener["value"])
    prompt = _clean(
        choice.get("prompt") or choice.get("question") or choice.get("dilemma") or act2.get("prompt"),
        220,
    )
    if not prompt:
        prompt = "What should I do?"

    endings = _endings(data.get("act3"), options)
    title = _clean(data.get("title"), 80)
    banned = load_catalog()["style"]["titles"]
    if not title or title.lower() in banned:
        raise ValueError("Planner title is missing or copies a library episode. Write a new title.")
    reflection = _not_copied(data.get("reflection_question"), "reflections", "Planner reflection_question")
    parent_note = _not_copied(data.get("parent_note"), "notes", "Planner parent_note")
    mission = _clean(data.get("real_life_mission"), 240)
    if len(mission) < 8:
        raise ValueError("Planner needs a real_life_mission the child can do at home today.")

    thinking = thinking_line(
        "Planner",
        data.get("thinking"),
        f"Planner: three acts in {slice_['id']} about {listener['value'].replace('_', ' ')}, ending in a real choice.",
    )
    return {
        "thinking": thinking,
        "title": title,
        "place": slice_["id"],
        "zone": zone["id"],
        "stand_spots": stand,
        "look": look,
        "cast": cast,
        "prop": prop,
        "beats": [str(b).strip() for b in beat_list if str(b).strip()][:5],
        "clues": clues,
        "correct_spot": correct,
        "choice_prompt": prompt,
        "options": options,
        "endings": endings,
        "reflection_question": reflection,
        "parent_note": parent_note,
        "real_life_mission": mission,
        "value": listener["value"],
    }


_TEMPTING = (
    "pretend",
    "secret",
    "hide",
    "keep playing",
    "keep the secret",
    "say nothing",
    "don't tell",
    "do not tell",
    "nothing happened",
    "ignore",
    "walk away",
    "stay quiet",
    "quiet",
    "not tell",
    "leave it",
)
_KIND_WORDS = ("truth", "tell", "help", "sorry", "together", "return", "honest", "admit")


def _options(raw: Any, value: str) -> list[dict[str, Any]]:
    rows: list[dict[str, str]] = []
    if isinstance(raw, list):
        for row in raw:
            if not isinstance(row, dict):
                continue
            text = _clean(row.get("text") or row.get("label"), 180)
            if not text:
                continue
            kind = _option_kind(row.get("kind") or row.get("id"))
            if not kind:
                for key in row:
                    kind = _option_kind(key)
                    if kind:
                        break
            rows.append({"kind": kind, "text": text})
    rows = rows[:3]
    if len(rows) < 3:
        raise ValueError("Planner choice needs 3 different options: one kind, one tempting, one half-right.")
    if len({r["kind"] for r in rows}) < 3 or any(r["kind"] not in _KINDS for r in rows):
        rows = _fill_kinds(rows)
    found: dict[str, dict[str, Any]] = {}
    for row in rows:
        kind = row["kind"]
        if kind not in _KINDS or kind in found:
            continue
        delta = 2 if kind == "kind" else (-1 if kind == "tempting" else 1)
        found[kind] = {
            "kind": kind,
            "text": row["text"],
            "next": _KINDS[kind],
            "set": {value: delta},
        }
    order = ["kind", "tempting", "half"]
    if any(k not in found for k in order):
        raise ValueError("Planner choice needs 3 options with kind kind, tempting, and half — different actions, not the same sentence.")
    options = [found[k] for k in order]
    texts = [o["text"].lower() for o in options]
    if len(set(texts)) < 3:
        raise ValueError("The 3 choice texts must be different.")
    close = _choices_too_close(options)
    if close:
        raise ValueError(close)
    return options


def _choices_too_close(options: list[dict[str, Any]]) -> str:
    texts = [str(o.get("text") or "") for o in options]
    for i in range(len(texts)):
        for j in range(i + 1, len(texts)):
            if _jaccard(texts[i], texts[j]) > 0.55:
                return (
                    "The three options are too alike. Each must be a different action "
                    "the hero might take, not three ways of saying the same thing."
                )
    tempting = next((str(o["text"]) for o in options if o.get("kind") == "tempting"), "")
    kind = next((str(o["text"]) for o in options if o.get("kind") == "kind"), "")
    if tempting and not any(word in tempting.lower() for word in _TEMPTING):
        return (
            "The tempting option must be the easy wrong pull, such as keeping a secret, "
            "not another way to do the kind thing."
        )
    if tempting and kind and _jaccard(tempting, kind) > 0.45:
        return "The tempting option is too close to the kind option. Make them different actions."
    return ""


def _jaccard(a: str, b: str) -> float:
    ta = set(re.findall(r"[a-z']+", a.lower()))
    tb = set(re.findall(r"[a-z']+", b.lower()))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def _fill_kinds(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    labels: list[str | None] = [None, None, None]
    for i, row in enumerate(rows):
        low = row["text"].lower()
        if any(word in low for word in _TEMPTING):
            labels[i] = "tempting"
        elif any(word in low for word in _KIND_WORDS):
            labels[i] = "kind"
    used = {label for label in labels if label}
    for i in range(3):
        if labels[i] is None:
            for slot in ("half", "kind", "tempting"):
                if slot not in used:
                    labels[i] = slot
                    used.add(slot)
                    break
    # If two options took the same kind, give the empty slot to a duplicate.
    seen: set[str] = set()
    for i, label in enumerate(labels):
        if label in seen:
            labels[i] = None
        elif label:
            seen.add(label)
    for i in range(3):
        if labels[i] is None:
            for slot in ("half", "tempting", "kind"):
                if slot not in seen:
                    labels[i] = slot
                    seen.add(slot)
                    break
    return [{"kind": labels[i] or "", "text": rows[i]["text"]} for i in range(3)]


def _option_kind(raw: Any) -> str:
    kind = str(raw or "").strip().lower().replace("-", "_").replace(" ", "_")
    if kind in ("half_right", "half-right"):
        kind = "half"
    if kind in _KINDS:
        return kind
    if "tempt" in kind or kind in {"easy", "wrong", "selfish", "hide"}:
        return "tempting"
    if "half" in kind or kind in {"middle", "mixed"}:
        return "half"
    if "kind" in kind or kind in {"honest", "truth", "good", "right"}:
        return "kind"
    return ""


def _endings(act3: Any, options: list[dict[str, Any]]) -> list[dict[str, str]]:
    rows = []
    if isinstance(act3, dict):
        rows = act3.get("endings") if isinstance(act3.get("endings"), list) else []
    by_id = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        key = _KINDS.get(_option_kind(row.get("id") or row.get("kind") or row.get("title")))
        if key:
            by_id[key] = row
        if row.get("id"):
            by_id.setdefault(str(row["id"]), row)
    out = []
    for opt in options:
        row = by_id.get(opt["next"], {})
        title = _clean(row.get("title") if isinstance(row, dict) else "", 80) or opt["kind"]
        feelings = ""
        if isinstance(row, dict):
            feelings = _clean(row.get("feelings") or row.get("how_they_feel") or row.get("text"), 180)
        if not feelings and len(title) > len(opt["kind"]) + 2:
            feelings = title
        if not feelings:
            raise ValueError(f"Planner ending {opt['next']} must say how the characters feel.")
        out.append({"id": opt["next"], "title": title, "feelings": feelings, "kind": opt["kind"]})
    titles = [e["title"].lower() for e in out]
    if len(set(titles)) < 3:
        raise ValueError("The 3 endings need different titles.")
    return out


def _prop_from_text(text: str, catalog: dict[str, Any]) -> str:
    low = text.lower()
    for prop in catalog["props"]:
        if prop["id"].replace("_", " ") in low or prop["id"] in low or str(prop["name"]).lower() in low:
            return prop["id"]
    return ""


def _clean(raw: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:limit]


def _not_copied(raw: Any, bank_key: str, label: str) -> str:
    text = _clean(raw, 400)
    if len(text) < 8:
        raise ValueError(f"{label} is empty.")
    bank = load_catalog()["style"].get(bank_key) or set()
    if text.lower() in bank:
        raise ValueError(f"{label} copies a library episode. Write a new one for this parent message.")
    return text
