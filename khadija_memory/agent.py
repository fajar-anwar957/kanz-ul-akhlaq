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

# STEP 0: imports, and find your folder (HERE) and the Gamist folder (ROOT).
#         Load the .env file from ROOT so GEMINI_API_KEY is available.
#         Test: python -c "import khadija_memory.agent"   (no error = done)


def load_training():
    """STEP 1: Open training.json (in your folder) and return it as a Python dict.

    Test: python -c "from khadija_memory.agent import load_training; print(load_training())"
    """
    raise NotImplementedError("Step 1 is not built yet")


def load_library():
    """STEP 2: Open shared/library.json (in the Gamist folder) and return it as a dict.

    Also make it easy to check names later, for example a set of all character ids.
    Test: print the list of worlds and characters.
    """
    raise NotImplementedError("Step 2 is not built yet")


def build_instructions(training, library):
    """STEP 3: Turn training.json (and the library) into ONE text for Gemini.

    Put these parts in order, each with a heading:
      WHO YOU ARE, YOUR JOB, RULES, SELF-CHECK, OUTPUT FORMAT, LIBRARY, EXAMPLES.
    Test: print the text and read it. Would a new teacher understand it?
    """
    raise NotImplementedError("Step 3 is not built yet")


def call_gemini(instructions, message, model):
    """STEP 4: Send the instructions and the message to Gemini. Return Gemini's text.

    Use the instructions as the system instruction, and ask for JSON output
    (response_mime_type "application/json").
    If you get a 429 (too many requests), wait a few seconds and try again.
    Test: call it with a tiny instruction like "Reply with {\"ok\": true}".
    """
    raise NotImplementedError("Step 4 is not built yet")


def parse_json(text):
    """STEP 5: Turn Gemini's text into a Python dict.

    Sometimes the text is wrapped in ```json ... ```. Remove that first.
    Test: parse_json('{"world": "home"}') must give {'world': 'home'}.
    """
    raise NotImplementedError("Step 5 is not built yet")


def self_check(output, training, library):
    """STEP 6: Check the answer BY CODE. Return a list of problems (empty list = perfect).

    Ideas (your PDF has the checks for YOUR agent):
      - every field in training["required_fields"] is there
      - every world, character, object and action name is in the library
      - the right number of items for the difficulty
    Test: give it a wrong answer on purpose. It must find the problem.
    """
    raise NotImplementedError("Step 6 is not built yet")


def run(message):
    """STEP 7: The agent itself. Do NOT rename this function.

    1. load training and library   2. build instructions   3. call Gemini
    4. parse JSON                   5. self-check
    6. If there are problems, send the message again PLUS the list of problems,
       and ask Gemini to fix them. Try at most 2 times in total.
    7. Return the answer as a dict. If it is still wrong, add the problems under
       "_self_check_problems" so the tester can see them.
    This retry is what makes your helper an AGENT: it checks and fixes its own work.
    """
    raise NotImplementedError("Step 7 is not built yet")


# STEP 8: make this file runnable on its own:
#   python khadija_memory/agent.py "a test message"
# It should print the answer as nicely formatted JSON.
