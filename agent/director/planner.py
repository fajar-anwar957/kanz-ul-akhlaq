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
from shared.episode_v3 import (
    LESSON_LABEL,
    ground_say_options,
    ground_scene_actions,
    lesson_verb,
    story_is_lost_or_hidden,
)

_KINDS = {"kind": "end_kind", "tempting": "end_tempting", "half": "end_half", "half_right": "end_half"}

_SYSTEM = """You are the Planner in a children's writers' room (ages 8 to 12).
Turn the Listener notes into a 3-act outline for a 4 to 5 minute cartoon.
Reply with one JSON object. Use ONLY the zone, stand spots, objects, and props you are given.
Do not copy the style examples. Do not write a hadith or quote scripture.
Never put a spot id or a prop id inside spoken words. Say "the shelf" and "the glasses", not home_shelf_1 or story_glasses.
{phrases}
Act 1 beats, in this order. Exactly these four ideas:
1) a normal, warm moment that shows each person's personality
2) the problem happens ON SCREEN, including the key moral action (if someone hid a thing, the audience sees the hiding and the hero noticing)
3) someone is hurt or sad
4) the hero notices and wonders what to do
Act 1 ends on that unresolved problem. Nothing is fixed, confessed, or forgiven. The hero does not decide yet.
Act 2 is hands-on repair of THIS parent's problem, not a mystery.
Act 2 never does what a choice option does. If the kind option is "give the remote back", nobody gives it back in Act 2. The choice question must still be true after Act 2.
Act 2 steps are small kind things around the problem (comfort, sit with, bring tea, switch off). The big step (sorry, giving back, telling the truth) waits for the choice.
Write at least 2 hands-on steps that FIT the lesson. Each step is one of: """ + LESSON_LABEL + """.
The steps must be what this child can really do about what the parent said: help, comfort, give, bring, fix, switch off, share, sit with, or talk.
If the parent said a child would not switch off the TV, the steps are switch off the TV and sit with the person who was hurt. They are not a search for a hidden toy.
Do not invent a hidden object, a clue, or a find. A find step is optional, and only when the parent said something was really lost or hidden.
Also plan at least 1 real two-way talk: the hero and the other person both speak.
On that talk, give the hero 2 or 3 replies: kind, curious, and unkind. Each reply includes what the hero says and the other person's reaction line and emotion. The unkind reply gets a gentle sad reaction, then the hero can try again.
Each play scene also has a menu of 2 or 3 things the child can choose to do next. Each item has an icon (talk, ask, look, go, help, give, or sit), a short label of 2 to 8 words, a target that is a cast id or a real spot, and what happens: lines spoken, or a clue found. Exactly one item moves the story forward. The others give a useful line or clue and then return to the menu. Do not invent a hidden object for those clues.
Then the hero's own dilemma.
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
prop: {"id","prop","at"} only when the parent named a real prop, or something was really lost or hidden. Otherwise omit prop.
act2.actions: [{"lesson":"help|comfort|give|bring|fix|switch_off|share|sit_with|talk","at":"a real spot","with":"cast id or empty","text":"6 to 18 words"}]. At least 2. They must fit the parent message.
act2.exchange: [{"speaker","text"}] 2 to 4 lines, and both people speak.
act2.say_options: [{"kind":"kind|curious|unkind","text":"what the hero says","reaction":{"speaker":"cast id","text":"...","emotion":"happy|thinking|sad"}}]. Include unkind. Unkind emotion is sad, and try_again is true.
act2.menu: 2 or 3 items {"icon","label","target","forward":true|false,"happens":{"lines":[{"speaker","text","emotion"}]} or {"clue":"..."}}. Exactly one forward true. The play scene uses this menu.
act2.choice_menu: the same shape for the choice scene. One item moves into the dilemma. The others return to the menu.
act2.clues and act2.correct_spot only when something was really lost or hidden. Otherwise omit them.
act2.choice.options: [{"kind":"kind|tempting|half","text":"..."}]. Each text is 6 to 18 words.
act3.endings: [{"id":"end_kind|end_tempting|end_half","title":"...","feelings":"..."}].
The end_tempting feelings must be sad, and say what the hero learns. Not proud, not "good job", not "all is well".
"""


