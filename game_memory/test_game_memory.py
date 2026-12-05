from __future__ import annotations

import json
from pathlib import Path

from game_memory.agent import brief_for_designers, default_memory, record_game, run

HERE = Path(__file__).resolve().parent


def test_record_and_brief(tmp_path, monkeypatch):
    import game_memory.agent as mem

    monkeypatch.setattr(mem, "STORE_DIR", tmp_path)
    memory = default_memory("child_a", "Yusuf")
    recipe = {
        "recipe_id": "r1",
        "title": "Billu waits",
        "value": "kindness_to_animals",
        "main_mechanic": "collect",
        "twist": {"scene_id": "s2", "description": "Billu hid under the bench"},
        "scenes": [{"place": "park", "characters": [{"name": "Billu"}], "steps": [{"type": "go_to"}]}],
    }
    record_game(memory, recipe=recipe, critic_score=8.0, points=5)
    brief = brief_for_designers(memory)
    assert brief["last_mechanic"] == "collect"
    assert "kindness_to_animals" in brief["recent_values"]
    assert "Billu" in brief["favourite_characters"]


def test_run_json():
    out = run(json.dumps({"child_id": "t_mem_run", "hero": "Mariyam", "op": "brief"}))
    assert out["mode"] in ("brief", "load")
    assert "brief" in out
