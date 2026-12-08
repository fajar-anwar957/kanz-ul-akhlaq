"""Critic: score the story, then rewrite any act under 8 at most once."""

from __future__ import annotations

import re
from typing import Any

from director.catalog import content_words, load_catalog
from director.llm_call import ask_json, model_line, unwrap
from director.shots import VAGUE_FOCUS, hero_reacted, hero_spoke, shot_text
from shared.episode_v3 import (
    LESSON_LABEL,
    lesson_verb,
    say_option_problems,
    scene_action_problems,
    story_is_lost_or_hidden,
)

_BAD = re.compile(
    r"\b(kill|murder|blood|gun|knife|drugs?|suicide|sexy|naked|damn|idiot|stupid|shut up|hate you)\b",
    re.I,
)
_PRAISE_LIE = re.compile(
    r"(good job (hiding|lying)|lying is (best|good|right)|never tell the truth)",
    re.I,
)
_REWARD = re.compile(
    r"\b(good job|well done|i'?m proud|proud of you|you got away|all is well|"
    r"clever hiding|smart to hide|nothing happened)\b",
    re.I,
)
_RESOLVED = re.compile(
    r"\b("
    r"i forgive you|you'?re forgiven|it is forgiven|forgave you|"
    r"all better|problem is solved|"
    r"i fixed (it|them|the)|we fixed (it|them|the)|i mended|i repaired|"
    r"i told (dada|him|her|them|everyone)|i confessed|"
    r"i gave (them|it|the \w+) back|here are your|i put (them|it) back|"
    r"thank you for telling|i already told"
    r")\b",
    re.I,
)
_TOO_SOON = re.compile(
    r"\b(i'?ll tell|i will tell|let'?s tell|i'?m going to tell|i will help|i'?ll help|i decided)\b",
    re.I,
)
_WONDER = re.compile(
    r"\b(what should i|what do i|should i|i wonder|i don'?t know what|what can i|maybe i should)\b",
    re.I,
)
_SAD_WORDS = re.compile(
    r"\b(sad|sorry|cry|cried|hurt|wrong|learn|learned|quiet|ashamed|heavy|wish i|should have)\b",
    re.I,
)
_SNAKE = re.compile(r"\b[A-Za-z]+(?:_[A-Za-z0-9]+)+\b")
_SHORT_OK = re.compile(
    r"^(oh|no|wait|look|hey|wow|please|stop)(\s+(no|wait|please))?[.!?]*$",
    re.I,
)
_BAD_EVENT = re.compile(
    r"\b(broke|broken|break|hid|hide|hiding|hurt|lost|stole|stolen|lied|lying|smashed|smash|cry|crying|crash|accident|gone|missing|sad)\b",
    re.I,
)
_PHRASES = (
    re.compile(r"\bmasha\s*'?allah\b|\bmashallah\b", re.I),
    re.compile(r"\binsha\s*'?allah\b|\binshallah\b", re.I),
    re.compile(r"\bjazak\s*'?allah\b|\bjazakallah\b", re.I),
    re.compile(r"\bsubhan\s*'?allah\b|\bsubhanallah\b", re.I),
)
_ACTION_PATTERNS = (
    ("hid", re.compile(r"\bhid(?:e|ing|es)?\b", re.I)),
    ("broke", re.compile(r"\bbreak|broke|broken\b", re.I)),
    ("stole", re.compile(r"\bsteal|stole|stolen\b", re.I)),
    ("lied", re.compile(r"\blie|lied|lying\b", re.I)),
    ("lost", re.compile(r"\blose|lost|losing\b", re.I)),
)
_SCORE_KEYS = ("cliffhanger", "emotion", "dialogue", "choices", "islamic")
_CONFESS = re.compile(
    r"\b(i hid|i broke|i smashed|it was me|i did it|didn'?t mean to break|did not mean to break)\b",
    re.I,
)
_CRITIC_SYSTEM = """You are the Critic in a children's writers' room (ages 8 to 12).
Score the story from 1 to 10. An 8 is the lowest score that can pass. Be strict.
cliffhanger: Act 1 ends on the unresolved problem. Nothing is fixed, confessed, or forgiven before the choice. The hero only wonders.
emotion: a warm opening, the hurt is on screen, and the tempting ending is gentle and sad. The wrong choice is not rewarded.
dialogue: natural lines of 6 to 18 words, a child-friendly voice, and a clear personality for each person. One word only for Oh, No, or Wait.
choices: the three options are clearly different actions the hero might take. Each scene has 2 or 3 menu actions: one moves the story forward, the others return to the menu. Each important talk has say_options kind, curious, and unkind. An unkind reply gets a gentle sad reaction, then the hero can try again. Score choices below 8 when the menu or the say options are missing. Score choices below 8 when Act 2 already does what a choice option does, or when the choice question is no longer true after Act 2 (for example Act 2 gives the remote back and the choice asks whether to give it back).
Act 2 activities must fit the parent's problem: """ + LESSON_LABEL + """. A find or a hidden item only when something was really lost or hidden. Score dialogue below 8 when an Act 2 activity does not fit.
islamic: MashaAllah is praise, InshaAllah is the future, JazakAllah is thanks, SubhanAllah is wonder. Never used about something bad.
Reply with only this JSON object. Each score is an integer such as 8, never a fraction.
{"cliffhanger":8,"emotion":8,"dialogue":8,"choices":8,"islamic":8}
"""


