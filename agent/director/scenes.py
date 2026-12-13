"""Scene writers: one LLM call per act, in the v3 shot format."""

from __future__ import annotations

import json
import re
from typing import Any

from director.catalog import load_catalog, style_examples, voice_hint
from director.llm_call import ask_json, thinking_line, unwrap
from director.shots import coerce_shots, hero_reacted, hero_spoke, shrink_shots
from shared.episode_v3 import LESSON_LABEL, ground_say_options, ground_scene_actions, lesson_verb

_RULES = """You write one act of a cartoon for children aged 8 to 12.
Reply with one JSON object. Use ONLY the cast ids, stand spots, and look spots you are given.
Actor id for the child hero is exactly "hero". The hero speaks and reacts in this act.
Camera shot is one of: wide, two_shot, closeup, over_shoulder, pan.
focus must be one cast id, the word hero, one stand spot, or one look spot from the list.
Never use focus center, centre, all, family, everyone, room, group, or both.
Anim and line emotion are only: cry, worried, happy, angry, thinking, surprised, sad, laugh
(plus idle, talk, sit, wave, point, walk for anim if nobody is feeling something yet).
duration_s is only a silent fallback (about 2 to 3.5). The player advances when speech ends — never pad empty time between shots.
Every spoken line is plain English, 6 to 18 words, and it is only words a person says out loud. Never write a stage direction as a line. Do not write "Yusuf sits on the sofa while Dada Jan looks at his book" or "Yusuf walks to the kitchen." Show sitting and walking with the actor anim, not with speech. Do not use Hindi, Urdu, or Roman Urdu. Do not say beta, yaar, shukriya, mashaAllah, inshaAllah, jazakAllah, or subhanAllah. Names such as Ammi and Abbu stay, because those are people.
A single word is only Oh, No, or Wait.
Prefer one speaker per shot. If two people speak in one camera setup, put both lines in lines[] in order.
focus must be the person who is speaking. Keep the other cast members in actors[] on every dialogue shot so the camera can frame the speaker WITH friends (never leave a speaking child alone in an empty closeup).
When the story uses a pencil or a school bag, the cutscene must SHOW both catalog props (they already exist as models):
- `school_bag` comes from worlds/bag. It sits on the desk spot of the child who has it.
- `pencil` comes from worlds/pencil. It starts hidden inside that bag, then a later shot shows it in the child's hand or on the desk when it is found.
Write one shot that looks at the bag on the desk, and one shot that looks at the pencil as it is revealed. Say "the bag" and "the pencil" in those lines. Do not invent a different bag or pencil.
Every character keeps one personality. A little brother can be playful but scared. A grandfather can be gentle and funny. Use the VOICES you are given.
Never put an id in dialogue. Do not say home_shelf_1 or any word with an underscore. Say "the shelf" or "the desk" only when that object is in this place.
If the story is about a bag, the bag is the school_bag model sitting on a real shelf if this place has one, otherwise on a real desk. The child must be able to see it and walk to it. Do not invent a shelf the place does not have.
Islamic phrases are not used. Show the moment. Do not lecture. Do not copy the style examples. Do not write a hadith or quote scripture.
Do not return a library episode.
"""


