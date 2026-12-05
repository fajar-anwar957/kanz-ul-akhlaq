from __future__ import annotations

from dialogue_writer.agent import write


def test_write_preserves_ids(monkeypatch):
    recipe = {
        "version": 2,
        "recipe_id": "r1",
        "hero": "Yusuf",
        "value": "sharing",
        "title": "Snack",
        "place": "kitchen",
        "intro_text": "Hi",
        "main_mechanic": "choice",
        "variables": {"trust": 0},
        "twist": {"scene_id": "s2", "description": "Hamza was saving half"},
        "scenes": [{"id": "s1", "place": "kitchen", "characters": [], "narration": "n", "steps": [{"type": "go_to", "spot": "kitchen_table"}]}],
        "endings": [{"id": "a", "text": "a"}, {"id": "b", "text": "b"}],
        "reflection_question": "q",
        "parent_note": "p",
    }

    def fake_ask_json(system, user, **kwargs):
        out = dict(recipe)
        out["intro_text"] = "Beta, look — one snack left."
        return out

    monkeypatch.setattr("dialogue_writer.agent.ask_json", fake_ask_json)
    out = write(recipe)
    assert out["recipe_id"] == "r1"
    assert out["version"] == 2
