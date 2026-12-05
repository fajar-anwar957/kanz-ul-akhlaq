# Minimal version, to be improved by owner.
"""
Coach agent (Fajar).

Looks at a child profile / parent advice / recent games and returns today's plan.
Uses the shared Gamist LLM client, with light rule checks in code.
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

ACTIVITY_TO_AGENT = {
    "action": "action",
    "spot": "spot",
    "quest": "quest",
}
VALID_ACTIVITIES = set(ACTIVITY_TO_AGENT)
VALID_DIFFICULTIES = {"easy", "medium", "hard"}
SHAME_WORDS = ("lazy", "stupid", "bad child", "shame", "failed", "worse than")


def load_training():
    with (HERE / "training.json").open(encoding="utf-8") as f:
        return json.load(f)


def load_library():
    with (ROOT / "shared" / "library.json").open(encoding="utf-8") as f:
        data = json.load(f)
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

LIBRARY VALUES (value_focus must be one of these)
{sorted(library['value_ids'])}

activity_type must be one of: action, spot, quest
difficulty must be one of: easy, medium, hard
agents_to_call must start with "story", then exactly one of: action, spot, quest
used_parent_advice and tell_parent must be booleans
reason must be one kind sentence for the parent (never shame the child)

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

    if not str(output.get("child_id", "")).strip():
        problems.append("child_id must be a non-empty string.")

    value = output.get("value_focus")
    if value not in library["value_ids"]:
        problems.append(f"value_focus not in library: {value}")

    activity = output.get("activity_type")
    if activity not in VALID_ACTIVITIES:
        problems.append("activity_type must be action, spot or quest.")

    difficulty = output.get("difficulty")
    if difficulty not in VALID_DIFFICULTIES:
        problems.append("difficulty must be easy, medium or hard.")

    agents = output.get("agents_to_call")
    if not isinstance(agents, list) or len(agents) != 2:
        problems.append("agents_to_call must be a list of length 2.")
    else:
        if agents[0] != "story":
            problems.append("agents_to_call must start with story.")
        expected = ACTIVITY_TO_AGENT.get(activity)
        if expected and agents[1] != expected:
            problems.append(f"agents_to_call second item must match activity_type ({expected}).")

    for flag in ("used_parent_advice", "tell_parent"):
        if not isinstance(output.get(flag), bool):
            problems.append(f"{flag} must be a boolean.")

    reason = str(output.get("reason", "")).strip()
    if not reason:
        problems.append("reason must be a non-empty string.")
    lower = reason.lower()
    for word in SHAME_WORDS:
        if word in lower:
            problems.append(f"reason must not shame the child (found: {word}).")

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
                agent_name="fajar_coach",
                temperature=0.2,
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
        raise SystemExit('Usage: python fajar_coach/agent.py "a test message"')
    print(json.dumps(run(" ".join(sys.argv[1:])), ensure_ascii=False, indent=2))