def write_act1(
    listener: dict[str, Any],
    plan: dict[str, Any],
    *,
    hero_name: str,
    repair_note: str = "",
) -> dict[str, Any]:
    user = _context(listener, plan, hero_name, pair=2)
    user += """
Write ACT 1 only, as intro shots. Write 8 shots (at least 6, no more than 10).
Structure, in this order:
1) The first 3 or 4 shots are a normal, warm moment. Each person shows their personality. Nobody is in trouble yet.
2) Then the problem happens ON SCREEN. Show the key moral action from WHAT HAPPENED. If someone hid something, the audience sees them hiding it, and sees the hero notice.
3) Then a character is hurt or sad (anim cry, sad, or worried).
4) Then the hero notices and wonders what to do. End on that question.
Nothing is fixed, confessed, or forgiven. The hero does not decide. Do not say "I will help" or "I will tell".
JSON: {"thinking":"Scene writer act 1: ...","shots":[...]}
Each shot: {"shot","duration_s","focus","actors":[{"id","spot","anim"}],"lines":[{"speaker","text","emotion"}]}
Every actor spot must be a stand spot. Include "hero" as an actor in several shots.
The last shot is the hero, still unsure.
"""
    data = unwrap(
        ask_json(
            agent_name="director_scene",
            system=_RULES,
            user=user,
            max_tokens=3200,
            temperature=0.6,
            timeout=90,
            repair_note=repair_note,
        ),
        "shots",
    )
    shots = _finish_shots(data.get("shots"), hero_name, plan, lo=6, hi=12, keep=8)
    if not hero_spoke(shots, hero_name) or not hero_reacted(shots):
        raise ValueError("Act 1 must include the hero speaking and reacting (surprised, worried, or thinking).")
    _reject_copies(shots)
    return {
        "thinking": thinking_line(
            "Scene writer act 1",
            data.get("thinking"),
            "Scene writer act 1: a warm moment, then the problem on screen, and the hero still wondering.",
        ),
        "shots": shots,
    }


def write_act2(
    listener: dict[str, Any],
    plan: dict[str, Any],
    *,
    hero_name: str,
    repair_note: str = "",
) -> dict[str, Any]:
    user = _context(listener, plan, hero_name, pair=3)
    user += (
        "ACTIONS (do these; do not replace them with a search):\n"
        + json.dumps(plan.get("actions") or [], ensure_ascii=False)
        + "\nCHOICE:\n"
        + json.dumps(
            {"prompt": plan["choice_prompt"], "options": plan["options"]},
            ensure_ascii=False,
        )
    )
    if plan.get("find"):
        user += (
            "\nSOMETHING WAS REALLY LOST OR HIDDEN. CLUES:\n"
            + json.dumps(plan.get("clues") or [], ensure_ascii=False)
            + """
You may also return clue_steps for that lost or hidden thing.
clue_steps: one object per clue. type is "find" or "inspect". at is that clue's spot. reaction is one line of 6 to 18 words.
"""
        )
    else:
        user += (
            "\nNothing was lost or hidden. Do not write a find, a clue, a search, or a hidden object.\n"
        )
    user += (
        """
Write ACT 2 only. The problem is still open. Do not confess, forgive, or finish it before the choice.
Never do in Act 2 what a choice option does. Read the CHOICE above: if an option gives something back or says sorry, nobody does that in Act 2. The last shot must still match the choice question.
Show the hands-on ACTIONS. Each one must fit what the parent said.
Fit means """
        + LESSON_LABEL
        + """.
Write 8 to 10 shots of the hero doing those steps with the other person.
Also return exchanges and actions.
exchanges: at least 1 real two-way talk. Each one is 2 to 4 lines, and both the hero and the other character speak. You may write 2.
actions: the same hands-on steps, each {"lesson","at","with","text"}. lesson is one of help, comfort, give, bring, fix, switch_off, share, sit_with, talk.
Keep the same 3 choice options. Do not invent a fourth and do not merge them.
Also return menu, choice_menu, and say_options.
menu: 2 or 3 things the child can choose on the play scene. Each item is {"icon":"talk|ask|look|go|help|give|sit","label":"2 to 8 words","target":"cast id or spot","forward":true or false,"happens":{"lines":[{"speaker","text","emotion"}]} or {"clue":"a useful line"}}.
Exactly one item has forward true. That one moves the story on. The others return to the menu after a useful line or clue. Labels look like "Go to Dadi Jan and talk", not a lecture. Use the people in this story, not a copied example.
choice_menu: the same shape for the choice scene. One item opens the dilemma. The others return to the menu.
say_options: 2 or 3 replies for each important talk, kinds kind, curious, and unkind. {"kind","text","reaction":{"speaker","text","emotion"}}. Unkind emotion is sad, and try_again is true. The sad line is gentle. The hero can try again.
JSON: {"thinking":"Scene writer act 2: ...","shots":[...],"exchanges":[[{"speaker","text"}]],"actions":[{"lesson":"sit_with","at":"...","with":"...","text":"..."}],"menu":[{"icon":"talk","label":"Go to Dadi Jan","target":"Dadi Jan","forward":true,"happens":{"lines":[{"speaker":"Dadi Jan","text":"...","emotion":"sad"}]}}],"choice_menu":[],"say_options":[{"kind":"kind","text":"...","reaction":{"speaker":"Dadi Jan","text":"...","emotion":"happy"}},{"kind":"curious","text":"...","reaction":{"speaker":"Dadi Jan","text":"...","emotion":"thinking"}},{"kind":"unkind","text":"...","reaction":{"speaker":"Dadi Jan","text":"...","emotion":"sad"},"try_again":true}]}
"""
    )
    data = unwrap(
        ask_json(
            agent_name="director_scene",
            system=_RULES,
            user=user,
            max_tokens=3600,
            temperature=0.6,
            timeout=90,
            repair_note=repair_note,
        ),
        "shots",
        "choice",
    )
    shots = _finish_shots(data.get("shots"), hero_name, plan, lo=6, hi=16, keep=10)
    if not hero_spoke(shots, hero_name) or not hero_reacted(shots):
        raise ValueError("Act 2 must include the hero speaking and reacting.")
    _reject_copies(shots)
    cast_ids = {c["id"] for c in plan["cast"]}
    return {
        "thinking": thinking_line(
            "Scene writer act 2",
            data.get("thinking"),
            "Scene writer act 2: hands-on steps that fit the problem, a real talk, and three different choices.",
        ),
        "shots": shots,
        "clues": plan.get("clues") or [],
        "actions": _take_actions(data, plan),
        "menu": _take_menu(data, plan, hero_name, "menu"),
        "choice_menu": _take_menu(data, plan, hero_name, "choice_menu"),
        "say_options": _take_say_options(data, plan, hero_name, cast_ids),
        "exchanges": _take_exchanges(data, shots, hero_name, cast_ids),
        "clue_steps": _take_clues(data, plan, hero_name) if plan.get("find") else _stray_finds(data),
        "choice_prompt": plan["choice_prompt"],
        "options": plan["options"],
    }