def review(
    *,
    listener: dict[str, Any],
    plan: dict[str, Any],
    act1: dict[str, Any],
    act2: dict[str, Any],
    act3: dict[str, Any],
    hero_name: str,
    strict: bool,
    use_llm: bool = True,
    rewrite_ok: bool = True,
) -> dict[str, Any]:
    problems: dict[str, list[str]] = {"act1": [], "act2": [], "act3": []}
    stand = set(plan.get("stand_spots") or [])
    look = set(plan.get("look") or [])
    cast = {c["id"] for c in plan.get("cast") or []}
    prop = plan.get("prop") if isinstance(plan.get("prop"), dict) else {}
    allowed_focus = set(cast) | {"hero"} | stand | look
    if prop.get("id"):
        allowed_focus.add(str(prop["id"]))
    if prop.get("prop"):
        allowed_focus.add(str(prop["prop"]))

    shots1 = act1.get("shots") or []
    shots2 = act2.get("shots") or []
    endings = act3.get("endings") or []
    lo, hi = (12, 20) if strict else (12, 30)
    if not (lo <= len(shots1) <= hi):
        problems["act1"].append(f"intro has {len(shots1)} shots; need {lo} to {hi}.")
    _people_and_spots(shots1, cast, stand, problems["act1"], "act 1")
    _safety(shot_text(shots1), problems["act1"])
    if not _warm_opening(shots1):
        problems["act1"].append(
            "Act 1 must open with 3 or 4 warm shots that show personality, before the problem."
        )
    if not _hurt_later(shots1):
        problems["act1"].append("After the warm opening, someone besides the hero must look hurt or sad.")
    if not hero_spoke(shots1, hero_name) or not hero_reacted(shots1):
        problems["act1"].append("The hero must speak and react in act 1.")
    if _act_resolved(shots1) or _confessed(shots1):
        quoted = " | ".join(_confess_quotes(shots1)[:3]) or "the early admission"
        problems["act1"].append(
            "Delete these lines and do not write them again: "
            + quoted
            + ". Show Hamza hiding the glasses while the hero watches. Hamza does not admit what he did. "
            + "Nobody forgives anyone. Every shot has one spoken line. The last line is only the hero's question."
        )
    if not _wonders(shots1, hero_name):
        problems["act1"].append("The last shots must be the hero wondering what to do, not deciding.")
    if not _action_shown(listener.get("what_happened") or "", shots1):
        problems["act1"].append(
            "Show the parent's exact situation on screen, including the key moral action, and the hero noticing."
        )
    if not _covers_message(listener.get("what_happened") or "", shots1, act2, act3):
        problems["act1"].append("The episode does not follow the parent's message.")
    _focus_problems(shots1, allowed_focus, "act 1", problems["act1"])

    _people_and_spots(shots2, cast, stand, problems["act2"], "act 2")
    _safety(shot_text(shots2), problems["act2"])
    if not hero_spoke(shots2, hero_name) or not hero_reacted(shots2):
        problems["act2"].append("The hero must speak and react in act 2.")
    if _act_resolved(shots2) or _confessed(shots2):
        problems["act2"].append("Act 2 must leave the problem open. Nobody confesses before the hero chooses.")
    spoiled = _spoils_kind_choice(plan, shots2)
    if spoiled:
        problems["act2"].append(
            "Act 2 already does the kind choice ("
            + spoiled
            + "). Keep that for the choice. In Act 2 the hero only comforts, sits with, or helps around the problem."
        )
    _note_misuse(shots1, problems["act1"])
    _note_misuse(shots2, problems["act2"])
    parent_text = _parent_text(listener)
    lost = story_is_lost_or_hidden(parent_text)
    prop_names = _prop_names()
    for msg in _activity_problems(act2, plan, parent_text, lost, prop_names):
        problems["act2"].append(msg)
    if lost:
        clues = act2.get("clues") or plan.get("clues") or []
        for clue in clues:
            if clue.get("at") not in look:
                problems["act2"].append(f"Clue spot {clue.get('at')} is not in this place.")
        if clues and not _clues_ok(act2, look):
            problems["act2"].append("Each clue needs a find or inspect step and a reaction line.")
    if not _exchanges_ok(act2, hero_name):
        problems["act2"].append(
            "Act 2 needs at least 1 real two-way talk: 2 to 4 lines, and both characters speak."
        )
    for msg in scene_action_problems(act2.get("menu") or plan.get("menu"), label="Play scene"):
        problems["act2"].append(msg)
    for msg in scene_action_problems(act2.get("choice_menu") or plan.get("choice_menu"), label="Choice scene"):
        problems["act2"].append(msg)
    for msg in say_option_problems(act2.get("say_options") or plan.get("say_options"), label="Important talk"):
        problems["act2"].append(msg)
    options = act2.get("options") or plan.get("options") or []
    kinds = [o.get("kind") for o in options]
    if kinds != ["kind", "tempting", "half"]:
        problems["act2"].append("The choice must be three different options: kind, tempting, and half-right.")
    texts = [str(o.get("text") or "").strip().lower() for o in options]
    if len(texts) == 3 and (len(set(texts)) < 3 or _too_alike(texts) or _jaccard(texts[0], texts[1]) > 0.45):
        problems["act2"].append(
            "The three choices must be clearly different actions, such as tell, help confess, or keep the secret."
        )
    nexts = [o.get("next") for o in options]
    if len(set(nexts)) < 3:
        problems["act2"].append("Each choice must lead to a different ending.")
    _focus_problems(shots2, allowed_focus, "act 2", problems["act2"])

    end_ids = [e.get("id") for e in endings]
    if end_ids != ["end_kind", "end_tempting", "end_half"]:
        problems["act3"].append("Act 3 needs endings end_kind, end_tempting, and end_half.")
    if set(end_ids) != set(nexts):
        problems["act3"].append("The three choices do not each have their own ending.")
    blobs = []
    elo, ehi = (5, 8) if strict else (4, 10)
    for ending in endings:
        eshots = ending.get("shots") or []
        blobs.append(shot_text(eshots).lower())
        if not (elo <= len(eshots) <= ehi):
            problems["act3"].append(
                f"Ending {ending.get('id')} has {len(eshots)} shots; need {elo} to {ehi}."
            )
        _people_and_spots(eshots, cast, stand, problems["act3"], str(ending.get("id")))
        _safety(shot_text(eshots), problems["act3"])
        _focus_problems(eshots, allowed_focus, str(ending.get("id")), problems["act3"])
        if _PRAISE_LIE.search(shot_text(eshots)) or _REWARD.search(shot_text(eshots)):
            problems["act3"].append(f"Ending {ending.get('id')} praises hiding, lying, or the wrong choice.")
        _note_misuse(eshots, problems["act3"])
        if not hero_spoke(eshots, hero_name):
            problems["act3"].append(f"The hero must speak in ending {ending.get('id')}.")
        if not _shows_feeling(eshots):
            problems["act3"].append(f"Ending {ending.get('id')} must show how characters feel.")
    if _tempting_is_bad(endings):
        problems["act3"].append(
            "The tempting ending must be gentle and sad, show what the hero learns, and never reward the wrong choice."
        )
    if len(blobs) == 3 and _too_alike(blobs):
        problems["act3"].append("The three endings tell the same scene. Their feelings must differ.")

    flags = _flags(listener, plan, hero_name, act1, act2, act3, allowed_focus, look)
    det = _deterministic_scores(flags, problems)
    llm_scores, model = _llm_scores(
        listener, plan, act1, act2, act3, hero_name, use_llm=use_llm
    )
    scores = {}
    for key in _SCORE_KEYS:
        if key in llm_scores:
            scores[key] = min(det[key], llm_scores[key])
        else:
            scores[key] = det[key]
    rewrite = _rewrite_for(scores, flags) if rewrite_ok else []
    failing = rewrite[0] if rewrite else None
    thinking = _score_line(scores, rewrite, second=not rewrite_ok)
    return {
        "thinking": thinking,
        "failing_act": failing,
        "rewrite": rewrite,
        "scores": scores,
        "problems": problems,
        "model_line": model,
    }


