from __future__ import annotations

from game_mechanic_designer.agent import MECHANICS, _normalize


def test_normalize_sets_v2():
    data = _normalize({"title": "t", "value": "sharing", "scenes": [{"place": "park"}]}, {"hero": "Yusuf"})
    assert data["version"] == 2
    assert data["hero"] == "Yusuf"
    assert "trust" in data["variables"]


def test_mechanics_list():
    assert "collect" in MECHANICS and "follow" in MECHANICS