def write_act3(
    listener: dict[str, Any],
    plan: dict[str, Any],
    *,
    hero_name: str,
    repair_note: str = "",
) -> dict[str, Any]:
    user = _context(listener, plan, hero_name, pair=4)
    user += (
        "ENDINGS TO WRITE (one scene each, not the same dialogue):\n"
        + json.dumps(plan["endings"], ensure_ascii=False)
        + "\nOPTIONS:\n"
        + json.dumps(plan["options"], ensure_ascii=False)
        + """
Write ACT 3 only. For each ending, write 4 shots (at least 3, no more than 5).
Each ending shows the real consequence of THAT choice and how everyone feels. The hero speaks in every ending.
The kind ending and the half ending must not use the same scene.
The tempting ending is the wrong choice. Make it gentle and sad. Show what the hero learns.
Do not reward the wrong choice. Do not say good job, well done, proud of you, got away, or all is well.
JSON: {"thinking":"Scene writer act 3: ...","endings":[{"id","title","shots":[...]}]}
Use the ids end_kind, end_tempting, end_half.
"""
    )
    data = unwrap(
        ask_json(
            agent_name="director_scene",
            system=_RULES,
            user=user,
            max_tokens=3200,
            temperature=0.6,
            timeout=90,
            repair_note=repair_note,
        ),
        "endings",
    )
    endings = _finish_endings(data.get("endings"), hero_name, plan)
    _reject_copies([shot for ending in endings for shot in ending["shots"]])
    return {
        "thinking": thinking_line(
            "Scene writer act 3",
            data.get("thinking"),
            "Scene writer act 3: each choice ends with different feelings.",
        ),
        "endings": endings,
    }