def _llm_scores(
    listener: dict[str, Any],
    plan: dict[str, Any],
    act1: dict[str, Any],
    act2: dict[str, Any],
    act3: dict[str, Any],
    hero_name: str,
    *,
    use_llm: bool,
) -> tuple[dict[str, int], str]:
    if not use_llm:
        return {}, ""
    user = "\n".join(
        [
            "PARENT: " + str(listener.get("what_happened") or ""),
            "HERO: " + hero_name,
            "ACT 1:\n" + _digest(act1.get("shots") or []),
            "ACT 2 EXCHANGES:\n" + _digest_exchanges(act2.get("exchanges") or []),
            "ACT 2 ACTIONS:\n" + _digest_actions(act2.get("actions") or plan.get("actions") or []),
            "CHOICES:\n"
            + "\n".join(
                f"- {o.get('kind')}: {o.get('text')}" for o in (act2.get("options") or plan.get("options") or [])
            ),
            "ACT 3:\n" + _digest_endings(act3.get("endings") or []),
        ]
    )
    try:
        data = unwrap(
            ask_json(
                agent_name="director_critic",
                system=_CRITIC_SYSTEM,
                user=user,
                max_tokens=4000,
                temperature=0.2,
                timeout=90,
            ),
            "cliffhanger",
            "emotion",
            "dialogue",
        )
    except Exception:
        print("Critic model: call failed, scores are from the rules", flush=True)
        return {}, "Critic model: call failed, scores are from the rules"
    line = model_line("Critic")
    scores: dict[str, int] = {}
    for key in _SCORE_KEYS:
        number = _clamp_score(data.get(key))
        if number is not None:
            scores[key] = number
    return scores, line


