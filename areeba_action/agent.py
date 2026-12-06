"""
agent.py: YOUR agent. You build this file yourself, one step at a time.

Rules for this file:
- Keep the function names below exactly as they are. Fajar's test_agent.py and
  adapter.py call run(message), so that name must never change.
- Build ONE step, test it, then go to the next step.
- Your API key is read from the .env file in the Gamist folder. Never write it here.

Libraries you will need (already in requirements.txt):
  json, os, re, time, urllib, pathlib.Path, dotenv.load_dotenv

Your folder is the folder this file is in. The Gamist folder is one level up.
"""

# STEP 0: imports, and find your folder (HERE) and the Gamist folder (ROOT).
#         Load the .env file from ROOT so GROQ_API_KEY is available.
#         Test: python -c "import areeba_action.agent"   (no error = done)
import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
load_dotenv(ROOT / ".env")

ALLOWED_MOODS = {
    "idle",
    "happy",
    "sad",
    "worried",
    "scared",
    "tired",
    "shy",
    "upset",
    "surprised",
    "lonely",
}

UNSAFE_WORDS = [
    "bully",
    "bullies",
    "bullying",
    "push",
    "pushes",
    "hit",
    "hits",
    "fight",
    "fighting",
    "injured",
    "injury",
    "hurt",
    "bleed",
    "blood",
    "scrape",
    "scraped",
    "fell",
    "falls",
    "falling",
    "laugh",
    "laughs",
    "laughing",
    "tease",
    "teasing",
    "bandage",
]

BROKEN_GLASS_ACTIONS = {"pick_up", "clean", "tidy", "carry"}

GOOD_DEED_AS_WRONG = {
    "wait_turn",
    "share",
    "help",
    "comfort",
    "say_sorry",
    "apologize",
    "tell_truth",
    "pick_up",
    "clean",
    "thank",
    "be_patient",
}


# Read difficulty from the last word of the child input; strip it from the story.
def parse_story_and_difficulty(message):
    text = (message or "").strip()
    if not text:
        return "", "easy"
    words = text.split()
    last = re.sub(r"[^\w]+$", "", words[-1]).lower()
    if last in ("easy", "medium", "hard"):
        return " ".join(words[:-1]).strip(), last
    return text, "easy"


# Open training.json in this folder and return it as a dict.
def load_training():
    """STEP 1: Open training.json (in your folder) and return it as a Python dict.

    Test: python -c "from areeba_action.agent import load_training; print(load_training())"
    """
    with open(HERE / "training.json", encoding="utf-8") as f:
        return json.load(f)


# Open shared/library.json (read only). Kept for compatibility; cast is used for names.
def load_library():
    """STEP 2: Open shared/library.json (in the Gamist folder) and return it as a dict.

    Also make it easy to check names later, for example a set of all character ids.
    Test: print the list of worlds and characters.
    """
    with open(ROOT / "shared" / "library.json", encoding="utf-8") as f:
        library = json.load(f)
    library["world_ids"] = {w["id"] for w in library["worlds"]}
    library["character_ids"] = {c["id"] for c in library["characters"]}
    library["object_ids"] = {o["id"] for o in library["objects"]}
    library["action_ids"] = {a["id"] for a in library["actions"]}
    return library


# Allowed worlds and character ids from the cast (hero_yusuf / hero_mariyam, never "hero").
def cast_allowed(training):
    cast = training["cast"]
    world_ids = set(cast["places"])
    character_ids = {c["id"] for c in cast["characters"]}
    character_ids.discard("hero")
    return world_ids, character_ids


