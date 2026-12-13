"""Verified hadith lookup. The model never writes hadith text."""

from __future__ import annotations

from typing import Any

from library.loader import get_hadith, load_library


def _norm(value: str) -> str:
    return (value or "").strip().lower().replace(" ", "_")


def verified_for_value(value: str) -> dict[str, Any] | None:
    """Return one verified bank entry matching value, or None."""
    from kids.faith import faith_on

    if not faith_on():
        return None
    from library import loader as lib

    load_library()
    needle = _norm(value)
    for entry in getattr(lib, "_hadith", {}).values():
        if not isinstance(entry, dict) or not entry.get("verified"):
            continue
        values = [_norm(str(v)) for v in (entry.get("values") or [])]
        if needle and needle not in values:
            continue
        hit = get_hadith(str(entry.get("id")), require_verified=True)
        if hit:
            return hit
    if not needle:
        for entry in getattr(lib, "_hadith", {}).values():
            if isinstance(entry, dict) and entry.get("verified"):
                hit = get_hadith(str(entry.get("id")), require_verified=True)
                if hit:
                    return hit
    return None


def attach_hadith_id(value: str) -> str | None:
    """Return a verified hadith id for a value, never invented text."""
    hit = verified_for_value(value)
    return str(hit["id"]) if hit else None
