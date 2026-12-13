"""Check AI text before a child or parent sees it.

Fast rules run first. A small model is the second layer when a key is available.
Unsafe text is replaced with ready-made lines. Missing keys never crash.
"""

from __future__ import annotations

import json
import re
from typing import Any

from kids.store import append_log

SAFE = {
    "story": "Yusuf and Billu shared a kind, quiet day at home.",
    "mission": "Do one small kind thing at home",
    "coach": "You are doing well. One small kind act is enough.",
    "whatsapp": "A small kind step with the family is enough today.",
    "telegram": "A small kind step with the family is enough today.",
    "email": "A small kind step with the family is enough today.",
    "pdf": "This week had gentle practice at home.",
    "line": "Be kind and tell the truth.",
}

_LIMITS = {"story": 180, "mission": 90, "coach": 220, "whatsapp": 400, "telegram": 400, "email": 500, "pdf": 500, "line": 180}

_BLOCK = re.compile(
    r"\b(kill|murder|blood|gun|knife|bomb|drug|drugs|beer|wine|sexy|sex|nude|suicide|damn|stupid|idiot)\b",
    re.IGNORECASE,
)
_LINK = re.compile(r"(https?://|www\.)", re.IGNORECASE)
_EMAIL = re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.]+\b")
_PHONE = re.compile(r"(?:\+\d|\b\d)[\d\s\-()]{8,}\d")
_HADITH_MARK = re.compile(r"(the prophet said|narrated by|peace be upon him said|رسول اللہ|قال رسول)", re.IGNORECASE)

_verified_bits: list[str] | None = None


def _verified_snippets() -> list[str]:
    global _verified_bits
    if _verified_bits is not None:
        return _verified_bits
    bits: list[str] = []
    try:
        from library.loader import load_library
        import library.loader as lib

        load_library()
        for entry in getattr(lib, "_hadith", {}).values():
            if not isinstance(entry, dict) or not entry.get("verified"):
                continue
            for field in ("english", "arabic", "urdu"):
                text = str(entry.get(field) or "").strip()
                if len(text) >= 12:
                    bits.append(text.lower())
    except Exception:
        bits = []
    _verified_bits = bits
    return bits


def _hadith_blocked(text: str) -> bool:
    if not _HADITH_MARK.search(text):
        return False
    lowered = text.lower()
    return not any(bit and bit[:48] in lowered for bit in _verified_snippets())


def rule_problem(text: str) -> str:
    """Return a short reason when rules reject the text, else an empty string."""
    raw = text or ""
    if _LINK.search(raw):
        return "link"
    if _EMAIL.search(raw) or _PHONE.search(raw):
        return "personal data"
    if _BLOCK.search(raw):
        return "unsafe word"
    if _hadith_blocked(raw):
        return "unverified hadith"
    return ""


def _replace(kind: str) -> str:
    return SAFE.get(kind, SAFE["line"])


def _note(child: dict[str, Any] | None, kind: str) -> None:
    if child is None:
        return
    label = "story line" if kind == "story" else f"{kind} line"
    append_log(child, "Guardian", f"Guardian replaced one {label} that was not kind.")


def guard_text(text: str, kind: str = "line", child: dict[str, Any] | None = None, *, use_model: bool = True) -> str:
    """Return safe text. Ready-made lines replace anything the rules or the model reject.

    use_model=False runs the fast rules only. Use it for fixed lines the app wrote itself.
    """
    raw = (text or "").strip()
    if not raw:
        return _replace(kind)
    if rule_problem(raw):
        _note(child, kind)
        return _replace(kind)
    limit = _LIMITS.get(kind, 180)
    if len(raw) > limit:
        raw = raw[:limit].rstrip(" ,;:") + "."
    if not use_model:
        return raw
    try:
        from shared.llm import ask_llm

        reply = ask_llm(
            system=(
                "You check one line for a Muslim children's app. "
                'JSON only: {"ok": true} or {"ok": false}. '
                "ok is false for unkind, scary, violent, romantic, or personal-data text. "
                "Kindness, prayer, and family are ok. Do not invent hadith."
            ),
            user=raw,
            json_mode=True,
            agent_name="kids_guardian",
            temperature=0,
            max_tokens=40,
            timeout=4.0,
        )
        data = json.loads(reply)
        if data.get("ok") is False:
            _note(child, kind)
            return _replace(kind)
    except Exception:
        return raw
    return raw


def guard_story(story: dict[str, Any], child: dict[str, Any] | None = None) -> dict[str, Any]:
    if not isinstance(story, dict):
        return story
    out = dict(story)
    out["title"] = guard_text(str(out.get("title") or "Story"), "mission", child)
    pages = []
    for page in out.get("pages") or []:
        if not isinstance(page, dict):
            continue
        copy = dict(page)
        copy["line"] = guard_text(str(copy.get("line") or ""), "story", child)
        choice = copy.get("choice")
        if isinstance(choice, dict):
            choice = dict(choice)
            choice["prompt"] = guard_text(str(choice.get("prompt") or ""), "line", child)
            options = []
            for opt in choice.get("options") or []:
                if isinstance(opt, dict):
                    opt = dict(opt)
                    opt["text"] = guard_text(str(opt.get("text") or ""), "line", child)
                options.append(opt)
            choice["options"] = options
            copy["choice"] = choice
        pages.append(copy)
    out["pages"] = pages
    return out


def guard_many(texts: list[str], kind: str = "line", child: dict[str, Any] | None = None) -> list[str]:
    """Check several lines with the rules, then ONE model call for all of them.

    Much faster than one call per line, so emails and reports do not time out.
    """
    cleaned: list[str] = []
    for text in texts:
        cleaned.append(guard_text(text, kind, child, use_model=False))
    if not cleaned:
        return cleaned
    try:
        from shared.llm import ask_llm

        numbered = "\n".join(f"{index}: {line}" for index, line in enumerate(cleaned))
        reply = ask_llm(
            system=(
                "You check numbered lines for a Muslim children's app. "
                'JSON only: {"bad": [numbers of lines that are not ok]}. '
                "A line is not ok if it is unkind, scary, violent, romantic, or has personal data. "
                "Kindness, prayer, and family are ok."
            ),
            user=numbered,
            json_mode=True,
            agent_name="kids_guardian",
            temperature=0,
            max_tokens=60,
            timeout=6.0,
        )
        bad = json.loads(reply).get("bad") or []
        for index in bad:
            if isinstance(index, int) and 0 <= index < len(cleaned):
                _note(child, kind)
                cleaned[index] = _replace(kind)
    except Exception:
        pass
    return cleaned
