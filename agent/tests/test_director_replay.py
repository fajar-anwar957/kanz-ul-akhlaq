"""Run the real writers' room with saved writer answers (no API key needed).

The answers in fixtures/director_tv were written for this parent message:
Hamza was rude to Dadi Jan about the TV remote in the living room.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures" / "director_tv"
MESSAGE = (
    "Aaj Hamza ne Dadi Jan se TV ke remote par badtameezi ki. Dadi Jan apna drama dekhna "
    "chahti thin, Hamza ne remote chheen liya aur zor se bola. Dadi Jan udaas ho gayin. "
    "Living room mein hua."
)


@pytest.fixture()
def episode(monkeypatch):
    import shared.llm as llm
    import director.llm_call as llm_call
    import director.pipeline as pipeline

    calls = {"n": 0}

    def replay(system, user, **kwargs):
        calls["n"] += 1
        llm._last_call_meta = {"provider": "replay", "model": "fixture"}
        return (FIXTURES / f"{calls['n']}.json").read_text(encoding="utf-8")

    monkeypatch.setattr(llm_call, "ask_llm", replay)
    monkeypatch.setattr(pipeline, "_prewarm_voices", lambda ep: False)
    monkeypatch.setattr(pipeline, "load_memory", lambda child_id, hero: {})
    monkeypatch.setattr(pipeline, "set_prepared", lambda memory, ep: None)
    monkeypatch.setattr(pipeline, "_save_for_review", lambda ep, **kw: None)
    # The critic may also call the LLM; route it to the same replay.
    import director.critic as critic

    if hasattr(critic, "ask_llm"):
        monkeypatch.setattr(critic, "ask_llm", replay)
    result = pipeline.run_writers_room(child_id="c001", hero="Yusuf", parent_message=MESSAGE)
    return result["episode"]


def test_keeps_parent_place_and_passes_validator(episode):
    assert episode["place"] == "home"
    assert episode["zone"].startswith("living_room")
    assert episode["validator_problems"] == []


def test_say_options_on_one_talk_with_the_right_person(episode):
    talks = [s for sc in episode["scenes"] for s in sc.get("steps") or [] if s.get("say_options")]
    assert len(talks) == 1
    talk = talks[0]
    assert talk["with"] == "Dadi Jan"
    assert {o["reaction"]["speaker"] for o in talk["say_options"]} == {"Dadi Jan"}
    unkind = [o for o in talk["say_options"] if o["kind"] == "unkind"]
    assert unkind and unkind[0]["try_again"] is True


def test_camera_looks_at_the_speaker(episode):
    shots = list(episode["intro_cutscene"]["shots"])
    for ending in episode["endings"]:
        shots += ending["outro_cutscene"]["shots"]
    for shot in shots:
        if not shot.get("lines") or shot.get("shot") in ("wide", "pan"):
            continue
        speaker = shot["lines"][0]["speaker"]
        want = "hero" if speaker in ("Yusuf", "hero") else speaker
        assert shot["focus"] == want, shot
        assert any(a["id"] == want for a in shot["actors"]), shot


def test_scene_menus_have_one_forward_action(episode):
    for scene in episode["scenes"]:
        actions = scene.get("actions") or []
        assert 2 <= len(actions) <= 3
        assert sum(1 for a in actions if a["forward"]) == 1


def test_play_goal_is_not_an_act1_line(episode):
    goal = episode["scenes"][0]["goal_text"]
    assert "snatches" not in goal


def test_no_ids_in_spoken_lines(episode):
    text = json.dumps(episode["intro_cutscene"], ensure_ascii=False)
    for scene in episode["scenes"]:
        for step in scene.get("steps") or []:
            for line in step.get("lines") or []:
                assert "_" not in line["text"], line
    assert "home_sofa" not in text


def test_spoiler_check_catches_act2_doing_the_kind_choice():
    from director.critic import _spoils_kind_choice

    plan = {"options": [{"kind": "kind", "text": "Help Hamza give the remote back and say sorry"}]}
    assert _spoils_kind_choice(plan, [{"lines": [{"text": "Hamza never said sorry."}]}]) == ""
    assert _spoils_kind_choice(plan, [{"lines": [{"text": "I am sorry, Dadi Jan."}]}]) == "saying sorry"
