"""
Generate games for imaginary children and write eval/report.md.

Usage:
    python tools/eval_games.py
    python tools/eval_games.py --games 3
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from orchestrator import build_today_recipe  # noqa: E402
from shared.recipe_validate import validate_recipe  # noqa: E402

OUT_DIR = ROOT / "eval" / "output"
REPORT = ROOT / "eval" / "report.md"

# Planned games across 3 children / separate days (capped by --games)
PLAN = [
    ("eval_sara", "Mariyam", "day1"),
    ("eval_sara", "Mariyam", "day2"),
    ("eval_sara", "Mariyam", "day3"),
    ("eval_sara", "Mariyam", "day4"),
    ("eval_omar", "Yusuf", "day1"),
    ("eval_omar", "Yusuf", "day2"),
    ("eval_omar", "Yusuf", "day3"),
    ("eval_noor", "Mariyam", "day1"),
    ("eval_noor", "Mariyam", "day2"),
    ("eval_noor", "Yusuf", "day3"),
]

# Seconds to wait between games so Groq RPM cools down
WAIT_BETWEEN_GAMES = 5.0


def _mechanic(recipe: dict) -> str:
    return recipe.get("main_mechanic") or ("fallback" if recipe.get("fallback_used") else "choice")


def _places(recipe: dict) -> list[str]:
    return sorted({s.get("place") for s in (recipe.get("scenes") or []) if s.get("place")})


def _endings_count(recipe: dict) -> int:
    ends = recipe.get("endings") or []
    if ends:
        return len(ends)
    # v1 fallback: count choice next targets
    nexts = set()
    for scene in recipe.get("scenes") or []:
        for step in scene.get("steps") or []:
            for opt in step.get("options") or []:
                if opt.get("next"):
                    nexts.add(opt["next"])
    return max(1, len(nexts))


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate eval games and write report.md")
    parser.add_argument(
        "--games",
        type=int,
        default=len(PLAN),
        metavar="N",
        help=f"How many games to generate (default {len(PLAN)}, max {len(PLAN)})",
    )
    parser.add_argument(
        "--wait",
        type=float,
        default=WAIT_BETWEEN_GAMES,
        help=f"Seconds to wait between games (default {WAIT_BETWEEN_GAMES})",
    )
    args = parser.parse_args()
    n = max(1, min(int(args.games), len(PLAN)))
    wait = max(0.0, float(args.wait))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = []
    for i, (child_id, hero, day) in enumerate(PLAN[:n], start=1):
        if i > 1 and wait > 0:
            time.sleep(wait)
        t0 = time.time()
        recipe = build_today_recipe(child_id, hero)
        secs = round(time.time() - t0, 2)
        problems = validate_recipe(recipe)
        row = {
            "index": i,
            "child_id": child_id,
            "day": day,
            "hero": hero,
            "title": recipe.get("title"),
            "value": recipe.get("value"),
            "places": _places(recipe),
            "mechanic": _mechanic(recipe),
            "scenes": len(recipe.get("scenes") or []),
            "endings": _endings_count(recipe),
            "twist": (recipe.get("twist") or {}).get("description")
            or ("(v1 fallback — no twist field)" if recipe.get("fallback_used") else ""),
            "critic_score": recipe.get("critic_score"),
            "fallback_used": bool(recipe.get("fallback_used")),
            "groq_calls": recipe.get("groq_calls"),
            "seconds": secs,
            "pipeline_ms": recipe.get("pipeline_ms"),
            "agents_ran": recipe.get("agents_ran"),
            "validation_problems": problems,
            "recipe_id": recipe.get("recipe_id"),
        }
        rows.append(row)
        (OUT_DIR / f"{i:02d}_{child_id}_{day}.json").write_text(
            json.dumps(recipe, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(
            f"[{i}/{n}] {child_id} {day} {row['title']} "
            f"score={row['critic_score']} fallback={row['fallback_used']} {secs}s"
        )

    mechanics = Counter(r["mechanic"] for r in rows)
    places = Counter(p for r in rows for p in r["places"])
    values = Counter(r["value"] for r in rows)
    plots = Counter((r["value"], r["mechanic"]) for r in rows)

    scored = [r for r in rows if isinstance(r.get("critic_score"), (int, float))]
    scored_sorted = sorted(scored, key=lambda r: r["critic_score"], reverse=True)
    # If few critic scores (fallbacks), rank by scenes+endings as proxy
    if len(scored_sorted) < 3:
        scored_sorted = sorted(
            rows,
            key=lambda r: (0 if r["fallback_used"] else 1, r["scenes"], r["endings"]),
            reverse=True,
        )
    best = scored_sorted[:3]
    weakest = list(reversed(scored_sorted[-3:]))

    lines = [
        "# Gamist eval report",
        "",
        f"Generated {len(rows)} games for 3 imaginary children.",
        "",
        "## Games",
        "",
        "| # | Child | Day | Title | Value | Places | Mechanic | Scenes | Endings | Critic | Fallback | Calls | Secs |",
        "|---|-------|-----|-------|-------|--------|----------|--------|---------|--------|----------|-------|------|",
    ]
    for r in rows:
        lines.append(
            f"| {r['index']} | {r['child_id']} | {r['day']} | {r['title']} | {r['value']} | "
            f"{', '.join(r['places'])} | {r['mechanic']} | {r['scenes']} | {r['endings']} | "
            f"{r['critic_score']} | {r['fallback_used']} | {r['groq_calls']} | {r['seconds']} |"
        )

    lines += ["", "## Twists", ""]
    for r in rows:
        lines.append(f"- **{r['title']}**: {r['twist'] or '(none)'}")

    lines += [
        "",
        "## Variety check",
        "",
        f"- Mechanics: {dict(mechanics)}",
        f"- Values: {dict(values)}",
        f"- Places (top): {places.most_common(8)}",
        f"- Repeated value+mechanic pairs: {[f'{a}/{b}×{n}' for (a,b), n in plots.items() if n > 1] or 'none'}",
        "",
        "## Best 3",
        "",
    ]
    for r in best:
        why = "high critic score" if r.get("critic_score") else "more scenes/endings, not fallback"
        if not r.get("fallback_used") and r.get("twist"):
            why += "; has twist"
        lines.append(f"1. **{r['title']}** ({r['child_id']}, {r['value']}) — {why}")

    lines += ["", "## Weakest 3", ""]
    for r in weakest:
        why = []
        if r.get("fallback_used"):
            why.append("used fallback")
        if (r.get("critic_score") or 10) < 7:
            why.append(f"critic {r.get('critic_score')}")
        if r["scenes"] < 2:
            why.append("few scenes")
        if r["validation_problems"]:
            why.append("validation issues")
        lines.append(f"1. **{r['title']}** ({r['child_id']}) — {', '.join(why) or 'lower rank'}")

    total_calls = sum(int(r.get("groq_calls") or 0) for r in rows)
    total_secs = round(sum(float(r.get("seconds") or 0) for r in rows), 1)
    lines += [
        "",
        "## Cost / speed",
        "",
        f"- Total Groq calls: **{total_calls}**",
        f"- Total wall time: **{total_secs}s**",
        f"- Avg per game: **{round(total_secs / max(1, len(rows)), 1)}s**, "
        f"**{round(total_calls / max(1, len(rows)), 1)}** calls",
        "",
        "## Validation",
        "",
    ]
    bad = [r for r in rows if r["validation_problems"]]
    if not bad:
        lines.append("All generated recipes passed schema/menu validation.")
    else:
        for r in bad:
            lines.append(f"- {r['title']}: {r['validation_problems'][:5]}")

    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {REPORT}")


if __name__ == "__main__":
    main()
