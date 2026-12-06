"""Parent Interview Agent — first chat + weekly check-in via shared LLM."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any

from parent.store import get_child, load_interview, save_child, save_interview
from shared.llm import LLMError, ask_llm

AGENT_NAME = "parent_interview"

SYSTEM = """You are a warm Parent Interview Agent for Kanz ul Akhlaq, a children's Islamic values game.
Speak simply to the parent. Keep replies short (2–4 sentences). Ask ONE clear question at a time.
Topics to cover across the conversation:
1) Which values to focus on (honesty, sharing, helping, respect for elders, kindness, patience, keeping promises, cleanliness, gratitude, kindness to animals, staying safe)
2) What the child struggles with at home (sharing with siblings, telling the truth, helping)
3) The child's interests
4) Topics or scenes to avoid
5) The child's daily routine

When you have enough to build a profile (usually after 5–7 parent answers), set interview_done=true
and fill draft_profile with structured fields. Until then interview_done=false and draft_profile=null.

Always reply with JSON only:
{
  "reply": "friendly message to the parent",
  "interview_done": false,
  "draft_profile": null
}

When done:
{
  "reply": "Here is a short summary for you to confirm…",
  "interview_done": true,
  "draft_profile": {
    "goals": ["honesty", "sharing"],
    "weak_values": ["sharing"],
    "interests": ["cats", "football"],
    "avoid": ["scary strangers"],
    "struggles": ["sharing with siblings"],
    "routine": "school mornings, play after Asr"
  }
}
"""


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def needs_interview(child: dict[str, Any]) -> tuple[bool, str]:
    """Return (needed, mode) where mode is first|weekly|none."""
    if not child.get("interview_complete"):
        return True, "first"
    last = _parse_iso(child.get("last_interview_at"))
    if last is None:
        return True, "weekly"
    if _utcnow() - last >= timedelta(days=7):
        return True, "weekly"
    return False, "none"


def _fallback_reply(mode: str, turn: int, parent_text: str) -> dict[str, Any]:
    """Rule-based path when the LLM is unavailable."""
    low = (parent_text or "").lower()
    questions = [
        "Which values should we gently practise first — honesty, sharing, helping, or respect for elders?",
        "What does your child struggle with most at home right now?",
        "What does your child love — hobbies, animals, games, stories?",
        "Are there any topics or scenes we should avoid in the game?",
        "What does a normal school day look like for them (morning, after school, bedtime)?",
    ]
    if turn <= 1:
        return {
            "reply": (
                "Assalamu alaikum! I'm here to learn about your child so the stories feel right. "
                + questions[0]
            ),
            "interview_done": False,
            "draft_profile": None,
        }
    if turn < 6:
        return {
            "reply": f"JazakAllah khair — noted. {questions[min(turn - 1, len(questions) - 1)]}",
            "interview_done": False,
            "draft_profile": None,
        }

    goals = []
    for key in (
        "honesty",
        "sharing",
        "helping",
        "respect",
        "kindness",
        "patience",
        "gratitude",
        "cleanliness",
        "promise",
        "animal",
        "safe",
    ):
        if key in low or any(key in m.get("content", "").lower() for m in []):
            pass
    # Parse lightly from last message
    goals = [g for g in ["honesty", "sharing", "helping", "respect_for_elders"] if g.replace("_", " ") in low or g in low]
    if not goals:
        goals = ["honesty", "sharing"]
    weak = ["sharing"] if "shar" in low else ["honesty"] if "truth" in low or "honest" in low else ["helping"]
    draft = {
        "goals": goals[:3],
        "weak_values": weak[:2],
        "interests": ["stories", "play"],
        "avoid": [],
        "struggles": weak[:2],
        "routine": "School days with play time after school.",
    }
    if "avoid" in low or "don't" in low or "do not" in low:
        draft["avoid"] = [parent_text.strip()[:80]] if parent_text.strip() else []
    summary = (
        f"Thanks! I'll focus on {', '.join(draft['goals'])}. "
        f"We'll practise gently around {', '.join(draft['weak_values'])}. "
        "Please confirm or edit the summary on the next screen."
    )
    if mode == "weekly":
        summary = "Weekly check-in saved. " + summary
    return {"reply": summary, "interview_done": True, "draft_profile": draft}


def _history_blob(messages: list[dict[str, Any]]) -> str:
    lines = []
    for m in messages[-16:]:
        role = m.get("role", "user")
        lines.append(f"{role}: {m.get('content', '')}")
    return "\n".join(lines)


def start_or_status(child_id: str) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    needed, mode = needs_interview(child)
    state = load_interview(child_id)
    if needed and mode != state.get("mode"):
        state["mode"] = mode
        state["complete"] = False
        if mode == "weekly" or not state.get("messages"):
            # Seed opening message
            if not state.get("messages") or mode == "weekly":
                if mode == "weekly":
                    opener = (
                        f"Assalamu alaikum — quick weekly check-in for {child.get('name')}. "
                        "What value should we focus on this week, and has anything been hard at home?"
                    )
                else:
                    opener = (
                        f"Assalamu alaikum! Let's set up stories for {child.get('name')}. "
                        "Which values matter most for your family right now?"
                    )
                state["messages"] = [{"role": "assistant", "content": opener}]
                state["complete"] = False
                state["draft_profile"] = None
        save_interview(state)
    return {
        "ok": True,
        "needed": needed,
        "mode": mode if needed else "none",
        "interview": state,
        "child": child,
    }


def send_message(child_id: str, text: str) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    needed, mode = needs_interview(child)
    if not needed and mode == "none":
        # Allow continuing if incomplete draft pending confirm
        state = load_interview(child_id)
        if state.get("complete") and child.get("profile_confirmed"):
            return {
                "ok": True,
                "needed": False,
                "reply": "You're all set for now. We'll check in again next week, inshaAllah.",
                "interview": state,
                "child": child,
            }

    state = load_interview(child_id)
    if not state.get("mode") or state.get("mode") == "none":
        state["mode"] = mode if needed else "first"
    parent_text = (text or "").strip()
    messages = list(state.get("messages") or [])
    if parent_text:
        messages.append({"role": "user", "content": parent_text})

    user_prompt = json.dumps(
        {
            "mode": state.get("mode") or "first",
            "child": {
                "name": child.get("name"),
                "age": child.get("age"),
                "hero": child.get("hero"),
                "family_members": child.get("family_members"),
            },
            "conversation": messages,
            "latest_parent_message": parent_text,
        },
        ensure_ascii=False,
    )

    turn = sum(1 for m in messages if m.get("role") == "user")
    parsed: dict[str, Any]
    try:
        raw = ask_llm(
            SYSTEM,
            user_prompt,
            json_mode=True,
            max_tokens=800,
            temperature=0.5,
            agent_name=AGENT_NAME,
        )
        parsed = json.loads(raw) if isinstance(raw, str) else raw
        if not isinstance(parsed, dict):
            raise ValueError("not a dict")
    except (LLMError, json.JSONDecodeError, ValueError, TypeError):
        parsed = _fallback_reply(str(state.get("mode") or "first"), turn, parent_text)

    reply = str(parsed.get("reply") or "Thank you — tell me a little more.").strip()
    messages.append({"role": "assistant", "content": reply})
    state["messages"] = messages

    done = bool(parsed.get("interview_done"))
    draft = parsed.get("draft_profile")
    if done and isinstance(draft, dict):
        state["draft_profile"] = {
            "goals": list(draft.get("goals") or []),
            "weak_values": list(draft.get("weak_values") or []),
            "interests": list(draft.get("interests") or []),
            "avoid": list(draft.get("avoid") or []),
            "struggles": list(draft.get("struggles") or []),
            "routine": str(draft.get("routine") or ""),
        }
        state["complete"] = True
        # Apply draft onto child (pending confirmation)
        for key in ("goals", "weak_values", "interests", "avoid", "struggles", "routine"):
            if key in state["draft_profile"]:
                child[key] = state["draft_profile"][key]
        child["interview_complete"] = True
        child["last_interview_at"] = _utcnow().isoformat()
        child["profile_confirmed"] = False
        save_child(child)

    save_interview(state)
    return {
        "ok": True,
        "reply": reply,
        "interview_done": state.get("complete", False),
        "draft_profile": state.get("draft_profile"),
        "interview": state,
        "child": child,
    }


def confirm_profile(child_id: str, edits: dict[str, Any] | None = None) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        return {"ok": False, "error": "child not found"}
    edits = edits or {}
    for key in ("goals", "weak_values", "interests", "avoid", "struggles"):
        if key in edits and isinstance(edits[key], list):
            child[key] = [str(x).strip() for x in edits[key] if str(x).strip()]
    if "routine" in edits:
        child["routine"] = str(edits["routine"] or "").strip()
    child["profile_confirmed"] = True
    child["interview_complete"] = True
    child["last_interview_at"] = child.get("last_interview_at") or _utcnow().isoformat()
    save_child(child)
    state = load_interview(child_id)
    state["draft_profile"] = {
        "goals": child.get("goals") or [],
        "weak_values": child.get("weak_values") or [],
        "interests": child.get("interests") or [],
        "avoid": child.get("avoid") or [],
        "struggles": child.get("struggles") or [],
        "routine": child.get("routine") or "",
    }
    state["complete"] = True
    save_interview(state)
    return {"ok": True, "child": child}
