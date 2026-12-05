"""
agent.py: YOUR agent. You build this file yourself, one step at a time.

Rules for this file:
- Keep the function names below exactly as they are. Fajar's test_agent.py and
  adapter.py call run(message), so that name must never change.
- Build ONE step, test it, then go to the next step.
- Your API key is read from the .env file in the Gamist folder. Never write it here.

Libraries you will need (already in requirements.txt):
  json, os, re, time, pathlib.Path, dotenv.load_dotenv
  (Grok/xAI is called with the Python standard library urllib)

Your folder is the folder this file is in. The Gamist folder is one level up.
"""

# STEP 0: imports, and find your folder (HERE) and the Gamist folder (ROOT).
#         Load the .env file from ROOT so XAI_API_KEY is available.
#         Test: python -c "import aneeqa_spot.agent"   (no error = done)
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
load_dotenv(ROOT / ".env")


def load_training():
    """STEP 1: Open training.json (in your folder) and return it as a Python dict.

    Test: python -c "from aneeqa_spot.agent import load_training; print(load_training())"
    """
    path = HERE / "training.json"
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def load_library():
    """STEP 2: Open shared/library.json (in the Gamist folder) and return it as a dict.

    Also make it easy to check names later, for example a set of all character ids.
    Test: print the list of worlds and characters.
    """
    path = ROOT / "shared" / "library.json"
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def library_names(library):
    """Return a dict of sets of ids for worlds, characters, objects and actions
    (and any other list sections that exist).
    """
    names = {}
    for section, items in library.items():
        if not isinstance(items, list):
            continue
        ids = set()
        for item in items:
            if isinstance(item, dict) and "id" in item:
                ids.add(item["id"])
            elif isinstance(item, str):
                ids.add(item)
        if ids:
            names[section] = ids
    return names


def build_instructions(training, library):
    """STEP 3: Turn training.json (and the library) into ONE text for Grok.

    Put these parts in order, each with a heading:
      WHO YOU ARE, YOUR JOB, RULES, SELF-CHECK, OUTPUT FORMAT, LIBRARY, EXAMPLES.
    Test: print the text and read it. Would a new teacher understand it?
    """
    parts = []

    # WHO YOU ARE
    parts.append("WHO YOU ARE")
    parts.append(training.get("who_you_are", ""))

    # YOUR JOB
    parts.append("")
    parts.append("YOUR JOB")
    parts.append(training.get("your_job", ""))

    # RULES (rules, difficulty_rules, character_notes)
    parts.append("")
    parts.append("RULES")
    for rule in training.get("rules", []) or []:
        parts.append("- " + str(rule))
    for rule in training.get("difficulty_rules", []) or []:
        parts.append("- " + str(rule))
    character_notes = training.get("character_notes") or {}
    if character_notes:
        parts.append("Character notes:")
        for char_id, note in character_notes.items():
            parts.append("- " + str(char_id) + ": " + str(note))

    # SELF-CHECK
    parts.append("")
    parts.append("SELF-CHECK")
    self_check_instructions = training.get("self_check_instructions")
    if self_check_instructions:
        if isinstance(self_check_instructions, list):
            for line in self_check_instructions:
                parts.append("- " + str(line))
        else:
            parts.append(str(self_check_instructions))
    for line in training.get("self_check", []) or []:
        parts.append("- " + str(line))
    required_fields = training.get("required_fields") or []
    if required_fields:
        parts.append("Required fields: " + ", ".join(str(f) for f in required_fields))
    allowed_places = training.get("allowed_places") or []
    if allowed_places:
        parts.append("Allowed places: " + ", ".join(str(p) for p in allowed_places))
    else:
        parts.append("Allowed places: centre, left, right, front, back. The hero is always centre.")

    # OUTPUT FORMAT
    parts.append("")
    parts.append("OUTPUT FORMAT")
    parts.append("Reply with JSON only. No text before or after the JSON.")
    output_format = training.get("output_format")
    if output_format is not None:
        parts.append(json.dumps(output_format, ensure_ascii=False, indent=2))
    if required_fields:
        parts.append("Every answer must include these fields: " + ", ".join(str(f) for f in required_fields))

    # LIBRARY
    parts.append("")
    parts.append("LIBRARY")
    names = library_names(library)
    for section, ids in names.items():
        parts.append(section + ": " + ", ".join(sorted(ids)))

    # EXAMPLES
    parts.append("")
    parts.append("EXAMPLES")
    for example in training.get("examples", []) or []:
        parts.append("Input: " + str(example.get("input", "")))
        parts.append("Output: " + json.dumps(example.get("output", {}), ensure_ascii=False, indent=2))
        parts.append("")

    return "\n".join(parts).rstrip() + "\n"