def rewrite_act(
    act: str,
    previous: dict[str, Any],
    problems: list[str],
    listener: dict[str, Any],
    plan: dict[str, Any],
    *,
    hero_name: str,
) -> dict[str, Any]:
    note = "Fix these problems and rewrite the whole act:\n- " + "\n- ".join(problems[:12])
    if act == "act1":
        return write_act1(listener, plan, hero_name=hero_name, repair_note=note)
    if act == "act2":
        return write_act2(listener, plan, hero_name=hero_name, repair_note=note)
    return write_act3(listener, plan, hero_name=hero_name, repair_note=note)


def _context(listener: dict[str, Any], plan: dict[str, Any], hero_name: str, pair: int) -> str:
    catalog = load_catalog()
    voices = " | ".join(voice_hint(c["id"], catalog) for c in plan["cast"])
    staged = [
        p
        for p in (plan.get("props") or ([plan.get("prop")] if plan.get("prop") else []))
        if isinstance(p, dict) and p.get("prop")
    ]
    prop_line = ""
    if staged:
        prop_line = "PROPS TO SHOW ON SCREEN: " + ", ".join(
            f"{p.get('prop')} (id {p.get('id')}) at {p.get('at')}" for p in staged
        )
        if any(p.get("prop") in {"pencil", "school_bag"} for p in staged):
            prop_line += (
                ". school_bag is the bag model from worlds/bag, on the desk. "
                "pencil is the pencil model from worlds/pencil, hidden in that bag until a shot reveals it. "
                "Write a shot on the bag and a shot on the pencil."
            )
    lines = [
            style_examples(pair),
            f"HERO NAME (speaker): {hero_name}. ACTOR ID: hero.",
            "WHAT HAPPENED: " + listener["what_happened"],
            "VALUE: " + listener["value"],
            "PLACE: " + plan["place"] + " ZONE: " + plan["zone"],
            "CAST: " + ", ".join(c["id"] for c in plan["cast"]),
            "STAND SPOTS (actors may stand only here): " + ", ".join(plan["stand_spots"]),
            "LOOK SPOTS (hands-on steps use these spots and objects): " + ", ".join(plan["look"][:30]),
            "BEATS:\n" + "\n".join(f"- {b}" for b in plan["beats"]),
            "VOICES: " + voices,
    ]
    if prop_line:
        lines.append(prop_line)
    return "\n".join(lines)


def _speaker_id(raw: Any, hero_name: str, cast_ids: set[str]) -> str:
    text = str(raw or "").strip()
    if text.lower() in {hero_name.lower(), "hero", "player", "yusuf", "mariyam"}:
        return hero_name
    for cid in cast_ids:
        if text.lower() == cid.lower():
            return cid
    return ""


def _as_lines(raw: Any, hero_name: str, cast_ids: set[str]) -> list[dict[str, str]]:
    lines: list[dict[str, str]] = []
    if not isinstance(raw, list):
        return lines
    for item in raw:
        if not isinstance(item, dict):
            continue
        speaker = _speaker_id(item.get("speaker"), hero_name, cast_ids)
        text = str(item.get("text") or "").strip()
        if speaker and text:
            lines.append({"speaker": speaker, "text": text})
    return lines


def _bundle_exchanges(
    shots: list[dict[str, Any]], hero_name: str, cast_ids: set[str]
) -> list[list[dict[str, str]]]:
    lines = _as_lines(
        [line for shot in shots for line in (shot.get("lines") or [])],
        hero_name,
        cast_ids,
    )
    out: list[list[dict[str, str]]] = []
    buf: list[dict[str, str]] = []

    def flush() -> None:
        nonlocal buf
        speakers = {line["speaker"] for line in buf}
        if 2 <= len(buf) <= 4 and hero_name in speakers and len(speakers) >= 2:
            out.append(buf)
        buf = []

    for line in lines:
        buf.append(line)
        speakers = {item["speaker"] for item in buf}
        if len(buf) >= 3 and hero_name in speakers and len(speakers) >= 2:
            flush()
        elif len(buf) >= 4:
            flush()
    if buf:
        flush()
    return out[:2]


