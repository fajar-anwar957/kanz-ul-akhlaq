"""Build / refresh Team agents status for the Review page (tests + sample)."""

from __future__ import annotations

import importlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

OUT = ROOT / "output" / "team_agents_status.json"

TEAM = [
    {
        "id": "fajar_coach",
        "owner": "Fajar",
        "job": "Plans today's value, why (from profile, memory, parent goals) and difficulty",
        "sample_input": (
            "Child c001, Sara, age 7. Values to work on: sharing. "
            "Last games: action sharing 3/10. Parent advice: none. Event: new_day."
        ),
    },
    {
        "id": "ayesha_story",
        "owner": "Ayesha",
        "job": "Turns parent input into story needs and drafts the story idea",
        "sample_input": (
            "Child: Omar, age 5. Parent wrote: Omar broke a glass yesterday and said the cat did it."
        ),
    },
    {
        "id": "fatima_quest",
        "owner": "Fatima",
        "job": "Builds the episode's main goal as a chain of steps with one moral choice",
        "sample_input": (
            "Difficulty: easy. Story: The Lost Purse. World: park. "
            "Characters: hero, elderly_neighbour. Objects: purse, coins, bench. "
            "The old neighbour lost her purse near the bench. Value: honesty."
        ),
    },
    {
        "id": "areeba_action",
        "owner": "Areeba",
        "job": "Fills steps with hands-on activities the child really does",
        "sample_input": (
            "Difficulty: easy. Story: Mariyam sees litter near the bin at the park. "
            "Help clean with kind hands."
        ),
    },
    {
        "id": "aneeqa_spot",
        "owner": "Aneeqa",
        "job": "Adds a notice-what-is-wrong moment in the scene",
        "sample_input": (
            "Difficulty: easy. Value: kindness. Story: Billu is stuck on the bookcase at home."
        ),
    },
    {
        "id": "khadija_memory",
        "owner": "Khadija",
        "job": "Stores what happened, updates values, writes the parent report",
        "sample_input": (
            "Score Yusuf biscuit Home with Hamza. Log: grab_box, share, thank_ammi."
        ),
    },
]


def _problems(reply_text: str) -> list[str]:
    try:
        data = json.loads(reply_text)
    except Exception:
        return ["Reply is not valid JSON."]
    if isinstance(data, dict):
        return list(data.get("_self_check_problems") or [])
    return []


def run_folder_tests(folder: str, *, limit: int | None = 5) -> dict:
    """Run student tests. Default sample of 5 (pass limit=None for full --all)."""
    respond = importlib.import_module(f"{folder}.adapter").respond
    tests = json.loads((ROOT / folder / "tests.json").read_text(encoding="utf-8"))
    if limit is not None:
        tests = tests[:limit]
    flagged = 0
    total = 0
    samples = []
    for t in tests:
        total += 1
        try:
            reply = respond(t["input"])
        except Exception as e:
            reply = json.dumps({"_self_check_problems": [f"ERROR: {e}"]})
        probs = _problems(reply)
        if probs:
            flagged += 1
        if len(samples) < 1:
            samples.append({"input": t["input"], "reply": reply[:1200], "ok": not probs})
        time.sleep(0.3)
    return {
        "total": total,
        "flagged": flagged,
        "passed": total - flagged,
        "status": "pass" if flagged == 0 else "fail",
        "samples": samples,
    }


def build_status(*, run_tests: bool = False, sample_only: bool = True) -> dict:
    agents = []
    for meta in TEAM:
        folder = meta["id"]
        entry = {
            **meta,
            "tests_file": f"{folder}/tests.json",
            "test_count": 0,
            "tests_status": "unknown",
            "tests_passed": None,
            "tests_flagged": None,
            "sample_output": None,
        }
        tests_path = ROOT / folder / "tests.json"
        if tests_path.exists():
            entry["test_count"] = len(json.loads(tests_path.read_text(encoding="utf-8")))
        try:
            respond = importlib.import_module(f"{folder}.adapter").respond
            if run_tests:
                result = run_folder_tests(folder)
                entry["tests_status"] = result["status"]
                entry["tests_passed"] = result["passed"]
                entry["tests_flagged"] = result["flagged"]
                if result["samples"]:
                    entry["sample_output"] = json.loads(result["samples"][0]["reply"])
            elif sample_only:
                reply = respond(meta["sample_input"])
                probs = _problems(reply)
                entry["sample_output"] = json.loads(reply)
                entry["sample_self_check"] = "ok" if not probs else probs
                entry["tests_status"] = "not_run"
        except Exception as e:
            entry["tests_status"] = "error"
            entry["error"] = str(e)[:240]
        agents.append(entry)
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "agents": agents,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


def load_status() -> dict:
    if OUT.exists():
        return json.loads(OUT.read_text(encoding="utf-8"))
    return build_status(run_tests=False, sample_only=False)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "sample"
    if mode == "tests":
        print(json.dumps(build_status(run_tests=True), ensure_ascii=False, indent=2))
    else:
        print(json.dumps(build_status(run_tests=False, sample_only=True), ensure_ascii=False, indent=2))
