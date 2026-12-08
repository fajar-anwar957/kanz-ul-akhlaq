"""Version-3 episode format helpers (cutscenes, find/inspect, dual id fields).

The game player expects these field names. Pipeline may still set recipe_id/hero
for session APIs; episode_id mirrors recipe_id.
"""

from __future__ import annotations

import re
from copy import deepcopy
from typing import Any, Optional

SHOT_KINDS = frozenset({"wide", "two_shot", "closeup", "over_shoulder", "pan"})
ANIMS = frozenset(
    {
        "idle",
        "talk",
        "walk",
        "wave",
        "point",
        "sit",
        "sad",
        "surprised",
        "laugh",
        "run",
        "cry",
        "worried",
        "happy",
        "angry",
        "thinking",
    }
)
HERO_NAMES = frozenset({"hero", "yusuf", "mariyam"})
ASLAM_RE = re.compile(r"professor\s*aslam|\baslam\b", re.I)
HANDS_ON_V3 = frozenset(
    {
        "sit",
        "stand",
        "stand_up",
        "jump",
        "wave",
        "give",
        "give_item",
        "pick_up",
        "place",
        "put_down",
        "activity",
        "follow",
        "help_up",
        "open",
        "wash_hands",
        "clean",
    }
)
FIND_INSPECT = frozenset({"find", "inspect", "spot_the_problem"})


def _shots(cutscene: Any) -> list[dict[str, Any]]:
    if not isinstance(cutscene, dict):
        return []
    shots = cutscene.get("shots")
    return [s for s in shots if isinstance(s, dict)] if isinstance(shots, list) else []


def ensure_ids(recipe: dict[str, Any]) -> dict[str, Any]:
    """Keep episode_id and recipe_id in sync."""
    out = recipe
    eid = out.get("episode_id") or out.get("recipe_id")
    if eid:
        out["episode_id"] = eid
        out["recipe_id"] = eid
    return out


def cutscene_problems(cutscene: Any, *, label: str) -> list[str]:
    problems: list[str] = []
    shots = _shots(cutscene)
    if not shots:
        problems.append(f"{label}: missing shots")
        return problems
    for i, shot in enumerate(shots):
        kind = shot.get("shot")
        if kind not in SHOT_KINDS:
            problems.append(f"{label}.shots[{i}] bad shot kind: {kind}")
        dur = shot.get("duration_s")
        if not isinstance(dur, (int, float)) or not (2 <= float(dur) <= 6):
            problems.append(f"{label}.shots[{i}] duration_s must be 2-6")
        actors = shot.get("actors") or []
        if not isinstance(actors, list):
            problems.append(f"{label}.shots[{i}] actors must be a list")
            continue
        for j, actor in enumerate(actors):
            if not isinstance(actor, dict) or not actor.get("id"):
                problems.append(f"{label}.shots[{i}].actors[{j}] needs id")
                continue
            anim = actor.get("anim")
            if anim and anim not in ANIMS:
                problems.append(f"{label}.shots[{i}].actors[{j}] bad anim: {anim}")
    return problems


