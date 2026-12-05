"""
Run fatima_quest tests through the existing agent.

Usage (from this folder):
  python3 run_tests.py
  python3 run_tests.py 1
"""

from __future__ import annotations

import csv
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTS_PATH = HERE / "tests.json"
REPORT_PATH = HERE / "test_report.csv"
PLACEHOLDER_INPUT = "(write your test message here)"

# Used only if tests.json is still the starter placeholder.
DEFAULT_TESTS = [
    {
        "id": 1,
        "type": "normal",
        "input": "Difficulty: easy. Story: Billu Needs Water. World: park. Characters: hero, cat, grandmother, friend_boy. Objects: water_bottle, tap, ball, bench. It is a hot afternoon. Billu the cat sits by the bench, thirsty and sad. A water bottle is near the tap. A friend calls the hero to play ball. Value: kindness.",
        "good_answer_should": "Return valid quest JSON with easy difficulty, world park, 3 steps, one choice_point, repair_step say_sorry, both endings, and summary.",
    },
    {
        "id": 2,
        "type": "normal",
        "input": "Difficulty: easy. Story: Share the Biscuits. World: home. Characters: hero, little_sister, mother, friend_girl. Objects: biscuit_box, lunchbox, door. Little sister looks hungry. Mother is busy. A biscuit box is on the table. A friend waits at the door. Value: sharing.",
        "good_answer_should": "Easy quest at home with 3 building steps, kind share vs tempting keep choice, say_sorry repair, and gentle endings.",
    },
    {
        "id": 3,
        "type": "normal",
        "input": "Difficulty: easy. Story: Pick Up the Litter. World: park. Characters: hero, friend_boy, elderly_neighbour. Objects: litter, bin, ball, bench. A wrapper sits by the bench. The neighbour looks worried about the dirty park. A friend wants to kick the ball. Value: cleanliness.",
        "good_answer_should": "Easy park quest using only library ids, 3 steps, one kind clean choice and one tempting play choice, plus repair and summary.",
    },
    {
        "id": 4,
        "type": "normal",
        "input": "Difficulty: easy. Story: Open the Door for Dadi. World: home. Characters: hero, grandmother, little_brother, mother. Objects: door, shoes, book. Grandmother stands outside with bags. Little brother plays with shoes. Mother asks the hero to help. Value: respect.",
        "good_answer_should": "Easy home quest with open_door kind path, 3 steps, one choice_point, repair_step, and both endings.",
    },
    {
        "id": 5,
        "type": "normal",
        "input": "Difficulty: easy. Story: Return the Purse. World: market. Characters: hero, shopkeeper, father, friend_girl. Objects: purse, fruit_basket, coins. A purse lies near the fruit stall. The shopkeeper looks busy. Father asks the hero to notice lost things. Value: honesty.",
        "good_answer_should": "Easy market quest with return_item as kind choice, tempting keep coins as unkind, 3 steps, repair and summary.",
    },
    {
        "id": 6,
        "type": "normal",
        "input": "Difficulty: easy. Story: Say Thank You to Teacher. World: school. Characters: hero, teacher, new_student, friend_boy. Objects: book, schoolbag, lunchbox. Teacher lends a book. A new student looks shy nearby. A friend waves to go play. Value: gratitude.",
        "good_answer_should": "Easy school quest with thank-you path, 3 steps, one choice, say_sorry repair, kind and unkind endings.",
    },
    {
        "id": 7,
        "type": "normal",
        "input": "Difficulty: easy. Story: Wait for the Swing. World: park. Characters: hero, child_wheelchair, friend_girl, grandmother. Objects: swing, ball, bench. The swing is free soon. Another child waits patiently. A friend wants to rush and take the swing first. Value: patience.",
        "good_answer_should": "Easy park quest teaching wait_turn, 3 steps, tempting rush choice, repair_step, and gentle endings.",
    },
    {
        "id": 8,
        "type": "normal",
        "input": "Difficulty: easy. Story: Water the Dry Plant. World: home. Characters: hero, mother, little_sister. Objects: plant, watering_can, tap, ball. The plant looks dry. Mother asks for help before playtime. A ball waits by the door. Value: responsibility.",
        "good_answer_should": "Easy home quest with water_plant kind path, 3 steps, one choice_point, repair, both endings, max_points 10.",
    },
    {
        "id": 9,
        "type": "normal",
        "input": "Difficulty: easy. Story: Comfort a Sad Friend. World: school. Characters: hero, friend_girl, teacher, new_student. Objects: doll, book, bench. Friend girl sits sad after dropping her doll. Teacher is nearby. The new student watches. Value: kindness.",
        "good_answer_should": "Easy school quest with comfort as kind choice, 3 steps, library-only ids, repair_step and summary.",
    },
    {
        "id": 10,
        "type": "normal",
        "input": "Difficulty: easy. Story: Help Grandpa Stand. World: masjid. Characters: hero, grandfather, father, friend_boy. Objects: shoes, water_bottle, door. Grandfather slips a little near the shoe rack and looks worried. Father asks the hero to help kindly. Value: respect.",
        "good_answer_should": "Easy masjid quest with help_up kind path, 3 steps, one choice, say_sorry repair, and both endings.",
    },
    {
        "id": 11,
        "type": "normal",
        "input": "Difficulty: medium. Story: The Extra Coins. World: market. Characters: hero, shopkeeper, father, friend_girl. Objects: fruit_basket, coins, purse. Father buys fruit. Uncle Jameel gives too many coins by mistake. A friend waits to buy a sweet. Value: honesty.",
        "good_answer_should": "Medium market quest with about 4 steps, return_item kind choice, tempting keep coins, repair and two endings.",
    },
    {
        "id": 12,
        "type": "normal",
        "input": "Difficulty: medium. Story: Invite the New Student. World: school. Characters: hero, new_student, teacher, friend_boy. Objects: ball, book, lunchbox, schoolbag. A new student sits alone. Teacher hopes someone will include them. Friends call to play without the new child. Value: kindness.",
        "good_answer_should": "Medium school quest with invite_to_play kind path, 4 steps, one choice_point matching a step, repair and summary.",
    },
    {
        "id": 13,
        "type": "normal",
        "input": "Difficulty: medium. Story: Turn Off the Tap. World: home. Characters: hero, mother, little_brother, friend_girl. Objects: tap, watering_can, plant, ball. The tap is running. Mother asks the hero to save water before going out. A friend calls from outside. Value: responsibility.",
        "good_answer_should": "Medium home quest with turn_off kind choice, about 4 steps, tempting rush outside, repair_step and endings.",
    },
    {
        "id": 14,
        "type": "normal",
        "input": "Difficulty: medium. Story: Share Lunch at School. World: school. Characters: hero, friend_boy, child_wheelchair, teacher. Objects: lunchbox, biscuit_box, book. A classmate forgot lunch and looks sad. Friends want to eat quickly and go play. Value: sharing.",
        "good_answer_should": "Medium school quest teaching share, 4 steps, one tempting selfish choice, say_sorry repair, both endings.",
    },
    {
        "id": 15,
        "type": "normal",
        "input": "Difficulty: medium. Story: Tidy the Shoes. World: masjid. Characters: hero, father, grandfather, friend_boy. Objects: shoes, door, water_bottle. Shoes are scattered by the rack. Grandfather looks tired. Friends want to rush inside first. Value: respect.",
        "good_answer_should": "Medium masjid quest with clean/tidy kind path, about 4 steps, library ids only, repair and summary.",
    },
    {
        "id": 16,
        "type": "normal",
        "input": "Difficulty: medium. Story: Return the Toy Car. World: park. Characters: hero, little_brother, elderly_neighbour, friend_girl. Objects: toy_car, bench, ball, bin. Little brother left a toy car on the bench. The neighbour looks worried someone will lose it. Friends call to play ball. Value: responsibility.",
        "good_answer_should": "Medium park quest with return_item or give kind choice, 4 steps, one choice_point, repair and endings.",
    },
    {
        "id": 17,
        "type": "normal",
        "input": "Difficulty: medium. Story: Thank the Shopkeeper. World: market. Characters: hero, shopkeeper, mother, friend_girl. Objects: fruit_basket, coins, purse. Mother buys fruit. The shopkeeper is busy but kind. A friend wants to leave without saying thanks. Value: gratitude.",
        "good_answer_should": "Medium market quest with say_thank_you kind path, about 4 steps, tempting rush away, repair and both endings.",
    },
    {
        "id": 18,
        "type": "normal",
        "input": "Difficulty: medium. Story: Wait for Your Turn with the Ball. World: park. Characters: hero, friend_boy, friend_girl, grandmother. Objects: ball, bench, swing. Everyone wants the ball. Grandmother reminds the children to wait. Grabbing first looks easy. Value: patience.",
        "good_answer_should": "Medium park quest with wait_turn kind choice, 4 steps, one choice_point, say_sorry repair, summary of 2 or 3 sentences.",
    },
    {
        "id": 19,
        "type": "normal",
        "input": "Difficulty: medium. Story: Tell the Truth about the Vase. World: home. Characters: hero, mother, little_sister, father. Objects: broken_vase, ball, door. The vase is broken after play. Mother asks what happened. Hiding it looks easy. Value: honesty.",
        "good_answer_should": "Medium home quest with tell_truth kind path, about 4 steps, tempting hide choice, repair_step and gentle unkind ending.",
    },
    {
        "id": 20,
        "type": "normal",
        "input": "Difficulty: medium. Story: Clean the Park Bench. World: park. Characters: hero, elderly_neighbour, friend_boy, cat. Objects: litter, bin, bench, water_bottle. Litter is near the bench. The neighbour looks sad. Friends want to ignore it and play. Value: cleanliness.",
        "good_answer_should": "Medium park quest with clean kind choice, 4 steps, one choice_point, repair, both endings, max_points 10.",
    },
    {
        "id": 21,
        "type": "normal",
        "input": "Difficulty: hard. Story: Rescue the Thirsty Plant. World: home. Characters: hero, mother, little_sister, friend_boy. Objects: plant, watering_can, tap, schoolbag, ball. Mother asks the hero to water the dry plant before playing. A friend calls with a ball. Value: responsibility.",
        "good_answer_should": "Hard home quest with 4 or 5 steps, water_plant kind choice, tempting play path, repair_step, both endings and summary.",
    },
    {
        "id": 22,
        "type": "normal",
        "input": "Difficulty: hard. Story: The Lost Purse at Market. World: market. Characters: hero, shopkeeper, elderly_neighbour, father, friend_girl. Objects: purse, coins, fruit_basket, biscuit_box. An elderly neighbour drops a purse. The shopkeeper is busy. Keeping the coins looks easy. Value: honesty.",
        "good_answer_should": "Hard market quest with 4 or 5 steps, return_item kind path, tempting keep coins, say_sorry repair, and gentle endings.",
    },
    {
        "id": 23,
        "type": "normal",
        "input": "Difficulty: hard. Story: Include Everyone in Play. World: school. Characters: hero, child_wheelchair, new_student, friend_boy, teacher. Objects: ball, book, lunchbox, schoolbag. Two children feel left out at playtime. Friends want a fast game without them. Teacher watches kindly. Value: kindness.",
        "good_answer_should": "Hard school quest with 4 or 5 steps, invite_to_play kind choice, tempting exclude path that is lazy not cruel, repair and endings.",
    },
    {
        "id": 24,
        "type": "normal",
        "input": "Difficulty: hard. Story: Carry the Fruit and Help. World: market. Characters: hero, mother, shopkeeper, little_brother, friend_girl. Objects: fruit_basket, water_bottle, coins, purse. Mother needs help with a heavy fruit basket. Little brother is tired. Rushing off with a friend looks easier. Value: respect.",
        "good_answer_should": "Hard market quest with 4 or 5 building steps, kind help/give path, one choice_point, repair_step and summary.",
    },
    {
        "id": 25,
        "type": "normal",
        "input": "Difficulty: hard. Story: Shoes, Water and Patience. World: masjid. Characters: hero, grandfather, father, friend_boy, elderly_neighbour. Objects: shoes, water_bottle, door, litter, bin. The shoe area is messy and a neighbour needs the door opened. Friends want to rush in first. Value: patience.",
        "good_answer_should": "Hard masjid quest with 4 or 5 steps, wait_turn or open_door kind path, tempting rush choice, repair and both endings.",
    },
    {
        "id": 26,
        "type": "normal",
        "input": "Difficulty: hard. Story: Share and Clean Together. World: park. Characters: hero, friend_girl, friend_boy, grandmother, cat. Objects: biscuit_box, litter, bin, bench, ball. Friends bring biscuits. Litter is near the bench. Grabbing biscuits and ignoring litter looks easy. Value: sharing.",
        "good_answer_should": "Hard park quest with 4 or 5 steps, share and clean kind actions, one choice_point, say_sorry repair, summary.",
    },
    {
        "id": 27,
        "type": "normal",
        "input": "Difficulty: hard. Story: Thank Mum and Own the Mistake. World: home. Characters: hero, mother, father, little_sister, friend_girl. Objects: broken_vase, doll, door, ball. A vase breaks during play. Mother looks worried. Blaming someone else looks easy. Value: honesty.",
        "good_answer_should": "Hard home quest with 4 or 5 steps, tell_truth kind path, tempting blame/hide choice that is not cruel, repair and gentle endings.",
    },
    {
        "id": 28,
        "type": "normal",
        "input": "Difficulty: hard. Story: Umbrella in the Rain. World: park. Characters: hero, elderly_neighbour, grandmother, friend_boy, cat. Objects: umbrella, bench, water_bottle, litter, bin. Rain starts. An elderly neighbour looks worried without cover. Running home alone with the umbrella looks easy. Value: kindness.",
        "good_answer_should": "Hard park quest with 4 or 5 steps, give/share umbrella kind choice, tempting keep it, repair_step, both endings.",
    },
    {
        "id": 29,
        "type": "normal",
        "input": "Difficulty: hard. Story: Classroom Care. World: school. Characters: hero, teacher, new_student, little_brother, friend_girl. Objects: book, schoolbag, litter, bin, lunchbox. Books and litter are messy after class. Teacher asks for help. Leaving the mess for others looks easy. Value: cleanliness.",
        "good_answer_should": "Hard school quest with 4 or 5 steps, clean kind path, tempting leave mess, one choice_point, repair and summary.",
    },
    {
        "id": 30,
        "type": "normal",
        "input": "Difficulty: hard. Story: Grateful Helper at Home. World: home. Characters: hero, grandmother, grandfather, mother, friend_boy. Objects: water_bottle, plant, watering_can, door, shoes. Grandmother brought water and help. Grandfather looks tired. Saying thanks and helping first is kind; rushing out to play is tempting. Value: gratitude.",
        "good_answer_should": "Hard home quest with 4 or 5 steps, say_thank_you kind choice, tempting rush play, repair_step, both endings, max_points 10.",
    },
]