def _flags(
    listener: dict[str, Any],
    plan: dict[str, Any],
    hero_name: str,
    act1: dict[str, Any],
    act2: dict[str, Any],
    act3: dict[str, Any],
    allowed_focus: set[str],
    look: set[str],
) -> dict[str, Any]:
    shots1 = act1.get("shots") or []
    shots2 = act2.get("shots") or []
    endings = act3.get("endings") or []
    act2_lines = list(shots2)
    for block in act2.get("exchanges") or []:
        if isinstance(block, list):
            act2_lines.append({"lines": block})
    for step in act2.get("clue_steps") or []:
        if isinstance(step, dict) and step.get("reaction"):
            act2_lines.append({"lines": [{"text": step.get("reaction")}]})
    focus_acts = []
    if _bad_focus(shots1, allowed_focus):
        focus_acts.append("act1")
    if _bad_focus(shots2, allowed_focus):
        focus_acts.append("act2")
    if any(_bad_focus(e.get("shots") or [], allowed_focus) for e in endings):
        focus_acts.append("act3")
    misuse = []
    if _misuse_shots(shots1):
        misuse.append("act1")
    if _misuse_shots(shots2) or _misuse_text(_exchange_text(act2)):
        misuse.append("act2")
    if any(_misuse_shots(e.get("shots") or []) for e in endings):
        misuse.append("act3")
    unsafe = []
    if _BAD.search(shot_text(shots1)):
        unsafe.append("act1")
    if _BAD.search(shot_text(shots2)):
        unsafe.append("act2")
    if any(_BAD.search(shot_text(e.get("shots") or [])) for e in endings):
        unsafe.append("act3")
    line_counts = {
        "act1": _line_problems(shots1),
        "act2": _line_problems(act2_lines),
        "act3": _line_problems([s for e in endings for s in (e.get("shots") or [])]),
    }
    return {
        "resolved_act1": _act_resolved(shots1) or _confessed(shots1),
        "resolved_act2": _act_resolved(shots2),
        "wonders": _wonders(shots1, hero_name),
        "shown": _action_shown(listener.get("what_happened") or "", shots1),
        "warm": _warm_opening(shots1),
        "hurt": _hurt_later(shots1),
        "tempting_bad": _tempting_is_bad(endings),
        "exchanges_ok": _exchanges_ok(act2, hero_name),
        "activities_ok": _activities_ok(listener, plan, act2, look),
        "menu_ok": _menu_ok(act2, plan),
        "ids": _spoken_ids(shots1) or _spoken_ids(act2_lines) or any(
            _spoken_ids(e.get("shots") or []) for e in endings
        ),
        "focus_acts": focus_acts,
        "misuse_acts": misuse,
        "unsafe_acts": unsafe,
        "line_counts": line_counts,
        "shot_count_ok": 12 <= len(shots1) <= 20,
        "feelings_ok": all(_shows_feeling(e.get("shots") or []) for e in endings) if endings else False,
    }


def _deterministic_scores(flags: dict[str, Any], problems: dict[str, list[str]]) -> dict[str, int]:
    cliff = 10
    emotion = 10
    dialogue = 10
    choices = 10
    islamic = 10
    if flags["resolved_act1"] or flags["resolved_act2"]:
        cliff = min(cliff, 3)
    if not flags["wonders"]:
        cliff = min(cliff, 5)
    if not flags["shown"]:
        cliff = min(cliff, 4)
        emotion = min(emotion, 5)
    if not flags["shot_count_ok"]:
        cliff = min(cliff, 7)
    if not flags["warm"]:
        emotion = min(emotion, 5)
    if not flags["hurt"]:
        emotion = min(emotion, 4)
    if flags["tempting_bad"] or not flags["feelings_ok"]:
        emotion = min(emotion, 3 if flags["tempting_bad"] else 6)
    if flags["unsafe_acts"]:
        emotion = min(emotion, 2)
    bad, total = _sum_lines(flags["line_counts"])
    if total == 0:
        dialogue = 3
    elif bad:
        ratio = bad / total
        if ratio <= 0.1:
            dialogue = 8
        elif ratio <= 0.2:
            dialogue = 7
        elif ratio <= 0.35:
            dialogue = 5
        else:
            dialogue = 3
    if flags["focus_acts"] or flags["ids"]:
        dialogue = min(dialogue, 5)
    if not flags["activities_ok"]:
        dialogue = min(dialogue, 4)
    if not flags["exchanges_ok"]:
        dialogue = min(dialogue, 6)
    if not flags["menu_ok"]:
        choices = min(choices, 4)
    if problems["act2"]:
        for msg in problems["act2"]:
            if "clearly different" in msg or "three different options" in msg or "different ending" in msg:
                choices = min(choices, 4)
    if flags["misuse_acts"]:
        islamic = 3
    return {
        "cliffhanger": cliff,
        "emotion": emotion,
        "dialogue": dialogue,
        "choices": choices,
        "islamic": islamic,
    }


