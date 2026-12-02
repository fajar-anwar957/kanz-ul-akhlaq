"""
main.py: the main assistant. (Fajar's file.)

Type a message. The router picks an agent, and that agent answers.
Type q to quit.

    python main.py
"""

import importlib
import sys
from pathlib import Path

from router import route

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))

if __name__ == "__main__":
    print("Gamist main assistant. Type a message (q to quit).")
    while True:
        msg = input("\nYou: ").strip()
        if msg.lower() in ("q", "quit", "exit"):
            break
        if not msg:
            continue
        folder = route(msg)
        print(f"[router] sending to: {folder}")
        try:
            respond = importlib.import_module(f"{folder}.adapter").respond
            print(respond(msg))
        except Exception as e:
            print(f"[error in {folder}] {e}")