def _take_exchanges(
    data: dict[str, Any],
    shots: list[dict[str, Any]],
    hero_name: str,
    cast_ids: set[str],
) -> list[list[dict[str, str]]]:
    found: list[list[dict[str, str]]] = []
    raw = data.get("exchanges") if isinstance(data, dict) else None
    if isinstance(raw, list):
        for block in raw:
            lines = _as_lines(block, hero_name, cast_ids)
            speakers = {line["speaker"] for line in lines}
            if 2 <= len(lines) <= 4 and hero_name in speakers and len(speakers) >= 2:
                found.append(lines[:4])
    if len(found) >= 2:
        return found[:2]
    bundled = _bundle_exchanges(shots, hero_name, cast_ids)
    if len(bundled) >= len(found):
        return bundled or found
    return found[:2]


def _menu_world(plan: dict[str, Any], hero_name: str) -> tuple[set[str], set[str]]:
    cast_ids = {c["id"] for c in plan.get("cast") or []}
    speakers = set(cast_ids) | {hero_name, "hero"}
    targets = set(speakers) | set(plan.get("look") or []) | set(plan.get("stand_spots") or [])
    return targets, speakers


def _take_menu(data: dict[str, Any], plan: dict[str, Any], hero_name: str, key: str) -> list[dict[str, Any]]:
    targets, speakers = _menu_world(plan, hero_name)
    grounded = ground_scene_actions(
        data.get(key) if isinstance(data, dict) else None,
        targets=targets,
        speakers=speakers,
        hero_name=hero_name,
        allow_search=bool(plan.get("find")),
    )
    if len(grounded) >= 2:
        return grounded
    planned = plan.get(key) or []
    return [dict(row) for row in planned] if isinstance(planned, list) else []


def _take_say_options(
    data: dict[str, Any],
    plan: dict[str, Any],
    hero_name: str,
    cast_ids: set[str],
) -> list[dict[str, Any]]:
    cast = plan.get("cast") or []
    partner = cast[0]["id"] if cast else hero_name
    del cast_ids
    _, speakers = _menu_world(plan, hero_name)
    grounded = ground_say_options(
        data.get("say_options") if isinstance(data, dict) else None,
        partner=partner,
        speakers=speakers,
        hero_name=hero_name,
    )
    if len(grounded) >= 2:
        return grounded
    return [dict(row) for row in (plan.get("say_options") or [])]


def _take_actions(data: dict[str, Any], plan: dict[str, Any]) -> list[dict[str, str]]:
    pool = set(plan.get("look") or []) | set(plan.get("stand_spots") or [])
    found = plan.get("find")
    steps: list[dict[str, str]] = []
    raw = data.get("actions") if isinstance(data, dict) else None
    if isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            lesson = lesson_verb(item.get("lesson") or item.get("action") or item.get("type"))
            text = str(item.get("text") or "").strip()
            if not lesson or not text:
                continue
            if not found and re.search(r"\b(hidden|hiding|clue|clues|search for|football)\b", text, re.I):
                continue
            at = str(item.get("at") or "")
            if at and pool and at not in pool:
                at = ""
            steps.append(
                {
                    "lesson": lesson,
                    "at": at or str((plan.get("actions") or [{}])[0].get("at") or ""),
                    "with": str(item.get("with") or ""),
                    "text": text,
                }
            )
    if len(steps) >= 2:
        return steps[:4]
    return [dict(row) for row in (plan.get("actions") or [])]


