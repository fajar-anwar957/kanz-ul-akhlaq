"""
agent.py: YOUR agent. You build this file yourself, one step at a time.

Rules for this file:
- Keep the function names below exactly as they are. Fajar's test_agent.py and
  adapter.py call run(message), so that name must never change.
- Build ONE step, test it, then go to the next step.
- Your API key is read from the .env file in the Gamist folder. Never write it here.

Libraries you will need (already in requirements.txt):
  json, os, re, time, pathlib.Path, dotenv.load_dotenv, google.genai, google.genai.types

Your folder is the folder this file is in. The Gamist folder is one level up.
"""

import json
import os
import re
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

# STEP 0: imports, and find your folder (HERE) and the Gamist folder (ROOT).
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
load_dotenv(ROOT / ".env")


def load_training():
    """STEP 1: Open training.json (in your folder) and return it as a Python dict."""
    path = HERE / "training.json"
    return json.loads(path.read_text(encoding="utf-8"))


def load_library():
    """STEP 2: Open shared/library.json (in the Gamist folder) and return it as a dict."""
    path = ROOT / "shared" / "library.json"
    library = json.loads(path.read_text(encoding="utf-8"))
    library["_world_ids"] = {w["id"] for w in library["worlds"]}
    library["_character_ids"] = {c["id"] for c in library["characters"]}
    library["_object_ids"] = {o["id"] for o in library["objects"]}
    library["_action_ids"] = {a["id"] for a in library["actions"]}
    library["_value_ids"] = set(library["values"])
    library["_animation_ids"] = set(library["animations"])
    return library


def build_instructions(training, library):
    """STEP 3: Turn training.json (and the library) into ONE text for Gemini."""
    rules = "\n".join(f"- {r}" for r in training.get("rules", []))
    self_check = "\n".join(f"- {c}" for c in training.get("self_check", []))
    output_format = json.dumps(training.get("output_format", {}), ensure_ascii=False, indent=2)

    worlds = ", ".join(w["id"] for w in library["worlds"])
    characters = ", ".join(c["id"] for c in library["characters"])
    objects = ", ".join(o["id"] for o in library["objects"])
    values = ", ".join(library["values"])

    examples_parts = []
    for i, ex in enumerate(training.get("examples", []), start=1):
        examples_parts.append(
            f"Example {i} input:\n{ex['input']}\n"
            f"Example {i} output:\n{json.dumps(ex['output'], ensure_ascii=False, indent=2)}"
        )
    examples = "\n\n".join(examples_parts)

    return f"""
WHO YOU ARE
{training.get('who_you_are', '')}

YOUR JOB
{training.get('your_job', '')}

RULES
{rules}

SELF-CHECK
Before you answer, make sure:
{self_check}

OUTPUT FORMAT
Return ONLY valid JSON matching this shape (story is null when needs_human is true):
{output_format}

LIBRARY
Values you may use: {values}
Worlds you may use: {worlds}
Characters you may use: {characters}
Objects you may use: {objects}

EXAMPLES
{examples}
""".strip()


# Free-tier limits are per model. If one model is exhausted, try the next.
FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
    "gemini-2.5-flash",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
]


def call_gemini(instructions, message, model):
    """STEP 4: Send the instructions and the message to Gemini. Return Gemini's text."""
    from google import genai
    from google.genai import types

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is missing. Add it to the Gamist .env file.")

    models_to_try = [model] + [m for m in FALLBACK_MODELS if m != model]
    client = genai.Client(api_key=api_key)
    last_error = None

    for current_model in models_to_try:
        for attempt in range(3):
            try:
                reply = client.models.generate_content(
                    model=current_model,
                    contents=message,
                    config=types.GenerateContentConfig(
                        system_instruction=instructions,
                        response_mime_type="application/json",
                    ),
                )
                return reply.text or ""
            except Exception as e:
                last_error = e
                text = str(e).lower()
                daily_quota_gone = (
                    "429" in text
                    and ("per day" in text or "freetier" in text or "quota" in text)
                )
                busy_or_rate = (
                    "429" in text
                    or "resource_exhausted" in text
                    or "503" in text
                    or "unavailable" in text
                    or "high demand" in text
                )
                if daily_quota_gone:
                    break  # try next model
                if busy_or_rate:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise

    raise RuntimeError(
        "Gemini is unavailable or free-tier quota is used up for the models we tried. "
        "Wait a few minutes and try again, or create a new Google AI Studio project/key. "
        f"Last error: {last_error}"
    )


