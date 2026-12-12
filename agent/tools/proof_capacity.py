"""Real-AI proof: 5 episodes + student sample tests, with token tables.

Usage:
    cd agent
    set STUDENT_DETERMINISTIC=
    set LLM_DRY=
    python -u tools/proof_capacity.py
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Force live AI for this proof (no rule-based student shortcuts)
os.environ.pop("STUDENT_DETERMINISTIC", None)
os.environ.pop("LLM_DRY", None)

from orchestrator import generate_for_review  # noqa: E402
from shared.llm import episode_token_totals, print_token_table, reset_episode_usage  # noqa: E402
from shared.validate_world import validate_world  # noqa: E402
from shared.world_context import episode_requirement_problems  # noqa: E402
from test_agent import run_tests  # noqa: E402
from tools.proof_pipeline import PROFILES, _extract_episode  # noqa: E402

STUDENTS = [
    "fajar_coach",
    "ayesha_story",
    "fatima_quest",
    "areeba_action",
    "aneeqa_spot",
    "khadija_memory",
]


def _spot_ok(recipe: dict) -> bool:
    """Reject empty / nonsense spots like 'door out of place'."""
    from shared.world_context import spot_text_is_generic

    found = False
    for scene in recipe.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        narr = str(scene.get("narration") or "")
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            if step.get("type") not in {"spot_the_problem", "find", "inspect"}:
                continue
            found = True
            blob = " ".join(
                str(step.get(k) or "") for k in ("hint", "text", "target", "fix_action", "item")
            )
            if spot_text_is_generic(blob) and spot_text_is_generic(narr):
                return False
            if "door out of place" in (blob + " " + narr).lower():
                return False
            if not (step.get("target") or step.get("spot") or step.get("object") or step.get("item")):
                return False
    return found


def main() -> None:
    out = {
        "episodes": [],
        "student_tests": [],
        "token_target": 12000,
    }

    print("=== Student sample tests (5 each, live AI) ===", flush=True)
    for folder in STUDENTS:
        print(f"\n--- {folder} ---", flush=True)
        result = run_tests(folder, times=1, sample=5)
        out["student_tests"].append(result)
        time.sleep(1)

    print("\n=== 5 proof episodes (live AI, no STUDENT_DETERMINISTIC) ===", flush=True)
    for profile in PROFILES:
        print(f"\nGenerating for {profile['name']}…", flush=True)
        reset_episode_usage()
        t0 = time.time()
        try:
            record = generate_for_review(
                hero=str(profile["hero"]),
                value=profile.get("value"),
                child_id=str(profile["child_id"]),
                test_profile=profile,
            )
            recipe = record.get("recipe") or record
            summary = _extract_episode(record)
            summary["child"] = profile["name"]
            summary["seconds"] = round(time.time() - t0, 1)
            summary["token_usage"] = record.get("token_usage") or episode_token_totals()
            summary["fallback_used"] = bool(record.get("fallback_used") or recipe.get("fallback_used"))
            summary["fallback_kind"] = record.get("fallback_kind") or recipe.get("fallback_kind")
            summary["world_problems"] = validate_world(recipe)[:5]
            summary["req_problems"] = episode_requirement_problems(recipe)
            summary["spot_ok"] = _spot_ok(recipe)
            summary["real_ai"] = not summary["fallback_used"]
            # Token table already printed by orchestrator; print again if missing
            if not summary["token_usage"].get("total_tokens"):
                print_token_table(f"{profile['name']} tokens")
                summary["token_usage"] = episode_token_totals()
            out["episodes"].append(summary)
            print(
                f"  title={summary.get('title')} real_ai={summary['real_ai']} "
                f"tokens={summary['token_usage'].get('total_tokens')} "
                f"fallback={summary['fallback_used']} spot_ok={summary['spot_ok']}",
                flush=True,
            )
            print(f"  activities={summary.get('activities')}", flush=True)
            print(f"  providers={summary['token_usage'].get('providers')}", flush=True)
        except Exception as e:
            out["episodes"].append({"child": profile["name"], "error": str(e)[:400]})
            print(f"  ERROR: {e}", flush=True)
        time.sleep(2)

    path = ROOT / "output" / "proof_capacity.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Short rollup
    print("\n======== SHORT REPORT ========")
    for t in out["student_tests"]:
        print(
            f"tests {t['folder']}: {'PASS' if t['ok'] else 'FAIL'} "
            f"({t['total'] - t['flagged']}/{t['total']})"
        )
    for ep in out["episodes"]:
        if ep.get("error"):
            print(f"episode {ep.get('child')}: ERROR {ep['error'][:120]}")
            continue
        toks = (ep.get("token_usage") or {}).get("total_tokens")
        print(
            f"episode {ep.get('child')}: real_ai={ep.get('real_ai')} "
            f"tokens={toks} under_12k={isinstance(toks, int) and toks < 12000} "
            f"spot_ok={ep.get('spot_ok')} req={ep.get('req_problems')}"
        )
    print(f"Wrote {path}")


if __name__ == "__main__":
    main()