def _stray_finds(data: dict[str, Any]) -> list[dict[str, Any]]:
    """A find the writer added even though nothing was lost. The critic rejects these."""
    raw = data.get("clue_steps") if isinstance(data, dict) else None
    found = []
    if not isinstance(raw, list):
        return found
    for item in raw:
        if isinstance(item, dict) and str(item.get("type") or "").lower() in {"find", "inspect", "spot_the_problem"}:
            found.append(item)
    return found


def _take_clues(data: dict[str, Any], plan: dict[str, Any], hero_name: str) -> list[dict[str, str]]:
    look = set(plan.get("look") or [])
    steps: list[dict[str, str]] = []
    raw = data.get("clue_steps") if isinstance(data, dict) else None
    if isinstance(raw, list):
        for item in raw:
            if not isinstance(item, dict):
                continue
            kind = str(item.get("type") or "").lower()
            at = str(item.get("at") or "")
            reaction = str(item.get("reaction") or "").strip()
            if kind not in {"find", "inspect"} or at not in look or not reaction:
                continue
            steps.append({"type": kind, "at": at, "reaction": reaction, "speaker": hero_name})
    if len(steps) >= 2:
        return steps[:3]
    fallback: list[dict[str, str]] = []
    for i, clue in enumerate(plan.get("clues") or []):
        fallback.append(
            {
                "type": "find" if i == 0 else "inspect",
                "at": str(clue.get("at") or ""),
                "reaction": str(clue.get("text") or ""),
                "speaker": hero_name,
            }
        )
    return fallback


def _finish_shots(
    raw: Any,
    hero_name: str,
    plan: dict[str, Any],
    *,
    lo: int,
    hi: int,
    keep: int,
) -> list[dict[str, Any]]:
    shots = coerce_shots(raw, hero_name)
    shots = [_keep_cast(s, plan, hero_name) for s in shots]
    shots = [s for s in shots if s.get("actors") or s.get("lines")]
    shots = [_pin_spot(s, plan["stand_spots"], plan.get("look") or []) for s in shots]
    shots = [_pin_focus(s, plan) for s in shots]
    shots = [_apply_line_emotion(s, hero_name) for s in shots]
    if len(shots) > hi:
        shots = shrink_shots(shots, keep)
    if len(shots) < lo:
        raise ValueError(f"This act returned {len(shots)} shots; write at least {lo} and about {keep}.")
    return shots


def _keep_cast(shot: dict[str, Any], plan: dict[str, Any], hero_name: str) -> dict[str, Any]:
    """Drop people the Listener did not name. Dadi/Dada mix-ups follow the listener."""
    allowed = {c["id"] for c in plan.get("cast") or []} | {"hero"}
    names = {hero_name, "hero", "Narrator"} | allowed
    if "Dadi Jan" not in allowed and "Dada Jan" in allowed:
        for line in shot.get("lines") or []:
            text = str(line.get("text") or "")
            line["text"] = text.replace("Dadi Jan", "Dada Jan").replace("Dadi", "Dada")
            if line.get("speaker") in {"Dadi Jan", "Dadi"}:
                line["speaker"] = "Dada Jan"
    shot["actors"] = [a for a in shot.get("actors") or [] if a.get("id") in allowed]
    kept = []
    for line in shot.get("lines") or []:
        speaker = str(line.get("speaker") or "")
        if speaker in names or speaker.lower() in {n.lower() for n in names}:
            kept.append(line)
    shot["lines"] = kept
    return shot


def _match_stand(spot: str, stand: list[str]) -> str | None:
    if spot in stand:
        return spot
    low = spot.strip().lower().replace(" ", "_").replace("-", "_")
    if not low:
        return None
    hits = [
        name
        for name in stand
        if name.lower() == low or name.lower().endswith("_" + low) or name.lower().endswith(low)
    ]
    if len(hits) == 1:
        return hits[0]
    return None


