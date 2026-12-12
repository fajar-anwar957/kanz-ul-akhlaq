"""Proof script: student tests summary + 5 episode generations."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from orchestrator import generate_for_review  # noqa: E402
from shared.validate_world import validate_world  # noqa: E402
from shared.world_context import episode_requirement_problems  # noqa: E402
from tools.team_agents_status import TEAM, build_status, run_folder_tests  # noqa: E402

PROFILES = [
    {
        "name": "Ayaan",
        "age": 10,
        "hero": "Yusuf",
        "value": "sharing",
        "weak_values": ["sharing", "patience"],
        "strong_values": ["kindness"],
        "goals": ["Share with Bilal", "Help at home"],
        "recent_choices": ["Kept the ball"],
        "interests": ["football", "yard"],
        "child_id": "proof_ayaan",
    },
    {
        "name": "Sara",
        "age": 9,
        "hero": "Mariyam",
        "value": "respect",
        "weak_values": ["respect", "gratitude"],
        "strong_values": ["helping"],
        "goals": ["Sit with Dada Jan", "Speak gently"],
        "recent_choices": ["Ran past without salaam"],
        "interests": ["stories"],
        "child_id": "proof_sara",
    },
    {
        "name": "Noor",
        "age": 11,
        "hero": "Mariyam",
        "value": "kindness",
        "weak_values": ["kindness", "helping"],
        "strong_values": ["honesty"],
        "goals": ["Care for animals in the yard"],
        "recent_choices": ["Ignored thirsty calf"],
        "interests": ["animals"],
        "child_id": "proof_noor",
    },
    {
        "name": "Hassan",
        "age": 8,
        "hero": "Yusuf",
        "value": "honesty",
        "weak_values": ["honesty"],
        "strong_values": ["sharing"],
        "goals": ["Tell Ammi the truth"],
        "recent_choices": ["Blamed Billu for a mess"],
        "interests": ["Billu", "home"],
        "child_id": "proof_hassan",
    },
    {
        "name": "Layla",
        "age": 7,
        "hero": "Mariyam",
        "value": "cleanliness",
        "weak_values": ["cleanliness", "responsibility"],
        "strong_values": ["kindness"],
        "goals": ["Pick up litter at the park"],
        "recent_choices": ["Left wrappers on the path"],
        "interests": ["park", "friends"],
        "child_id": "proof_layla",
    },
]


def _extract_episode(record: dict) -> dict:
    recipe = record.get("recipe") or record
    outputs = record.get("agent_outputs") or recipe.get("agent_outputs") or {}
    action = outputs.get("action") or {}
    spot = outputs.get("spot") or {}
    quest = outputs.get("quest") or {}
    hands = []
    hints = action.get("_recipe_hints") if isinstance(action, dict) else {}
    for a in (hints or {}).get("hands_on_activities") or action.get("good_actions") or []:
        if isinstance(a, dict):
            hands.append(f"{a.get('action')} {a.get('target')}".strip())
    if len(hands) < 2:
        for scene in recipe.get("scenes") or []:
            for step in (scene.get("steps") or []) if isinstance(scene, dict) else []:
                if not isinstance(step, dict):
                    continue
                typ = str(step.get("type") or "")
                if typ in {"pick_up", "put_down", "give_item", "sit", "clean", "open", "wash_hands", "collect", "sort"}:
                    hands.append(f"{typ} {step.get('item') or step.get('target') or step.get('spot') or ''}".strip())
        # dedupe preserve order
        seen = set()
        deduped = []
        for h in hands:
            if h not in seen:
                seen.add(h)
                deduped.append(h)
        hands = deduped
    # Prefer final recipe spot/find text over agent fallback hints
    sp = {}
    for scene in recipe.get("scenes") or []:
        if not isinstance(scene, dict):
            continue
        for step in scene.get("steps") or []:
            if not isinstance(step, dict):
                continue
            if step.get("type") in {"spot_the_problem", "find", "inspect"}:
                sp = {
                    "what_is_wrong": scene.get("narration") or step.get("hint") or step.get("text"),
                    "target": step.get("target") or step.get("item") or step.get("object"),
                    "hint_text": step.get("hint"),
                    "fix_action": step.get("fix_action"),
                }
                break
        if sp:
            break
    if not sp and isinstance(spot, dict):
        sp = (spot.get("_recipe_hints") or {}).get("spot_the_problem") or {}
        if not sp and spot.get("problems"):
            sp = spot["problems"][0] if isinstance(spot["problems"][0], dict) else {}
    chars = []
    for c in recipe.get("cast") or []:
        if isinstance(c, dict) and (c.get("name") or c.get("id")):
            chars.append(c.get("name") or c.get("id"))
    places = {recipe.get("place")}
    for scene in recipe.get("scenes") or []:
        if isinstance(scene, dict) and scene.get("place"):
            places.add(scene["place"])
    contributors = []
    for row in record.get("team_credit") or recipe.get("team_credit") or []:
        if isinstance(row, dict):
            contributors.append(row.get("credit") or row.get("agent"))
    world_probs = validate_world(recipe) + episode_requirement_problems(recipe)
    return {
        "recipe_id": recipe.get("recipe_id"),
        "title": recipe.get("title"),
        "value": recipe.get("value"),
        "fallback_used": recipe.get("fallback_used"),
        "fallback_reason": recipe.get("fallback_reason"),
        "validator_passed": not world_probs and not recipe.get("fallback_used"),
        "world_problems": world_probs[:5],
        "activities": hands,
        "spot_the_problem": sp.get("what_is_wrong") or sp.get("target"),
        "quest_title": (quest.get("quest_title") if isinstance(quest, dict) else None)
        or ((quest.get("_recipe_hints") or {}).get("quest_title") if isinstance(quest, dict) else None),
        "characters": chars,
        "places": sorted(p for p in places if p),
        "agents": contributors or (recipe.get("agents_ran") or [])[:12],
        "critic_score": recipe.get("critic_score") or record.get("critic_score"),
    }


def main() -> None:
    report: dict = {"tests": {}, "episodes": []}

    print("=== Student tests ===")
    for meta in TEAM:
        folder = meta["id"]
        print(f"Running {folder}...")
        try:
            result = run_folder_tests(folder)
            report["tests"][folder] = {
                "status": result["status"],
                "passed": result["passed"],
                "flagged": result["flagged"],
                "total": result["total"],
            }
            print(f"  {result['status']}: {result['passed']}/{result['total']} (flagged {result['flagged']})")
        except Exception as e:
            report["tests"][folder] = {"status": "error", "reason": str(e)[:240]}
            print(f"  error: {e}")

    # Refresh team status file from the run we just did
    try:
        status = build_status(run_tests=False, sample_only=False)
        for a in status.get("agents") or []:
            t = report["tests"].get(a["id"]) or {}
            a["tests_status"] = t.get("status", a.get("tests_status"))
            a["tests_passed"] = t.get("passed")
            a["tests_flagged"] = t.get("flagged")
            a["test_count"] = t.get("total") or a.get("test_count")
        out = ROOT / "output" / "team_agents_status.json"
        out.write_text(json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except Exception as e:
        print(f"team status write failed: {e}")

    print("=== Generate 5 episodes ===")
    for profile in PROFILES:
        print(f"Generating for {profile['name']}...")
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
            report["episodes"].append(summary)
            print(
                f"  {summary['title']} fallback={summary['fallback_used']} "
                f"validator={summary['validator_passed']} ({summary['seconds']}s)"
            )
        except Exception as e:
            report["episodes"].append({"child": profile["name"], "error": str(e)[:300]})
            print(f"  ERROR: {e}")

    path = ROOT / "output" / "proof_report.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {path}")


if __name__ == "__main__":
    main()
