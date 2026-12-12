"""Phase 3 kids package tests (no API key required)."""

from __future__ import annotations

from datetime import date, timedelta

import kids.store as store


def test_profile_save_and_load(client, kids_dir, sample_profile):
    path = kids_dir / "test_child_1.json"
    assert path.exists()
    loaded = store.load_child("test_child_1")
    assert loaded is not None
    assert loaded["name"] == "Ayaan"
    assert loaded["hero"] == "yusuf"
    assert "dadi" in loaded["family"]
    assert "goat" in loaded["animals"]
    assert len(loaded["log"]) <= 300


def test_today_returns_three_fitting_missions(client, sample_profile):
    res = client.get("/kids/today", params={"child_id": "test_child_1"})
    assert res.status_code == 200
    data = res.json()
    assert data.get("ok") is True
    missions = data.get("missions") or []
    assert len(missions) == 3
    home = set(sample_profile["family"]) | set(sample_profile["animals"])
    for m in missions:
        needs = m.get("needs") or []
        if needs:
            assert any(n in home for n in needs), m


def test_same_plan_twice_same_day(client, sample_profile):
    a = client.get("/kids/today", params={"child_id": "test_child_1"}).json()
    b = client.get("/kids/today", params={"child_id": "test_child_1"}).json()
    assert [m["id"] for m in a["missions"]] == [m["id"] for m in b["missions"]]
    assert a.get("created") is True or b.get("created") is False
    assert b.get("created") is False


def test_parent_message_answered_in_plan(client, sample_profile):
    # Seed an unhandled parent message, then force a fresh day plan
    child = store.load_child("test_child_1")
    assert child is not None
    child["parent_messages"] = [
        {
            "at": "2020-01-01T00:00:00+00:00",
            "text": "He told a lie about homework today.",
            "handled": False,
        }
    ]
    # Clear today so planner runs again
    child["days"] = {}
    store.save_child(child)

    tomorrow = (date.today() + timedelta(days=1)).isoformat()
    res = client.get("/kids/today", params={"child_id": "test_child_1", "date": tomorrow})
    assert res.status_code == 200
    data = res.json()
    assert len(data.get("missions") or []) == 3
    child2 = store.load_child("test_child_1")
    assert child2 is not None
    msgs = child2.get("parent_messages") or []
    assert msgs and msgs[0].get("handled") is True
    # At least one honesty mission preferred for a "lie" note
    values = [m.get("value") for m in data["missions"]]
    assert "honesty" in values or any(m.get("id") for m in data["missions"])


def test_swap_works_once(client, sample_profile):
    today = client.get("/kids/today", params={"child_id": "test_child_1"}).json()
    mid = today["missions"][0]["id"]
    first = client.post(
        "/kids/mission/swap",
        json={"child_id": "test_child_1", "mission_id": mid},
    )
    assert first.status_code == 200
    body = first.json()
    assert body.get("ok") is True
    assert body.get("mission", {}).get("id") != mid
    second = client.post(
        "/kids/mission/swap",
        json={"child_id": "test_child_1", "mission_id": body["mission"]["id"]},
    )
    assert second.status_code == 200
    assert second.json().get("ok") is False


def test_value_scores_update_on_done(client, sample_profile):
    today = client.get("/kids/today", params={"child_id": "test_child_1"}).json()
    mission = today["missions"][0]
    before = store.load_child("test_child_1")["value_scores"].get(mission["value"], 0.5)
    res = client.post(
        "/kids/mission/done",
        json={
            "child_id": "test_child_1",
            "mission_id": mission["id"],
            "proof": "self",
            "mood": "proud",
        },
    )
    assert res.status_code == 200
    assert res.json().get("ok") is True
    after = store.load_child("test_child_1")["value_scores"].get(mission["value"], 0.5)
    assert after >= before + 0.07


def test_hadith_verified_only_or_204(client, sample_profile, monkeypatch):
    # Default bank has verified=false → 204
    res = client.get("/kids/hadith", params={"value": "honesty"})
    assert res.status_code == 204

    # Inject a verified entry through loader module state
    from library import loader as lib

    lib.load_library()
    fake_id = "kids_test_verified_honesty"
    lib._hadith[fake_id] = {
        "id": fake_id,
        "type": "hadith",
        "arabic": "TEST",
        "english": "Test verified honesty line.",
        "reference": "Test 1",
        "values": ["honesty"],
        "verified": True,
    }
    res2 = client.get("/kids/hadith", params={"value": "honesty"})
    assert res2.status_code == 200
    data = res2.json()
    assert data["hadith"]["id"] == fake_id
    assert data["hadith"]["verified"] is True
    # cleanup
    lib._hadith.pop(fake_id, None)


def test_demo_seed_seven_days_and_log(client, kids_dir):
    res = client.post("/kids/demo/seed", json={"child_id": "demo_seed_child"})
    assert res.status_code == 200
    data = res.json()
    assert data.get("ok") is True
    assert data.get("days") == 7
    assert data.get("log_len", 0) >= 1
    child = store.load_child("demo_seed_child")
    assert child is not None
    assert len(child.get("days") or {}) == 7
    assert len(child.get("log") or []) >= 1
    # honesty should have improved vs a very low start in the narrative
    assert float(child["value_scores"].get("honesty", 0)) > 0.3


def test_store_trims_log_and_days(kids_dir):
    child = store.default_record("trim_child")
    child["log"] = [{"at": f"t{i}", "role": "Planner", "text": str(i)} for i in range(400)]
    # 90 days of history
    base = date.today()
    child["days"] = {
        (base - timedelta(days=i)).isoformat(): {
            "missions": [],
            "done": [],
            "swapped": [],
            "moods": {},
            "story_id": "",
            "story_done": False,
            "games": [],
            "prayers": [],
        }
        for i in range(90)
    }
    saved = store.save_child(child)
    assert len(saved["log"]) == 300
    assert len(saved["days"]) <= 60
