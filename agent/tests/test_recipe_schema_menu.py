"""Every fallback + sample recipes must pass schema/menu rules; v1 stays valid."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
FALLBACK = ROOT / "recipes" / "fallback"

from shared.recipe_validate import load_menu, validate_recipe  # noqa: E402


def _fallbacks() -> list[Path]:
    return sorted(FALLBACK.glob("*.json"))


def test_ten_fallbacks_exist():
    # Core value pack is ≥10; extra story variants (e.g. honesty_doggi) are allowed.
    assert len(_fallbacks()) >= 10


@pytest.mark.parametrize("path", _fallbacks(), ids=lambda p: p.stem)
def test_fallback_valid_v1(path: Path):
    recipe = json.loads(path.read_text(encoding="utf-8"))
    # Fallbacks are v1-compatible (version optional)
    recipe.setdefault("version", 1)
    problems = validate_recipe(recipe)
    assert problems == [], problems


def test_v2_sample_requires_branches():
    menu = load_menu()
    sample = {
        "version": 2,
        "recipe_id": "sample-v2",
        "hero": "Mariyam",
        "value": "sharing",
        "title": "One roti",
        "place": "kitchen",
        "intro_text": "Hamza looks hungry.",
        "main_mechanic": "choice",
        "variables": {"trust": 0, "friendship": 0, "courage": 0},
        "twist": {"scene_id": "s2", "description": "Hamza saved half for Ammi."},
        "cast": [
            {
                "name": "Hamza",
                "goal": "get food",
                "feeling": "hopeful",
                "secret": "he already shared once today",
            }
        ],
        "scenes": [
            {
                "id": "s1",
                "place": "kitchen",
                "characters": [{"name": "Hamza", "spot": "kitchen_table", "state": "hopeful"}],
                "narration": "One roti left.",
                "steps": [
                    {"type": "go_to", "spot": "kitchen_table"},
                    {
                        "type": "choice",
                        "prompt": "What now?",
                        "options": [
                            {
                                "text": "Share with Hamza",
                                "action": "give_item",
                                "item": "roti",
                                "target": "Hamza",
                                "set": {"friendship": 2},
                                "next": "s2",
                            },
                            {
                                "text": "Eat it",
                                "action": "pick_up",
                                "item": "roti",
                                "next": "end_alone",
                            },
                        ],
                    },
                ],
            },
            {
                "id": "s2",
                "place": "kitchen",
                "is_twist": True,
                "characters": [{"name": "Ammi", "spot": "sink", "state": "happy"}],
                "narration": "Ammi smiles — Hamza was saving a piece for her too.",
                "steps": [
                    {
                        "type": "talk",
                        "turns": [
                            {"speaker": "Ammi", "line": "Shukriya, beta."},
                            {
                                "speaker": "hero",
                                "choices": [
                                    {"text": "We can share together.", "next": "end_kind"},
                                    {"text": "Hamza helped.", "next": "end_kind"},
                                ],
                            },
                        ],
                    }
                ],
            },
        ],
        "endings": [
            {"id": "end_kind", "title": "Together", "text": "Everyone eats a little."},
            {"id": "end_alone", "title": "Quiet", "text": "Hamza looks away."},
        ],
        "reflection_question": "Why did sharing feel good?",
        "parent_note": "Today Mariyam practised sharing.",
    }
    assert validate_recipe(sample, menu) == []


def test_v2_rejects_unknown_item():
    bad = {
        "version": 2,
        "recipe_id": "x",
        "hero": "Yusuf",
        "value": "sharing",
        "title": "t",
        "place": "kitchen",
        "intro_text": "i",
        "main_mechanic": "collect",
        "variables": {},
        "twist": {"scene_id": "s1", "description": "twist"},
        "scenes": [
            {
                "id": "s1",
                "place": "kitchen",
                "characters": [{"name": "Hamza"}],
                "narration": "n",
                "steps": [{"type": "collect", "items": ["magic_sword"], "count": 1}],
            },
            {
                "id": "s2",
                "place": "kitchen",
                "characters": [],
                "narration": "n",
                "steps": [{"type": "go_to", "spot": "sink"}],
            },
        ],
        "endings": [{"id": "a", "text": "a"}, {"id": "b", "text": "b"}],
        "reflection_question": "q",
        "parent_note": "p",
    }
    problems = validate_recipe(bad)
    assert any("magic_sword" in p or "unknown" in p for p in problems)
