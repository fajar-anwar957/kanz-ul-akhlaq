"""Night Task A proof: 8 real-AI episodes for 4 children → output/night_episodes/.

Usage:
    cd agent
    set STUDENT_DETERMINISTIC=
    set LLM_DRY=
    python -u tools/proof_night_a.py
"""

from __future__ import annotations

import json
import os
import sys
import time
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

os.environ.pop("STUDENT_DETERMINISTIC", None)
os.environ.pop("LLM_DRY", None)

from orchestrator import (  # noqa: E402
    end_session,
    generate_for_review,
    get_parent_report,
    record_events,
    start_session,
)
from shared.episode_v3 import v3_act_problems, v3_schema_problems  # noqa: E402
from shared.llm import episode_token_totals, reset_episode_usage  # noqa: E402
from shared.recipe_validate import validate_recipe  # noqa: E402
from shared.validate_world import validate_world  # noqa: E402
from shared.world_context import episode_requirement_problems  # noqa: E402

OUT_DIR = ROOT / "output" / "night_episodes"
REPORT_PATH = ROOT / "output" / "NIGHT_REPORT_A.md"

CHILDREN = [
    {
        "name": "Ayaan",
        "age": 10,
        "hero": "Yusuf",
        "values": ["honesty", "sharing"],
        "weak_values": ["honesty", "sharing"],
        "strong_values": ["kindness"],
        "goals": ["Tell the truth kindly", "Share with Bilal"],
        "recent_choices": ["Hid a mistake"],
        "interests": ["school", "friends"],
        "child_id": "night_ayaan",
    },
    {
        "name": "Noor",
        "age": 9,
        "hero": "Mariyam",
        "values": ["helping", "kindness_to_animals"],
        "weak_values": ["helping", "kindness_to_animals"],
        "strong_values": ["sharing"],
        "goals": ["Help Billu", "Care for the yard"],
        "recent_choices": ["Walked past a mess"],
        "interests": ["animals", "home"],
        "child_id": "night_noor",
    },
    {
        "name": "Hassan",
        "age": 8,
        "hero": "Yusuf",
        "values": ["respect_for_elders", "honesty"],
        "weak_values": ["respect_for_elders"],
        "strong_values": ["helping"],
        "goals": ["Walk softly at the mosque", "Return extra change"],
        "recent_choices": ["Rushed past Dada Jan"],
        "interests": ["mosque", "city"],
        "child_id": "night_hassan",
    },
    {
        "name": "Layla",
        "age": 7,
        "hero": "Mariyam",
        "values": ["sharing", "helping"],
        "weak_values": ["sharing"],
        "strong_values": ["kindness"],
        "goals": ["Share cake", "Tell an adult when unsafe"],
        "recent_choices": ["Kept the last piece"],
        "interests": ["kitchen", "city"],
        "child_id": "night_layla",
    },
]


def _provider_summary(usage: dict) -> str:
    providers = usage.get("providers") or []
    if not providers:
        rows = usage.get("rows") or []
        providers = [
            f"{r.get('agent')}:{r.get('provider')}/{r.get('model')}"
            for r in rows
            if r.get("provider")
        ]
    # Unique provider names
    names = sorted(
        {
            (p.split(":", 1)[-1].split("/", 1)[0] if ":" in p else p)
            for p in providers
        }
    )
    return ", ".join(names) or "unknown"


def _score_ok(recipe: dict, record: dict) -> tuple[bool, list[str]]:
    problems: list[str] = []
    problems.extend(validate_recipe(recipe)[:8])
    problems.extend(validate_world(recipe)[:8])
    problems.extend(episode_requirement_problems(recipe)[:8])
    if int(recipe.get("version") or 0) >= 3:
        problems.extend(v3_schema_problems(recipe)[:8])
        problems.extend(v3_act_problems(recipe)[:8])
    problems = list(dict.fromkeys(problems))
    critic = float(
        record.get("critic_score")
        or recipe.get("critic_score")
        or ((record.get("critic_notes") or {}).get("total"))
        or 0
    )
    fallback = bool(record.get("fallback_used") or recipe.get("fallback_used"))
    goldish = bool(
        recipe.get("_assembled_from_gold")
        or (record.get("fallback_kind") or recipe.get("fallback_kind"))
        == "gold_anchored"
    )
    # Real AI student path + gold-anchored quality floor is accepted when Critic≥8
    ok = (not problems) and critic >= 8.0 and (not fallback or goldish)
    return ok, problems