# Build one instruction text for Grok from training, cast, story, difficulty and hero.
def build_instructions(training, library, story, difficulty, hero_id):
    """STEP 3: Turn training.json (and the library) into ONE text for Gemini.

    Put these parts in order, each with a heading:
      WHO YOU ARE, YOUR JOB, RULES, SELF-CHECK, OUTPUT FORMAT, LIBRARY, EXAMPLES.
    Test: print the text and read it. Would a new teacher understand it?
    """
    counts = {
        "easy": (2, 1),
        "medium": (3, 2),
        "hard": (4, 3),
    }
    good_n, wrong_n = counts.get(difficulty, counts["easy"])
    world_ids, character_ids = cast_allowed(training)
    best_friend = "bilal" if hero_id == "hero_yusuf" else "hiba"
    other_hero = "hero_mariyam" if hero_id == "hero_yusuf" else "hero_yusuf"
    cast = training["cast"]
    cast_people = "\n".join(
        f"- {c['id']}: {c['name']} (age {c['age']}) — {c['personality']}"
        for c in cast["characters"]
    )
    cast_places = ", ".join(cast["places"])
    cast_rules = "\n".join(f"- {r}" for r in cast["cast_rules"])
    rules = "\n".join(f"- {r}" for r in training["rules"])
    return "\n".join(
        [
            "WHO YOU ARE",
            training["who_you_are"],
            "",
            "YOUR JOB",
            training["your_job"],
            "",
            "RULES",
            rules,
            "",
            "CAST",
            "Characters:",
            cast_people,
            f"Places: {cast_places}",
            "Cast rules:",
            cast_rules,
            f"Allowed character ids: {', '.join(sorted(character_ids))}",
            f"Allowed world ids: {', '.join(sorted(world_ids))}",
            "Objects may be any simple lowercase id the story needs, not a character name.",
            f"This game's hero id is {hero_id} (always at centre). Do not use id hero.",
            f"Best friend for this hero is {best_friend}.",
            f"Do not include the other hero {other_hero} in the recipe.",
            "",
            "OUTPUT FORMAT",
            json.dumps(training["output_format"], indent=2),
            "",
            "EXAMPLES",
            json.dumps(training["examples"], indent=2),
            "",
            "THIS REQUEST",
            f"difficulty: {difficulty}",
            f"hero_id: {hero_id}",
            f"best_friend: {best_friend}",
            f"Use exactly {good_n} good actions and {wrong_n} tempting wrong actions.",
            f"story: {story}",
            "",
            "Reply with JSON only.",
        ]
    )

# Read "try again in X" from a Groq error (seconds or milliseconds).
def _retry_wait_seconds(text):
    match = re.search(r"try again in\s+(\d+(?:\.\d+)?)\s*(ms|s)\b", text, re.I)
    if not match:
        return None
    value = float(match.group(1))
    return value / 1000.0 if match.group(2).lower() == "ms" else value


