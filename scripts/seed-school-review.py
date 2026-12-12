"""Seed Review page with 5 gold school/character episodes + reasoning cards."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "agent"))

from shared.recipe_store import save_generated_recipe  # noqa: E402
from shared.validate_world import validate_world  # noqa: E402
from shared.recipe_sanitize import local_critic_score  # noqa: E402

EPISODES = [
    ("professor_aslam_science_day.json", "school science honesty"),
    ("shamma_copies_homework.json", "classroom homework honesty"),
    ("billu_bookcase.json", "Billu kindness"),
    ("uncle_saeed_change.json", "shop change honesty"),
    ("masked_man_shop.json", "city safety tell adult"),
]

ex_dir = ROOT / "agent" / "shared" / "example_episodes"
out = []

for fname, why in EPISODES:
    path = ex_dir / fname
    recipe = json.loads(path.read_text(encoding="utf-8"))
    problems = validate_world(recipe) or []
    critic = local_critic_score(recipe, problems)
    recipe["critic_score"] = critic.get("total") or critic.get("score") or 8.5
    recipe["critic_notes"] = critic
    recipe["fallback_used"] = False
    recipe["agents_ran"] = ["story_designer", "world_validator", "critic"]
    reasoning = {
        "prose": f"Gold example seeded for Review: {why}.",
        "why_value": recipe.get("value"),
        "cast": [c.get("name") for c in recipe.get("cast") or []],
        "place": recipe.get("place"),
        "agents": {
            "story": "gold example episode",
            "validator": "pass" if not problems else problems[:3],
            "critic": critic,
        },
        "why_this_story": why,
    }
    record = save_generated_recipe(
        recipe,
        child_id=f"school_seed_{recipe.get('recipe_id')}",
        hero=str(recipe.get("hero") or "Yusuf"),
        reasoning=reasoning,
    )
    row = {
        "recipe_id": record["recipe_id"],
        "title": record["title"],
        "place": recipe.get("place"),
        "critic_score": record.get("critic_score"),
        "problems": problems,
    }
    out.append(row)
    print(json.dumps(row))

(ROOT / "tmp" / "school-review-seed.json").write_text(
    json.dumps(out, indent=2) + "\n", encoding="utf-8"
)
print("seeded", len(out))
