"""Validate motion stories and update value scores after missions."""

from __future__ import annotations

import json
from typing import Any

from kids.store import FOCUS_VALUES, append_log, day_key

SHOTS = {
    "establish_zoom_in",
    "pan_left_to_right",
    "pan_right_to_left",
    "hero_walks_in_left",
    "hero_walks_in_right",
    "closeup_hero",
    "closeup_pet",
    "two_shot",
    "pet_jumps_heart",
    "surprise_shake",
    "thinking_pause",
    "celebrate_confetti",
    "sad_soft_rain",
    "day_to_night_fade",
    "choice_freeze",
}

PLACES = {
    "home_kitchen",
    "home_room",
    "home_courtyard",
    "garden",
    "farm",
    "classroom",
    "school_yard",
    "masjid_courtyard",
    "street",
    "park",
    "night_sky",
}

MOODS = {"happy", "sad", "think", "cheer", "talk", "sleep", "surprised"}

DEFAULT_SHOT = "two_shot"
DEFAULT_PLACE = "home_room"
DEFAULT_MOOD = "happy"


def _trim_line(text: str, limit: int = 140) -> str:
    raw = (text or "").strip()
    if len(raw) <= limit:
        return raw
    cut = raw[:limit]
    # trim at sentence end if possible
    for sep in (". ", "! ", "? ", "۔ "):
        idx = cut.rfind(sep)
        if idx >= 40:
            return cut[: idx + 1].strip()
    # trim at last space
    sp = cut.rfind(" ")
    if sp >= 40:
        return cut[:sp].rstrip(" ,;") + "."
    return cut.rstrip() + "."