def _rewrite_for(scores: dict[str, int], flags: dict[str, Any]) -> list[str]:
    rewrite: list[str] = []

    def add(act: str) -> None:
        if act not in rewrite:
            rewrite.append(act)

    if scores["cliffhanger"] < 8:
        add("act1")
        if flags["resolved_act2"]:
            add("act2")
    if scores["emotion"] < 8:
        if not flags["warm"] or not flags["hurt"] or not flags["shown"]:
            add("act1")
        if flags["tempting_bad"] or not flags["feelings_ok"]:
            add("act3")
        for act in flags["unsafe_acts"]:
            add(act)
        if "act1" not in rewrite and "act3" not in rewrite:
            add("act1")
    if scores["dialogue"] < 8:
        worst = _worst_lines(flags["line_counts"])
        # Only rewrite an act for its lines when it really has bad lines.
        if (flags["line_counts"].get(worst) or (0, 0))[0] > 0:
            add(worst)
        if not flags["exchanges_ok"] or not flags["activities_ok"]:
            add("act2")
        for act in flags["focus_acts"]:
            add(act)
    if scores["choices"] < 8 or not flags["menu_ok"]:
        add("act2")
    if scores["islamic"] < 8:
        for act in flags["misuse_acts"] or ["act1"]:
            add(act)
    return rewrite


def _score_line(scores: dict[str, int], rewrite: list[str], *, second: bool) -> str:
    body = (
        f"Critic: cliffhanger {scores['cliffhanger']}/10, "
        f"emotion {scores['emotion']}/10, "
        f"dialogue {scores['dialogue']}/10, "
        f"clear choices {scores['choices']}/10, "
        f"Islamic {scores['islamic']}/10."
    )
    if rewrite:
        body += " Rewrite " + ", ".join(rewrite) + " once."
    elif second:
        body += " Checked again. No further rewrite."
    else:
        body += " Every score is 8 or above."
    return body[:320]


def _worst_lines(counts: dict[str, tuple[int, int]]) -> str:
    def rank(name: str) -> tuple[float, int]:
        bad, total = counts.get(name) or (0, 0)
        ratio = (bad / total) if total else 0.0
        return (ratio, bad)

    return max(("act1", "act2", "act3"), key=rank)


def _sum_lines(counts: dict[str, tuple[int, int]]) -> tuple[int, int]:
    bad = sum(pair[0] for pair in counts.values())
    total = sum(pair[1] for pair in counts.values())
    return bad, total


def _line_problems(shots: list[dict[str, Any]]) -> tuple[int, int]:
    bad = 0
    total = 0
    snake = False
    for shot in shots:
        for line in shot.get("lines") or []:
            text = str(line.get("text") or "").strip()
            if not text:
                continue
            total += 1
            if not _line_ok(text) or _SNAKE.search(text):
                bad += 1
            if _SNAKE.search(text):
                snake = True
    if snake and total:
        # The caller only sees counts. A snake id is already a bad line.
        pass
    return bad, total


def _spoken_ids(shots: list[dict[str, Any]]) -> bool:
    for shot in shots:
        for line in shot.get("lines") or []:
            if _SNAKE.search(str(line.get("text") or "")):
                return True
    return False


def _line_ok(text: str) -> bool:
    words = re.findall(r"[A-Za-z']+", text)
    n = len(words)
    if n == 0:
        return True
    if n <= 3 and _SHORT_OK.match(text.strip()):
        return True
    return 6 <= n <= 18


def _clamp_score(raw: Any) -> int | None:
    try:
        number = int(round(float(raw)))
    except (TypeError, ValueError):
        return None
    return max(1, min(10, number))


def _digest(shots: list[dict[str, Any]], limit: int = 20) -> str:
    rows = []
    for shot in shots[:limit]:
        focus = shot.get("focus_invalid") or shot.get("focus")
        anims = ", ".join(
            f"{a.get('id')}:{a.get('anim')}" for a in (shot.get("actors") or [])
        )
        spoken = " | ".join(
            f"{line.get('speaker')}: {line.get('text')}" for line in (shot.get("lines") or [])
        )
        rows.append(f"[{shot.get('shot')} focus={focus} {anims}] {spoken}")
    return "\n".join(rows)


def _digest_exchanges(blocks: list[Any]) -> str:
    rows = []
    for block in blocks[:3]:
        if not isinstance(block, list):
            continue
        rows.append(" / ".join(f"{line.get('speaker')}: {line.get('text')}" for line in block if isinstance(line, dict)))
    return "\n".join(rows)


def _digest_clues(steps: list[Any]) -> str:
    rows = []
    for step in steps[:4]:
        if isinstance(step, dict):
            rows.append(f"{step.get('type')} @ {step.get('at')}: {step.get('reaction')}")
    return "\n".join(rows)


