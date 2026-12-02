"""
router.py: decides which agent should answer a message. (Fajar's file.)

It asks Gemini to pick one agent, using each agent's job from its training.json.
If Gemini is not available, it falls back to simple keyword rules.
"""

import json
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

AGENT_FOLDERS = ["fajar_coach", "ayesha_story", "areeba_action", "aneeqa_spot", "fatima_quest", "khadija_memory"]


def agent_cards():
    cards = {}
    for folder in AGENT_FOLDERS:
        p = ROOT / folder / "training.json"
        if p.exists():
            t = json.loads(p.read_text(encoding="utf-8"))
            cards[folder] = f"{t['agent_name']}: {t['your_job']}"
    return cards


# Start a message with one of these words to send it straight to that agent:
START_WORDS = {"coach": "fajar_coach", "story": "ayesha_story", "parent": "ayesha_story",
               "action": "areeba_action", "spot": "aneeqa_spot", "quest": "fatima_quest",
               "score": "khadija_memory", "report": "khadija_memory"}


def keyword_route(message):
    m = message.lower()
    first = m.split(".")[0].split(":")[0].split()[0] if m.split() else ""
    if first in START_WORDS:
        return START_WORDS[first]
    if m.startswith("report") or "play log" in m:
        return "khadija_memory"
    if "event:" in m or "new_day" in m:
        return "fajar_coach"
    if "difficulty" in m:
        if "quest" in m or "mission" in m:
            return "fatima_quest"
        if "spot" in m or "find" in m or "problem" in m:
            return "aneeqa_spot"
        return "areeba_action"
    return "ayesha_story"


def route(message):
    first = message.lower().split()[0].strip(".:") if message.split() else ""
    if first in START_WORDS:            # a start word always wins
        return START_WORDS[first]
    cards = agent_cards()
    key = os.environ.get("GEMINI_API_KEY")
    if not key or not cards:
        return keyword_route(message)
    try:
        from google import genai
        from google.genai import types
        client = genai.Client(api_key=key)
        prompt = ("Pick the ONE agent that should handle this message. Reply as JSON: {\"agent\": \"folder_name\"}.\n\nAGENTS:\n"
                  + "\n".join(f"- {k}: {v}" for k, v in cards.items()) + f"\n\nMESSAGE:\n{message}")
        reply = client.models.generate_content(
            model="gemini-4-hydrogen", contents=prompt,
            config=types.GenerateContentConfig(response_mime_type="application/json"))
        agent = json.loads(reply.text).get("agent")
        return agent if agent in cards else keyword_route(message)
    except Exception:
        return keyword_route(message)
