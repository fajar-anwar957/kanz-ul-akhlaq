"""
test_agent.py: test any agent from the terminal. (Fajar's file.)

One message:
    python test_agent.py areeba_action "Difficulty: easy. Story: The Last Biscuit ..."

Sample of 5 cases (default — saves daily token limit):
    python test_agent.py areeba_action --sample
    python test_agent.py areeba_action --sample 5

All tests in the folder's tests.json:
    python test_agent.py areeba_action --all

Dry mode (replay recorded answers from agent/data/llm_cache/ — no live LLM):
    python test_agent.py areeba_action --sample --dry
    LLM_DRY=1 python test_agent.py areeba_action --all

All tests, each one 3 times:
    python test_agent.py areeba_action --all --times 3

Every --all / --sample run is also saved in test_runs/.
"""

from __future__ import annotations

import importlib
import json
import os
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

DEFAULT_SAMPLE = 5


def load_respond(folder):
    if not (ROOT / folder / "adapter.py").exists():
        raise SystemExit(f"No adapter.py found in '{folder}'. Check the folder name.")
    return importlib.import_module(f"{folder}.adapter").respond


def problems_in(reply_text):
    try:
        data = json.loads(reply_text)
    except Exception:
        return ["Reply is not valid JSON."]
    if isinstance(data, dict):
        return data.get("_self_check_problems", [])
    return []


def _load_tests(folder: str, *, sample: int | None) -> list:
    tests_path = ROOT / folder / "tests.json"
    tests = json.loads(tests_path.read_text(encoding="utf-8"))
    if sample is not None:
        return tests[: max(0, sample)]
    return tests


def run_tests(folder: str, times: int, *, sample: int | None) -> dict:
    respond = load_respond(folder)
    tests = _load_tests(folder, sample=sample)
    out_dir = ROOT / "test_runs"
    out_dir.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M")
    mode = f"sample={sample}" if sample is not None else "all"
    dry = os.getenv("LLM_DRY", "").strip().lower() in ("1", "true", "yes")
    report = [f"# Test run: {folder}  ({stamp})  mode={mode}  dry={dry}\n"]
    flagged = 0
    total = 0
    for t in tests:
        for n in range(1, times + 1):
            total += 1
            label = f"Test {t.get('id', '?')} [{t.get('type', '')}]" + (
                f" run {n}" if times > 1 else ""
            )
            print("=" * 70)
            print(label)
            print("INPUT:   ", t["input"])
            print("SHOULD:  ", t.get("good_answer_should", ""))
            started = time.time()
            try:
                reply = respond(t["input"])
            except Exception as e:
                reply = json.dumps({"_self_check_problems": [f"ERROR: {e}"]})
            secs = time.time() - started
            probs = problems_in(reply)
            if probs:
                flagged += 1
            print("REPLY:   ", reply[:500] + ("…" if len(reply) > 500 else ""))
            print(f"TIME:     {secs:.1f} s")
            print("CODE CHECK:", "OK" if not probs else "PROBLEMS: " + "; ".join(probs))
            report += [
                f"## {label}",
                f"**Input:** {t['input']}",
                f"**Should:** {t.get('good_answer_should', '')}",
                f"**Time:** {secs:.1f} s",
                f"**Code check:** {'OK' if not probs else '; '.join(probs)}",
                "```json",
                reply,
                "```",
                "**Your score (1 to 5):** ",
                "**What was wrong:** ",
                "",
            ]
            if not dry:
                time.sleep(0.4)
    print("=" * 70)
    print(f"Done. {total} replies, {flagged} with code-check problems. mode={mode} dry={dry}")
    path = out_dir / f"{folder}_{stamp}.md"
    path.write_text("\n".join(report), encoding="utf-8")
    print(f"Saved to {path.relative_to(ROOT)}")
    return {"folder": folder, "total": total, "flagged": flagged, "ok": flagged == 0, "mode": mode, "dry": dry}


def run_all(folder, times):
    return run_tests(folder, times, sample=None)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    folder = sys.argv[1].strip("/\\")
    args = sys.argv[2:]

    if "--dry" in args:
        os.environ["LLM_DRY"] = "1"
        args = [a for a in args if a != "--dry"]

    times = 1
    if "--times" in args:
        i = args.index("--times")
        times = int(args[i + 1])
        args = args[:i] + args[i + 2 :]

    if args and args[0] == "--all":
        run_tests(folder, times, sample=None)
    elif args and args[0] == "--sample":
        n = DEFAULT_SAMPLE
        if len(args) > 1 and args[1].isdigit():
            n = int(args[1])
        run_tests(folder, times, sample=n)
    elif args and args[0].startswith("--"):
        raise SystemExit(__doc__)
    else:
        # Default when given a flag-like nothing: treat as one message.
        # If the second arg is missing message but user wanted sample, use --sample.
        try:
            print(load_respond(folder)(" ".join(args)))
        except NotImplementedError as e:
            print(f"Not built yet: {e}. Build that step in agent.py, then try again.")