def v3_schema_problems(recipe: dict[str, Any]) -> list[str]:
    problems: list[str] = []
    version = int(recipe.get("version") or 0)
    if version != 3:
        problems.append("version must be 3")
    for key in (
        "episode_id",
        "title",
        "value",
        "place",
        "zone",
        "cast",
        "intro_cutscene",
        "problem_card",
        "scenes",
        "endings",
        "reflection_question",
        "parent_note",
    ):
        if key == "episode_id" and (recipe.get("episode_id") or recipe.get("recipe_id")):
            continue
        if recipe.get(key) in (None, "", []):
            problems.append(f"missing {key}")

    card = recipe.get("problem_card")
    if isinstance(card, dict):
        if not card.get("title") or not card.get("goal"):
            problems.append("problem_card needs title and goal")
    else:
        problems.append("problem_card must be an object")

    cast = recipe.get("cast") or []
    if not isinstance(cast, list) or len(cast) < 2:
        problems.append("cast needs at least 2 characters")
    else:
        for i, c in enumerate(cast):
            if not isinstance(c, dict):
                problems.append(f"cast[{i}] not an object")
                continue
            if not (c.get("id") or c.get("name")):
                problems.append(f"cast[{i}] needs id")
            if not c.get("role_in_story") and not c.get("goal"):
                problems.append(f"cast[{i}] needs role_in_story")

    intro_shots = _shots(recipe.get("intro_cutscene"))
    if not (12 <= len(intro_shots) <= 30):
        problems.append(f"intro_cutscene needs 12-30 shots (found {len(intro_shots)})")
    problems.extend(cutscene_problems(recipe.get("intro_cutscene"), label="intro_cutscene"))

    endings = recipe.get("endings") or []
    if not isinstance(endings, list) or len(endings) < 2:
        problems.append("need at least 2 endings with outro_cutscene")
    else:
        for i, ending in enumerate(endings):
            if not isinstance(ending, dict):
                problems.append(f"endings[{i}] not an object")
                continue
            if not ending.get("id"):
                problems.append(f"endings[{i}] missing id")
            if not ending.get("outro_cutscene"):
                problems.append(f"endings[{i}] missing outro_cutscene")
            else:
                n_out = len(_shots(ending.get("outro_cutscene")))
                if not (4 <= n_out <= 10):
                    problems.append(
                        f"endings[{i}] outro_cutscene needs 4-10 shots (found {n_out})"
                    )
                problems.extend(
                    cutscene_problems(
                        ending.get("outro_cutscene"), label=f"endings[{i}].outro_cutscene"
                    )
                )

    scenes = recipe.get("scenes") or []
    if not isinstance(scenes, list) or len(scenes) < 1:
        problems.append("scenes must be a non-empty list")
    return list(dict.fromkeys(problems))


def v3_act_problems(recipe: dict[str, Any]) -> list[str]:
    """Act-2/3 quality gates from Night Task A."""
    problems: list[str] = []
    hands = 0
    talks = 0
    finds = 0
    choices_ok = 0
    for scene in recipe.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            st = str(step.get("type") or "")
            if st in HANDS_ON_V3:
                hands += 1
            if st == "talk":
                talks += 1
            if st in FIND_INSPECT:
                finds += 1
                if st == "find":
                    spots = step.get("hiding_spots") or []
                    if not isinstance(spots, list) or len(spots) < 3:
                        problems.append("find step needs 3-5 hiding_spots")
                    if not step.get("correct"):
                        problems.append("find step needs correct spot")
                    clues = step.get("clues") or []
                    if not isinstance(clues, list) or not clues:
                        problems.append("find step needs clues")
                if st == "inspect" and not step.get("reveal_text"):
                    problems.append("inspect step needs reveal_text")
            if st == "choice":
                opts = step.get("options") or []
                nexts = {o.get("next") for o in opts if isinstance(o, dict)}
                if len(opts) >= 2 and len(nexts) >= 2:
                    choices_ok += 1

    if hands < 2:
        problems.append(f"need ≥2 hands-on actions (found {hands})")
    if talks < 1:
        problems.append("need at least 1 talk/conversation step")
    if finds < 1:
        problems.append("need at least 1 find or inspect step with clues")
    if choices_ok < 1:
        problems.append("need a moral dilemma choice with different next endings")
    return problems