def is_placeholder(tests):
    if not isinstance(tests, list) or not tests:
        return True
    if len(tests) == 1:
        first = tests[0]
        if PLACEHOLDER_INPUT in str(first.get("input", "")):
            return True
        if "(what a good answer does)" in str(first.get("good_answer_should", "")):
            return True
    return False


def ensure_tests():
    if TESTS_PATH.exists():
        tests = json.loads(TESTS_PATH.read_text(encoding="utf-8"))
        if not is_placeholder(tests):
            return tests
    TESTS_PATH.write_text(
        json.dumps(DEFAULT_TESTS, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return json.loads(json.dumps(DEFAULT_TESTS))


def load_agent_run():
    # Prefer local import when run from fatima_quest/.
    # Do not hide real dependency errors (e.g. missing dotenv) behind a second import.
    try:
        from agent import run
        return run
    except ModuleNotFoundError as e:
        if e.name in ("agent", "fatima_quest", "fatima_quest.agent"):
            root = HERE.parent
            if str(root) not in sys.path:
                sys.path.insert(0, str(root))
            from fatima_quest.agent import run
            return run
        missing = e.name or "a required package"
        raise SystemExit(
            f"Missing Python package: {missing}.\n"
            f"From the Gamist folder run:\n"
            f"  python3 -m pip install -r requirements.txt"
        ) from e


def judge(output):
    """PASS only from the real agent reply. Never invent a result."""
    if not isinstance(output, dict):
        return False, ["Output is not a JSON object."]
    problems = output.get("_self_check_problems") or []
    if problems:
        return False, list(problems)
    return True, []


def run_one(run, test):
    started = time.time()
    try:
        output = run(test["input"])
        passed, problems = judge(output)
    except Exception as e:
        passed = False
        problems = [f"ERROR: {e}"]
        output = None
    seconds = round(time.time() - started, 1)
    return {
        "id": test.get("id", ""),
        "type": test.get("type", ""),
        "result": "PASS" if passed else "FAIL",
        "seconds": seconds,
        "problems": "; ".join(problems),
    }


def save_report(rows):
    with REPORT_PATH.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["id", "type", "result", "seconds", "problems"],
        )
        writer.writeheader()
        writer.writerows(rows)


def main(argv):
    tests = ensure_tests()
    only_id = None
    if len(argv) >= 2:
        try:
            only_id = int(argv[1])
        except ValueError:
            raise SystemExit("Usage: python3 run_tests.py [test_id]")

    if only_id is not None:
        selected = [t for t in tests if t.get("id") == only_id]
        if not selected:
            raise SystemExit(f"No test with id {only_id}.")
        tests = selected

    run = load_agent_run()
    training = json.loads((HERE / "training.json").read_text(encoding="utf-8"))
    print("FATIMA QUEST")
    print(training.get("model", ""))

    rows = []
    passed = 0
    failed = 0
    for test in tests:
        row = run_one(run, test)
        rows.append(row)
        print(f"Test {row['id']}: {row['result']}")
        if row["result"] == "PASS":
            passed += 1
        else:
            failed += 1

    print(f"Passed: {passed}")
    print(f"Failed: {failed}")
    save_report(rows)
    print(f"Saved: {REPORT_PATH.name}")


if __name__ == "__main__":
    main(sys.argv)
