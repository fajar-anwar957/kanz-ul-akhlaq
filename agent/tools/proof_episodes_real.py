"""5 proof episodes with live AI only (token tables)."""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ.pop("STUDENT_DETERMINISTIC", None)
os.environ.pop("LLM_DRY", None)

from orchestrator import generate_for_review  # noqa: E402
from shared.llm import episode_token_totals, reset_episode_usage  # noqa: E402
from shared.validate_world import validate_world  # noqa: E402
from shared.world_context import episode_requirement_problems  # noqa: E402
from tools.proof_pipeline import PROFILES, _extract_episode  # noqa: E402


def main() -> None:
    episodes = []
    for profile in PROFILES:
        print(f"\n=== {profile['name']} ===", flush=True)
        reset_episode_usage()
        t0 = time.time()
        record = generate_for_review(
            hero=str(profile["hero"]),
            value=profile.get("value"),
            child_id=str(profile["child_id"]) + "_real2",
            test_profile=profile,
        )
        recipe = record.get("recipe") or record
        summary = _extract_episode(record)
        summary["child"] = profile["name"]
        summary["seconds"] = round(time.time() - t0, 1)
        summary["token_usage"] = record.get("token_usage") or episode_token_totals()
        summary["fallback_used"] = bool(record.get("fallback_used") or recipe.get("fallback_used"))
        summary["fallback_kind"] = record.get("fallback_kind") or recipe.get("fallback_kind")
        summary["real_ai"] = not summary["fallback_used"]
        summary["world_problems"] = validate_world(recipe)[:5]
        summary["req_problems"] = episode_requirement_problems(recipe)
        toks = summary["token_usage"].get("total_tokens")
        print(
            f"real_ai={summary['real_ai']} tokens={toks} under_12k={isinstance(toks, int) and toks < 12000}",
            flush=True,
        )
        print(f"providers={summary['token_usage'].get('providers')}", flush=True)
        print(f"activities={summary.get('activities')} spot={summary.get('spot_the_problem')}", flush=True)
        episodes.append(summary)
        time.sleep(1)

    path = ROOT / "output" / "proof_episodes_real.json"
    path.write_text(json.dumps({"episodes": episodes}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\n===== ROLLUP =====")
    for ep in episodes:
        print(
            f"{ep.get('child')}: real_ai={ep.get('real_ai')} "
            f"tokens={ep.get('token_usage', {}).get('total_tokens')} "
            f"fb={ep.get('fallback_kind')} title={ep.get('title')}"
        )
    print("Wrote", path)


if __name__ == "__main__":
    main()