def _system() -> str:
    """The Planner prompt. Faith phrases only when the faith pack is on."""
    from kids.faith import faith_on

    if faith_on():
        phrases = (
            "Islamic phrases, only when they fit: MashaAllah for praise, InshaAllah for the future, "
            "JazakAllah for thanks, SubhanAllah for wonder. Never use them about something bad that just happened."
        )
    else:
        phrases = "Use everyday words only. No religious phrases, prayers or places of worship."
    return _SYSTEM.replace("{phrases}", phrases)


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
            "PARENT MESSAGE:\n" + str(listener.get("parent_message") or listener["what_happened"]),
            "LISTENER:\n" + json.dumps(
                {
                    k: listener[k]
                    for k in (
                        "what_happened",
                        "who",
                        "place",
                        "zone",
                        "value",
                        "hurt_or_sad",
                    )
                    if k in listener
                },
                ensure_ascii=False,
            ),
            "PLACE:\n" + json.dumps(slice_, ensure_ascii=False),
            "PROPS: " + ", ".join(f"{p['id']} ({p['name']})" for p in catalog["props"]),
            "VOICES: " + " | ".join(v for v in voices if v),
            "The story must follow the parent message, not the style examples.",
            "If LISTENER includes a zone, use that zone. The parent named that room.",
            "Act 2 actions must fit the parent message. Do not invent a hidden object.",
        ]
    )
    try:
        data = unwrap(
            ask_json(
                agent_name="director_planner",
                system=_system(),
                user=user,
                max_tokens=3600,
                temperature=0.5,
                timeout=90,
                repair_note=repair_note,
            ),
            "act1",
            "act2",
            "title",
        )
        return _ground_plan(data, listener, slice_, catalog, hero_name)
    except Exception as exc:
        # A thin or broken outline used to abort the whole story. Fill the gaps
        # from the parent note so today's story can still be written and played.
        if not repair_note:
            raise
        print(f"[director] Planner outline repaired locally: {exc}", flush=True)
        return _ground_plan(_local_plan_data(listener, hero_name), listener, slice_, catalog, hero_name)


