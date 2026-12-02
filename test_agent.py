"""
test_agent.py: test any agent from the terminal. (Fajar's file. Do not change it.)

One message:
    python test_agent.py areeba_action "Difficulty: easy. Story: The Last Biscuit ..."

All tests in the folder's tests.json:
    python test_agent.py areeba_action --all

All tests, each one 3 times (to check the agent is good every time, not by luck):
    python test_agent.py areeba_action --all --times 3

Every --all run is also saved in test_runs/ (this folder is never pushed to GitHub),
so you can read the answers calmly and compare runs.
"""

import importlib
import json
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))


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


def run_all(folder, times):
    respond = load_respond(folder)
    tests_path = ROOT / folder / "tests.json"
    tests = json.loads(tests_path.read_text(encoding="utf-8"))
    out_dir = ROOT / "test_runs"
    out_dir.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M")
    report = [f"# Test run: {folder}  ({stamp})\n"]
    flagged = 0
    total = 0
    for t in tests:
        for n in range(1, times + 1):
            total += 1
            label = f"Test {t.get('id', '?')} [{t.get('type', '')}]" + (f" run {n}" if times > 1 else "")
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
            print("REPLY:   ", reply)
            print(f"TIME:     {secs:.1f} s")
            print("CODE CHECK:", "OK" if not probs else "PROBLEMS: " + "; ".join(probs))
            report += [f"## {label}", f"**Input:** {t['input']}", f"**Should:** {t.get('good_answer_should', '')}",
                       f"**Time:** {secs:.1f} s", f"**Code check:** {'OK' if not probs else '; '.join(probs)}",
                       "```json", reply, "```", "**Your score (1 to 5):** ", "**What was wrong:** ", ""]
            time.sleep(1)   # be kind to the free API limits
    print("=" * 70)
    print(f"Done. {total} replies, {flagged} with code-check problems.")
    print("Now read each reply and give it a score from 1 to 5.")
    path = out_dir / f"{folder}_{stamp}.md"
    path.write_text("\n".join(report), encoding="utf-8")
    print(f"Saved to {path.relative_to(ROOT)} (open it and fill in your scores).")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    folder = sys.argv[1].strip("/\\")
    if sys.argv[2] == "--all":
        times = int(sys.argv[4]) if len(sys.argv) > 4 and sys.argv[3] == "--times" else 1
        run_all(folder, times)
    else:
        try:
            print(load_respond(folder)(" ".join(sys.argv[2:])))
        except NotImplementedError as e:
            print(f"Not built yet: {e}. Build that step in agent.py, then try again.")