def _apply_line_emotion(shot: dict[str, Any], hero_name: str) -> dict[str, Any]:
    """If a line carries the feeling, the speaker's face should show it too."""
    feelings = {"cry", "worried", "happy", "angry", "thinking", "surprised", "sad", "laugh"}
    plain = {"idle", "talk", "walk", "point", "sit", "wave", ""}
    for line in shot.get("lines") or []:
        emotion = str(line.get("emotion") or "")
        if emotion not in feelings:
            continue
        speaker = str(line.get("speaker") or "")
        target = "hero" if speaker.lower() in {hero_name.lower(), "hero", "player"} else speaker
        for actor in shot.get("actors") or []:
            if actor.get("id") == target and str(actor.get("anim") or "") in plain:
                actor["anim"] = emotion
                break
    return shot


def _pin_focus(shot: dict[str, Any], plan: dict[str, Any]) -> dict[str, Any]:
    prop = plan.get("prop") if isinstance(plan.get("prop"), dict) else {}
    allowed = {c["id"] for c in plan.get("cast") or []} | {"hero"}
    allowed.update(plan.get("stand_spots") or [])
    allowed.update(plan.get("look") or [])
    if prop.get("id"):
        allowed.add(str(prop["id"]))
    if prop.get("prop"):
        allowed.add(str(prop["prop"]))
    focus = str(shot.get("focus") or "")
    if focus in allowed and not shot.get("focus_invalid"):
        return shot
    shot["focus_invalid"] = shot.get("focus_invalid") or focus or "missing"
    actors = shot.get("actors") or []
    shot["focus"] = actors[0]["id"] if actors else "hero"
    return shot


def _pin_spot(shot: dict[str, Any], stand: list[str], look: list[str]) -> dict[str, Any]:
    """Keep the shot. Only a spot that is not in this room is marked for the critic."""
    if not stand:
        return shot
    known = set(stand) | set(look)
    for actor in shot.get("actors") or []:
        spot = str(actor.get("spot") or "")
        if not spot:
            actor["spot"] = stand[0]
            continue
        resolved = _match_stand(spot, stand)
        if resolved:
            actor["spot"] = resolved
        elif spot in known:
            actor["spot"] = stand[0]
        else:
            actor["spot_invalid"] = spot
            actor["spot"] = stand[0]
    return shot


def _finish_endings(raw: Any, hero_name: str, plan: dict[str, Any]) -> list[dict[str, Any]]:
    by_id: dict[str, Any] = {}
    if isinstance(raw, list):
        for row in raw:
            if isinstance(row, dict):
                key = _ending_key(row.get("id") or row.get("kind"))
                if key:
                    by_id[key] = row
    endings = []
    for planned in plan["endings"]:
        row = by_id.get(planned["id"])
        if not row:
            raise ValueError(f"Act 3 is missing ending {planned['id']}.")
        shots = _finish_shots(row.get("shots"), hero_name, plan, lo=3, hi=6, keep=4)
        if not hero_spoke(shots, hero_name):
            raise ValueError(f"Ending {planned['id']} must let the hero speak.")
        endings.append(
            {
                "id": planned["id"],
                "title": str(row.get("title") or planned["title"]),
                "kind": planned["kind"],
                "feelings": planned["feelings"],
                "shots": shots,
            }
        )
    return endings


def _ending_key(raw: Any) -> str:
    text = str(raw or "").strip().lower().replace("-", "_").replace(" ", "_")
    if "tempt" in text:
        return "end_tempting"
    if "half" in text:
        return "end_half"
    if "kind" in text or text in {"end_good", "good", "honest", "truth"}:
        return "end_kind"
    return text if text in {"end_kind", "end_tempting", "end_half"} else ""


def _reject_copies(shots: list[dict[str, Any]]) -> None:
    bank = load_catalog()["style"]["lines"]
    copied = 0
    for shot in shots:
        for line in shot.get("lines") or []:
            text = str(line.get("text") or "").strip().lower()
            if len(text) < 40:
                continue
            for known in bank:
                if text == known or text in known or known in text:
                    copied += 1
                    break
    if copied >= 2:
        raise ValueError("This act copies lines from the library examples. Write new lines for the parent message.")
