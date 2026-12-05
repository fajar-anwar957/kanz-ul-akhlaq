"""
chat.py: type a quest request in the terminal and read the agent's answer.

Usage (from this folder):
  python3 chat.py

Type exit to quit. Each line is a separate request.
"""

from __future__ import annotations

import json
import sys

try:
    from adapter import respond
except ImportError:
    from fatima_quest.adapter import respond


def print_answer(raw: str) -> None:
    """Print the agent reply in an easy-to-read form."""
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        print(raw)
        return

    if not isinstance(data, dict):
        print(raw)
        return

    problems = data.get("_self_check_problems")
    if problems:
        print("Problems found:")
        for problem in problems:
            print(f"  - {problem}")
        print()

    title = data.get("quest_title", "(no title)")
    print(f"Title: {title}")
    print(f"Difficulty: {data.get('difficulty', '')}")
    print(f"World: {data.get('world', '')}")
    print(f"Max points: {data.get('max_points', '')}")
    print()
    print("Summary:")
    print(f"  {data.get('summary', '')}")
    print()

    characters = data.get("characters") or []
    if characters:
        print("Characters:")
        for ch in characters:
            if isinstance(ch, dict):
                print(
                    f"  - {ch.get('id', '?')} "
                    f"(mood: {ch.get('mood', '')}, place: {ch.get('place', '')})"
                )
            else:
                print(f"  - {ch}")
        print()

    objects = data.get("objects") or []
    if objects:
        print("Objects:")
        for obj in objects:
            if isinstance(obj, dict):
                print(f"  - {obj.get('id', '?')} (place: {obj.get('place', '')})")
            else:
                print(f"  - {obj}")
        print()

    steps = data.get("steps") or []
    if steps:
        print("Steps:")
        for step in steps:
            if isinstance(step, dict):
                print(
                    f"  {step.get('step_no', '?')}. {step.get('goal_text', '')} "
                    f"[{step.get('action', '')} -> {step.get('target', '')}]"
                )
            else:
                print(f"  - {step}")
        print()

    choice = data.get("choice_point")
    if isinstance(choice, dict):
        print(f"Choice (at step {choice.get('step_no', '?')}):")
        kind = choice.get("kind_choice") or {}
        unkind = choice.get("unkind_choice") or {}
        if isinstance(kind, dict):
            print(f"  Kind:   {kind.get('action', '')} -> {kind.get('target', '')}")
        if isinstance(unkind, dict):
            print(f"  Unkind: {unkind.get('action', '')} -> {unkind.get('target', '')}")
        print()

    repair = data.get("repair_step")
    if isinstance(repair, dict):
        print(
            f"Repair: {repair.get('action', '')} -> {repair.get('target', '')}"
        )
        print()

    endings = data.get("endings")
    if isinstance(endings, dict):
        print("Endings:")
        print(f"  Kind:   {endings.get('kind', '')}")
        print(f"  Unkind: {endings.get('unkind', '')}")
        print()


def main() -> None:
    print("FATIMA QUEST")
    print("Type a quest request. Type exit to quit.")
    print()

    while True:
        try:
            message = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            print("Bye.")
            return

        if not message:
            continue
        if message.lower() == "exit":
            print("Bye.")
            return

        try:
            answer = respond(message)
        except Exception as e:
            print(f"Error: {e}")
            print()
            continue

        print()
        print_answer(answer)
        print("-" * 40)
        print()


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        raise SystemExit(1)
