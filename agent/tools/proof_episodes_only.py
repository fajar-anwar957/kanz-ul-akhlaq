"""Retry only the 5 proof episodes (after Groq TPD cooldown)."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from tools.proof_pipeline import PROFILES, _extract_episode  # noqa: E402
from orchestrator import generate_for_review  # noqa: E402


def main() -> None:
    episodes = []
    for profile in PROFILES:
        print(f"Generating for {profile['name']}...", flush=True)
        t0 = time.time()
        try:
            record = generate_for_review(
                hero=str(profile["hero"]),
                value=profile.get("value"),
                child_id=str(profile["child_id"]),
                test_profile=profile,
            )
            summary = _extract_episode(record)
            summary["child"] = profile["name"]
            summary["seconds"] = round(time.time() - t0, 1)
            episodes.append(summary)
            print(
                f"  {summary.get('title')} fallback={summary.get('fallback_used')} "
                f"validator={summary.get('validator_passed')} ({summary['seconds']}s)",
                flush=True,
            )
            print(
                f"    activities={summary.get('activities')} spot={summary.get('spot_the_problem')}",
                flush=True,
            )
        except Exception as e:
            episodes.append({"child": profile["name"], "error": str(e)[:300]})
            print(f"  ERROR: {e}", flush=True)
        time.sleep(2)

    path = ROOT / "output" / "proof_episodes.json"
    path.write_text(json.dumps({"episodes": episodes}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {path}", flush=True)


if __name__ == "__main__":
    main()