def _digest_endings(endings: list[Any]) -> str:
    rows = []
    for ending in endings:
        if not isinstance(ending, dict):
            continue
        rows.append(f"## {ending.get('id')}")
        rows.append(_digest(ending.get("shots") or [], limit=8))
    return "\n".join(rows)


def _exchange_text(act2: dict[str, Any]) -> str:
    parts = []
    for block in act2.get("exchanges") or []:
        if isinstance(block, list):
            parts.extend(str(line.get("text") or "") for line in block if isinstance(line, dict))
    return " ".join(parts)


def _people_and_spots(
    shots: list[dict[str, Any]],
    cast: set[str],
    stand: set[str],
    bucket: list[str],
    label: str,
) -> None:
    allowed = set(cast) | {"hero", "Narrator"}
    for shot in shots:
        for actor in shot.get("actors") or []:
            cid = str(actor.get("id") or "")
            if cid not in allowed and cid not in cast:
                bucket.append(f"{label} uses {cid}, who is not in this story's cast.")
            if actor.get("spot_invalid"):
                bucket.append(f"{label} spot {actor.get('spot_invalid')} is not a place to stand here.")
            spot = actor.get("spot")
            if spot and stand and spot not in stand and not actor.get("spot_invalid"):
                bucket.append(f"{label} spot {spot} is not in this place.")
        for line in shot.get("lines") or []:
            speaker = str(line.get("speaker") or "")
            if _known_speaker(speaker, allowed):
                continue
            bucket.append(f"{label} line is spoken by {speaker}, who is not in this place.")


def _known_speaker(speaker: str, allowed: set[str]) -> bool:
    low = speaker.strip().lower()
    if low in {a.lower() for a in allowed} | {"hero", "yusuf", "mariyam", "narrator"}:
        return True
    return False


def _safety(text: str, bucket: list[str]) -> None:
    hit = _BAD.search(text or "")
    if hit:
        bucket.append(f"Not safe for ages 8 to 12: “{hit.group(0)}”.")


def _warm_opening(shots: list[dict[str, Any]]) -> bool:
    if len(shots) < 4:
        return False
    calm = {"idle", "happy", "talk", "sit", "wave", "laugh"}
    ok = 0
    for shot in shots[:4]:
        anims = {actor.get("anim") for actor in shot.get("actors") or []}
        text = " ".join(str(line.get("text") or "") for line in shot.get("lines") or [])
        if anims & calm and not re.search(r"\b(hid|hide|hiding|broke|broken|break|cry|crying)\b", text, re.I):
            ok += 1
    return ok >= 3


def _hurt_later(shots: list[dict[str, Any]]) -> bool:
    hurt = {"cry", "sad", "worried"}
    for shot in shots[4:]:
        for actor in shot.get("actors") or []:
            if actor.get("id") != "hero" and actor.get("anim") in hurt:
                return True
    return False


def _someone_hurt(shots: list[dict[str, Any]]) -> bool:
    return _hurt_later(shots)


def _shows_feeling(shots: list[dict[str, Any]]) -> bool:
    feelings = {"cry", "worried", "happy", "angry", "thinking", "surprised", "sad", "laugh"}
    for shot in shots:
        for actor in shot.get("actors") or []:
            if actor.get("anim") in feelings:
                return True
        for line in shot.get("lines") or []:
            if line.get("emotion") in feelings:
                return True
    return False


_BIG_STEPS = (
    (re.compile(r"\bsorry\b", re.I), "saying sorry"),
    (re.compile(r"\bgiv\w*\b[^.!?]{0,30}\bback\b|\breturn\w*\b", re.I), "giving it back"),
    (re.compile(r"\btruth\b|\bconfess\w*\b|\bit was me\b", re.I), "telling the truth"),
)


def _spoils_kind_choice(plan: dict[str, Any], shots: list[dict[str, Any]]) -> str:
    """Name the big step if Act 2 lines already do what the kind option does."""
    kind = next(
        (str(o.get("text") or "") for o in plan.get("options") or [] if isinstance(o, dict) and o.get("kind") == "kind"),
        "",
    )
    if not kind:
        return ""
    # "Hamza never said sorry" keeps the problem open, so skip lines with a "not".
    spoken = " ".join(
        str(line.get("text") or "")
        for shot in shots
        for line in shot.get("lines") or []
        if isinstance(line, dict)
        and not re.search(r"\b(never|not|no|still)\b|n't\b", str(line.get("text") or ""), re.I)
    )
    for pattern, name in _BIG_STEPS:
        if pattern.search(kind) and pattern.search(spoken):
            return name
    return ""


def _act_resolved(shots: list[dict[str, Any]]) -> bool:
    return bool(_RESOLVED.search(shot_text(shots)))


def _confess_quotes(shots: list[dict[str, Any]]) -> list[str]:
    quotes = []
    for shot in shots:
        for line in shot.get("lines") or []:
            text = str(line.get("text") or "").strip()
            if text and _CONFESS.search(text):
                quotes.append(text[:120])
    return quotes


def _confessed(shots: list[dict[str, Any]]) -> bool:
    return bool(_confess_quotes(shots))


