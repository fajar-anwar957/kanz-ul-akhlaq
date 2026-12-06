"""
Plain-English reasoning card for why today's story was designed.
Saved on every generated review record.
"""

from __future__ import annotations

from typing import Any


def _listish(v: Any) -> list[str]:
    if v is None:
        return []
    if isinstance(v, str):
        return [v] if v.strip() else []
    if isinstance(v, (list, tuple)):
        return [str(x) for x in v if str(x).strip()]
    return [str(v)]


def build_reasoning_card(
    *,
    profile: dict[str, Any] | None,
    memory_brief: dict[str, Any] | None,
    value: str | None,
    place: str | None,
    story: dict[str, Any] | None,
    mechanics: dict[str, Any] | None,
    dialogue: dict[str, Any] | None,
    critic_notes: dict[str, Any] | None,
    agents_ran: list[str] | None = None,
    test_profile: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Return a structured + prose reasoning card for the Review desk."""
    src = test_profile or profile or {}
    brief = memory_brief or {}

    name = src.get("name") or src.get("child_name") or src.get("child_id") or "this child"
    age = src.get("age")
    hero = src.get("hero") or brief.get("hero")
    goals = _listish(src.get("goals") or src.get("parent_goals"))
    weak = _listish(src.get("weak_values") or brief.get("weak_values"))
    strong = _listish(src.get("strong_values") or brief.get("strong_values"))
    interests = _listish(src.get("interests"))
    recent = _listish(
        src.get("recent_choices")
        or brief.get("recent_choices")
        or brief.get("recent_titles")
    )

    cast = []
    if isinstance(story, dict):
        for c in story.get("cast") or []:
            if isinstance(c, dict) and c.get("name"):
                cast.append(str(c["name"]))
    if not cast and isinstance(mechanics, dict):
        for c in mechanics.get("characters") or []:
            if isinstance(c, dict) and c.get("id"):
                cast.append(str(c["id"]))

    title = None
    premise = None
    dilemma = None
    twist = None
    if isinstance(story, dict):
        title = story.get("title")
        premise = story.get("premise")
        dilemma = story.get("dilemma")
        tw = story.get("twist")
        if isinstance(tw, dict):
            twist = tw.get("description")
        elif isinstance(tw, str):
            twist = tw
    if not title and isinstance(mechanics, dict):
        title = mechanics.get("title") or mechanics.get("summary")
    if not twist and isinstance(mechanics, dict):
        tw = mechanics.get("twist")
        if isinstance(tw, dict):
            twist = tw.get("description")

    critic = critic_notes or {}
    critic_score = critic.get("total")
    critic_pass = critic.get("pass")
    critic_fixes = _listish(critic.get("fixes"))
    critic_best = _listish(critic.get("best_parts"))
    critic_weak = _listish(critic.get("weak_parts"))

    why_value = (
        f"Today's value is “{(value or 'kindness').replace('_', ' ')}”"
        + (
            f" because {name}'s weaker areas include {', '.join(weak[:3])}."
            if weak
            else " to practice a warm everyday akhlaq moment."
        )
    )
    if goals:
        why_value += f" Parent goals considered: {', '.join(goals[:3])}."

    why_place = (
        f"The story is set in “{(place or 'home').replace('_', ' ')}”"
        " — a place that exists in our world index, with real spots for the cast."
    )
    why_cast = (
        f"Named characters: {', '.join(cast[:6])}."
        if cast
        else "Cast was chosen from characters.json with roles that fit this place."
    )
    if interests:
        why_cast += f" Interests noted: {', '.join(interests[:3])}."

    story_summary = premise or dilemma or "A short neighbourhood episode with a real choice."
    twist_line = twist or "A mid-story reveal that changes how the hero sees someone."

    story_bits = []
    if isinstance(story, dict) and not story.get("_error"):
        story_bits.append(
            f"Wrote “{title or 'untitled'}” with dilemma: {dilemma or 'a moral choice'}."
        )
    elif story and story.get("_error"):
        story_bits.append(f"Failed: {story.get('_error')}")
    else:
        story_bits.append("Skipped or unavailable.")

    mech_bits = []
    if isinstance(mechanics, dict) and not mechanics.get("_error"):
        scenes = mechanics.get("scenes") or []
        mech_bits.append(
            f"Built {len(scenes)} playable scene(s) with steps at real spots"
            + (f" (place: {mechanics.get('place')})." if mechanics.get("place") else ".")
        )
    elif mechanics and mechanics.get("_error"):
        mech_bits.append(f"Failed: {mechanics.get('_error')}")
    else:
        mech_bits.append("Skipped or unavailable.")

    dial_bits = []
    if isinstance(dialogue, dict) and not dialogue.get("_error"):
        dial_bits.append("Polished dialogue into each character's voice.")
    elif dialogue and dialogue.get("_error"):
        dial_bits.append(f"Failed: {dialogue.get('_error')}")
    else:
        dial_bits.append("Left mechanic dialogue as-is (time/budget).")

    critic_bits = [
        f"Score {critic_score if critic_score is not None else '—'} · "
        f"{'passed' if critic_pass else 'needs fixes'}."
    ]
    if critic_fixes:
        critic_bits.append("Fixes: " + "; ".join(critic_fixes[:4]))
    if critic_best:
        critic_bits.append("Liked: " + "; ".join(critic_best[:3]))
    if critic_weak:
        critic_bits.append("Weak: " + "; ".join(critic_weak[:3]))

    prose = " ".join(
        [
            f"For {name}" + (f" (age {age})" if age else "") + ",",
            why_value,
            why_place,
            why_cast,
            f"Story idea: {story_summary}",
            f"Twist: {twist_line}",
            f"Recent play context: {', '.join(recent[:4])}." if recent else "",
        ]
    ).strip()

    return {
        "child": {
            "name": name,
            "age": age,
            "hero": hero,
            "goals": goals,
            "weak_values": weak,
            "strong_values": strong,
            "interests": interests,
            "recent_choices": recent,
        },
        "why_value": why_value,
        "why_place": why_place,
        "why_characters": why_cast,
        "story_summary": story_summary,
        "twist": twist_line,
        "title": title,
        "value": value,
        "place": place,
        "cast": cast,
        "agents": {
            "story_designer": " ".join(story_bits),
            "mechanic_designer": " ".join(mech_bits),
            "dialogue_writer": " ".join(dial_bits),
            "critic": " ".join(critic_bits),
        },
        "critic_score": critic_score,
        "critic_pass": critic_pass,
        "critic_fixes": critic_fixes,
        "agents_ran": list(agents_ran or []),
        "prose": prose,
        "from_test_lab": bool(test_profile),
    }
