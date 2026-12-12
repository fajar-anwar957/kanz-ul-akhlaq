"""Run the writers' room once on a parent's message and save the episode."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from director.pipeline import run_writers_room  # noqa: E402


def main() -> None:
    started = time.perf_counter()
    result = run_writers_room(
        child_id="director_try",
        hero="Yusuf",
        parent_message=(
            "Hamza was rude to Dadi Jan in the living room when she asked him "
            "to switch off the TV, and he did not say sorry."
        ),
    )
    seconds = round(time.perf_counter() - started, 1)
    out = ROOT / "output" / "director_test.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "thinking": result.get("thinking"),
        "shots": result.get("shots"),
        "intro_shots": result.get("intro_shots"),
        "endings": result.get("endings"),
        "total_tokens": result.get("total_tokens"),
        "seconds": seconds,
        "validator_problems": result.get("validator_problems") or [],
        "episode": result.get("episode"),
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"shots={result.get('shots')}")
    print(f"intro_shots={result.get('intro_shots')}")
    print(f"endings={result.get('endings')}")
    print(f"total_tokens={result.get('total_tokens')}")
    print(f"seconds={seconds}")
    problems = result.get("validator_problems") or []
    if problems:
        print("validator_problems=" + " | ".join(str(p) for p in problems[:8]))
    print(f"saved={out}")


if __name__ == "__main__":
    main()