def call_gemini(instructions, message, model):
    """STEP 4: Send the instructions and the message to Grok (xAI). Return Grok's text.

    Keeps the scaffold name call_gemini. Uses XAI_API_KEY and the xAI chat API.
    Instructions are the system message; message is the user content. Asks for JSON.
    If you get a 429 (too many requests), wait a few seconds and try again.
    Test: call it with a tiny instruction like "Reply with {\"ok\": true}".
    """
    key = os.environ.get("XAI_API_KEY")
    if not key:
        raise RuntimeError("XAI_API_KEY not found in .env")

    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": instructions},
            {"role": "user", "content": message},
        ],
        "response_format": {"type": "json_object"},
    }
    body = json.dumps(payload).encode("utf-8")
    last_error = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                "https://api.x.ai/v1/chat/completions",
                data=body,
                headers={
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + key,
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            choices = data.get("choices") or []
            if not choices:
                raise RuntimeError("Grok returned no choices")
            content = choices[0].get("message", {}).get("content")
            if not content:
                raise RuntimeError("Grok returned empty content")
            return content
        except Exception as e:
            last_error = e
            code = getattr(e, "code", None)
            if isinstance(e, urllib.error.HTTPError):
                code = e.code
            if code == 429 or "429" in str(e):
                time.sleep(3)
                continue
            raise
    raise last_error


def parse_json(text):
    """STEP 5: Turn Grok's text into a Python dict.

    Sometimes the text is wrapped in ```json ... ```. Remove that first.
    Test: parse_json('{"world": "home"}') must give {'world': 'home'}.
    """
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        # drop opening fence (``` or ```json)
        if lines:
            lines = lines[1:]
        # drop closing fence
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()

    try:
        data = json.loads(cleaned)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            data = json.loads(cleaned[start : end + 1])
            if isinstance(data, dict):
                return data
        except json.JSONDecodeError:
            pass

    raise ValueError(
        "Grok did not return valid JSON: " + text[:200]
    )


def self_check(output, training, library):
    """STEP 6: Check the answer BY CODE. Return a list of problems (empty list = perfect).

    Ideas (your PDF has the checks for YOUR agent):
      - every field in training["required_fields"] is there
      - every world, character, object and action name is in the library
      - the right number of items for the difficulty
    Test: give it a wrong answer on purpose. It must find the problem.
    """
    errors = []
    if not isinstance(output, dict):
        return ["output is not a dict"]

    # 0. Safety reply
    if output.get("safe_to_play") is False:
        message = output.get("message")
        has_message = isinstance(message, str) and message.strip() != ""
        has_problems_key = "problems" in output
        if has_message and not has_problems_key:
            return []
        return ["safety reply is invalid"]

    names = library_names(library)
    world_ids = names.get("worlds", set())
    character_ids = names.get("characters", set())
    object_ids = names.get("objects", set())
    action_ids = names.get("actions", set())
    animation_ids = names.get("animations", set())
    allowed_places = {"centre", "left", "right", "front", "back"}
    difficulty_counts = {"easy": 2, "medium": 3, "hard": 4}

    # Required fields
    for field in training.get("required_fields", []) or []:
        if field not in output:
            errors.append("missing required field: " + str(field))

    difficulty = output.get("difficulty")
    problems = output.get("problems")
    if not isinstance(problems, list):
        problems = []

    if difficulty not in difficulty_counts:
        errors.append("difficulty must be easy, medium or hard")
    else:
        needed = difficulty_counts[difficulty]
        if len(problems) != needed:
            errors.append(
                "problems has "
                + str(len(problems))
                + " items but "
                + str(difficulty)
                + " needs "
                + str(needed)
            )

    red_herrings = output.get("red_herrings")
    if not isinstance(red_herrings, list) or len(red_herrings) < 1:
        errors.append("need at least 1 red herring")

    if output.get("hint_after_seconds") != 30:
        errors.append("hint_after_seconds must be 30")

    if output.get("max_points") != 10:
        errors.append("max_points must be 10")

    if isinstance(problems, list) and problems:
        total_points = 0
        for p in problems:
            if isinstance(p, dict):
                try:
                    total_points += int(p.get("points", 0))
                except (TypeError, ValueError):
                    errors.append("problem points must be a number")
        max_points = output.get("max_points")
        if max_points == 10 and total_points != max_points:
            errors.append(
                "problem points add up to "
                + str(total_points)
                + " but max_points is "
                + str(max_points)
            )

    world = output.get("world")
    if world not in world_ids:
        errors.append("world is not in the library: " + str(world))

    characters = output.get("characters")
    if not isinstance(characters, list):
        characters = []
        if "characters" in output:
            errors.append("characters must be a list")

    objects = output.get("objects")
    if not isinstance(objects, list):
        objects = []
        if "objects" in output:
            errors.append("objects must be a list")

    scene_character_ids = set()
    scene_object_ids = set()
    hero_centre = False

    for ch in characters:
        if not isinstance(ch, dict):
            errors.append("character entry must be a dict")
            continue
        cid = ch.get("id")
        if cid not in character_ids:
            errors.append("character id is not in the library: " + str(cid))
        else:
            scene_character_ids.add(cid)
        mood = ch.get("mood")
        if mood not in animation_ids:
            errors.append("character mood is not in the library: " + str(mood))
        place = ch.get("place")
        if place not in allowed_places:
            errors.append("place must be centre, left, right, front or back: " + str(place))
        if cid == "hero" and place == "centre":
            hero_centre = True

    for obj in objects:
        if not isinstance(obj, dict):
            errors.append("object entry must be a dict")
            continue
        oid = obj.get("id")
        if oid not in object_ids:
            errors.append("object id is not in the library: " + str(oid))
        else:
            scene_object_ids.add(oid)
        place = obj.get("place")
        if place not in allowed_places:
            errors.append("place must be centre, left, right, front or back: " + str(place))

    if not hero_centre:
        errors.append("hero must be in characters with place centre")

    summary = output.get("summary")
    if not isinstance(summary, str) or summary.strip() == "":
        errors.append("summary is empty")

    scene_ids = scene_character_ids | scene_object_ids
    problem_targets = []
    social_count = 0
    problem_fields = ("target", "what_is_wrong", "fix_action", "hint_text", "why_line")

    for p in problems:
        if not isinstance(p, dict):
            errors.append("problem entry must be a dict")
            continue
        for field in problem_fields:
            if field not in p:
                errors.append("problem missing field: " + field)
        why_line = p.get("why_line")
        if "why_line" in p and (not isinstance(why_line, str) or why_line.strip() == ""):
            errors.append("why_line is empty")
        fix_action = p.get("fix_action")
        if fix_action is not None and fix_action not in action_ids:
            errors.append("fix_action is not in the library: " + str(fix_action))
        target = p.get("target")
        if target is not None:
            problem_targets.append(target)
            if target not in character_ids and target not in object_ids:
                errors.append("problem target is not a library character or object: " + str(target))
            elif target not in scene_ids:
                errors.append("problem target is not in this scene: " + str(target))
            if target in character_ids and target != "hero":
                social_count += 1

    if len(problem_targets) != len(set(problem_targets)):
        errors.append("problem targets must all be different")

    if social_count < 1:
        errors.append("need at least 1 social problem targeting a character other than hero")

    if isinstance(red_herrings, list):
        for r in red_herrings:
            if not isinstance(r, dict):
                errors.append("red herring entry must be a dict")
                continue
            for field in ("target", "looks_like", "truth"):
                if field not in r:
                    errors.append("red herring missing field: " + field)
            target = r.get("target")
            if target is not None and target not in scene_ids:
                errors.append("red herring target is not in this scene: " + str(target))

    return errors


def run(message):
    """STEP 7: The agent itself. Do NOT rename this function.

    1. load training and library   2. build instructions   3. call Grok
    4. parse JSON                   5. self-check
    6. If there are problems, send the message again PLUS the list of problems,
       and ask Grok to fix them. Try at most 2 times in total.
    7. Return the answer as a dict. If it is still wrong, add the problems under
       "_self_check_problems" so the tester can see them.
    This retry is what makes your helper an AGENT: it checks and fixes its own work.
    """
    training = load_training()
    library = load_library()
    instructions = build_instructions(training, library)
    model = training.get("model", "grok-4.7")

    answer = None
    errors = []
    current_message = message

    def _is_busy(exc):
        code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
        if isinstance(exc, urllib.error.HTTPError):
            code = exc.code
        text = str(exc).upper()
        return code == 429 or "429" in text or "RESOURCE_EXHAUSTED" in text

    def _fix_message(original, previous, error_list):
        previous_json = json.dumps(previous if isinstance(previous, dict) else {}, ensure_ascii=False, indent=2)
        error_lines = "\n".join("- " + str(e) for e in error_list)
        return (
            original
            + "\n\nYour previous answer was:\n"
            + previous_json
            + "\n\nPlease fix every error and reply with JSON only.\nErrors:\n"
            + error_lines
        )

    for attempt in range(2):
        try:
            text = call_gemini(instructions, current_message, model)
        except Exception as e:
            if _is_busy(e):
                return {"_self_check_problems": ["Grok is busy, try again later"]}
            if isinstance(answer, dict):
                out = dict(answer)
                out["_self_check_problems"] = [str(e)]
                return out
            return {"_self_check_problems": [str(e)]}

        try:
            parsed = parse_json(text)
        except ValueError as e:
            errors = [str(e)]
            if attempt == 0:
                current_message = _fix_message(message, answer or {}, errors)
                continue
            break

        answer = parsed
        errors = self_check(answer, training, library)
        if not errors:
            return answer
        if attempt == 0:
            current_message = _fix_message(message, answer, errors)

    result = dict(answer) if isinstance(answer, dict) else {}
    result["_self_check_problems"] = errors
    return result


# STEP 8: make this file runnable on its own:
#   python aneeqa_spot/agent.py "a test message"
# It should print the answer as nicely formatted JSON.
if __name__ == "__main__":
    import sys

    msg = sys.argv[1] if len(sys.argv) > 1 else ""
    print(json.dumps(run(msg), ensure_ascii=False, indent=2))
