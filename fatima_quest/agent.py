"""
agent.py: YOUR agent. You build this file yourself, one step at a time.

Rules for this file:
- Keep the function names below exactly as they are. Fajar's test_agent.py and
  adapter.py call run(message), so that name must never change.
- Build ONE step, test it, then go to the next step.
- Your API key is read from the .env file in the Gamist folder. Never write it here.

Libraries you will need (already in requirements.txt):
  json, os, re, time, pathlib.Path, dotenv.load_dotenv, openai

Your folder is the folder this file is in. The Gamist folder is one level up.
"""

# STEP 0: imports, and find your folder (HERE) and the Gamist folder (ROOT).
#         Load the .env file from ROOT so XAI_API_KEY is available.
#         Test: python -c "import fatima_quest.agent"   (no error = done)

import json
import os
import time
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
load_dotenv(ROOT / ".env")


def load_training():
    """STEP 1: Open training.json (in your folder) and return it as a Python dict.

    Test: python -c "from fatima_quest.agent import load_training; print(load_training())"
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
        library = json.load(f)
    library["world_ids"] = {item["id"] for item in library["worlds"]}
    library["character_ids"] = {item["id"] for item in library["characters"]}
    library["object_ids"] = {item["id"] for item in library["objects"]}
    library["action_ids"] = {item["id"] for item in library["actions"]}
    library["mood_ids"] = set(library["animations"])
    return library


def build_instructions(training, library):
    """STEP 3: Turn training.json (and the library) into ONE text for Grok.

    Put these parts in order, each with a heading:
      WHO YOU ARE, YOUR JOB, RULES, SELF-CHECK, OUTPUT FORMAT, LIBRARY, EXAMPLES.
    Test: print the text and read it. Would a new teacher understand it?
    """
    library_for_prompt = {
        "values": library["values"],
        "worlds": library["worlds"],
        "characters": library["characters"],
        "objects": library["objects"],
        "actions": library["actions"],
        "animations": library["animations"],
        "rewards": library["rewards"],
    }

    parts = [
        "WHO YOU ARE",
        training["who_you_are"],
        "",
        "YOUR JOB",
        training["your_job"],
        "",
        "RULES",
    ]
    parts.extend(f"- {rule}" for rule in training["rules"])
    parts.extend(["", "SELF-CHECK"])
    parts.extend(f"- {item}" for item in training["self_check"])
    parts.extend(
        [
            "",
            "OUTPUT FORMAT",
            json.dumps(training["output_format"], indent=2, ensure_ascii=False),
            "",
            "LIBRARY",
            json.dumps(library_for_prompt, indent=2, ensure_ascii=False),
            "",
            "EXAMPLES",
        ]
    )
    for example in training["examples"]:
        parts.append("Input:")
        parts.append(example["input"])
        parts.append("Output:")
        parts.append(json.dumps(example["output"], indent=2, ensure_ascii=False))
        parts.append("")

    return "\n".join(parts).strip() + "\n"


def call_gemini(instructions, message, model):
    """STEP 4: Send the instructions and the message to Grok. Return Grok's text.

    Use the openai client with xAI base_url, system+user messages, and
    response_format json_object. If you get a 429, wait and try again.
    Test: call it with a tiny instruction like "Reply with {\"ok\": true}".
    """
    client = OpenAI(
        api_key=os.environ.get("XAI_API_KEY"),
        base_url="https://api.x.ai/v1",
    )
    while True:
        try:
            reply = client.chat.completions.create(
                model=model,
                messages=[
                    {"role": "system", "content": instructions},
                    {"role": "user", "content": message},
                ],
                response_format={"type": "json_object"},
            )
            return reply.choices[0].message.content
        except Exception as e:
            status = getattr(e, "status_code", None)
            if status is None:
                status = getattr(e, "status", None)
            if status == 429 or "429" in str(e):
                time.sleep(5)
                continue
            raise


def parse_json(text):
    """STEP 5: Turn Grok's text into a Python dict.

    Sometimes the text is wrapped in ```json ... ```. Remove that first.
    Test: parse_json('{"world": "home"}') must give {'world': 'home'}.
    """
    cleaned = text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return json.loads(cleaned)


def self_check(output, training, library):
    """STEP 6: Check the answer BY CODE. Return a list of problems (empty list = perfect).

    Ideas (your PDF has the checks for YOUR agent):
      - every field in training["required_fields"] is there
      - every world, character, object and action name is in the library
      - the right number of items for the difficulty
    Test: give it a wrong answer on purpose. It must find the problem.
    """
    problems = []
    if not isinstance(output, dict):
        return ["Output is not a JSON object."]

    for field in training["required_fields"]:
        if field not in output:
            problems.append(f"Missing required field: {field}")

    world = output.get("world")
    if world is not None and world not in library["world_ids"]:
        problems.append(f"World not in library: {world}")

    known_targets = library["character_ids"] | library["object_ids"]

    characters = output.get("characters")
    if characters is not None:
        if not isinstance(characters, list):
            problems.append("characters must be a list.")
        else:
            for character in characters:
                if not isinstance(character, dict):
                    problems.append("Each character must be an object.")
                    continue
                char_id = character.get("id")
                if char_id not in library["character_ids"]:
                    problems.append(f"Character not in library: {char_id}")
                mood = character.get("mood")
                if mood is not None and mood not in library["mood_ids"]:
                    problems.append(f"Mood not in library: {mood}")

    objects = output.get("objects")
    if objects is not None:
        if not isinstance(objects, list):
            problems.append("objects must be a list.")
        else:
            for obj in objects:
                if not isinstance(obj, dict):
                    problems.append("Each object must be an object.")
                    continue
                obj_id = obj.get("id")
                if obj_id not in library["object_ids"]:
                    problems.append(f"Object not in library: {obj_id}")

    steps = output.get("steps")
    step_nos = set()
    if steps is not None:
        if not isinstance(steps, list):
            problems.append("steps must be a list.")
        else:
            count = len(steps)
            if count < 3 or count > 5:
                problems.append(f"Need 3 to 5 steps, got {count}.")
            for step in steps:
                if not isinstance(step, dict):
                    problems.append("Each step must be an object.")
                    continue
                step_no = step.get("step_no")
                if step_no is not None:
                    step_nos.add(step_no)
                action = step.get("action")
                if action is not None and action not in library["action_ids"]:
                    problems.append(f"Action not in library: {action}")
                target = step.get("target")
                if target is not None and target not in known_targets:
                    problems.append(f"Target not in library: {target}")

    choice_point = output.get("choice_point")
    if choice_point is not None:
        if not isinstance(choice_point, dict):
            problems.append("choice_point must be an object.")
        else:
            if "kind_choice" not in choice_point or "unkind_choice" not in choice_point:
                problems.append(
                    "choice_point must have both kind_choice and unkind_choice."
                )
            for key in ("kind_choice", "unkind_choice"):
                choice = choice_point.get(key)
                if choice is None:
                    continue
                if not isinstance(choice, dict):
                    problems.append(f"{key} must be an object.")
                    continue
                action = choice.get("action")
                if action is not None and action not in library["action_ids"]:
                    problems.append(f"{key} action not in library: {action}")
                target = choice.get("target")
                if target is not None and target not in known_targets:
                    problems.append(f"{key} target not in library: {target}")
            choice_step = choice_point.get("step_no")
            if choice_step is not None and step_nos and choice_step not in step_nos:
                problems.append(
                    f"choice_point.step_no {choice_step} is not in steps."
                )

    repair_step = output.get("repair_step")
    if repair_step is not None:
        if not isinstance(repair_step, dict):
            problems.append("repair_step must be an object.")
        else:
            if repair_step.get("action") != "say_sorry":
                problems.append("repair_step action must be say_sorry.")
            target = repair_step.get("target")
            if target is not None and target not in known_targets:
                problems.append(f"repair_step target not in library: {target}")

    endings = output.get("endings")
    if endings is not None:
        if not isinstance(endings, dict):
            problems.append("endings must be an object.")
        else:
            if "kind" not in endings:
                problems.append("Missing endings.kind.")
            if "unkind" not in endings:
                problems.append("Missing endings.unkind.")

    return problems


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
    model = training["model"]

    current_message = message
    output = None
    problems = []

    for _ in range(2):
        text = call_gemini(instructions, current_message, model)
        output = parse_json(text)
        problems = self_check(output, training, library)
        if not problems:
            return output
        current_message = (
            message
            + "\n\nYour previous answer had these problems. Fix them and reply with JSON only:\n"
            + "\n".join(f"- {p}" for p in problems)
        )

    if isinstance(output, dict) and problems:
        output["_self_check_problems"] = problems
    return output


# STEP 8: make this file runnable on its own:
#   python fatima_quest/agent.py "a test message"
# It should print the answer as nicely formatted JSON.
