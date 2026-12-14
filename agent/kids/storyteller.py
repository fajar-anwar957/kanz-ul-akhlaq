"""Motion Story writer with library episode fallback."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from kids.checker import sanitize_story
from kids.guardian import guard_story
from kids.hadith import attach_hadith_id
from kids.store import append_log, favourite_character
from shared.llm import LLMError, ask_llm

EPISODES_DIR = Path(__file__).resolve().parent.parent / "library" / "episodes"

PLACE_MAP = {
    "home": "home_room",
    "kitchen": "home_kitchen",
    "school": "classroom",
    "outdoor": "farm",
    "mosque": "masjid_courtyard",
    "city": "street",
    "bedroom": "home_room",
    "garden": "garden",
    "park": "park",
}


def _episode_files() -> list[Path]:
    if not EPISODES_DIR.exists():
        return []
    return sorted(EPISODES_DIR.glob("*.json"))


def _lines_from_episode(ep: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    intro = ((ep.get("intro_cutscene") or {}).get("shots") or [])
    for shot in intro:
        for ln in shot.get("lines") or []:
            if isinstance(ln, dict) and ln.get("text"):
                speaker = ln.get("speaker") or "Friend"
                lines.append(f"{speaker}: {ln['text']}")
    for scene in ep.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        goal = scene.get("goal_text")
        if goal:
            lines.append(str(goal))
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            for ln in step.get("lines") or []:
                if isinstance(ln, dict) and ln.get("text"):
                    speaker = ln.get("speaker") or "Friend"
                    lines.append(f"{speaker}: {ln['text']}")
            if step.get("type") == "choice" and step.get("prompt"):
                lines.append(str(step["prompt"]))
    if ep.get("reflection_question"):
        lines.append(str(ep["reflection_question"]))
    # unique-ish keep order
    seen: set[str] = set()
    out: list[str] = []
    for ln in lines:
        key = ln.strip()
        if key and key not in seen:
            seen.add(key)
            out.append(key)
    return out


def _choice_from_episode(ep: dict[str, Any]) -> dict[str, Any] | None:
    for scene in ep.get("scenes") or []:
        for step in (scene or {}).get("steps") or []:
            if isinstance(step, dict) and step.get("type") == "choice":
                opts = []
                for opt in step.get("options") or []:
                    if isinstance(opt, dict) and opt.get("text"):
                        opts.append({"text": str(opt["text"])[:80], "next_page": 0})
                if opts:
                    return {
                        "prompt": str(step.get("prompt") or "What would you do?")[:100],
                        "options": opts[:3],
                    }
    return None


def episode_to_story(ep: dict[str, Any], child: dict[str, Any] | None = None) -> dict[str, Any]:
    """Convert a library episode into Motion Story JSON."""
    child = child or {}
    name = str(child.get("name") or "Friend")
    place = PLACE_MAP.get(str(ep.get("place") or "home").lower(), "home_room")
    value = str(ep.get("value") or "kindness").replace(" ", "_")
    title = str(ep.get("title") or "Story")
    story_id = str(ep.get("episode_id") or ep.get("recipe_id") or title)
    raw_lines = _lines_from_episode(ep)
    if not raw_lines:
        raw_lines = [
            f"{name} begins a new day at home.",
            "A small problem appears.",
            "Yusuf thinks carefully.",
            "A kind choice is nearby.",
            "Everyone feels lighter.",
        ]
    # personalize lightly
    raw_lines = [ln.replace("hero", name) for ln in raw_lines]

    # Build 5-8 pages
    shots_cycle = [
        "establish_zoom_in",
        "hero_walks_in_left",
        "two_shot",
        "thinking_pause",
        "choice_freeze",
        "closeup_hero",
        "celebrate_confetti",
        "day_to_night_fade",
    ]
    choice = _choice_from_episode(ep) or {
        "prompt": "What would you do?",
        "options": [
            {"text": "Tell the truth kindly", "next_page": 5},
            {"text": "Ask an adult for help", "next_page": 5},
        ],
    }

    # pick up to 7 narrative lines + ensure choice page
    narr = raw_lines[:7]
    while len(narr) < 5:
        narr.append(f"{name} takes a calm breath and tries again.")

    pages: list[dict[str, Any]] = []
    choice_index = min(3, len(narr) - 2)
    for i, line in enumerate(narr[:7]):
        page: dict[str, Any] = {
            "shot": shots_cycle[i % len(shots_cycle)],
            "place": place,
            "hero_mood": "think" if i == choice_index else ("cheer" if i == len(narr) - 1 else "talk"),
            "pet_mood": "happy" if i % 2 == 0 else None,
            "line": line[:140],
            "sfx": None,
            "choice": None,
        }
        if i == choice_index:
            page["shot"] = "choice_freeze"
            page["choice"] = {
                "prompt": choice["prompt"],
                "options": [
                    {"text": o["text"], "next_page": min(i + 1, len(narr) - 1)}
                    for o in choice["options"]
                ],
            }
            page["hero_mood"] = "think"
        pages.append(page)

    # clamp 5-8
    if len(pages) < 5:
        while len(pages) < 5:
            pages.append(
                {
                    "shot": "two_shot",
                    "place": place,
                    "hero_mood": "happy",
                    "pet_mood": "happy",
                    "line": f"{name} smiles with Yusuf and Billu.",
                    "sfx": None,
                    "choice": None,
                }
            )
    pages = pages[:8]

    quiz = [
        {
            "q": str(ep.get("reflection_question") or f"What value is in {title}?"),
            "options": [value.replace("_", " "), "making a mess", "hiding"],
            "answer": 0,
        },
        {
            "q": "What helps most?",
            "options": ["A kind truthful choice", "Shouting", "Giving up"],
            "answer": 0,
        },
        {
            "q": f"Who can {name} ask for help?",
            "options": ["A trusted adult at home", "A stranger online", "Nobody"],
            "answer": 0,
        },
    ]

    story = {
        "story_id": story_id,
        "title": title,
        "value": value,
        "pages": pages,
        "quiz": quiz,
        "hadith_id": attach_hadith_id(value),
    }
    cleaned = sanitize_story(story)
    return cleaned or story


def library_fallback(child: dict[str, Any], value: str) -> dict[str, Any]:
    needle = (value or "").replace(" ", "_")
    best: dict[str, Any] | None = None
    any_ep: dict[str, Any] | None = None
    for path in _episode_files():
        try:
            ep = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(ep, dict):
            continue
        any_ep = ep
        if str(ep.get("value") or "").replace(" ", "_") == needle:
            best = ep
            break
    ep = best or any_ep
    if ep is None:
        # absolute minimal story
        pages = []
        for i, line in enumerate(
            [
                f"{child.get('name', 'Friend')} wakes up ready to be kind.",
                "A small problem appears at home.",
                "Yusuf asks what a good heart would do.",
                "A choice is waiting.",
                "The kind choice brings peace.",
                "Billu purrs. The day feels lighter.",
            ]
        ):
            pages.append(
                {
                    "shot": "choice_freeze" if i == 3 else "two_shot",
                    "place": "home_room",
                    "hero_mood": "think" if i == 3 else "happy",
                    "pet_mood": "happy",
                    "line": line,
                    "sfx": None,
                    "choice": {
                        "prompt": "What would you do?",
                        "options": [
                            {"text": "Help kindly", "next_page": 4},
                            {"text": "Ask Ammi", "next_page": 4},
                        ],
                    }
                    if i == 3
                    else None,
                }
            )
        story = {
            "story_id": "fallback_kind_day",
            "title": "A Kind Day",
            "value": needle or "kindness",
            "pages": pages,
            "quiz": [
                {"q": "What is kindness?", "options": ["Helping gently", "Hiding", "Shouting"], "answer": 0},
                {"q": "Who can help?", "options": ["Family", "Strangers online", "Nobody"], "answer": 0},
                {"q": "What should we do after a mistake?", "options": ["Tell the truth", "Blame others", "Run away"], "answer": 0},
            ],
            "hadith_id": attach_hadith_id(needle or "kindness"),
        }
        return sanitize_story(story) or story
    return episode_to_story(ep, child)


def _star_story(story: dict[str, Any], child: dict[str, Any], value: str) -> dict[str, Any]:
    """Put a favourite character into the opening line when memory has one."""
    fav = str(child.get("story_star") or favourite_character(child) or "")
    if not fav or not isinstance(story, dict):
        return story
    pages = story.get("pages")
    if not isinstance(pages, list) or not pages or not isinstance(pages[0], dict):
        return story
    line = str(pages[0].get("line") or "")
    if fav.lower() not in line.lower():
        pages[0]["line"] = f"{fav} is part of this story. {line}".strip()[:140]
    name = str(child.get("name") or "Friend")
    append_log(child, "Memory", f"Storyteller used memory: {name} loves {fav}, so the {value.replace('_', ' ')} story includes {fav}.")
    return story


def story_for(child: dict[str, Any], value: str) -> dict[str, Any]:
    """Write a Motion Story for the child and value."""
    value = (value or "kindness").replace(" ", "_")
    name = str(child.get("name") or "Friend")
    family = list(child.get("family") or [])
    fav = str(child.get("story_star") or favourite_character(child) or "")
    try:
        raw = ask_llm(
            system=(
                "Write a Motion Story JSON for a Muslim kids app in Pakistan. "
                "Schema: {story_id,title,value,pages:[{shot,place,hero_mood,pet_mood,line,sfx,choice}],"
                "quiz:[{q,options,answer}]}. "
                "pages length 5 to 8, exactly one choice page using shot choice_freeze. "
                "Allowed shots: establish_zoom_in,pan_left_to_right,pan_right_to_left,"
                "hero_walks_in_left,hero_walks_in_right,closeup_hero,closeup_pet,two_shot,"
                "pet_jumps_heart,surprise_shake,thinking_pause,celebrate_confetti,sad_soft_rain,"
                "day_to_night_fade,choice_freeze. "
                "Places: home_kitchen,home_room,home_courtyard,garden,farm,classroom,school_yard,"
                "masjid_courtyard,street,park,night_sky. "
                "Moods: happy,sad,think,cheer,talk,sleep,surprised. "
                "Never write hadith or ayah text. Keep lines under 140 characters. JSON only."
            ),
            user=json.dumps(
                {
                    "name": name,
                    "family": family,
                    "favourite": fav,
                    "likes": (child.get("memory") or {}).get("likes") if isinstance(child.get("memory"), dict) else {},
                    "value": value,
                    "language": child.get("language") or "en",
                    "hero": child.get("hero") or "yusuf",
                },
                ensure_ascii=False,
            ),
            json_mode=True,
            agent_name="kids_storyteller",
            temperature=0.5,
            max_tokens=1200,
            timeout=10.0,
        )
        data = json.loads(raw)
        data["value"] = value
        data["hadith_id"] = attach_hadith_id(value)
        cleaned = sanitize_story(data)
        if cleaned:
            append_log(child, "Storyteller", f"Wrote the story \"{cleaned.get('title') or cleaned.get('story_id')}\" for {str(value).replace('_', ' ')}.")
            return guard_story(_star_story(cleaned, child, value), child)
        append_log(child, "Checker", "Story failed shape checks; using library fallback.")
    except (LLMError, json.JSONDecodeError, TypeError, ValueError) as exc:
        append_log(child, "Storyteller", f"LLM unavailable ({type(exc).__name__}); library fallback.")

    story = library_fallback(child, value)
    append_log(child, "Storyteller", f"Picked the ready story \"{story.get('title') or story.get('story_id')}\" for {str(value).replace('_', ' ')}.")
    return guard_story(_star_story(story, child, value), child)
