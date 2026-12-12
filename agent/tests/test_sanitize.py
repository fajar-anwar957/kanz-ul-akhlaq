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
    # action-shaped steps must become real step types
    types = [st.get("type") for sc in fixed["scenes"] for st in (sc.get("steps") or [])]
    assert types, "sanitize should keep steps"
    assert "action" not in types
    assert len(fixed["scenes"]) >= 1
    assert len(fixed.get("endings") or []) >= 2
    # Spot / item ids must not be left as inventable junk
    for sc in fixed["scenes"]:
        for st in sc.get("steps") or []:
            if st.get("item"):
                assert st["item"] != "item"
