from __future__ import annotations

from critic_agent.agent import critique


def test_critique_fails_invalid(monkeypatch):
    bad = {
        "recipe_id": "r",
        "hero": "Yusuf",
        "value": "not_real",
        "title": "t",
        "place": "nope",
        "intro_text": "i",
        "scenes": [],
        "reflection_question": "q",
        "parent_note": "p",
        "version": 2,
    }

    def boom(*a, **k):
        raise RuntimeError("no llm")

    monkeypatch.setattr("critic_agent.agent.ask_json", boom)
    out = critique(bad)
    assert out["pass"] is False
    assert out["total"] < 7
