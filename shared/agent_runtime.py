"""Tiny helpers for the multi-agent game designers."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from shared.llm import LLMError, ask_llm  # noqa: E402
from shared.recipe_validate import load_menu  # noqa: E402


def menu_prompt_block(menu: dict[str, Any] | None = None) -> str:
    menu = menu or load_menu()
    ready = [p["id"] for p in menu.get("places", []) if p.get("ready")]
    return (
        "MENU (use ONLY these ids; never invent):\n"
        f"heroes: {[h['id'] for h in menu.get('heroes', [])]}\n"
        f"characters: {[c['id'] for c in menu.get('characters', [])]}\n"
        f"ready_places: {ready}\n"
        f"spots: {json.dumps(menu.get('spots') or {}, ensure_ascii=False)}\n"
        f"items: {menu.get('items')}\n"
        f"actions: {[a['id'] for a in menu.get('actions', [])]}\n"
        f"values: {list((menu.get('values') or {}).keys())}\n"
    )


def read_prompt(folder: Path) -> str:
    return (folder / "prompt.md").read_text(encoding="utf-8")


def ask_json(
    system: str,
    user: str,
    *,
    agent_name: str,
    temperature: float = 0.4,
    max_tokens: int = 3500,
) -> dict[str, Any]:
    text = ask_llm(
        system,
        user,
        json_mode=True,
        agent_name=agent_name,
        temperature=temperature,
        max_tokens=max_tokens,
    )
    data = json.loads(text)
    if not isinstance(data, dict):
        raise LLMError(f"{agent_name} returned non-object JSON")
    return data
