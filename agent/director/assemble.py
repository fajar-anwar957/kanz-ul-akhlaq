"""Join the acts into one v3 episode and choose hadith ids from the bank."""

from __future__ import annotations

import json
import re
import uuid
from datetime import date
from typing import Any

from shared.episode_v3 import ensure_ids, is_two_way_talk, lesson_verb, v3_act_problems, v3_schema_problems

from director.catalog import pick_hadith_ids
from director.llm_call import thinking_line
from director.shots import is_stage_direction

_FEEL = {"cry", "worried", "happy", "angry", "thinking", "sad"}


def _pad_short_intro(shots: list[dict[str, Any]]) -> None:
    """The story schema wants 12 to 30 opening shots. Hold on the last frame if writers sent fewer."""
    if not shots or len(shots) >= 12:
        return
    last = shots[-1]
    while len(shots) < 12:
        hold = json.loads(json.dumps(last))
        hold["lines"] = []
        hold["duration_s"] = 2
        shots.append(hold)
_SACRED = re.compile(r"prophet|messenger of allah|ﷺ|قال\s+رسول|sahih\s+", re.I)


def assemble(
    *,
    child_id: str,
    hero_name: str,
    parent_message: str,
    listener: dict[str, Any],
    plan: dict[str, Any],
    act1: dict[str, Any],
    act2: dict[str, Any],
    act3: dict[str, Any],
    catalog: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    names = _speech_names(plan)
    intro = [_public_shot(s, names) for s in (act1.get("shots") or [])]
    _keep_emotion(intro, plan["cast"])
    _pad_short_intro(intro)
    moved = sum(1 for s in (act1.get("shots") or []) for a in s.get("actors") or [] if a.get("spot_invalid"))
    for ending in act3.get("endings") or []:
        moved += sum(1 for s in ending.get("shots") or [] for a in s.get("actors") or [] if a.get("spot_invalid"))

    cast = []
    for row in plan["cast"]:
        cast.append(
            {
                "id": row["id"],
                "name": row["id"],
                "role_in_story": row.get("role_in_story") or "part of what happened",
                "feeling": row.get("feeling") or "worried",
                "secret_or_reason": row.get("secret_or_reason") or "",
            }
        )
    spots = _spots_for_cast(plan["cast"], intro, plan["stand_spots"])
    prop = dict(plan["prop"])
    hadith_ids = pick_hadith_ids(listener["value"], catalog)
    safe = re.sub(r"[^A-Za-z0-9_-]", "", child_id)[:24] or "child"
    episode_id = f"director-{safe}-{date.today().isoformat()}-{uuid.uuid4().hex[:6]}"
    note = plan["parent_note"]
    if _SACRED.search(note) or _SACRED.search(plan["reflection_question"]):
        note = f"Today's story came from you: {listener['what_happened']}"

    play_steps = _play_steps(act2, plan, hero_name, names)
    _attach_say_options(play_steps, act2.get("say_options") or plan.get("say_options"), names)

    scene_characters = [
        {"name": cid, "id": cid, "spot": spots.get(cid) or plan["stand_spots"][0], "anim": "worried"}
        for cid in spots
    ]
    scenes = [
        {
            "id": "s1",
            "place": plan["place"],
            "zone": plan["zone"],
            "activity_zone": plan["zone"],
            "goal_text": _play_goal(act2, plan, listener),
            "cutscene": {"shots": [_public_shot(s, names) for s in (act2.get("shots") or [])]},
            "characters": scene_characters,
            "steps": play_steps,
            "actions": _public_menu(act2.get("menu") or plan.get("menu"), names),
        },
        {
            "id": "s2",
            "place": plan["place"],
            "zone": plan["zone"],
            "activity_zone": plan["zone"],
            "goal_text": plan["choice_prompt"],
            "characters": scene_characters,
            "actions": _public_menu(act2.get("choice_menu") or plan.get("choice_menu"), names),
            "steps": [
                {
                    "type": "choice",
                    "prompt": plan["choice_prompt"],
                    "options": [
                        {
                            "id": opt["kind"],
                            "text": _plain_speech(str(opt["text"]), names),
                            "label": _plain_speech(str(opt["text"]), names),
                            "next": opt["next"],
                            "set": opt.get("set") or {},
                        }
                        for opt in plan["options"]
                    ],
                }
            ],
        },
    ]
    endings = []
    for ending in act3.get("endings") or []:
        shots = [_public_shot(s, names) for s in ending.get("shots") or []]
        _keep_emotion(shots, plan["cast"])
        endings.append(
            {
                "id": ending["id"],
                "title": ending.get("title") or ending["id"],
                "text": ending.get("feelings") or ending.get("title") or "",
                "value_change": next(
                    (opt.get("set") for opt in plan["options"] if opt["next"] == ending["id"]),
                    {listener["value"]: 0},
                ),
                "outro_cutscene": {"shots": shots},
            }
        )

    episode: dict[str, Any] = {
        "version": 3,
        "episode_id": episode_id,
        "recipe_id": episode_id,
        "source": "director",
        "hero": hero_name,
        "title": plan["title"],
        "value": listener["value"],
        "place": plan["place"],
        "zone": plan["zone"],
        "age_range": "8-12",
        "duration_min": 5,
        "parent_message": parent_message,
        "cast": cast,
        "props": list(plan.get("props") or ([prop] if prop.get("id") else [])),
        "intro_cutscene": {"shots": intro},
        "problem_card": {"title": plan["title"], "goal": listener["what_happened"]},
        "goal": listener["what_happened"],
        "intro_text": listener["what_happened"],
        "scenes": scenes,
        "endings": endings,
        "reflection_question": plan["reflection_question"],
        "parent_note": note,
        "real_life_mission": plan["real_life_mission"],
        "hadith_ids": hadith_ids,
        "main_mechanic": "quest",
        "variables": {"trust": 0, "friendship": 0, "courage": 0},
        "twist": {"scene_id": "s2", "description": listener["what_happened"][:160]},
    }
    cast_ids = [c["id"] for c in cast]
    fallback_spot = plan["stand_spots"][0] if plan.get("stand_spots") else "table"
    reframed = _frame_speakers(intro, hero_name, cast_ids, spots, fallback_spot)
    for sc in scenes:
        reframed += _frame_speakers((sc.get("cutscene") or {}).get("shots") or [], hero_name, cast_ids, spots, fallback_spot)
    for ending in endings:
        reframed += _frame_speakers(ending["outro_cutscene"]["shots"], hero_name, cast_ids, spots, fallback_spot)
    if reframed:
        print(f"[director] camera now looks at the speaker in {reframed} places", flush=True)
    _ensure_visible_props(episode, catalog)
    ensure_ids(episode)
    problems = v3_schema_problems(episode) + v3_act_problems(episode)
    episode["validator_problems"] = problems
    moved_note = f" Moved {moved} unknown spots onto a real spot in the room." if moved else ""
    thinking = thinking_line(
        "Assembler",
        "",
        "Assembler: joined the three acts"
        + (f", chose hadith {', '.join(hadith_ids)} from the bank" if hadith_ids else "")
        + ", and saved this as the next story."
        + moved_note,
    )
    return episode, thinking


def _ensure_visible_props(episode: dict[str, Any], catalog: dict[str, Any]) -> None:
    """Put the real objects the lines talk about into the room."""
    blob = json.dumps(episode, ensure_ascii=False).lower()
    props = [p for p in (episode.get("props") or []) if isinstance(p, dict)]
    place = next((p for p in catalog["places"] if p.get("id") == episode.get("place")), None)
    objects = list((place or {}).get("objects") or [])
    spots = (place or {}).get("spots") or {}

    def pick(*kinds: str) -> str:
        for kind in kinds:
            for row in objects:
                if not isinstance(row, dict):
                    continue
                ident = str(row.get("id") or "")
                if kind in ident.lower() or kind in str(row.get("type") or "").lower():
                    return ident
            for key in spots:
                if kind in str(key).lower():
                    return str(key)
        return next(iter(spots), "") if spots else ""

    def add(kind: str, *at_kinds: str) -> None:
        if kind not in {p["id"] for p in catalog.get("props") or []}:
            return
        if any(p.get("prop") == kind for p in props):
            return
        at = pick(*at_kinds)
        if not at:
            return
        props.append({"id": f"story_{kind}", "prop": kind, "at": at})

    if "bag" in blob:
        add("school_bag", "shelf", "desk", "table")
    if any(word in blob for word in ("trash", "dustbin", "dust bin", "litter", "rubbish", "mess", "clean", "block", "basket")):
        add("dustbin", "door", "bin")
        add("litter_paper", "table", "sofa")
        add("litter_wrapper", "sofa", "floor")
        add("litter_bottle", "chair", "floor")
        add("toy_car", "table", "shelf")
        add("egg_basket", "table", "sofa")
    episode["props"] = props


def _play_goal(act2: dict[str, Any], plan: dict[str, Any], listener: dict[str, Any]) -> str:
    """What the child is trying to do on the play scene, not a line from Act 1."""
    for action in act2.get("actions") or plan.get("actions") or []:
        text = str(action.get("text") or "").strip() if isinstance(action, dict) else ""
        if text and not is_stage_direction(text):
            return text
    hurt = str(listener.get("hurt_or_sad") or "").strip()
    return f"Help make it right. {hurt}".strip() if hurt else "Help make it right."


def _public_shot(shot: dict[str, Any], names: dict[str, str] | None = None) -> dict[str, Any]:
    spoken = []
    for line in shot.get("lines") or []:
        if not isinstance(line, dict):
            continue
        text = _plain_speech(str(line.get("text") or ""), names or {}).strip()
        if not text or is_stage_direction(text):
            continue
        spoken.append(
            {
                "speaker": line.get("speaker"),
                "text": text,
                "emotion": line.get("emotion"),
            }
        )
    out = {
        "shot": shot.get("shot"),
        "camera": shot.get("camera") or shot.get("shot"),
        "focus": shot.get("focus"),
        "duration_s": shot.get("duration_s"),
        "duration": shot.get("duration") or shot.get("duration_s"),
        "actors": [],
        "lines": spoken,
    }
    for actor in shot.get("actors") or []:
        out["actors"].append(
            {"id": actor.get("id"), "spot": actor.get("spot"), "anim": actor.get("anim")}
        )
    return out


def _keep_emotion(shots: list[dict[str, Any]], cast: list[dict[str, Any]]) -> None:
    for shot in shots:
        for actor in shot.get("actors") or []:
            if actor.get("anim") in _FEEL:
                return
    for shot in shots:
        for actor in shot.get("actors") or []:
            if actor.get("id") != "hero":
                actor["anim"] = "sad"
                return
    if shots and cast:
        shots[0].setdefault("actors", []).append(
            {"id": cast[0]["id"], "spot": (shots[0].get("actors") or [{}])[0].get("spot"), "anim": "sad"}
        )


def _spots_for_cast(
    cast: list[dict[str, Any]], shots: list[dict[str, Any]], stand: list[str]
) -> dict[str, str]:
    counts: dict[str, dict[str, int]] = {}
    for shot in shots:
        for actor in shot.get("actors") or []:
            cid = str(actor.get("id") or "")
            spot = str(actor.get("spot") or "")
            if not cid or cid == "hero" or not spot:
                continue
            counts.setdefault(cid, {})
            counts[cid][spot] = counts[cid].get(spot, 0) + 1
    out = {}
    fallback = stand[0] if stand else "spot"
    for row in cast:
        cid = row["id"]
        bag = counts.get(cid) or {}
        out[cid] = max(bag, key=bag.get) if bag else fallback
    return out


def _speech_names(plan: dict[str, Any]) -> dict[str, str]:
    names: dict[str, str] = {}
    prop = plan.get("prop") if isinstance(plan.get("prop"), dict) else {}
    kind = str(prop.get("prop") or "it")
    if prop.get("id"):
        names[str(prop["id"]).lower()] = kind
    names[kind.lower()] = kind
    for spot in list(plan.get("look") or []) + list(plan.get("stand_spots") or []):
        low = str(spot).lower()
        parts = [part for part in low.split("_") if part and not part.isdigit()]
        names[low] = parts[-1] if parts else "there"
    return names


def _plain_speech(text: str, names: dict[str, str]) -> str:
    def repl(match: re.Match[str]) -> str:
        key = match.group(0).lower()
        if key in names:
            return names[key]
        parts = [part for part in key.split("_") if part and not part.isdigit() and part != "story"]
        return parts[-1] if parts else "it"

    return re.sub(r"\b[A-Za-z]+(?:_[A-Za-z0-9]+)+\b", repl, text)


def _play_steps(
    act2: dict[str, Any],
    plan: dict[str, Any],
    hero_name: str,
    names: dict[str, str],
) -> list[dict[str, Any]]:
    cast = plan.get("cast") or []
    partner = cast[0]["id"] if cast else hero_name
    steps: list[dict[str, Any]] = []
    for block in act2.get("exchanges") or []:
        if not isinstance(block, list):
            continue
        lines = []
        with_id = ""
        for line in block:
            if not isinstance(line, dict):
                continue
            text = _plain_speech(str(line.get("text") or ""), names).strip()
            speaker = str(line.get("speaker") or hero_name)
            if not text or is_stage_direction(text):
                continue
            if speaker not in {hero_name, "hero"} and not with_id:
                with_id = speaker
            lines.append(
                {"speaker": speaker, "text": text, "emotion": line.get("emotion") or "worried"}
            )
        if len(lines) < 2:
            continue
        steps.append({"type": "talk", "with": with_id or partner, "lines": lines[:4]})
    if not steps:
        steps.extend(_talk_steps(act2.get("shots") or [], cast, hero_name, names))

    for action in act2.get("actions") or plan.get("actions") or []:
        step = _lesson_step(action, plan, partner, names)
        if step:
            steps.append(step)
    if not plan.get("find"):
        return steps

    spots: list[str] = []
    for clue in plan.get("clues") or []:
        if clue.get("at") not in spots:
            spots.append(str(clue.get("at")))
    if plan.get("correct_spot") and plan.get("correct_spot") not in spots:
        spots.append(str(plan.get("correct_spot")))
    for extra in plan.get("look") or []:
        if len(spots) >= 4:
            break
        if extra not in spots:
            spots.append(extra)
    prop = plan.get("prop") or {}
    clue_steps = list(act2.get("clue_steps") or [])
    if not clue_steps:
        for i, clue in enumerate(plan.get("clues") or []):
            clue_steps.append(
                {
                    "type": "find" if i == 0 else "inspect",
                    "at": clue.get("at"),
                    "reaction": clue.get("text"),
                }
            )
    find_done = False
    for clue in clue_steps:
        if not isinstance(clue, dict):
            continue
        reaction = _plain_speech(str(clue.get("reaction") or ""), names).strip()
        at = str(clue.get("at") or plan.get("correct_spot") or "")
        if str(clue.get("type") or "") == "find" and not find_done:
            find_done = True
            steps.append(
                {
                    "type": "find",
                    "item": prop.get("id"),
                    "hiding_spots": spots[:5],
                    "correct": plan.get("correct_spot"),
                    "clues": [
                        {"at": c.get("at"), "text": _plain_speech(str(c.get("text") or ""), names)}
                        for c in (plan.get("clues") or [])
                    ],
                    "hint": reaction,
                }
            )
        else:
            steps.append(
                {
                    "type": "inspect",
                    "spot": at,
                    "object": prop.get("id"),
                    "text": reaction,
                    "reveal_text": reaction,
                }
            )
    if not find_done and spots:
        steps.append(
            {
                "type": "find",
                "item": prop.get("id"),
                "hiding_spots": spots[:5],
                "correct": plan.get("correct_spot"),
                "clues": [
                    {"at": c.get("at"), "text": _plain_speech(str(c.get("text") or ""), names)}
                    for c in (plan.get("clues") or [])
                ],
            }
        )
    return steps


def _public_menu(rows: Any, names: dict[str, str]) -> list[dict[str, Any]]:
    menu: list[dict[str, Any]] = []
    if not isinstance(rows, list):
        return menu
    for row in rows:
        if not isinstance(row, dict):
            continue
        happens = row.get("happens") if isinstance(row.get("happens"), dict) else {}
        body: dict[str, Any] = {}
        lines = []
        for line in happens.get("lines") or []:
            if not isinstance(line, dict) or not str(line.get("text") or "").strip():
                continue
            lines.append(
                {
                    "speaker": line.get("speaker"),
                    "text": _plain_speech(str(line.get("text") or ""), names),
                    "emotion": line.get("emotion"),
                }
            )
        if lines:
            body["lines"] = lines
        elif str(happens.get("clue") or "").strip():
            body["clue"] = _plain_speech(str(happens.get("clue") or ""), names)
        forward = row.get("forward") is True
        menu.append(
            {
                "icon": row.get("icon"),
                "label": _plain_speech(str(row.get("label") or ""), names),
                "target": row.get("target"),
                "forward": forward,
                "returns_to_menu": not forward,
                "happens": body,
            }
        )
    return menu


def _attach_say_options(steps: list[dict[str, Any]], options: Any, names: dict[str, str]) -> None:
    """Put the hero's reply choices on ONE talk: the talk with the person who reacts.

    The writer names who reacts (reaction.speaker). Putting the same replies on every
    talk made the wrong person answer (Hamza saying Dadi Jan's lines).
    """
    if not isinstance(options, list) or len(options) < 2:
        return
    talks = [s for s in steps if is_two_way_talk(s)]
    if not talks:
        return
    reactors: list[str] = []
    for row in options:
        if isinstance(row, dict) and isinstance(row.get("reaction"), dict):
            who = str(row["reaction"].get("speaker") or "").strip()
            if who and who.lower() not in {"hero", "yusuf", "mariyam"}:
                reactors.append(who)
    target = max(set(reactors), key=reactors.count) if reactors else ""
    chosen = next(
        (s for s in talks if target and str(s.get("with") or "").lower() == target.lower()),
        None,
    )
    if chosen is None:
        chosen = next(
            (
                s
                for s in talks
                if target
                and any(str(line.get("speaker") or "").lower() == target.lower() for line in s.get("lines") or [] if isinstance(line, dict))
            ),
            None,
        )
    if chosen is None:
        chosen = talks[-1]
    partner = target or str(chosen.get("with") or "")
    stamped = []
    for row in options:
        if not isinstance(row, dict):
            continue
        reaction = row.get("reaction") if isinstance(row.get("reaction"), dict) else {}
        stamped.append(
            {
                "kind": row.get("kind"),
                "text": _plain_speech(str(row.get("text") or ""), names),
                "reaction": {
                    "speaker": partner or reaction.get("speaker"),
                    "text": _plain_speech(str(reaction.get("text") or ""), names),
                    "emotion": reaction.get("emotion"),
                },
                "try_again": row.get("kind") == "unkind",
            }
        )
    if len(stamped) >= 2:
        chosen["say_options"] = stamped
        if target and not chosen.get("with"):
            chosen["with"] = target


def _frame_speakers(
    shots: list[dict[str, Any]],
    hero_name: str,
    cast_ids: list[str],
    spots: dict[str, str],
    fallback_spot: str,
) -> int:
    """The camera looks at whoever is talking, and that person is in the shot.

    Wide and pan shots keep their focus. Returns how many shots were changed.
    """
    lowered = {c.lower(): c for c in cast_ids}
    changed = 0
    for shot in shots:
        lines = [l for l in shot.get("lines") or [] if isinstance(l, dict) and str(l.get("text") or "").strip()]
        if not lines:
            continue
        raw = str(lines[0].get("speaker") or "").strip()
        if raw.lower() in {hero_name.lower(), "hero", "yusuf", "mariyam"}:
            speaker = "hero"
        elif raw.lower() in lowered:
            speaker = lowered[raw.lower()]
        else:
            continue
        actors = shot.setdefault("actors", [])
        if not any(str(a.get("id") or "") == speaker for a in actors if isinstance(a, dict)):
            spot = spots.get(speaker) or (actors[0].get("spot") if actors else None) or fallback_spot
            actors.append({"id": speaker, "spot": spot, "anim": "talk"})
            changed += 1
        kind = str(shot.get("shot") or "").lower()
        if kind in {"wide", "pan"}:
            continue
        if shot.get("focus") != speaker:
            shot["focus"] = speaker
            changed += 1
    return changed


def _lesson_step(
    action: Any,
    plan: dict[str, Any],
    partner: str,
    names: dict[str, str],
) -> dict[str, Any] | None:
    """A hands-on step for this lesson. Talk is the two-way exchange, not a second copy."""
    if not isinstance(action, dict):
        return None
    lesson = lesson_verb(action.get("lesson") or action.get("type"))
    if not lesson or lesson == "talk":
        return None
    text = _plain_speech(str(action.get("text") or ""), names).strip()
    who = str(action.get("with") or "") or partner
    spot = _lesson_spot(lesson, str(action.get("at") or ""), plan)
    kind = {
        "help": "help_up",
        "comfort": "sit",
        "give": "give",
        "bring": "pick_up",
        "fix": "clean",
        "switch_off": "go_to",
        "share": "give",
        "sit_with": "sit",
    }[lesson]
    step: dict[str, Any] = {"type": kind, "lesson": lesson, "hint": text or lesson.replace("_", " ")}
    if spot:
        step["spot"] = spot
    if kind in {"help_up", "give", "sit"}:
        step["with"] = who
        step["character"] = who
    return step


def _lesson_spot(lesson: str, at: str, plan: dict[str, Any]) -> str:
    pool = list(dict.fromkeys([*(plan.get("stand_spots") or []), *(plan.get("look") or [])]))
    if at in pool:
        return at
    low = at.strip().lower().replace(" ", "_")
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


def _talk_steps(
    shots: list[dict[str, Any]],
    cast: list[dict[str, Any]],
    hero_name: str,
    names: dict[str, str],
) -> list[dict[str, Any]]:
    partner = cast[0]["id"] if cast else hero_name
    steps = []
    buf: list[dict[str, str]] = []

    def flush() -> None:
        nonlocal buf
        speakers = {line["speaker"] for line in buf}
        if 2 <= len(buf) <= 4 and len(speakers) >= 2:
            with_id = partner
            for line in buf:
                if line["speaker"] not in {hero_name, "hero"}:
                    with_id = line["speaker"]
                    break
            steps.append({"type": "talk", "with": with_id, "lines": buf})
        buf = []

    for shot in shots:
        for line in shot.get("lines") or []:
            text = _plain_speech(str(line.get("text") or ""), names).strip()
            if not text:
                continue
            speaker = str(line.get("speaker") or partner)
            buf.append({"speaker": speaker, "text": text, "emotion": line.get("emotion") or "worried"})
            speakers = {item["speaker"] for item in buf}
            if len(buf) >= 3 and len(speakers) >= 2:
                flush()
            elif len(buf) >= 4:
                flush()
    if buf:
        flush()
    return steps
