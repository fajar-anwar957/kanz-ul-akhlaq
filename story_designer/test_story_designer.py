from __future__ import annotations

from story_designer.agent import _check
from shared.recipe_validate import load_menu


def test_check_rejects_lecture_shape():
    menu = load_menu()
    bad = {"title": "x", "value": "not_a_value", "endings": [{"id": "a"}]}
    problems = _check(bad, menu)
    assert problems


def test_check_accepts_minimal():
    menu = load_menu()
    good = {
        "title": "Billu waits",
        "value": "kindness_to_animals",
        "dilemma": "Help Billu or chase the ball?",
        "twist": {"description": "Billu guards Zara's flower"},
        "endings": [
            {"id": "end_a", "text": "ok"},
            {"id": "end_b", "text": "also ok"},
        ],
        "cast": [{"name": "Billu", "goal": "guard", "feeling": "worried", "secret": "flower"}],
    }
    assert _check(good, menu) == []
