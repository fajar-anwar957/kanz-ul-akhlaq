from __future__ import annotations

from shared.recipe_sanitize import sanitize_recipe
from shared.recipe_validate import validate_recipe


def test_sanitize_fixes_action_steps():
    raw = {
        "version": 2,
        "recipe_id": "r",
        "hero": "Yusuf",
        "value": "kindness",
        "title": "Park",
        "place": "park",
        "intro_text": "Hi",
        "main_mechanic": "choice",
        "variables": {},
        "twist": {"scene_id": "s2", "description": "Zara was shy"},
        "scenes": [
            {
                "id": "s1",
                "place": "park",
                "characters": [{"name": "Zara"}],
                "narration": "n",
                "steps": [
                    {"type": "action", "action": "walk", "target": "park"},
                    {"type": "action", "target": "park_bench"},
                ],
            }
        ],
        "endings": [],
        "reflection_question": "q",
        "parent_note": "p",
    }
    fixed = sanitize_recipe(raw)
    problems = validate_recipe(fixed)
    assert problems == [], problems
    assert len(fixed["scenes"]) >= 2
    assert len(fixed["endings"]) >= 2