def normalize_cast_to_v3(cast: list[Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for c in cast or []:
        if not isinstance(c, dict):
            continue
        cid = c.get("id") or c.get("name")
        if not cid:
            continue
        out.append(
            {
                "id": cid,
                "role_in_story": c.get("role_in_story") or c.get("goal") or "helps in the story",
                "feeling": c.get("feeling") or "idle",
                "secret_or_reason": c.get("secret_or_reason")
                or c.get("secret")
                or c.get("reason")
                or "",
            }
        )
    return out


def _emotion_anim(label: str) -> str:
    n = (label or "").lower()
    if any(k in n for k in ("cry", "tear", "sob", "sad", "lost")):
        return "cry"
    if any(k in n for k in ("worry", "guilt", "afraid", "nervous", "anxious")):
        return "worried"
    if any(k in n for k in ("angry", "mad", "cross")):
        return "angry"
    if any(k in n for k in ("think", "ponder", "wonder")):
        return "thinking"
    if any(k in n for k in ("happy", "joy", "proud", "laugh")):
        return "happy"
    return "worried"


def build_simple_cutscene(
    *,
    speakers: list[tuple[str, str, str]],
    spots: list[str],
    focus: str,
    problem: Optional[str] = None,
) -> dict[str, Any]:
    """Build 4–6 shots where cast act out the problem with emotions before play."""
    shots: list[dict[str, Any]] = []
    if not speakers:
        speakers = [(focus, problem or "Something feels wrong.", "worried")]
    # Drop hero lines from the opening act — cast shows the problem first
    cast_speakers = [
        (sid, text, emo)
        for sid, text, emo in speakers
        if str(sid).strip().lower() not in HERO_NAMES
    ] or speakers
    kinds = ["wide", "closeup", "two_shot", "over_shoulder", "pan", "closeup", "two_shot"]
    spot0 = spots[0] if spots else "centre"
    spot1 = spots[1] if len(spots) > 1 else spot0
    lead_id, lead_text, lead_emo = cast_speakers[0]
    lead_anim = _emotion_anim(lead_emo or lead_text)
    other_id = cast_speakers[1][0] if len(cast_speakers) > 1 else lead_id

    actors0 = []
    for i, (sid, _, emo) in enumerate(cast_speakers[:3]):
        actors0.append(
            {
                "id": sid,
                "spot": spot0 if i % 2 == 0 else spot1,
                "anim": _emotion_anim(emo) if i == 0 else "worried",
            }
        )
    if not actors0:
        actors0 = [{"id": focus, "spot": spot0, "anim": lead_anim}]

    # 1) Wide: problem visible on the cast
    shots.append(
        {
            "shot": "wide",
            "camera": "wide",
            "focus": lead_id,
            "duration_s": 3.2,
            "duration": 3.2,
            "actors": actors0,
            "lines": [
                {
                    "speaker": "Narrator",
                    "text": problem or lead_text,
                    "emotion": "worried",
                }
            ],
        }
    )
    # 2) Closeup of the upset / guilty character
    shots.append(
        {
            "shot": "closeup",
            "camera": "closeup",
            "focus": lead_id,
            "duration_s": 3.5,
            "duration": 3.5,
            "actors": [{"id": lead_id, "spot": spot0, "anim": lead_anim}],
            "lines": [{"speaker": lead_id, "text": lead_text, "emotion": lead_emo or "worried"}],
        }
    )
    # 3–N) Reaction / dialogue shots
    for i, (sid, text, emotion) in enumerate(cast_speakers[1:4]):
        other = cast_speakers[(i + 2) % len(cast_speakers)][0]
        kind = kinds[(i + 2) % len(kinds)]
        shots.append(
            {
                "shot": kind,
                "camera": kind,
                "focus": sid,
                "duration_s": 3 if len(text) < 60 else 4,
                "duration": 3 if len(text) < 60 else 4,
                "actors": [
                    {"id": sid, "spot": spot0, "anim": "talk"},
                    {
                        "id": other,
                        "spot": spot1,
                        "anim": _emotion_anim(emotion) if other == lead_id else "worried",
                    },
                ],
                "lines": [{"speaker": sid, "text": text, "emotion": emotion}],
            }
        )
    while len(shots) < 4:
        shots.append(
            {
                "shot": "over_shoulder",
                "camera": "over_shoulder",
                "focus": lead_id,
                "duration_s": 3.2,
                "duration": 3.2,
                "actors": [
                    {"id": lead_id, "spot": spot0, "anim": lead_anim},
                    {"id": other_id, "spot": spot1, "anim": "thinking"},
                ],
                "lines": [
                    {
                        "speaker": "Narrator",
                        "text": "Can you help make this right?",
                        "emotion": "hopeful",
                    }
                ],
            }
        )
    return {"shots": shots[:7]}


def strip_professor_aslam(recipe: dict[str, Any]) -> dict[str, Any]:
    """Professor Aslam no longer exists — Aunty Amina is the school teacher."""

    def walk(v: Any) -> Any:
        if isinstance(v, str):
            out = ASLAM_RE.sub("Aunty Amina", v)
            out = out.replace("professor_aslam", "aunty_amina").replace(
                "Professor Aslam", "Aunty Amina"
            )
            return out
        if isinstance(v, list):
            return [walk(x) for x in v]
        if isinstance(v, dict):
            return {k: walk(val) for k, val in v.items()}
        return v

    out = walk(recipe)
    cast = out.get("cast")
    if isinstance(cast, list):
        cleaned = []
        for c in cast:
            if not isinstance(c, dict):
                continue
            cid = str(c.get("id") or c.get("name") or "")
            if ASLAM_RE.search(cid):
                c = dict(c)
                c["id"] = "Aunty Amina"
                c["name"] = "Aunty Amina"
            cleaned.append(c)
        out["cast"] = cleaned
    return out


def ensure_problem_intro(recipe: dict[str, Any]) -> dict[str, Any]:
    """Agent-built stories must open with ≥4 shots of cast acting the problem."""
    out = strip_professor_aslam(deepcopy(recipe))
    shots = _shots(out.get("intro_cutscene"))
    needs = len(shots) < 4
    if not needs:
        # Must show an emotion on at least one actor
        has_emo = False
        for s in shots:
            for a in s.get("actors") or []:
                if isinstance(a, dict) and str(a.get("anim") or "").lower() in {
                    "cry",
                    "worried",
                    "happy",
                    "angry",
                    "thinking",
                    "sad",
                }:
                    has_emo = True
                    break
            if has_emo:
                break
        needs = not has_emo
    if needs:
        cast = out.get("cast") or []
        cast_ids = [
            str(c.get("id") or c.get("name"))
            for c in cast
            if isinstance(c, dict) and (c.get("id") or c.get("name"))
        ]
        cast_ids = [c for c in cast_ids if c.lower() not in HERO_NAMES] or cast_ids
        focus = cast_ids[0] if cast_ids else "Aunty Amina"
        card = out.get("problem_card") if isinstance(out.get("problem_card"), dict) else {}
        problem = str(
            (card or {}).get("goal")
            or out.get("goal")
            or out.get("intro_text")
            or out.get("title")
            or "Something feels wrong."
        )
        lines: list[tuple[str, str, str]] = []
        for c in cast:
            if not isinstance(c, dict):
                continue
            cid = str(c.get("id") or c.get("name") or "")
            if not cid or cid.lower() in HERO_NAMES:
                continue
            feeling = str(c.get("feeling") or c.get("role_in_story") or "worried")
            lines.append((cid, f"{problem}", feeling))
            if len(lines) >= 3:
                break
        if not lines:
            lines = [(focus, problem, "worried"), (focus, "Someone kind needs to help.", "thinking")]
        spots: list[str] = []
        for scene in out.get("scenes") or []:
            if not isinstance(scene, dict):
                continue
            for ch in scene.get("characters") or []:
                if isinstance(ch, dict) and ch.get("spot"):
                    spots.append(str(ch["spot"]))
        out["intro_cutscene"] = build_simple_cutscene(
            speakers=lines[:5],
            spots=spots or ["centre", "table"],
            focus=focus,
            problem=problem,
        )
    if not out.get("problem_card"):
        out["problem_card"] = {
            "title": out.get("title") or "Today's quest",
            "goal": out.get("goal") or out.get("intro_text") or "Help kindly",
        }
    return out


def upgrade_recipe_to_v3(recipe: dict[str, Any]) -> dict[str, Any]:
    """Lift a v2-ish recipe into the v3 field shape (best effort)."""
    out = deepcopy(recipe)
    out["version"] = 3
    ensure_ids(out)
    if not out.get("zone"):
        for scene in out.get("scenes") or []:
            if isinstance(scene, dict) and scene.get("activity_zone"):
                z = scene["activity_zone"]
                out["zone"] = z.get("id") if isinstance(z, dict) else z
                break
        out.setdefault("zone", f"{out.get('place') or 'home'}_main")

    out["cast"] = normalize_cast_to_v3(out.get("cast") or [])
    if not out.get("problem_card"):
        out["problem_card"] = {
            "title": out.get("title") or "Today's quest",
            "goal": out.get("goal") or out.get("intro_text") or "Help kindly",
        }

    cast_ids = [c["id"] for c in out["cast"]]
    focus = cast_ids[0] if cast_ids else "Ammi"
    spots: list[str] = []
    for scene in out.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for ch in scene.get("characters") or []:
            if isinstance(ch, dict) and ch.get("spot"):
                spots.append(str(ch["spot"]))
        if not scene.get("zone"):
            z = scene.get("activity_zone")
            scene["zone"] = z.get("id") if isinstance(z, dict) else (z or out.get("zone"))
        if not scene.get("goal_text"):
            scene["goal_text"] = scene.get("goal") or "Continue the quest"
        # Normalize step field aliases toward v3
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            st = step.get("type")
            if st == "go_to" and not step.get("target") and step.get("spot"):
                step["target"] = step["spot"]
            if st == "talk" and not step.get("with") and step.get("character"):
                step["with"] = step["character"]
            if st == "give_item":
                step.setdefault("type", "give")
            if st == "put_down":
                step.setdefault("type", "place")
            if st == "stand_up":
                step.setdefault("type", "stand")

    card = out.get("problem_card") if isinstance(out.get("problem_card"), dict) else {}
    problem_txt = str(
        (card or {}).get("goal")
        or out.get("goal")
        or out.get("intro_text")
        or "Something feels wrong."
    )
    if not out.get("intro_cutscene") or len(_shots(out.get("intro_cutscene"))) < 4:
        lines: list[tuple[str, str, str]] = []
        for c in out.get("cast") or []:
            if not isinstance(c, dict):
                continue
            cid = str(c.get("id") or c.get("name") or "")
            if not cid or cid.lower() in HERO_NAMES:
                continue
            lines.append(
                (cid, problem_txt, str(c.get("feeling") or "worried")),
            )
            if len(lines) >= 3:
                break
        for scene in out.get("scenes") or []:
            if not isinstance(scene, dict):
                continue
            for line in scene.get("dialogue") or []:
                if isinstance(line, dict) and line.get("text"):
                    sp = line.get("speaker") or focus
                    if str(sp).lower() in HERO_NAMES or str(sp) in ("hero", "Hero"):
                        continue
                    lines.append((str(sp), str(line["text"]), "worried"))
            if len(lines) >= 5:
                break
        out["intro_cutscene"] = build_simple_cutscene(
            speakers=lines[:5]
            or [(focus, problem_txt or out.get("intro_text") or "Let's begin.", "worried")],
            spots=spots or ["centre"],
            focus=focus,
            problem=problem_txt,
        )

    # Ensure find/inspect exists
    has_find = any(
        isinstance(step, dict) and step.get("type") in FIND_INSPECT
        for scene in out.get("scenes") or []
        if isinstance(scene, dict)
        for step in scene.get("steps") or []
    )
    if not has_find and out.get("scenes"):
        scene0 = out["scenes"][0]
        if isinstance(scene0, dict):
            steps = list(scene0.get("steps") or [])
            # Prefer object ids from spot_the_problem if present
            target = None
            for step in steps:
                if isinstance(step, dict) and step.get("type") == "spot_the_problem":
                    target = step.get("target") or step.get("object")
            if not target:
                target = "item"
            hide = [target]
            for scene in out.get("scenes") or []:
                for step in (scene.get("steps") or []) if isinstance(scene, dict) else []:
                    if isinstance(step, dict):
                        for k in ("target", "item", "object", "spot"):
                            v = step.get(k)
                            if isinstance(v, str) and v not in hide:
                                hide.append(v)
                    if len(hide) >= 4:
                        break
            while len(hide) < 3:
                hide.append(f"spot_{len(hide)}")
            steps.insert(
                min(2, len(steps)),
                {
                    "type": "find",
                    "item": str(target),
                    "hiding_spots": hide[:5],
                    "correct": hide[0],
                    "clues": [{"at": hide[1] if len(hide) > 1 else hide[0], "text": "A small clue is here."}],
                },
            )
            scene0["steps"] = steps

    # Endings with outro cutscenes
    endings = out.get("endings") or []
    fixed_endings = []
    for ending in endings:
        if not isinstance(ending, dict):
            continue
        e = dict(ending)
        if not e.get("outro_cutscene"):
            who = cast_ids[0] if cast_ids else focus
            text = e.get("text") or e.get("title") or "The story ends warmly."
            e["outro_cutscene"] = build_simple_cutscene(
                speakers=[
                    (who, str(text)[:120], "warm"),
                    (who, "Shukriya for helping.", "grateful"),
                    (out.get("hero") or "Yusuf", "I learned something today.", "thoughtful"),
                ],
                spots=spots or ["centre"],
                focus=who,
            )
        e.setdefault("title", e.get("id") or "Ending")
        e.setdefault("value_change", {out.get("value") or "kindness": 1})
        fixed_endings.append(e)
    if len(fixed_endings) < 2:
        who = cast_ids[0] if cast_ids else focus
        for eid, title, delta in (
            ("ending_kind", "Honesty with kindness", 2),
            ("ending_repair", "A harder lesson", 0),
        ):
            fixed_endings.append(
                {
                    "id": eid,
                    "title": title,
                    "value_change": {out.get("value") or "kindness": delta},
                    "outro_cutscene": build_simple_cutscene(
                        speakers=[
                            (who, title + ".", "warm"),
                            (who, "Come back tomorrow, Beta.", "kind"),
                            (out.get("hero") or "Yusuf", "I will try my best.", "hopeful"),
                        ],
                        spots=spots or ["centre"],
                        focus=who,
                    ),
                }
            )
    out["endings"] = fixed_endings

    # Compat fields for older session / menu validators
    if not out.get("intro_text"):
        card = out.get("problem_card") or {}
        out["intro_text"] = str(card.get("goal") or out.get("title") or "A kind adventure.")
    if not out.get("main_mechanic"):
        out["main_mechanic"] = "quest"
    if not isinstance(out.get("variables"), dict):
        out["variables"] = {"trust": 0, "friendship": 0, "courage": 0}
    if not isinstance(out.get("twist"), dict):
        out["twist"] = {
            "scene_id": "choice",
            "description": "The truth is kinder than it first appeared.",
        }
    # Ensure scenes keep place/characters/narration for v2 validators during transition
    for scene in out.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        scene.setdefault("place", out.get("place"))
        scene.setdefault("narration", scene.get("goal_text") or out.get("intro_text") or "")
        if not scene.get("characters"):
            scene["characters"] = [
                {"name": c["id"], "spot": (spots[0] if spots else "centre"), "state": "idle"}
                for c in out["cast"][:2]
            ]
        else:
            for ch in scene["characters"]:
                if isinstance(ch, dict) and ch.get("id") and not ch.get("name"):
                    ch["name"] = ch["id"]
    out.setdefault("reasoning_card", out.get("reasoning_card") or {})
    ensure_ids(out)
    return ensure_problem_intro(out)