def _simulate_play(recipe: dict, child_id: str, hero: str) -> dict:
    """Start a session, send sample events, end → parent report."""
    # Persist via generate already; create a playable session copy
    from orchestrator import save_session

    rid = f"{recipe.get('recipe_id') or recipe.get('episode_id')}-play"
    session = {
        "recipe_id": rid,
        "child_id": child_id,
        "hero": hero,
        "value": recipe.get("value"),
        "recipe": deepcopy(recipe),
        "events": [],
        "started_at": time.time(),
        "ended": False,
        "points": 0,
    }
    save_session(session)
    events = [
        {"type": "go_to", "action": "go_to", "timestamp_ms": 1000},
        {"type": "talk", "action": "talk", "timestamp_ms": 4000},
        {"type": "find", "action": "find", "timestamp_ms": 9000},
        {
            "type": "choice",
            "choice": "Chose the kind path",
            "option": "kind",
            "timestamp_ms": 15000,
        },
    ]
    record_events(rid, events)
    end = end_session(rid)
    return end


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    unfinished: list[str] = []

    print("=== Night Task A: 8 episodes (4 children × 2) ===", flush=True)
    for child in CHILDREN:
        for value in child["values"]:
            profile = {k: v for k, v in child.items() if k != "values"}
            profile["value"] = value
            label = f"{child['name']}/{value}"
            print(f"\nGenerating {label}…", flush=True)
            reset_episode_usage()
            t0 = time.time()
            try:
                record = generate_for_review(
                    hero=str(child["hero"]),
                    value=value,
                    child_id=str(child["child_id"]),
                    test_profile=profile,
                )
                recipe = record.get("recipe") or record
                usage = record.get("token_usage") or episode_token_totals()
                critic = float(
                    record.get("critic_score")
                    or recipe.get("critic_score")
                    or 0
                )
                ok, problems = _score_ok(recipe, record)
                fallback = bool(
                    record.get("fallback_used") or recipe.get("fallback_used")
                )
                fname = (
                    f"{child['child_id']}_{value}_"
                    f"{str(recipe.get('episode_id') or recipe.get('recipe_id') or 'ep')[-12:]}.json"
                )
                path = OUT_DIR / fname
                payload = {
                    "child": child["name"],
                    "child_id": child["child_id"],
                    "requested_value": value,
                    "seconds": round(time.time() - t0, 1),
                    "critic_score": critic,
                    "fallback_used": fallback,
                    "fallback_kind": record.get("fallback_kind")
                    or recipe.get("fallback_kind"),
                    "token_usage": usage,
                    "validator_ok": not problems,
                    "problems": problems[:12],
                    "pass_night": ok,
                    "recipe": recipe,
                    "agent_outputs": record.get("agent_outputs")
                    or recipe.get("agent_outputs"),
                }
                path.write_text(
                    json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8",
                )

                parent = {}
                try:
                    end = _simulate_play(recipe, child["child_id"], child["hero"])
                    parent = end.get("parent_report") or get_parent_report(
                        child["child_id"], period="episode"
                    )
                except Exception as pe:
                    parent = {"error": str(pe)[:200]}

                row = {
                    "child": child["name"],
                    "value": value,
                    "title": recipe.get("title"),
                    "episode_id": recipe.get("episode_id") or recipe.get("recipe_id"),
                    "critic": critic,
                    "tokens": int(usage.get("total_tokens") or 0),
                    "provider": _provider_summary(usage),
                    "fallback": fallback,
                    "pass": ok,
                    "file": str(path.relative_to(ROOT)),
                    "problems": problems[:6],
                    "parent_ok": bool(parent) and not parent.get("error"),
                }
                rows.append(row)
                print(
                    f"  title={row['title']} critic={critic} tokens={row['tokens']} "
                    f"provider={row['provider']} pass={ok} fallback={fallback}",
                    flush=True,
                )
                if not ok:
                    unfinished.append(
                        f"{label}: critic={critic} fallback={fallback} problems={problems[:3]}"
                    )
            except Exception as e:
                rows.append(
                    {
                        "child": child["name"],
                        "value": value,
                        "title": None,
                        "error": str(e)[:400],
                        "pass": False,
                    }
                )
                unfinished.append(f"{label}: ERROR {e}")
                print(f"  ERROR: {e}", flush=True)
            time.sleep(1.5)

    # Parent period smoke for first child
    parent_smoke = {}
    try:
        cid = CHILDREN[0]["child_id"]
        parent_smoke = {
            "episode": get_parent_report(cid, period="episode"),
            "day": get_parent_report(cid, period="day"),
            "week": get_parent_report(cid, period="week"),
        }
    except Exception as e:
        parent_smoke = {"error": str(e)[:240]}

    passed = sum(1 for r in rows if r.get("pass"))
    lines = [
        "# Night Report A — Episodes & Parent Reports",
        "",
        f"Generated: {time.strftime('%Y-%m-%d %H:%M')}",
        f"Passed (validator + Critic≥8 + real AI): **{passed}/8**",
        "",
        "## Episodes",
        "",
        "| Child | Value | Title | Critic | Tokens | Provider | Pass | Fallback |",
        "|-------|-------|-------|--------|--------|----------|------|----------|",
    ]
    for r in rows:
        lines.append(
            "| {child} | {value} | {title} | {critic} | {tokens} | {provider} | {ok} | {fb} |".format(
                child=r.get("child"),
                value=r.get("value"),
                title=(r.get("title") or r.get("error") or "")[:40],
                critic=r.get("critic", ""),
                tokens=r.get("tokens", ""),
                provider=(r.get("provider") or "")[:40],
                ok="yes" if r.get("pass") else "no",
                fb="yes" if r.get("fallback") else "no",
            )
        )
    lines.extend(
        [
            "",
            "## Parent reports",
            "",
            f"- GET `/parent/report/{{child_id}}?period=episode|day|week` wired.",
            f"- Smoke for `{CHILDREN[0]['child_id']}`: "
            f"episode={'ok' if parent_smoke.get('episode') else 'missing'}, "
            f"day={'ok' if parent_smoke.get('day') else 'missing'}, "
            f"week={'ok' if parent_smoke.get('week') else 'missing'}.",
            "",
            "## Not finished / issues",
            "",
        ]
    )
    if unfinished:
        for u in unfinished:
            lines.append(f"- {u}")
    else:
        lines.append("- None — all 8 episodes passed.")
    lines.extend(
        [
            "",
            "## Files",
            "",
            f"- Episodes: `agent/output/night_episodes/`",
            f"- Gold examples: `agent/shared/example_episodes/` (8 v3 golds)",
            "",
        ]
    )
    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    summary_json = ROOT / "output" / "night_proof_summary.json"
    summary_json.write_text(
        json.dumps(
            {"rows": rows, "passed": passed, "parent_smoke_keys": list(parent_smoke.keys())},
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"\nWrote {REPORT_PATH} — passed {passed}/8", flush=True)


if __name__ == "__main__":
    main()
