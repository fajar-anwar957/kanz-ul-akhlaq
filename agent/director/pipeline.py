"""Run the writers' room and queue the episode as the child's next story."""

from __future__ import annotations

import asyncio
import re
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from game_memory.agent import load as load_memory
from game_memory.agent import set_prepared
from shared.llm import log_episode_total, print_token_table, reset_episode_usage

from director.assemble import assemble
from director.catalog import load_catalog
from director.critic import review
from director.listener import listen
from director.llm_call import model_line
from director.planner import plan
from director.scenes import rewrite_act, write_act1, write_act2, write_act3


def run_writers_room(
    *,
    child_id: str,
    hero: str,
    parent_message: str,
    on_progress: Callable[[str, str | None], None] | None = None,
) -> dict[str, Any]:
    message = (parent_message or "").strip()
    if not message:
        raise ValueError("parent_message is empty")
    reset_episode_usage()
    started = time.time()
    thinking: list[str] = []

    def add(stage: str, line: str | None = None) -> None:
        if line:
            thinking.append(line)
        if on_progress:
            on_progress(stage, line)

    try:
        catalog = load_catalog()
        add("Listener")
        listener = _twice("Listener", lambda note: listen(message, repair_note=note))
        add("Listener", listener["thinking"])
        add("Planner")
        outline = _twice(
            "Planner",
            lambda note: plan(listener, hero_name=hero, repair_note=note),
        )
        add("Planner", outline["thinking"])
        add("Planner", model_line("Planner"))
        add("Scene writers")
        # The three acts do not depend on each other, so they write at the same time.
        with ThreadPoolExecutor(max_workers=3) as pool:
            fut1 = pool.submit(
                _twice,
                "Scene writer act 1",
                lambda note: write_act1(listener, outline, hero_name=hero, repair_note=note),
            )
            fut2 = pool.submit(
                _twice,
                "Scene writer act 2",
                lambda note: write_act2(listener, outline, hero_name=hero, repair_note=note),
            )
            fut3 = pool.submit(
                _twice,
                "Scene writer act 3",
                lambda note: write_act3(listener, outline, hero_name=hero, repair_note=note),
            )
            act1, act2, act3 = fut1.result(), fut2.result(), fut3.result()
        add("Scene writer act 1", act1["thinking"])
        add("Scene writer act 1", model_line("Scene writer act 1"))
        add("Scene writer act 2", act2["thinking"])
        add("Scene writer act 2", model_line("Scene writer act 2"))
        add("Scene writer act 3", act3["thinking"])
        add("Scene writer act 3", model_line("Scene writer act 3"))

        add("Critic")
        critique = review(
            listener=listener,
            plan=outline,
            act1=act1,
            act2=act2,
            act3=act3,
            hero_name=hero,
            strict=True,
        )
        add("Critic", critique["thinking"])
        if critique.get("model_line"):
            add("Critic", critique["model_line"])
        rewrite_set = set(critique.get("rewrite") or [])
        if not rewrite_set and critique.get("failing_act"):
            rewrite_set.add(str(critique["failing_act"]))
        labels = {
            "act1": "Scene writer act 1",
            "act2": "Scene writer act 2",
            "act3": "Scene writer act 3",
        }
        rewritten_any = False
        for failing in ("act1", "act2", "act3"):
            if failing not in rewrite_set:
                continue
            try:
                print(f"[director] rewriting {failing} once", flush=True)
                add("Critic")
                rewritten = rewrite_act(
                    failing,
                    {"act1": act1, "act2": act2, "act3": act3}[failing],
                    critique["problems"].get(failing) or [],
                    listener,
                    outline,
                    hero_name=hero,
                )
                add(labels[failing], rewritten["thinking"])
                add(labels[failing], model_line(labels[failing]))
                if failing == "act1":
                    act1 = rewritten
                elif failing == "act2":
                    act2 = rewritten
                else:
                    act3 = rewritten
                rewritten_any = True
            except Exception as exc:
                add(
                    "Critic",
                    f"Critic: rewrite of {failing} failed ({_safe(exc)}). Keeping the first draft.",
                )
        if rewritten_any:
            add("Critic")
            again = review(
                listener=listener,
                plan=outline,
                act1=act1,
                act2=act2,
                act3=act3,
                hero_name=hero,
                strict=False,
                use_llm=False,
                rewrite_ok=False,
            )
            add("Critic", again["thinking"])

        add("Assembler")
        episode, joined = assemble(
            child_id=child_id,
            hero_name=hero,
            parent_message=message,
            listener=listener,
            plan=outline,
            act1=act1,
            act2=act2,
            act3=act3,
            catalog=catalog,
        )
        add("Assembler", joined)
        # Lines are spoken while the child plays. Waiting to record every line first made testing slow.
        totals = print_token_table(f"Director episode ({hero})")
        log_episode_total(f"director:{episode.get('episode_id')}")
        episode["token_usage"] = {
            "total_tokens": totals["total_tokens"],
            "by_agent": totals["by_agent"],
            "calls": totals["calls"],
        }
        episode["thinking"] = thinking
        memory = load_memory(child_id, hero)
        set_prepared(memory, episode)
        _save_for_review(episode, child_id=child_id, hero=hero, critique=critique)
        seconds = round(time.time() - started, 1)
        return {
            "ok": True,
            "thinking": thinking,
            "shots": _count_shots(episode),
            "intro_shots": len((episode.get("intro_cutscene") or {}).get("shots") or []),
            "endings": len(episode.get("endings") or []),
            "total_tokens": totals["total_tokens"],
            "token_usage": episode["token_usage"],
            "seconds": seconds,
            "saved_as_next_story": True,
            "child_id": child_id,
            "hero": hero,
            "validator_problems": episode.get("validator_problems") or [],
            "episode": episode,
        }
    except Exception:
        try:
            log_episode_total("director_failed")
        except Exception:
            pass
        raise