def _ground_plan(
    data: dict[str, Any],
    listener: dict[str, Any],
    slice_: dict[str, Any],
    catalog: dict[str, Any],
    hero_name: str,
) -> dict[str, Any]:
    parent_text = str(listener.get("parent_message") or listener.get("what_happened") or "")
    lost = story_is_lost_or_hidden(parent_text)
    if listener.get("zone"):
        zone = zone_by_id(slice_, str(listener["zone"]))
    else:
        zone = zone_by_id(slice_, str(data.get("zone") or ""))
    look = allowed_look(zone)
    look_set = set(look)
    stand = list(zone.get("stand_spots") or [])
    if lost and len(look) < 3:
        raise ValueError(f"Zone {zone.get('id')} does not have 3 spots or objects to search.")
    if not look and not stand:
        raise ValueError(f"Zone {zone.get('id')} has nowhere to stand.")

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
    mentioned = _prop_from_text(parent_text, catalog)
    prop_kind = str(prop_raw.get("prop") or "")
    if prop_kind not in prop_ids or (prop_kind and prop_kind != mentioned and not lost):
        prop_kind = mentioned
    prop: dict[str, str] = {}
    if prop_kind in prop_ids and (lost or prop_kind == mentioned):
        at = str(prop_raw.get("at") or "")
        if at not in look_set:
            at = look[0] if look else (stand[0] if stand else "")
        prop = {"id": f"story_{prop_kind}", "prop": prop_kind, "at": at}
    elif lost:
        prop_kind = next((str(row.get("id") or "") for row in catalog["props"] if row.get("id")), "")
        if not prop_kind:
            raise ValueError("Planner prop must be a prop id from the catalog.")
        at = look[0] if look else (stand[0] if stand else "")
        prop = {"id": f"story_{prop_kind}", "prop": prop_kind, "at": at}

    # Pencil stories use both models the art team placed in worlds/pencil and worlds/bag.
    props: list[dict[str, str]] = [dict(prop)] if prop.get("id") else []
    story_text = f"{parent_text} {listener.get('what_happened', '')}".lower()
    wants_pencil = prop.get("prop") == "pencil" or "pencil" in story_text
    wants_bag = prop.get("prop") == "school_bag" or "bag" in story_text or wants_pencil
    desk_at = prop.get("at") or (look[0] if look else (stand[0] if stand else ""))
    if wants_bag and "school_bag" in prop_ids and not any(p.get("prop") == "school_bag" for p in props):
        props.append({"id": "story_school_bag", "prop": "school_bag", "at": desk_at})
    if wants_pencil and "pencil" in prop_ids:
        pencil_row = next((p for p in props if p.get("prop") == "pencil"), None)
        if pencil_row is None:
            pencil_row = {"id": "story_pencil", "prop": "pencil", "at": "story_school_bag"}
            props.append(pencil_row)
        elif any(p.get("prop") == "school_bag" for p in props):
            pencil_row["at"] = "story_school_bag"
        if not prop.get("id"):
            prop = dict(pencil_row)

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
    while len(cleaned_beats) < 4:
        cleaned_beats.append(_ACT1_TAILS[len(cleaned_beats)])
    joined_beats = " ".join(cleaned_beats).lower()
    if not re.search(r"wonder|what to do|unresolved|not fixed|not confessed", joined_beats):
        cleaned_beats.append(
            "The hero notices and wonders what to do. Nothing is fixed, confessed, or forgiven."
        )
    beat_list = cleaned_beats

    act2 = data.get("act2") if isinstance(data.get("act2"), dict) else {}
    actions = _lesson_actions(act2, allowed, look, stand, lost)
    actions = _ensure_actions(actions, allowed, look, stand)
    clues = []
    correct = ""
    if lost:
        for row in act2.get("clues") or []:
            if not isinstance(row, dict):
                continue
            spot = str(row.get("at") or "")
            text = _clean(row.get("text"), 180)
            if spot in look_set and text:
                clues.append({"at": spot, "text": text})
        dedup = []
        seen = set()
        for clue in clues:
            if clue["at"] not in seen:
                dedup.append(clue)
                seen.add(clue["at"])
        clues = dedup[:3]
        correct = str(act2.get("correct_spot") or prop.get("at") or "")
        if correct not in look_set:
            correct = prop.get("at") if prop.get("at") in look_set else (clues[0]["at"] if clues else "")

    choice = act2.get("choice") if isinstance(act2.get("choice"), dict) else {}
    options = _options(choice.get("options") or act2.get("options"), listener["value"])
    prompt = _clean(
        choice.get("prompt") or choice.get("question") or choice.get("dilemma") or act2.get("prompt"),
        220,
    )
    if not prompt:
        prompt = "What should I do?"

    endings = _endings(data.get("act3"), options)
    speakers = {row["id"] for row in cast} | {hero_name, "hero"}
    targets = set(speakers) | set(look) | set(stand)
    partner = cast[0]["id"] if cast else hero_name
    menu = ground_scene_actions(
        act2.get("menu") or act2.get("scene_actions"),
        targets=targets,
        speakers=speakers,
        hero_name=hero_name,
        allow_search=lost,
    )
    if len(menu) < 2:
        menu = _default_menu(partner, hero_name, stand, look)
    choice_menu = ground_scene_actions(
        act2.get("choice_menu"),
        targets=targets,
        speakers=speakers,
        hero_name=hero_name,
        allow_search=lost,
    )
    if len(choice_menu) < 2:
        choice_menu = _choice_menu(menu, partner, hero_name)
    say_options = ground_say_options(
        act2.get("say_options"),
        partner=partner,
        speakers=speakers,
        hero_name=hero_name,
    )
    if len(say_options) < 2:
        say_options = _default_say(partner, hero_name)
    title = _clean(data.get("title"), 80)
    banned = load_catalog()["style"]["titles"]
    if not title or title.lower() in banned:
        title = _fresh_title(listener)
    what = _clean(listener.get("what_happened"), 160)
    reflection = _or_fresh(
        data.get("reflection_question"),
        "reflections",
        f"What is the kind thing to do about this: {what}",
    )
    parent_note = _or_fresh(
        data.get("parent_note"),
        "notes",
        f"Today's story practices {str(listener.get('value') or 'kindness').replace('_', ' ')}. {what}",
    )
    mission = _clean(data.get("real_life_mission"), 240)
    if len(mission) < 8:
        mission = "Today, do the kind thing once and tell someone you trust."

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
        "props": props,
        "beats": [str(b).strip() for b in beat_list if str(b).strip()][:5],
        "actions": actions,
        "menu": menu,
        "choice_menu": choice_menu,
        "say_options": say_options,
        "find": bool(lost and clues),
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


