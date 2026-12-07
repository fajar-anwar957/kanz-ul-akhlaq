"""Add Ali + story props needed for gold v3 episodes."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    chars_path = ROOT / "shared" / "characters.json"
    data = json.loads(chars_path.read_text(encoding="utf-8"))
    ids = {c["id"] for c in data["characters"]}
    if "Ali" not in ids:
        ali = {
            "id": "Ali",
            "age": 10,
            "role": "classmate",
            "personality": "sensitive, proud of school things, recovers with kindness",
            "voice": {
                "style": "Soft kid voice. Short worried lines, then grateful.",
                "examples": [
                    "My new pencil is gone!",
                    "Please help me look.",
                    "Shukriya — you are a real friend.",
                ],
            },
            "relationships": {
                "Yusuf": "classmate friend",
                "Mariyam": "classmate",
                "Bilal": "classmate",
                "Professor Aslam": "teacher",
                "Aunty Amina": "teacher",
                "Shamma": "classmate",
            },
            "normally_in": ["school"],
            "may_visit": ["outdoor", "city", "mosque"],
            "never_in": ["kitchen", "bedroom"],
            "notes": "Classmate at school. Pencil stories, desk neighbour.",
        }
        out = []
        inserted = False
        for c in data["characters"]:
            out.append(c)
            if c["id"] == "Bilal" and not inserted:
                out.append(ali)
                inserted = True
        if not inserted:
            out.append(ali)
        data["characters"] = out
        chars_path.write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print("added Ali")
    else:
        print("Ali already present")

    menu_path = ROOT / "shared" / "menu.json"
    menu = json.loads(menu_path.read_text(encoding="utf-8"))
    char_ids = {c["id"] for c in menu.get("characters", [])}
    if "Ali" not in char_ids:
        menu.setdefault("characters", []).append(
            {"id": "Ali", "role": "classmate", "places": ["school"]}
        )
        print("menu Ali added")
    items = set(menu.get("items") or [])
    for it in [
        "pencil",
        "egg",
        "eggs",
        "prayer_cap",
        "cap",
        "cake",
        "cake_slice",
        "bag",
        "gift",
        "shaving",
    ]:
        if it not in items:
            menu.setdefault("items", []).append(it)
    # school spots in menu
    spots = menu.setdefault("spots", {})
    school_spots = list(spots.get("school") or [])
    for s in ("classroom_bin", "classroom_shelf", "bilal_bag"):
        if s not in school_spots:
            school_spots.append(s)
    spots["school"] = school_spots
    outdoor_spots = list(spots.get("outdoor") or [])
    for s in ("garden_soil", "egg_nest"):
        if s not in outdoor_spots:
            outdoor_spots.append(s)
    spots["outdoor"] = outdoor_spots
    kitchen_spots = list(spots.get("kitchen") or [])
    if "cake_plate" not in kitchen_spots:
        kitchen_spots.append("cake_plate")
    spots["kitchen"] = kitchen_spots
    mosque_spots = list(spots.get("mosque") or [])
    if "shoe_rack" not in mosque_spots:
        mosque_spots.append("shoe_rack")
    spots["mosque"] = mosque_spots
    menu_path.write_text(
        json.dumps(menu, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print("menu patched")

    wi_path = ROOT / "shared" / "world_index.json"
    wi = json.loads(wi_path.read_text(encoding="utf-8"))
    places = {p["id"]: p for p in wi["places"]}

    def ensure_spot(place_id: str, spot_id: str, pos: dict) -> None:
        p = places[place_id]
        spots_map = p.setdefault("spots", {})
        if spot_id not in spots_map:
            spots_map[spot_id] = pos
            print(f"spot {place_id}/{spot_id}")

    def ensure_obj(place_id: str, obj: dict) -> None:
        p = places[place_id]
        objs = p.setdefault("objects", [])
        if any(o.get("id") == obj["id"] for o in objs):
            return
        objs.append(obj)
        print(f"obj {obj['id']}")

    ensure_spot("school", "classroom_bin", {"x": 3.5, "y": 0, "z": 2.0})
    ensure_spot("school", "classroom_shelf", {"x": 4.0, "y": 0, "z": -2.0})
    ensure_spot("school", "bilal_bag", {"x": 0.8, "y": 0, "z": -1.2})
    for oid, typ, spot, actions, pos in [
        (
            "school_bin",
            "shelf",
            "classroom_bin",
            ["look", "take_item", "put_item"],
            {"x": 3.5, "y": 0, "z": 2.0},
        ),
        (
            "school_shelf",
            "shelf",
            "classroom_shelf",
            ["look", "take_item", "put_item"],
            {"x": 4.0, "y": 0, "z": -2.0},
        ),
        (
            "school_bag_bilal",
            "shelf",
            "bilal_bag",
            ["look", "take_item", "put_item"],
            {"x": 0.8, "y": 0, "z": -1.2},
        ),
    ]:
        ensure_obj(
            "school",
            {
                "id": oid,
                "type": typ,
                "place": "school",
                "position": pos,
                "actions": actions,
                "source": "story_prop",
                "spot": spot,
            },
        )
    for z in places["school"].get("activity_zones") or []:
        if z.get("id") == "school_desk_area":
            for s in [
                "classroom_bin",
                "classroom_shelf",
                "bilal_bag",
                "desk_row_1",
                "desk_row_2",
            ]:
                if s not in z["spots"]:
                    z["spots"].append(s)
            for oid in ["school_bin", "school_shelf", "school_bag_bilal"]:
                if oid not in z["object_ids"]:
                    z["object_ids"].append(oid)

    ensure_spot("outdoor", "garden_soil", {"x": -5.5, "y": 0, "z": 4.2})
    ensure_spot("outdoor", "egg_nest", {"x": 5.2, "y": 0, "z": 3.2})
    for oid, typ, spot, actions, pos in [
        (
            "outdoor_garden_patch",
            "shelf",
            "garden_corner",
            ["look", "put_item", "take_item"],
            {"x": -6, "y": 0, "z": 4},
        ),
        (
            "outdoor_coop",
            "shelf",
            "coop",
            ["look", "take_item", "put_item"],
            {"x": 5, "y": 0, "z": 3},
        ),
        (
            "outdoor_egg_nest",
            "shelf",
            "egg_nest",
            ["look", "take_item"],
            {"x": 5.2, "y": 0, "z": 3.2},
        ),
        (
            "outdoor_kennel",
            "shelf",
            "doggi_kennel",
            ["look", "put_item"],
            {"x": 4.5, "y": 0, "z": 3.2},
        ),
    ]:
        ensure_obj(
            "outdoor",
            {
                "id": oid,
                "type": typ,
                "place": "outdoor",
                "position": pos,
                "actions": actions,
                "source": "story_prop",
                "spot": spot,
            },
        )
    for z in places["outdoor"].get("activity_zones") or []:
        if z.get("id") in ("yard_path_area", "yard_calf_pen"):
            for s in [
                "garden_soil",
                "egg_nest",
                "garden_corner",
                "coop",
                "doggi_kennel",
            ]:
                if s not in z["spots"]:
                    z["spots"].append(s)
            for oid in [
                "outdoor_garden_patch",
                "outdoor_coop",
                "outdoor_egg_nest",
                "outdoor_kennel",
            ]:
                if oid not in z["object_ids"]:
                    z["object_ids"].append(oid)

    ensure_spot("kitchen", "cake_plate", {"x": 0.2, "y": 0, "z": 0.2})
    ensure_obj(
        "kitchen",
        {
            "id": "kitchen_cake_plate",
            "type": "table",
            "place": "kitchen",
            "position": {"x": 0.2, "y": 0, "z": 0.2},
            "actions": ["look", "take_item", "put_item"],
            "source": "story_prop",
            "spot": "cake_plate",
        },
    )
    for z in places["kitchen"].get("activity_zones") or []:
        if "cake_plate" not in z.get("spots", []):
            z.setdefault("spots", []).append("cake_plate")
        if "kitchen_cake_plate" not in z.get("object_ids", []):
            z.setdefault("object_ids", []).append("kitchen_cake_plate")

    ensure_spot("mosque", "shoe_rack", {"x": -1.5, "y": 0, "z": 2.5})
    ensure_obj(
        "mosque",
        {
            "id": "mosque_shoe_rack",
            "type": "shelf",
            "place": "mosque",
            "position": {"x": -1.5, "y": 0, "z": 2.5},
            "actions": ["look", "take_item", "put_item"],
            "source": "story_prop",
            "spot": "shoe_rack",
        },
    )
    ensure_obj(
        "mosque",
        {
            "id": "mosque_cap_hook",
            "type": "shelf",
            "place": "mosque",
            "position": {"x": -1.2, "y": 0, "z": 2.2},
            "actions": ["look", "take_item", "put_item"],
            "source": "story_prop",
            "spot": "shoe_rack",
        },
    )
    for z in places["mosque"].get("activity_zones") or []:
        if "shoe_rack" not in z.get("spots", []):
            z.setdefault("spots", []).append("shoe_rack")
        for oid in ["mosque_shoe_rack", "mosque_cap_hook"]:
            if oid not in z.get("object_ids", []):
                z.setdefault("object_ids", []).append(oid)

    # home bookcase already exists for Billu
    wi_path.write_text(json.dumps(wi, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("world_index patched")


if __name__ == "__main__":
    main()