# Send instructions to Groq and return the reply text. Never print the key.
def call_gemini(instructions):
    """STEP 4: Send the instructions and the message to Groq. Return Groq's text.

    Ask for JSON output. If you get a 429 (too many requests), wait and try again.
    Test: call it with a tiny instruction like "Reply with {\"ok\": true}".
    """
    model = load_training()["model"]
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise RuntimeError("No Groq API key is set. Add GROQ_API_KEY to the Gamist .env file.")

    payload = json.dumps({
        "model": model,
        "messages": [{"role": "user", "content": instructions}],
        "response_format": {"type": "json_object"},
    }).encode("utf-8")
    last_error = None

    for attempt in range(3):
        req = urllib.request.Request(
            "https://api.groq.com/openai/v1/chat/completions",
            data=payload,
            headers={
                "Authorization": "Bearer " + key,
                "Content-Type": "application/json",
                "User-Agent": "areeba-action/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                body = json.loads(resp.read().decode("utf-8"))
            return body["choices"][0]["message"]["content"]
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", errors="replace")
            last_error = e
            if e.code == 429:
                if re.search(r"per\s*day|\bTPD\b", detail, re.I):
                    raise RuntimeError(
                        "Daily Groq limit is reached. Try again tomorrow."
                    ) from e
                if attempt >= 2:
                    raise RuntimeError(
                        f"Groq API error {e.code}: {detail[:300]}"
                    ) from e
                wait = _retry_wait_seconds(detail)
                if wait is None:
                    wait = 5
                time.sleep(wait + 3)
                continue
            if e.code == 503 and attempt < 2:
                time.sleep(5)
                continue
            raise RuntimeError(f"Groq API error {e.code}: {detail[:300]}") from e
        except urllib.error.URLError as e:
            last_error = e
            if attempt < 2:
                time.sleep(3)
                continue
            raise RuntimeError("Could not reach the Groq API.") from e

    raise RuntimeError("Groq API is busy. Try again in a moment.") from last_error


# Turn Gemini text into a dict; strip ```json fences if present.
def parse_json(text):
    """STEP 5: Turn Gemini's text into a Python dict.

    Sometimes the text is wrapped in ```json ... ```. Remove that first.
    Test: parse_json('{"world": "home"}') must give {'world': 'home'}.
    """
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError as e:
        raise ValueError(f"Reply is not valid JSON: {e}") from e


# Check a game recipe by code against the cast and chosen hero; return problems.
def self_check(result, library, difficulty, hero_id):
    """STEP 6: Check the answer BY CODE. Return a list of problems (empty list = perfect).

    Ideas (your PDF has the checks for YOUR agent):
      - every field in training["required_fields"] is there
      - every world, character, object and action name is in the library
      - the right number of items for the difficulty
    Test: give it a wrong answer on purpose. It must find the problem.
    """
    problems = []
    training = load_training()
    world_ids, character_ids = cast_allowed(training)
    places_ok = {"centre", "left", "right", "front", "back"}
    counts = {"easy": (2, 1), "medium": (3, 2), "hard": (4, 3)}
    other_hero = "hero_mariyam" if hero_id == "hero_yusuf" else "hero_yusuf"

    for field in training["required_fields"]:
        if field not in result:
            problems.append(f"missing field: {field}")

    if result.get("difficulty") != difficulty:
        problems.append(
            f"difficulty is {result.get('difficulty')} but input asked for {difficulty}"
        )

    if result.get("world") not in world_ids:
        problems.append(f"world not in cast: {result.get('world')}")

    characters = result.get("characters") or []
    objects = result.get("objects") or []
    hero = None
    ids_seen = set()
    place_owner = {}
    for ch in characters:
        cid = ch.get("id")
        ids_seen.add(cid)
        if cid not in character_ids:
            problems.append(f"character not in cast: {cid}")
        place = ch.get("place")
        if place not in places_ok:
            problems.append(f"bad place for {cid}: {place}")
        mood = ch.get("mood")
        if mood not in ALLOWED_MOODS:
            problems.append(f"mood not allowed: {mood}")
        if place in place_owner:
            print(
                f"soft warning: {cid} and {place_owner[place]} are at the same place {place}"
            )
        else:
            place_owner[place] = cid
        if cid == hero_id:
            hero = ch
    if hero is None:
        problems.append(f"chosen hero {hero_id} is missing")
        if hero_id == "hero_yusuf":
            problems.append("hero_yusuf must exist and be at place centre")
    elif hero.get("place") != "centre":
        problems.append(f"{hero_id} must be at place centre")
        if hero_id == "hero_yusuf":
            problems.append("hero_yusuf must exist and be at place centre")
    if other_hero in ids_seen:
        problems.append(f"other hero {other_hero} must not be in the recipe")

    for obj in objects:
        oid = obj.get("id")
        place = obj.get("place")
        if place not in places_ok:
            problems.append(f"bad place for {oid}: {place}")

    good_n, wrong_n = counts.get(difficulty, (2, 1))
    good = result.get("good_actions") or []
    wrong = result.get("tempting_wrong_actions") or []
    if len(good) != good_n:
        problems.append(f"need {good_n} good actions, got {len(good)}")
    if len(wrong) != wrong_n:
        problems.append(f"need {wrong_n} tempting wrong actions, got {len(wrong)}")

    points = sum(a.get("points", 0) for a in good)
    if points != result.get("max_points"):
        problems.append(f"points {points} do not add up to max_points {result.get('max_points')}")

    summary = (result.get("summary") or "").strip()
    sentences = [s.strip() for s in re.split(r"[.!?]+", summary) if s.strip()]
    if len(sentences) not in (2, 3):
        problems.append(f"summary must have 2 or 3 sentences, got {len(sentences)}")

    scene_ids = {c.get("id") for c in characters if c.get("id")}
    object_ids = {o.get("id") for o in objects if o.get("id")}
    valid_targets = scene_ids | object_ids

    for action in wrong:
        consequence = action.get("consequence") or ""
        for cid in character_ids:
            if re.search(rf"\b{re.escape(cid)}\b", consequence, re.I):
                if cid not in scene_ids:
                    problems.append(
                        f"consequence names {cid} who is not in the scene"
                    )

    for action in good + wrong:
        target = action.get("target")
        if target not in valid_targets:
            problems.append(f"target not in scene: {target}")

    for action in wrong:
        act = str(action.get("action") or "").lower()
        if act in GOOD_DEED_AS_WRONG:
            problems.append(f"wrong action is a good deed: {act}")

    wrong_names = [a.get("action") for a in wrong]
    if len(wrong_names) != len(set(wrong_names)):
        problems.append("wrong actions must not repeat the same action name")
    wrong_pairs = [(a.get("action"), a.get("consequence")) for a in wrong]
    if len(wrong_pairs) != len(set(wrong_pairs)):
        problems.append("wrong actions must not repeat the same action and consequence")

    for action in good:
        act = str(action.get("action") or "").lower()
        target = str(action.get("target") or "")
        if act in BROKEN_GLASS_ACTIONS and "broken" in target.lower():
            problems.append(
                f"child must not {act} broken glass or broken objects: {target}"
            )

    scan_parts = [
        summary,
        result.get("situation_text") or "",
    ]
    for action in good + wrong:
        scan_parts.append(str(action.get("action") or ""))
        scan_parts.append(str(action.get("target") or ""))
        scan_parts.append(str(action.get("consequence") or ""))
    scan_text = " ".join(scan_parts).lower()
    for word in UNSAFE_WORDS:
        if re.search(rf"\b{re.escape(word)}\b", scan_text):
            problems.append(f"unsafe word: {word}")

    return problems


# Run the agent: call Gemini, check the JSON, and fix up to 2 times.
def run(message, difficulty=None, hero_id="hero_yusuf"):
    """STEP 7: The agent itself. Do NOT rename this function.

    1. load training and library   2. build instructions   3. call Gemini
    4. parse JSON                   5. self-check
    6. If there are problems, send the message again PLUS the list of problems,
       and ask Gemini to fix them. Try at most 2 times in total.
    7. Return the answer as a dict. If it is still wrong, add the problems under
       "_self_check_problems" so the tester can see them.
    This retry is what makes your helper an AGENT: it checks and fixes its own work.
    """
    story, difficulty = parse_story_and_difficulty(message)
    training = load_training()
    library = load_library()
    instructions = build_instructions(training, library, story, difficulty, hero_id)
    reply = call_gemini(instructions)
    result = {}
    problems = []

    for fix in range(3):
        try:
            result = parse_json(reply)
            problems = self_check(result, library, difficulty, hero_id)
        except ValueError as e:
            result = {}
            problems = [str(e)]
        if not problems:
            return result
        if fix == 2:
            break
        reply = call_gemini(
            "Problems to fix:\n- "
            + "\n- ".join(problems)
            + "\n\nReply with fixed JSON only.\n\n"
            + instructions
        )

    result["_self_check_problems"] = problems
    return result


# STEP 8: make this file runnable on its own:
#   python areeba_action/agent.py "a test message"
# It should print the answer as nicely formatted JSON.
