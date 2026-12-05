from __future__ import annotations

from live_director.agent import direct


def test_hint_on_idle():
    out = direct({"twist": {"description": "x"}}, [{"idle_seconds": 40}], use_llm=False)
    assert out["action"] == "hint"
    assert out["insert_steps"]


def test_bonus_on_fast():
    out = direct({}, [{"finished_fast": True}], use_llm=False)
    assert out["action"] == "bonus"


def test_consequence_on_poor():
    out = direct({}, [{"poor_choice": True}], use_llm=False)
    assert out["action"] == "consequence"