def sanitize_story(story: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize story to Motion Story shape. Return None if irreparable."""
    if not isinstance(story, dict):
        return None
    pages_in = story.get("pages")
    if not isinstance(pages_in, list):
        return None
    pages: list[dict[str, Any]] = []
    choice_count = 0
    for page in pages_in:
        if not isinstance(page, dict):
            continue
        shot = str(page.get("shot") or DEFAULT_SHOT)
        if shot not in SHOTS:
            shot = DEFAULT_SHOT
        place = str(page.get("place") or DEFAULT_PLACE)
        if place not in PLACES:
            place = DEFAULT_PLACE
        hero_mood = str(page.get("hero_mood") or DEFAULT_MOOD)
        if hero_mood not in MOODS:
            hero_mood = DEFAULT_MOOD
        pet_raw = page.get("pet_mood")
        pet_mood = None
        if pet_raw is not None:
            pet_mood = str(pet_raw)
            if pet_mood not in MOODS:
                pet_mood = DEFAULT_MOOD
        line = _trim_line(str(page.get("line") or ""))
        choice = page.get("choice")
        choice_out = None
        if isinstance(choice, dict) and choice.get("options"):
            opts = []
            for opt in choice.get("options") or []:
                if isinstance(opt, dict) and opt.get("text"):
                    opts.append(
                        {
                            "text": _trim_line(str(opt.get("text")), 80),
                            "next_page": int(opt.get("next_page") or 0),
                        }
                    )
            if opts:
                choice_out = {
                    "prompt": _trim_line(str(choice.get("prompt") or "What would you do?"), 100),
                    "options": opts[:3],
                }
                choice_count += 1
                shot = "choice_freeze"
        pages.append(
            {
                "shot": shot,
                "place": place,
                "hero_mood": hero_mood,
                "pet_mood": pet_mood,
                "line": line or "Yusuf smiled.",
                "sfx": page.get("sfx"),
                "choice": choice_out,
            }
        )

    if len(pages) < 5 or len(pages) > 8:
        return None
    if choice_count != 1:
        # inject a mid-story choice if missing; drop extras if too many
        if choice_count == 0 and len(pages) >= 5:
            mid = min(3, len(pages) - 2)
            pages[mid]["shot"] = "choice_freeze"
            pages[mid]["choice"] = {
                "prompt": "What would you do?",
                "options": [
                    {"text": "Tell the truth kindly", "next_page": mid + 1},
                    {"text": "Ask for help", "next_page": mid + 1},
                ],
            }
            choice_count = 1
        elif choice_count > 1:
            seen = 0
            for p in pages:
                if p.get("choice"):
                    seen += 1
                    if seen > 1:
                        p["choice"] = None
                        if p["shot"] == "choice_freeze":
                            p["shot"] = DEFAULT_SHOT
            choice_count = 1
    if choice_count != 1:
        return None

    quiz_in = story.get("quiz") or []
    quiz: list[dict[str, Any]] = []
    for q in quiz_in:
        if not isinstance(q, dict):
            continue
        options = [str(o) for o in (q.get("options") or [])][:4]
        if len(options) < 2:
            continue
        ans = int(q.get("answer") or 0)
        if ans < 0 or ans >= len(options):
            ans = 0
        quiz.append({"q": _trim_line(str(q.get("q") or "What did we learn?"), 120), "options": options, "answer": ans})
    while len(quiz) < 3:
        quiz.append(
            {
                "q": "What is a kind choice?",
                "options": ["Help someone", "Hide the truth", "Make a mess"],
                "answer": 0,
            }
        )
    quiz = quiz[:3]

    return {
        "story_id": str(story.get("story_id") or "story"),
        "title": _trim_line(str(story.get("title") or "Story of the Day"), 80),
        "value": str(story.get("value") or "kindness").replace(" ", "_"),
        "pages": pages,
        "quiz": quiz,
        "hadith_id": story.get("hadith_id"),  # id only, never model text
    }


def update_value_scores(
    child: dict[str, Any],
    *,
    value: str,
    done: bool = False,
    swapped: bool = False,
    parent_confirmed: bool = False,
) -> None:
    scores = dict(child.get("value_scores") or {})
    key = str(value or "").replace(" ", "_")
    if key not in FOCUS_VALUES:
        # still allow unknown keys lightly
        if not key:
            return
    cur = float(scores.get(key, 0.5))
    if done:
        cur += 0.08
    if swapped:
        cur -= 0.02
    if parent_confirmed:
        cur += 0.12
    scores[key] = max(0.0, min(1.0, cur))
    # ensure all focus keys exist
    for v in FOCUS_VALUES:
        scores.setdefault(v, 0.5)
    child["value_scores"] = scores


def apply_parent_feedback(child: dict[str, Any], marks: list[dict[str, Any]]) -> None:
    """Saw it is a small lift. Needs work is a small drop. Both are smaller than a finished mission."""
    scores = dict(child.get("value_scores") or {})
    for item in marks:
        if not isinstance(item, dict):
            continue
        key = str(item.get("id") or "").replace(" ", "_")
        if key not in FOCUS_VALUES:
            continue
        cur = float(scores.get(key, 0.5))
        mark = str(item.get("mark") or "")
        if mark == "saw":
            cur += 0.03
        elif mark == "needs":
            cur -= 0.04
        scores[key] = max(0.0, min(1.0, round(cur, 4)))
    for value in FOCUS_VALUES:
        scores.setdefault(value, 0.5)
    child["value_scores"] = scores


def check_day(child: dict[str, Any], d: str | None = None) -> dict[str, Any]:
    """Recompute light checks for a day and write log lines."""
    key = day_key(d)
    day = (child.get("days") or {}).get(key) or {}
    done = list(day.get("done") or [])
    missions = {str(m.get("id")): m for m in (day.get("missions") or []) if isinstance(m, dict)}
    for mid in done:
        m = missions.get(str(mid))
        if not m:
            continue
        proof = str(m.get("proof") or "self")
        parent_confirmed = proof == "parent"
        update_value_scores(
            child,
            value=str(m.get("value") or "kindness"),
            done=True,
            parent_confirmed=parent_confirmed,
        )
    for mid in day.get("swapped") or []:
        m = missions.get(str(mid))
        if m:
            update_value_scores(child, value=str(m.get("value") or "kindness"), swapped=True)
    append_log(
        child,
        "Checker",
        f"Checked {key}: {len(done)} done, scores refreshed.",
    )
    return {"ok": True, "date": key, "done": len(done)}


_FACE_WORDS = ("face", "faces", "person", "people", "boy", "girl", "child", "smile", "eyes", "handsome", "pretty")


def _task_only(text: str) -> str:
    """Keep the reason about the task. Drop comments about people."""
    raw = (text or "").strip()
    lowered = raw.lower()
    if any(word in lowered for word in _FACE_WORDS):
        return "Looking only at the task."
    return raw[:140]


def check_photo(photo_b64: str | None, mission_title: str, child: dict[str, Any] | None = None) -> dict[str, Any]:
    """Look at a mission photo with Gemini, then drop the bytes. Never save the photo."""
    title = (mission_title or "the task").strip()[:80]
    fallback = {
        "verdict": "yes",
        "reason": "The photo could not be checked, so a parent can confirm.",
        "child_line": "I could not see the picture clearly. A grown-up can say it is done.",
        "parent_can_confirm": True,
        "source": "fallback",
    }
    if not photo_b64:
        return {
            "verdict": "yes",
            "reason": "No photo was sent.",
            "child_line": "Marked done.",
            "parent_can_confirm": False,
            "source": "none",
        }
    image = photo_b64
    result = dict(fallback)
    try:
        from shared.llm import ask_gemini_vision

        raw = ask_gemini_vision(
            system=(
                "You check one photo for a children's chore. "
                "Judge only whether the photo shows the task, for example watered plants or a tidy bed. "
                "Never mention people, faces, bodies, clothes, or who is in the picture. "
                'JSON only: {"verdict":"yes"|"unclear"|"no","reason":"short","child_line":"a kind short line"}.'
            ),
            user=f"Task: {title}. Does this photo show that task?",
            image_b64=image,
            timeout=8.0,
            json_mode=True,
        )
        data = json.loads(raw)
        verdict = str(data.get("verdict") or "").strip().lower()
        if verdict not in {"yes", "unclear", "no"}:
            raise ValueError("bad verdict")
        reason = _task_only(str(data.get("reason") or "The task was checked."))
        line = _task_only(str(data.get("child_line") or ""))
        if not line:
            line = {
                "yes": "That looks done. Well done.",
                "unclear": "I am not sure yet. Please take another photo of the task.",
                "no": "I cannot see the task yet. A grown-up can check.",
            }[verdict]
        result = {
            "verdict": verdict,
            "reason": reason,
            "child_line": line[:140],
            "parent_can_confirm": False,
            "source": "gemini",
        }
    except Exception:
        result = dict(fallback)
    image = ""
    if child is not None:
        if result.get("source") == "fallback":
            append_log(child, "Checker", "Could not look at the photo. The mission is accepted and a parent can confirm.")
        elif result["verdict"] == "yes":
            reason = result.get("reason") or "the task looks done"
            append_log(child, "Checker", f"Checker looked at the photo: {reason} Well done.")
        elif result["verdict"] == "unclear":
            append_log(child, "Checker", "Checker looked at the photo and was not sure, so Zuzu asked for another photo.")
        else:
            append_log(child, "Checker", "Checker looked at the photo and did not see the task yet. A parent can confirm.")
    return result


def maybe_photo_check(photo_b64: str | None, mission_title: str = "the task", child: dict[str, Any] | None = None) -> dict[str, Any]:
    """Backwards-compatible name. The photo is judged, then dropped."""
    return check_photo(photo_b64, mission_title, child)