def parse_json(text):
    """STEP 5: Turn Gemini's text into a Python dict."""
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


def self_check(output, training, library):
    """STEP 6: Check the answer BY CODE. Return a list of problems (empty list = perfect)."""
    problems = []

    if not isinstance(output, dict):
        return ["Output is not a JSON object."]

    for field in training.get("required_fields", []):
        if field not in output:
            problems.append(f"Missing required field: {field}")

    if problems:
        return problems

    languages = training.get("valid_languages", ["en", "ur", "roman_ur", "ar"])
    if output.get("language") not in languages:
        problems.append(f"language must be one of {languages}.")

    if not isinstance(output.get("needs_human"), bool):
        problems.append("needs_human must be true or false.")

    concerns = output.get("concerns")
    if not isinstance(concerns, list) or not concerns or not all(isinstance(c, str) and c.strip() for c in concerns):
        problems.append("concerns must be a non-empty list of strings.")

    value_tags = output.get("value_tags")
    if not isinstance(value_tags, list):
        problems.append("value_tags must be a list.")
    else:
        for v in value_tags:
            if v not in library["_value_ids"]:
                problems.append(f"Unknown value_tag: {v}")

    story = output.get("story")
    needs_human = output.get("needs_human")

    if needs_human is True:
        if story is not None:
            problems.append("When needs_human is true, story must be null.")
        return problems

    if needs_human is False and story is None:
        problems.append("When needs_human is false, story must not be null.")
        return problems

    if not isinstance(story, dict):
        problems.append("story must be an object when needs_human is false.")
        return problems

    for field in training.get("story_required_fields", []):
        if field not in story:
            problems.append(f"Missing story field: {field}")

    if "value" in story and story["value"] not in library["_value_ids"]:
        problems.append(f"Unknown story.value: {story.get('value')}")

    if "world" in story and story["world"] not in library["_world_ids"]:
        problems.append(f"Unknown story.world: {story.get('world')}")

    characters = story.get("characters")
    if not isinstance(characters, list) or not characters:
        problems.append("story.characters must be a non-empty list.")
    else:
        if "hero" not in characters:
            problems.append("story.characters must include hero.")
        for c in characters:
            if c not in library["_character_ids"]:
                problems.append(f"Unknown character: {c}")

    objects = story.get("objects")
    if not isinstance(objects, list):
        problems.append("story.objects must be a list.")
    else:
        for o in objects:
            if o not in library["_object_ids"]:
                problems.append(f"Unknown object: {o}")

    for text_field in ("title", "problem", "good_path", "gentle_wrong_path", "moral_in_one_line"):
        if text_field in story and (not isinstance(story[text_field], str) or not story[text_field].strip()):
            problems.append(f"story.{text_field} must be a non-empty string.")

    return problems


def run(message):
    """STEP 7: The agent itself. Do NOT rename this function."""
    training = load_training()
    library = load_library()
    instructions = build_instructions(training, library)
    model = training.get("model", "gemini-4-hydrogen")

    text = call_gemini(instructions, message, model)
    output = parse_json(text)
    problems = self_check(output, training, library)

    if problems:
        fix_message = (
            f"Parent message:\n{message}\n\n"
            f"Your previous JSON had these problems:\n"
            + "\n".join(f"- {p}" for p in problems)
            + "\n\nReturn corrected JSON only. Fix every problem."
        )
        text = call_gemini(instructions, fix_message, model)
        output = parse_json(text)
        problems = self_check(output, training, library)

    if problems:
        if not isinstance(output, dict):
            output = {}
        output["_self_check_problems"] = problems
    return output


# STEP 8: make this file runnable on its own
if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit('Usage: python ayesha_story/agent.py "a test message"')
    result = run(" ".join(sys.argv[1:]))
    print(json.dumps(result, ensure_ascii=False, indent=2))