_ACT1_TAILS = (
    "A warm ordinary moment shows who each person is.",
    "Then the problem happens on screen, and the hero sees it.",
    "Someone is hurt or sad because of what happened.",
    "The hero notices and wonders what to do. Nothing is fixed, confessed, or forgiven.",
)

_DEFAULT_OPTION_TEXT = {
    "kind": "I will tell the truth and help make this right.",
    "tempting": "I will stay quiet and keep this a secret.",
    "half": "I will help a little, but I will not say what really happened.",
}

_ENDING_FEELINGS = {
    "kind": "Everyone feels lighter because the hero told the truth.",
    "tempting": "The hero feels sad and learns that keeping a secret can hurt someone.",
    "half": "Things are a little better, but someone is still waiting for the whole truth.",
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
    rows = _complete_option_rows(rows[:3])
    found: dict[str, dict[str, Any]] = {}
    for row in rows:
        kind = row["kind"]
        delta = 2 if kind == "kind" else (-1 if kind == "tempting" else 1)
        found[kind] = {
            "kind": kind,
            "text": row["text"],
            "next": _KINDS[kind],
            "set": {value: delta},
        }
    return [found[k] for k in ("kind", "tempting", "half")]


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
            feelings = _ENDING_FEELINGS.get(opt["kind"]) or "They feel the weight of what happened."
        out.append({"id": opt["next"], "title": title, "feelings": feelings, "kind": opt["kind"]})
    seen: set[str] = set()
    for ending in out:
        key = ending["title"].lower()
        if key in seen:
            ending["title"] = f"{ending['title']} ({ending['kind']})"
        seen.add(ending["title"].lower())
    return out


_MYSTERY = re.compile(r"\b(hidden|hiding|clue|clues|search for|searching for|football)\b", re.I)


def _choice_menu(
    menu: list[dict[str, Any]], partner: str, hero_name: str
) -> list[dict[str, Any]]:
    """The choice scene still offers a menu. One action opens the dilemma."""
    extras = []
    for action in menu:
        if action.get("forward"):
            continue
        extra = dict(action)
        extra["forward"] = False
        extra["returns_to_menu"] = True
        extras.append(extra)
    if not extras and menu:
        extra = dict(menu[0])
        extra["forward"] = False
        extra["returns_to_menu"] = True
        extra["label"] = "Look around first"
        extra["icon"] = "look"
        extras.append(extra)
    forward = {
        "icon": "talk",
        "label": "Choose what to do",
        "target": partner,
        "forward": True,
        "returns_to_menu": False,
        "happens": {
            "lines": [
                {
                    "speaker": hero_name,
                    "text": "What should I do next?",
                    "emotion": "thinking",
                }
            ]
        },
    }
    return [forward, *extras[:2]]


def _lesson_actions(
    act2: dict[str, Any],
    allowed: list[str],
    look: list[str],
    stand: list[str],
    lost: bool,
) -> list[dict[str, str]]:
    raw = act2.get("actions") or act2.get("steps") or act2.get("hands_on") or []
    if isinstance(raw, dict):
        raw = list(raw.values())
    pool = list(dict.fromkeys([*stand, *look]))
    actions: list[dict[str, str]] = []
    for row in raw:
        if not isinstance(row, dict):
            continue
        lesson = lesson_verb(row.get("lesson") or row.get("action") or row.get("verb") or row.get("type"))
        text = _clean(row.get("text") or row.get("what") or row.get("do"), 180)
        if not lesson or not text:
            continue
        if not lost and _MYSTERY.search(text):
            continue
        partner = match_character(str(row.get("with") or row.get("who") or ""), allowed) or ""
        at = _spot_for(lesson, str(row.get("at") or row.get("spot") or ""), pool)
        actions.append({"lesson": lesson, "at": at, "with": partner, "text": text})
    kept: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for action in actions:
        key = (action["lesson"], action["text"].lower())
        if key in seen:
            continue
        seen.add(key)
        kept.append(action)
    return kept[:4]


def _spot_for(lesson: str, at: str, pool: list[str]) -> str:
    if at in pool:
        return at
    low = at.strip().lower().replace(" ", "_").replace("-", "_")
    if low:
        for name in pool:
            if name.lower() == low or low in name.lower():
                return name
    if lesson == "switch_off":
        for name in pool:
            if "tv" in name.lower():
                return name
    if lesson in {"sit_with", "comfort"}:
        for name in pool:
            if any(word in name.lower() for word in ("sofa", "chair", "armchair", "bench")):
                return name
    return pool[0] if pool else at


def _prop_from_text(text: str, catalog: dict[str, Any]) -> str:
    low = text.lower()
    for prop in catalog["props"]:
        if prop["id"].replace("_", " ") in low or prop["id"] in low or str(prop["name"]).lower() in low:
            return prop["id"]
    return ""


def _clean(raw: Any, limit: int) -> str:
    return re.sub(r"\s+", " ", str(raw or "")).strip()[:limit]


def _complete_option_rows(rows: list[dict[str, str]]) -> list[dict[str, str]]:
    """Always return kind, tempting, and half. A missing choice must not stop the story."""
    defaults = _DEFAULT_OPTION_TEXT
    cleaned = [dict(row) for row in rows if row.get("text")]
    if len(cleaned) >= 3 and (
        len({row["kind"] for row in cleaned}) < 3 or any(row["kind"] not in _KINDS for row in cleaned)
    ):
        cleaned = _fill_kinds(cleaned)
    picked: dict[str, dict[str, str]] = {}
    for row in cleaned:
        kind = row["kind"] if row["kind"] in _KINDS else ""
        if not kind or kind in picked:
            continue
        picked[kind] = {"kind": kind, "text": row["text"]}
    for kind, text in defaults.items():
        picked.setdefault(kind, {"kind": kind, "text": text})
    ordered = [dict(picked[kind]) for kind in ("kind", "tempting", "half")]
    if not any(word in ordered[1]["text"].lower() for word in _TEMPTING):
        ordered[1]["text"] = defaults["tempting"]
    seen: set[str] = set()
    for row in ordered:
        key = row["text"].lower()
        if key in seen:
            row["text"] = defaults[row["kind"]]
        seen.add(row["text"].lower())
    probe = [{"kind": row["kind"], "text": row["text"]} for row in ordered]
    if _choices_too_close(probe):
        for row in ordered:
            if row["kind"] != "kind":
                row["text"] = defaults[row["kind"]]
        probe = [{"kind": row["kind"], "text": row["text"]} for row in ordered]
        if _choices_too_close(probe):
            for row in ordered:
                row["text"] = defaults[row["kind"]]
    return ordered


def _ensure_actions(
    actions: list[dict[str, str]],
    allowed: list[str],
    look: list[str],
    stand: list[str],
) -> list[dict[str, str]]:
    partner = allowed[0] if allowed else ""
    pool = list(dict.fromkeys([*stand, *look]))
    spot = pool[0] if pool else ""
    sit = _spot_for("sit_with", "", pool)
    extras = [
        {
            "lesson": "comfort",
            "at": sit,
            "with": partner,
            "text": f"Sit with {partner or 'them'} and listen to how they feel.",
        },
        {
            "lesson": "help",
            "at": spot,
            "with": partner,
            "text": "Help with one small kind step before choosing what to do.",
        },
    ]
    merged = list(actions)
    have = {row["lesson"] for row in merged}
    for extra in extras:
        if extra["lesson"] in have and len(merged) >= 2:
            continue
        if len([row for row in merged if row["lesson"] != "talk"]) >= 1 and len(merged) >= 2:
            break
        merged.append(extra)
        have.add(extra["lesson"])
    deeds = [row for row in merged if row["lesson"] != "talk"]
    if len(merged) < 2 or not deeds:
        merged = extras
    return merged[:4]


def _default_menu(
    partner: str,
    hero_name: str,
    stand: list[str],
    look: list[str],
) -> list[dict[str, Any]]:
    spot = stand[0] if stand else (look[0] if look else partner)
    return [
        {
            "icon": "talk",
            "label": f"Talk with {partner}",
            "target": partner,
            "forward": True,
            "returns_to_menu": False,
            "happens": {
                "lines": [
                    {
                        "speaker": partner,
                        "text": "I am still sad. Please stay with me.",
                        "emotion": "sad",
                    }
                ]
            },
        },
        {
            "icon": "look",
            "label": "Look around first",
            "target": spot,
            "forward": False,
            "returns_to_menu": True,
            "happens": {
                "lines": [
                    {
                        "speaker": hero_name,
                        "text": "I will look around before I decide.",
                        "emotion": "thinking",
                    }
                ]
            },
        },
    ]


def _default_say(partner: str, hero_name: str) -> list[dict[str, Any]]:
    del hero_name
    return [
        {
            "kind": "kind",
            "text": "I am here with you. We can talk about it.",
            "reaction": {"speaker": partner, "text": "Thank you for staying with me.", "emotion": "happy"},
            "try_again": False,
        },
        {
            "kind": "curious",
            "text": "Can you tell me what happened just now?",
            "reaction": {"speaker": partner, "text": "I will try to tell you.", "emotion": "thinking"},
            "try_again": False,
        },
        {
            "kind": "unkind",
            "text": "That is your problem, not mine.",
            "reaction": {"speaker": partner, "text": "That makes me feel even sadder.", "emotion": "sad"},
            "try_again": True,
        },
    ]


def _fresh_title(listener: dict[str, Any]) -> str:
    raw = _clean(listener.get("what_happened"), 42)
    title = " ".join(raw.split()[:6]).rstrip(".,") or "A story for today"
    banned = load_catalog()["style"]["titles"]
    if title.lower() in banned:
        title = f"{title} today"
    return title[:80]


def _or_fresh(raw: Any, bank_key: str, fallback: str) -> str:
    try:
        return _not_copied(raw, bank_key, bank_key)
    except ValueError:
        text = _clean(fallback, 400)
        bank = load_catalog()["style"].get(bank_key) or set()
        if len(text) < 8 or text.lower() in bank:
            text = f"{text} This note is for this family."
        return text[:400]


def _local_plan_data(listener: dict[str, Any], hero_name: str) -> dict[str, Any]:
    """A complete outline from the parent note when the model reply cannot be used."""
    who = [str(cid) for cid in (listener.get("who") or []) if cid]
    partner = who[0] if who else hero_name
    what = _clean(listener.get("what_happened"), 180) or "Something hard happened, and someone is sad."
    hurt = _clean(listener.get("hurt_or_sad"), 180) or what
    value = str(listener.get("value") or "kindness").replace("_", " ")
    return {
        "thinking": f"Planner: three acts about {value}, following the parent note.",
        "title": _fresh_title(listener),
        "zone": listener.get("zone") or "",
        "cast": [
            {
                "id": cid,
                "role_in_story": f"part of what happened: {what[:80]}",
                "feeling": "worried",
                "secret_or_reason": "",
            }
            for cid in who
        ],
        "act1": [
            "A warm ordinary moment shows who each person is.",
            f"Then this happens on screen: {what}",
            f"Someone is hurt or sad: {hurt}",
            "The hero notices and wonders what to do. Nothing is fixed, confessed, or forgiven.",
        ],
        "act2": {
            "actions": [
                {
                    "lesson": "comfort",
                    "with": partner,
                    "text": f"Sit with {partner} and listen to how they feel.",
                },
                {
                    "lesson": "help",
                    "with": partner,
                    "text": "Help with one small kind step before choosing what to do.",
                },
            ],
            "choice": {
                "prompt": "What should I do?",
                "options": [
                    {"kind": kind, "text": text} for kind, text in _DEFAULT_OPTION_TEXT.items()
                ],
            },
        },
        "act3": {
            "endings": [
                {"id": "end_kind", "title": "The kind truth", "feelings": _ENDING_FEELINGS["kind"]},
                {"id": "end_tempting", "title": "The quiet secret", "feelings": _ENDING_FEELINGS["tempting"]},
                {"id": "end_half", "title": "Only half the truth", "feelings": _ENDING_FEELINGS["half"]},
            ]
        },
        "reflection_question": f"What is the kind thing to do about this: {what}",
        "parent_note": f"Today's story practices {value}. {what}",
        "real_life_mission": "Today, do the kind thing once and tell someone you trust.",
    }


def _not_copied(raw: Any, bank_key: str, label: str) -> str:
    text = _clean(raw, 400)
    if len(text) < 8:
        raise ValueError(f"{label} is empty.")
    bank = load_catalog()["style"].get(bank_key) or set()
    if text.lower() in bank:
        raise ValueError(f"{label} copies a library episode. Write a new one for this parent message.")
    return text
