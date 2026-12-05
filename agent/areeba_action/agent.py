# Minimal version, to be improved by owner.
"""
Action Challenge agent (Areeba).

Reads a difficulty + story and returns a playable action recipe as JSON.
Uses the shared Gamist LLM client.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

from shared.llm import LLMError, ask_llm  # noqa: E402

PLACES = {"centre", "left", "right", "front", "back"}
DIFFICULTY_COUNTS = {
    "easy": {"good": 2, "tempting": 1},
    "medium": {"good": 3, "tempting": 1},
    "hard": {"good": 3, "tempting": 2},
}


def load_training():
    with (HERE / "training.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_library():
    with (ROOT / "shared" / "library.json").open(encoding="utf-8") as f:
        data = json.load(f)
    data["world_ids"] = {w["id"] for w in data["worlds"]}
    data["character_ids"] = {c["id"] for c in data["characters"]}
    data["object_ids"] = {o["id"] for o in data["objects"]}
    data["action_ids"] = {a["id"] for a in data["actions"]}
    data["animation_ids"] = set(data["animations"])
    data["value_ids"] = set(data["values"])
    return data


def build_instructions(training, library):
    return f"""
{training['who_you_are']}

YOUR JOB
{training['your_job']}

RULES
{chr(10).join('- ' + r for r in training['rules'])}

REQUIRED JSON FIELDS
{json.dumps(training['required_fields'])}

OUTPUT FORMAT EXAMPLE
{json.dumps(training['output_format'], indent=2)}

DIFFICULTY COUNTS
easy: 2 good_actions, 1 tempting_wrong_actions
medium: 3 good_actions, 1 tempting_wrong_actions
hard: 3 good_actions, 2 tempting_wrong_actions

LIBRARY (use only these ids)
values: {sorted(library['value_ids'])}
worlds: {sorted(library['world_ids'])}
characters: {sorted(library['character_ids'])}
objects: {sorted(library['object_ids'])}
actions: {sorted(library['action_ids'])}
moods/animations: {sorted(library['animation_ids'])}
places: centre, left, right, front, back

EXAMPLES
{json.dumps(training.get('examples', []), indent=2)}

Reply with JSON only.
""".strip()


def parse_json(text):
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


def self_check(output, training, library):
    problems = []
    if not isinstance(output, dict):
        return ["Output is not a JSON object."]

    for field in training["required_fields"]:
        if field not in output:
            problems.append(f"Missing required field: {field}")
    if problems:
        return problems

    difficulty = str(output.get("difficulty", "")).lower()
    if difficulty not in DIFFICULTY_COUNTS:
        problems.append("difficulty must be easy, medium or hard.")
        return problems

    world = output.get("world")
    if world not in library["world_ids"]:
        problems.append(f"World not in library: {world}")

    counts = DIFFICULTY_COUNTS[difficulty]
    good = output.get("good_actions") or []
    tempting = output.get("tempting_wrong_actions") or []
    if not isinstance(good, list) or len(good) != counts["good"]:
        problems.append(f"easy/medium/hard needs {counts['good']} good_actions, got {len(good) if isinstance(good, list) else 'not-a-list'}.")
    if not isinstance(tempting, list) or len(tempting) != counts["tempting"]:
        problems.append(f"Needs {counts['tempting']} tempting_wrong_actions, got {len(tempting) if isinstance(tempting, list) else 'not-a-list'}.")

    characters = output.get("characters") or []
    if not isinstance(characters, list) or not characters:
        problems.append("characters must be a non-empty list.")
    else:
        ids = []
        for ch in characters:
            if not isinstance(ch, dict):
                problems.append("Each character must be an object.")
                continue
            cid = ch.get("id")
            mood = ch.get("mood")
            place = ch.get("place")
            ids.append(cid)
            if cid not in library["character_ids"]:
                problems.append(f"Character not in library: {cid}")
            if mood not in library["animation_ids"]:
                problems.append(f"Mood not in library: {mood}")
            if place not in PLACES:
                problems.append(f"Invalid place: {place}")
        if "hero" not in ids:
            problems.append("characters must include hero.")
        hero = next((c for c in characters if isinstance(c, dict) and c.get("id") == "hero"), None)
        if hero and hero.get("place") != "centre":
            problems.append("hero must be place centre.")

    for obj in output.get("objects") or []:
        if not isinstance(obj, dict):
            problems.append("Each object must be an object.")
            continue
        if obj.get("id") not in library["object_ids"]:
            problems.append(f"Object not in library: {obj.get('id')}")
        if obj.get("place") not in PLACES:
            problems.append(f"Invalid object place: {obj.get('place')}")

    for act in good:
        if not isinstance(act, dict):
            problems.append("Each good_action must be an object.")
            continue
        if act.get("action") not in library["action_ids"]:
            problems.append(f"Action not in library: {act.get('action')}")
        if "points" not in act:
            problems.append("good_action missing points.")

    for act in tempting:
        if not isinstance(act, dict):
            problems.append("Each tempting_wrong_action must be an object.")
            continue
        if act.get("action") not in library["action_ids"]:
            problems.append(f"Tempting action not in library: {act.get('action')}")
        if not str(act.get("consequence", "")).strip():
            problems.append("tempting_wrong_action needs a gentle consequence.")

    try:
        max_points = int(output.get("max_points"))
        total = sum(int(a.get("points", 0)) for a in good if isinstance(a, dict))
        if max_points != total:
            problems.append(f"max_points ({max_points}) must equal sum of good action points ({total}).")
    except (TypeError, ValueError):
        problems.append("max_points must be an integer.")

    for text_field in ("summary", "situation_text"):
        if not str(output.get(text_field, "")).strip():
            problems.append(f"{text_field} must be a non-empty string.")

    shame = ("stupid", "punish", "bad child", "shame", "hit", "kill")
    blob = json.dumps(output).lower()
    for word in shame:
        if word in blob:
            problems.append(f"Unsafe or shaming wording found: {word}")

    return problems


def run(message):
    training = load_training()
    library = load_library()
    instructions = build_instructions(training, library)
    current = message
    output = None
    problems = []

    for _ in range(2):
        try:
            text = ask_llm(
                instructions,
                current,
                json_mode=True,
                agent_name="areeba_action",
                temperature=0.3,
            )
            output = parse_json(text)
        except (LLMError, json.JSONDecodeError, ValueError) as e:
            return {"_self_check_problems": [str(e)]}

        problems = self_check(output, training, library)
        if not problems:
            return output
        current = (
            message
            + "\n\nYour previous answer had these problems. Fix them and reply with JSON only:\n"
            + "\n".join(f"- {p}" for p in problems)
        )

    if isinstance(output, dict):
        output["_self_check_problems"] = problems
        return output
    return {"_self_check_problems": problems or ["No valid JSON returned."]}


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit('Usage: python areeba_action/agent.py "a test message"')
    print(json.dumps(run(" ".join(sys.argv[1:])), ensure_ascii=False, indent=2))