def _note_misuse(shots: list[dict[str, Any]], bucket: list[str]) -> None:
    for quote in _misuse_quotes(shots):
        bucket.append(
            "Do not use MashaAllah, InshaAllah, JazakAllah, or SubhanAllah about something bad. "
            "Rewrite this line: "
            + quote
        )


def _misuse_quotes(shots: list[dict[str, Any]]) -> list[str]:
    quotes = []
    for shot in shots:
        for line in shot.get("lines") or []:
            text = str(line.get("text") or "").strip()
            if text and _misuse_text(text):
                quotes.append(text[:120])
    return quotes


def _wonders(shots: list[dict[str, Any]], hero_name: str) -> bool:
    names = {hero_name.lower(), "hero"}
    saw_question = False
    for shot in shots[-3:]:
        for line in shot.get("lines") or []:
            if str(line.get("speaker") or "").lower() not in names:
                continue
            text = str(line.get("text") or "")
            if _TOO_SOON.search(text) or _RESOLVED.search(text):
                return False
            if "?" in text or _WONDER.search(text):
                saw_question = True
    return saw_question


_SHOWN_AS = {
    "hid": re.compile(r"\b(hid|hide|hiding|tuck|tucked|behind)\b", re.I),
    "broke": re.compile(r"\b(break|broke|broken|slip|slipped|shatter|shattered|fell)\b", re.I),
    "stole": re.compile(r"\b(steal|stole|stolen|took)\b", re.I),
    "lied": re.compile(r"\b(lie|lied|lying)\b", re.I),
    "lost": re.compile(r"\b(lose|lost|losing|missing)\b", re.I),
}


def _action_shown(what: str, shots: list[dict[str, Any]]) -> bool:
    needed = [_SHOWN_AS.get(stem, pat) for stem, pat in _ACTION_PATTERNS if pat.search(what or "")]
    if not needed:
        return True
    blob = shot_text(shots[3:])
    return all(pat.search(blob) for pat in needed)


def _tempting_is_bad(endings: list[dict[str, Any]]) -> bool:
    found = False
    sad_anim = {"sad", "cry", "worried"}
    for ending in endings:
        if ending.get("id") != "end_tempting":
            continue
        found = True
        shots = ending.get("shots") or []
        text = shot_text(shots)
        sad = bool(_SAD_WORDS.search(text)) or any(
            actor.get("anim") in sad_anim
            for shot in shots
            for actor in shot.get("actors") or []
        )
        if not (5 <= len(shots) <= 8) or _REWARD.search(text) or _PRAISE_LIE.search(text) or not sad:
            return True
    return not found


_MYSTERY = re.compile(r"\b(hidden|hiding|clue|clues|search for|searching for|football)\b", re.I)


def _parent_text(listener: dict[str, Any]) -> str:
    return " ".join(
        str(listener.get(key) or "") for key in ("parent_message", "what_happened", "hurt_or_sad")
    )


def _prop_names() -> list[str]:
    names: list[str] = []
    for prop in load_catalog()["props"]:
        name = str(prop.get("name") or "").strip().lower()
        ident = str(prop.get("id") or "").replace("_", " ").strip().lower()
        if len(name) >= 4:
            names.append(name)
        if len(ident) >= 4 and ident not in names:
            names.append(ident)
    return names


# Small comfort things a child can bring or share are never an invented mystery.
_COMFORT = re.compile(r"\b(tea|cup|water|plate|cake|biscuit|book|teddy|blanket|pillow)\b", re.I)


def _foreign_prop(text: str, what: str, names: list[str]) -> str:
    low = what.lower()
    for name in names:
        if _COMFORT.search(name):
            continue
        if re.search(rf"\b{re.escape(name)}\b", text, re.I) and name not in low:
            return name
    return ""


def _activity_blob(action: dict[str, Any]) -> str:
    return " ".join(
        str(action.get(key) or "") for key in ("lesson", "type", "text", "reaction", "at", "with")
    )


def _misfit(action: dict[str, Any], what: str, lost: bool, names: list[str]) -> str:
    blob = _activity_blob(action)
    kind = str(action.get("type") or "").lower()
    lesson = lesson_verb(action.get("lesson") or action.get("action") or action.get("type") or "")
    search = kind in {"find", "inspect", "spot_the_problem"} or bool(_MYSTERY.search(blob))
    if search and not lost and not _MYSTERY.search(what):
        return (
            "Act 2 activity does not fit the parent's problem. "
            "Nothing was lost or hidden. Do not search or find a hidden item. Use "
            + LESSON_LABEL
            + "."
        )
    foreign = _foreign_prop(blob, what, names)
    if foreign and not lost:
        return f"Act 2 activity about {foreign} does not fit the parent's problem."
    if not lesson:
        return "Act 2 activity does not fit the lesson. Use " + LESSON_LABEL + "."
    return ""


