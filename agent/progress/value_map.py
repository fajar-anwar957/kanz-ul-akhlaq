"""Age and class bands that choose which behaviour values to practise."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

_CONFIG = Path(__file__).with_name("value_bands.json")


@lru_cache(maxsize=1)
def load_bands() -> dict:
    """Load the age → values config. Cached so every request shares one copy."""
    return json.loads(_CONFIG.read_text(encoding="utf-8"))


def values_for_age(age: int) -> list[str]:
    """Return the configured values for this age. Empty if age is out of range."""
    for band in load_bands().get("bands") or []:
        if int(band["min_age"]) <= int(age) <= int(band["max_age"]):
            return [str(v) for v in band["values"]]
    return []


def allowed_values() -> set[str]:
    """Every value the model is allowed to pick."""
    found: set[str] = set()
    for band in load_bands().get("bands") or []:
        for value in band.get("values") or []:
            found.add(str(value))
    return found


def to_game_value(progress_value: str) -> str:
    """Map a progress value onto a value id the game generator already knows."""
    table = load_bands().get("game_value") or {}
    key = str(progress_value).strip().lower()
    return str(table.get(key) or key)
