"""Live accuracy check: parent note → value, place, and (when built) the story.

The Listener is the value decision. Each labeled note is sent once, live.
A finished episode is scored on whether its value, place, and shots match.
"""

from __future__ import annotations

from typing import Any

from director.catalog import load_catalog

# Expected answers a human would mark. Two named people, because the Listener requires that.
CASES: list[dict[str, str]] = [
    {
        "id": "lie_school",
        "note": "Bilal lied to Teacher Amina at school and said he did not take Shamma's pencil.",
        "value": "honesty",
        "place": "school",
    },
    {
        "id": "share_snack",
        "note": "At home Hamza would not share his snack with Bilal, and Ammi saw it.",
        "value": "sharing",
        "place": "home",
    },
    {
        "id": "rude_elder",
        "note": "Bilal spoke rudely to Dada Jan at home and would not help him to the sofa. Ammi was upset.",
        "value": "respect_for_elders",
        "place": "home",
    },
    {
        "id": "litter_park",
        "note": "Bilal dropped sweet wrappers in the city park and Shamma asked him to pick them up.",
        "value": "cleanliness",
        "place": "city",
    },
    {
        "id": "promise_homework",
        "note": "Shamma promised Teacher Amina she would finish her homework at school, then she did not.",
        "value": "keeping_promises",
        "place": "school",
    },
    {
        "id": "kind_friend",
        "note": "At school Shamma was left out at break and Bilal walked away instead of sitting with her.",
        "value": "kindness",
        "place": "school",
    },
]


def score_listener(case: dict[str, str], heard: dict[str, Any] | None, error: str = "") -> dict[str, Any]:
    catalog = load_catalog()
    place_ids = set(catalog["place_ids"])
    value_ids = {v["id"] for v in catalog["values"]}
    got_value = str((heard or {}).get("value") or "")
    got_place = str((heard or {}).get("place") or "")
    who = list((heard or {}).get("who") or [])
    value_ok = got_value == case["value"]
    place_ok = got_place == case["place"] and got_place in place_ids
    value_real = got_value in value_ids
    # One point for the value, one for the place. A crash is zero.
    points = int(value_ok) + int(place_ok)
    return {
        "id": case["id"],
        "note": case["note"],
        "expected_value": case["value"],
        "got_value": got_value,
        "value_ok": value_ok,
        "value_real": value_real,
        "expected_place": case["place"],
        "got_place": got_place,
        "place_ok": place_ok,
        "who": who,
        "points": points,
        "out_of": 2,
        "error": error,
    }


def score_episode(episode: dict[str, Any], *, expected_value: str = "", expected_place: str = "") -> dict[str, Any]:
    """How faithfully a built episode can be played in the worlds we have."""
    catalog = load_catalog()
    place_ids = set(catalog["place_ids"])
    value_ids = {v["id"] for v in catalog["values"]}
    value = str(episode.get("value") or "")
    place = str(episode.get("place") or "")
    intro = ((episode.get("intro_cutscene") or {}).get("shots")) or []
    scenes = episode.get("scenes") or []
    endings = episode.get("endings") or []
    checks = {
        "value_known": value in value_ids,
        "value_match": (not expected_value) or value == expected_value,
        "place_known": place in place_ids,
        "place_match": (not expected_place) or place == expected_place,
        "has_intro": len(intro) >= 4,
        "has_scenes": len(scenes) >= 1,
        "has_ending": len(endings) >= 1,
    }
    hit = sum(1 for ok in checks.values() if ok)
    return {
        "title": episode.get("title") or "",
        "value": value,
        "place": place,
        "intro_shots": len(intro),
        "scenes": len(scenes),
        "endings": len(endings),
        "checks": checks,
        "points": hit,
        "out_of": len(checks),
        "accuracy": round(100 * hit / max(1, len(checks))),
    }


def run_value_probe(cases: list[dict[str, str]] | None = None) -> dict[str, Any]:
    from director.listener import listen

    rows = []
    for case in cases or CASES:
        error = ""
        heard = None
        try:
            heard = listen(case["note"])
        except Exception as exc:
            error = str(exc).replace("\n", " ")[:240]
        rows.append(score_listener(case, heard, error))
    value_hit = sum(1 for row in rows if row["value_ok"])
    place_hit = sum(1 for row in rows if row["place_ok"])
    n = max(1, len(rows))
    return {
        "cases": len(rows),
        "value_accuracy": round(100 * value_hit / n),
        "place_accuracy": round(100 * place_hit / n),
        "value_hits": value_hit,
        "place_hits": place_hit,
        "rows": rows,
    }