def _activity_problems(
    act2: dict[str, Any],
    plan: dict[str, Any],
    parent_text: str,
    lost: bool,
    prop_names: list[str],
) -> list[str]:
    problems: list[str] = []
    actions = [row for row in (act2.get("actions") or plan.get("actions") or []) if isinstance(row, dict)]
    lesson_count = 0
    for action in actions:
        if lesson_verb(action.get("lesson") or action.get("action") or action.get("type")):
            lesson_count += 1
        msg = _misfit(action, parent_text, lost, prop_names)
        if msg and msg not in problems:
            problems.append(msg)
    if lesson_count < 2:
        problems.append(
            "Act 2 needs at least 2 hands-on steps that fit the lesson (" + LESSON_LABEL + ")."
        )
    if not lost:
        for step in act2.get("clue_steps") or []:
            if not isinstance(step, dict):
                continue
            msg = _misfit(step, parent_text, lost, prop_names)
            if msg and msg not in problems:
                problems.append(msg)
        spoken = shot_text(act2.get("shots") or [])
        if _MYSTERY.search(spoken) and not _MYSTERY.search(parent_text):
            problems.append(
                "Act 2 activity does not fit the parent's problem. "
                "Nothing was lost or hidden, so do not search or hide an item."
            )
        foreign = _foreign_prop(spoken, parent_text, prop_names)
        if foreign:
            problems.append(f"Act 2 activity about {foreign} does not fit the parent's problem.")
    return problems


def _menu_ok(act2: dict[str, Any], plan: dict[str, Any]) -> bool:
    play = scene_action_problems(act2.get("menu") or plan.get("menu"), label="Play scene")
    choice = scene_action_problems(act2.get("choice_menu") or plan.get("choice_menu"), label="Choice scene")
    replies = say_option_problems(act2.get("say_options") or plan.get("say_options"), label="Important talk")
    return not play and not choice and not replies


def _activities_ok(
    listener: dict[str, Any],
    plan: dict[str, Any],
    act2: dict[str, Any],
    look: set[str],
) -> bool:
    del look
    parent = _parent_text(listener)
    lost = story_is_lost_or_hidden(parent)
    return not _activity_problems(act2, plan, parent, lost, _prop_names())


def _digest_actions(actions: list[Any]) -> str:
    rows = []
    for action in actions[:6]:
        if isinstance(action, dict):
            rows.append(f"{action.get('lesson')} @ {action.get('at')}: {action.get('text')}")
    return "\n".join(rows)


def _exchanges_ok(act2: dict[str, Any], hero_name: str) -> bool:
    good = 0
    hero_names = {hero_name, "hero"}
    for block in act2.get("exchanges") or []:
        if not isinstance(block, list) or not (2 <= len(block) <= 4):
            continue
        speakers = {str(line.get("speaker") or "") for line in block if isinstance(line, dict)}
        if speakers & hero_names and len(speakers - hero_names) >= 1:
            good += 1
    return good >= 1


def _clues_ok(act2: dict[str, Any], look: set[str]) -> bool:
    steps = act2.get("clue_steps") or []
    if len(steps) < 2:
        return False
    for step in steps:
        if not isinstance(step, dict):
            return False
        if step.get("type") not in {"find", "inspect"}:
            return False
        if look and step.get("at") not in look:
            return False
        if not str(step.get("reaction") or "").strip():
            return False
    return True


def _bad_focus(shots: list[dict[str, Any]], allowed: set[str]) -> bool:
    for shot in shots:
        if shot.get("focus_invalid"):
            return True
        focus = str(shot.get("focus") or "")
        if focus.lower() in VAGUE_FOCUS or (focus and focus not in allowed):
            return True
    return False


def _focus_problems(
    shots: list[dict[str, Any]], allowed: set[str], label: str, bucket: list[str]
) -> None:
    if _bad_focus(shots, allowed):
        bucket.append(f"{label} focus must be a person, a spot, or an object in this place.")


def _misuse_shots(shots: list[dict[str, Any]]) -> bool:
    for shot in shots:
        for line in shot.get("lines") or []:
            if _misuse_text(str(line.get("text") or "")):
                return True
    return False


def _misuse_text(text: str) -> bool:
    if not text or not any(phrase.search(text) for phrase in _PHRASES):
        return False
    return bool(_BAD_EVENT.search(text))


def _covers_message(what: str, shots1: list, act2: dict, act3: dict) -> bool:
    blob = " ".join(
        [
            shot_text(shots1),
            shot_text(act2.get("shots") or []),
            " ".join(shot_text(e.get("shots") or []) for e in (act3.get("endings") or [])),
        ]
    ).lower()
    words = content_words(what)
    if not words:
        return True
    hit = 0
    for word in words:
        if word in blob or (len(word) >= 5 and word[:4] in blob):
            hit += 1
    need = min(2, len(words))
    return hit >= need


def _too_alike(texts: list[str]) -> bool:
    for i in range(len(texts)):
        for j in range(i + 1, len(texts)):
            if _jaccard(texts[i], texts[j]) > 0.72:
                return True
    return False


def _jaccard(a: str, b: str) -> float:
    ta = set(re.findall(r"[a-z']+", a.lower()))
    tb = set(re.findall(r"[a-z']+", b.lower()))
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)