def _save_for_review(episode: dict[str, Any], *, child_id: str, hero: str, critique: dict[str, Any]) -> None:
    """Show writers' room stories on the Story Review page. Never fail the episode."""
    try:
        from shared.recipe_store import save_generated_recipe

        scores = critique.get("scores") or {}
        avg = round(sum(scores.values()) / len(scores), 1) if scores else None
        recipe = dict(episode)
        recipe.setdefault("recipe_id", episode.get("episode_id"))
        recipe["critic_score"] = avg
        recipe["agents_ran"] = ["listener", "planner", "scene_writer_1", "scene_writer_2", "scene_writer_3", "critic", "assembler"]
        recipe["groq_calls"] = int((episode.get("token_usage") or {}).get("calls") or 0)
        save_generated_recipe(
            recipe,
            child_id=child_id,
            hero=hero,
            agent_outputs={"writers_room": episode.get("thinking") or []},
            reasoning={"why": episode.get("parent_message"), "thinking": episode.get("thinking") or []},
        )
    except Exception as exc:
        print(f"[director] review save skipped: {exc}", flush=True)


def _prewarm_voices(episode: dict[str, Any]) -> bool:
    """Call tts.prewarm_episode_voices when another agent has added it. Never fail the episode."""
    try:
        import tts
    except Exception as exc:
        print(f"[director] voice prewarm skipped: {exc}", flush=True)
        return False
    fn = getattr(tts, "prewarm_episode_voices", None)
    if not callable(fn):
        return False
    try:
        result = fn(episode)
        if asyncio.iscoroutine(result):
            asyncio.run(result)
        return True
    except Exception as exc:
        print(f"[director] voice prewarm skipped: {exc}", flush=True)
        return False


def _twice(label: str, fn: Callable[[str], dict[str, Any]]) -> dict[str, Any]:
    note = ""
    error: Exception | None = None
    for attempt in (1, 2):
        try:
            print(f"[director] {label} (try {attempt})", flush=True)
            result = fn(note)
            print(f"[director] {label} done", flush=True)
            return result
        except Exception as exc:
            error = exc
            note = _safe(exc)
            print(f"[director] {label} failed: {note}", flush=True)
    raise RuntimeError(f"{label} failed twice: {error}")


def _safe(exc: BaseException) -> str:
    text = str(exc).replace("\n", " ")
    text = re.sub(r"sk-[A-Za-z0-9_\-]+", "sk-…", text)
    text = re.sub(r"Bearer\s+\S+", "Bearer …", text)
    return text[:400]


def _count_shots(episode: dict[str, Any]) -> int:
    total = len((episode.get("intro_cutscene") or {}).get("shots") or [])
    for scene in episode.get("scenes") or []:
        if isinstance(scene, dict):
            total += len(((scene.get("cutscene") or {}).get("shots")) or [])
    for ending in episode.get("endings") or []:
        if isinstance(ending, dict):
            total += len(((ending.get("outro_cutscene") or {}).get("shots")) or [])
    return total
