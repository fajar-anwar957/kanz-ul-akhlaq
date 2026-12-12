"""Tiny helpers for the multi-agent game designers."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Iterable

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from shared.llm import LLMError, ask_llm, default_max_tokens  # noqa: E402
from shared.recipe_validate import load_menu  # noqa: E402

# Which menu slices each agent needs (keeps prompts short / cheaper).
AGENT_MENU_PARTS: dict[str, set[str]] = {
    "story_designer": {"heroes", "characters", "ready_places", "values"},
    "story_designer_fix": {"heroes", "characters", "ready_places", "values"},
    "game_mechanic_designer": {
        "heroes",
        "characters",
        "ready_places",
        "spots",
        "items",
        "actions",
        "values",
    },
    "game_mechanic_designer_fix": {
        "heroes",
        "characters",
        "ready_places",
        "spots",
        "items",
        "actions",
        "values",
    },
    "game_mechanic_revise": {
        "heroes",
        "characters",
        "ready_places",
        "spots",
        "items",
        "actions",
        "values",
    },
    "dialogue_writer": {"heroes", "characters"},
    "critic": {
        "heroes",
        "characters",
        "ready_places",
        "spots",
        "items",
        "actions",
        "values",
    },
    "live_director": {"heroes", "characters", "items", "ready_places"},
}


def menu_prompt_block(
    menu: dict[str, Any] | None = None,
    *,
    agent_name: str | None = None,
    parts: Iterable[str] | None = None,
    place_hint: str | None = None,
) -> str:
    """Compact menu text. Each agent only gets the sections it needs."""
    menu = menu or load_menu()
    ready = [p["id"] for p in menu.get("places", []) if p.get("ready")]
    wanted: set[str]
    if parts is not None:
        wanted = set(parts)
    elif agent_name and agent_name in AGENT_MENU_PARTS:
        wanted = set(AGENT_MENU_PARTS[agent_name])
    else:
        wanted = {
            "heroes",
            "characters",
            "ready_places",
            "spots",
            "items",
            "actions",
            "values",
        }

    lines = ["MENU (use ONLY these ids; never invent):"]
    if "heroes" in wanted:
        lines.append(f"heroes: {[h['id'] for h in menu.get('heroes', [])]}")
    if "characters" in wanted:
        lines.append(f"characters: {[c['id'] for c in menu.get('characters', [])]}")
    if "ready_places" in wanted:
        lines.append(f"ready_places: {ready}")
        aliases = menu.get("place_aliases") or {}
        if aliases:
            lines.append(f"place_aliases: {json.dumps(aliases, ensure_ascii=False)}")
    if "spots" in wanted:
        all_spots = menu.get("spots") or {}
        if place_hint and place_hint in all_spots:
            spot_view = {place_hint: all_spots[place_hint]}
        elif place_hint:
            # resolve alias
            resolved = (menu.get("place_aliases") or {}).get(place_hint, place_hint)
            spot_view = {resolved: all_spots.get(resolved, [])} if resolved in all_spots else all_spots
        else:
            spot_view = all_spots
        lines.append(f"spots: {json.dumps(spot_view, ensure_ascii=False)}")
        spot_aliases = menu.get("spot_aliases") or {}
        if spot_aliases:
            lines.append(f"spot_aliases: {json.dumps(spot_aliases, ensure_ascii=False)}")
    if "items" in wanted:
        lines.append(f"items: {menu.get('items')}")
    if "actions" in wanted:
        lines.append(f"actions: {[a['id'] for a in menu.get('actions', [])]}")
    if "values" in wanted:
        lines.append(f"values: {list((menu.get('values') or {}).keys())}")
    return "\n".join(lines) + "\n"


def read_prompt(folder: Path) -> str:
    return (folder / "prompt.md").read_text(encoding="utf-8")


def ask_json(
    system: str,
    user: str,
    *,
    agent_name: str,
    temperature: float = 0.4,
    max_tokens: int | None = None,
) -> dict[str, Any]:
    text = ask_llm(
        system,
        user,
        json_mode=True,
        agent_name=agent_name,
        temperature=temperature,
        max_tokens=default_max_tokens(agent_name, max_tokens),
    )
    data = json.loads(text)
    if not isinstance(data, dict):
        raise LLMError(f"{agent_name} returned non-object JSON")
    return data
