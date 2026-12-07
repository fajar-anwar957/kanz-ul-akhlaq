"""
Game Memory agent — local JSON memory per child (no LLM).

Tracks values, mechanics, choices, scores, favourite characters and open arcs
so designers can avoid repeats and continue small story threads.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

from shared.atomic_json import atomic_write_json, load_json_file

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
STORE_DIR = ROOT / "output" / "game_memory"
STORE_DIR.mkdir(parents=True, exist_ok=True)


def _path(child_id: str) -> Path:
    safe = "".join(c for c in child_id if c.isalnum() or c in ("-", "_")) or "child"
    return STORE_DIR / f"{safe}.json"


def default_memory(child_id: str, hero: str = "Yusuf") -> dict[str, Any]:
    return {
        "child_id": child_id,
        "hero": hero,
        "values_played": [],
        "mechanics_used": [],
        "choices_made": [],
        "scores": [],
        "favourite_characters": {},
        "open_arcs": [],
        "sessions": [],
        "prepared_recipe": None,
    }


def load(child_id: str, hero: str = "Yusuf") -> dict[str, Any]:
    path = _path(child_id)
    if path.exists():
        data = load_json_file(path, default=None, recover=True)
        if isinstance(data, dict):
            if hero:
                data["hero"] = hero
            data.setdefault("child_id", child_id)
            return data
        # Unrecoverable — start fresh rather than 500
        data = default_memory(child_id, hero)
        save(data)
        return data
    data = default_memory(child_id, hero)
    save(data)
    return data


def save(memory: dict[str, Any]) -> None:
    STORE_DIR.mkdir(parents=True, exist_ok=True)
    atomic_write_json(_path(memory["child_id"]), memory)


def brief_for_designers(memory: dict[str, Any]) -> dict[str, Any]:
    """Compact context other agents read."""
    fav = sorted(
        (memory.get("favourite_characters") or {}).items(),
        key=lambda kv: (-kv[1], kv[0]),
    )[:5]
    return {
        "child_id": memory.get("child_id"),
        "hero": memory.get("hero"),
        "recent_values": (memory.get("values_played") or [])[-5:],
        "recent_mechanics": (memory.get("mechanics_used") or [])[-5:],
        "last_mechanic": (memory.get("mechanics_used") or [None])[-1],
        "favourite_characters": [name for name, _ in fav],
        "open_arcs": memory.get("open_arcs") or [],
        "recent_titles": [s.get("title") for s in (memory.get("sessions") or [])[-5:]],
        "avg_score": (
            round(
                sum(memory.get("scores") or [0]) / max(1, len(memory.get("scores") or [])),
                2,
            )
            if memory.get("scores")
            else None
        ),
    }


def record_game(
    memory: dict[str, Any],
    *,
    recipe: dict[str, Any],
    critic_score: float | None = None,
    choices: list[Any] | None = None,
    points: int = 0,
) -> dict[str, Any]:
    value = recipe.get("value")
    mechanic = recipe.get("main_mechanic") or "choice"
    recipe_id = recipe.get("recipe_id")
    sessions = memory.setdefault("sessions", [])
    existing = next((s for s in sessions if s.get("recipe_id") == recipe_id), None)

    if existing is None:
        if value:
            memory.setdefault("values_played", []).append(value)
        memory.setdefault("mechanics_used", []).append(mechanic)
        if critic_score is not None:
            memory.setdefault("scores", []).append(float(critic_score))

        for scene in recipe.get("scenes") or []:
            for ch in scene.get("characters") or []:
                name = ch.get("name")
                if not name or name in ("hero", "Hero"):
                    continue
                fav = memory.setdefault("favourite_characters", {})
                fav[name] = int(fav.get(name, 0)) + 1
        for ch in recipe.get("cast") or []:
            name = ch.get("name")
            if name:
                fav = memory.setdefault("favourite_characters", {})
                fav[name] = int(fav.get(name, 0)) + 1

        twist = (recipe.get("twist") or {}).get("description")
        if twist:
            arcs = memory.setdefault("open_arcs", [])
            arcs.append(
                {
                    "id": recipe_id,
                    "value": value,
                    "hook": twist[:120],
                    "opened": date.today().isoformat(),
                    "status": "open",
                }
            )
            memory["open_arcs"] = arcs[-8:]

        sessions.append(
            {
                "recipe_id": recipe_id,
                "title": recipe.get("title"),
                "value": value,
                "mechanic": mechanic,
                "points": points,
                "critic_score": critic_score,
                "date": date.today().isoformat(),
                "places": sorted(
                    {
                        s.get("place")
                        for s in (recipe.get("scenes") or [])
                        if s.get("place")
                    }
                ),
            }
        )
    else:
        existing["points"] = points
        if critic_score is not None:
            existing["critic_score"] = critic_score

    if choices:
        memory.setdefault("choices_made", []).extend(choices)

    memory["sessions"] = sessions[-30:]
    memory["values_played"] = memory.get("values_played", [])[-30:]
    memory["mechanics_used"] = memory.get("mechanics_used", [])[-30:]
    memory["choices_made"] = memory.get("choices_made", [])[-80:]
    memory["scores"] = memory.get("scores", [])[-30:]
    save(memory)
    return memory


def set_prepared(memory: dict[str, Any], recipe: dict[str, Any] | None) -> None:
    memory["prepared_recipe"] = recipe
    save(memory)


def take_prepared(memory: dict[str, Any]) -> dict[str, Any] | None:
    recipe = memory.get("prepared_recipe")
    memory["prepared_recipe"] = None
    save(memory)
    return recipe


def run(message: str) -> dict[str, Any]:
    """Adapter-style entry: message is JSON with op/load/record fields."""
    try:
        req = json.loads(message)
    except json.JSONDecodeError:
        return {"mode": "error", "message": "Memory expects JSON message"}
    child_id = req.get("child_id") or "c001"
    hero = req.get("hero") or "Yusuf"
    op = req.get("op") or "load"
    mem = load(child_id, hero)
    if op == "brief":
        return {"mode": "brief", "brief": brief_for_designers(mem), "memory": mem}
    if op == "record" and isinstance(req.get("recipe"), dict):
        mem = record_game(
            mem,
            recipe=req["recipe"],
            critic_score=req.get("critic_score"),
            choices=req.get("choices"),
            points=int(req.get("points") or 0),
        )
        return {"mode": "recorded", "brief": brief_for_designers(mem)}
    return {"mode": "load", "brief": brief_for_designers(mem), "memory": mem}


if __name__ == "__main__":
    print(json.dumps(run(json.dumps({"child_id": "demo", "hero": "Mariyam", "op": "brief"})), indent=2))
