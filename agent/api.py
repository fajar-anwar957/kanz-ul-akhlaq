from __future__ import annotations
"""
Local FastAPI for the Kanz ul Akhlaq game client.

Run:
    python api.py
    # or: uvicorn api:app --host 0.0.0.0 --port 8000
"""


import time
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from library.loader import (
    get_episode as library_get_episode,
    get_hadith as library_get_hadith,
    list_episodes as library_list_episodes,
    load_library,
)
from orchestrator import (
    TEAM_AGENTS_META,
    build_play_timeline,
    end_session,
    generate_for_review,
    get_parent_report,
    list_play_sessions,
    load_session,
    prepare_session,
    record_events,
    start_session,
)
from shared.recipe_store import (
    list_summaries,
    load_record,
    review_mode_enabled,
    set_status,
)
from shared.recipe_validate import load_menu

load_dotenv(Path(__file__).resolve().parent / ".env")

app = FastAPI(title="Gamist API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class StartBody(BaseModel):
    child_id: str = Field(..., min_length=1)
    hero: str = Field(..., min_length=1)


class PrepareBody(BaseModel):
    child_id: str = Field(..., min_length=1)
    hero: str = Field(..., min_length=1)


class EventsBody(BaseModel):
    recipe_id: str = Field(..., min_length=1)
    events: list[Any] = Field(default_factory=list)


class EndBody(BaseModel):
    recipe_id: str = Field(..., min_length=1)


class RejectBody(BaseModel):
    note: str = Field(default="", max_length=2000)


class GenerateBody(BaseModel):
    hero: str = Field(default="Yusuf", min_length=1)
    value: str | None = None
    child_id: str = Field(default="review", min_length=1)
    # Test Lab: optional synthetic child profile for agent transparency demos
    test_profile: dict[str, Any] | None = None


class TestLabBody(BaseModel):
    """Generate with an editable test child profile (Review Test Lab)."""

    name: str = Field(default="Test Child", max_length=80)
    age: int = Field(default=10, ge=5, le=14)
    hero: str = Field(default="Yusuf", min_length=1)
    value: str | None = None
    weak_values: list[str] = Field(default_factory=list)
    strong_values: list[str] = Field(default_factory=list)
    goals: list[str] = Field(default_factory=list)
    recent_choices: list[str] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)
    child_id: str = Field(default="test_lab", min_length=1)


class TtsBody(BaseModel):
    text: str = Field(..., min_length=1, max_length=1200)
    voice: str | None = None
    speaker: str | None = None
    language: str | None = None


class DirectorEpisodeBody(BaseModel):
    child_id: str = Field(..., min_length=1)
    hero: str = Field(..., min_length=1)
    parent_message: str = Field(..., min_length=1, max_length=2000)


@app.on_event("startup")
def _startup_library() -> None:
    try:
        load_library()
    except Exception as exc:
        print(f"[library] startup load failed (non-fatal): {exc}")


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "review_mode": review_mode_enabled()}


@app.get("/library")
def library_list() -> dict[str, Any]:
    """List authored library episodes (id, title, value, place)."""
    return {"episodes": library_list_episodes()}


@app.get("/library/{episode_id}")
def library_get(episode_id: str) -> dict[str, Any]:
    ep = library_get_episode(episode_id)
    if ep is None:
        raise HTTPException(status_code=404, detail="episode not found")
    return ep


@app.get("/hadith/{hadith_id}")
def hadith_get(hadith_id: str) -> dict[str, Any]:
    """Return a hadith/ayah ONLY when verified is true."""
    entry = library_get_hadith(hadith_id, require_verified=True)
    if entry is None:
        raise HTTPException(status_code=404, detail="hadith not found or not verified")
    return entry


@app.post("/tts")
def tts_speak(body: TtsBody):
    """Generate (or reuse cached) natural speech as MP3 (edge-tts / ElevenLabs)."""
    try:
        from tts import resolve_voice, synthesize_sync

        voice = resolve_voice(body.speaker, body.voice)
        path = synthesize_sync(body.text, voice, speaker=body.speaker, language=body.language)
        return FileResponse(
            path,
            media_type="audio/mpeg",
            filename=path.name,
            headers={"X-TTS-Voice": voice, "Cache-Control": "public, max-age=86400"},
        )
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"tts unavailable: {exc}") from exc


@app.get("/tts/voices")
def tts_voices() -> dict[str, Any]:
    try:
        from tts import DEFAULT_VOICE, VOICE_MAP

        out: dict[str, Any] = {"default": DEFAULT_VOICE, "characters": VOICE_MAP}
        try:
            from elevenlabs_tts import (
                DEFAULT_VOICE_ID,
                ELEVEN_SPEAKERS,
                elevenlabs_ready,
                elevenlabs_voice_id,
            )

            out["elevenlabs"] = {
                "ready": elevenlabs_ready(),
                "voice_id": elevenlabs_voice_id() if elevenlabs_ready() else DEFAULT_VOICE_ID,
                "speakers": sorted(ELEVEN_SPEAKERS),
                "name": "Blondie",
                "url": "https://elevenlabs.io/voices/XXphLKNRxvJ1Qa95KBhX",
            }
        except ImportError:
            pass
        return out
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


def _child_for_play(child_id: str) -> str:
    """Use the child the parent described. The default id has no parent notes."""
    requested = (child_id or "").strip()
    try:
        from parent.store import latest_play_child_id
        from shared.child_profile import get_child_profile
    except Exception:
        return requested or "c001"
    if requested and requested != "c001":
        profile = get_child_profile(requested)
        if isinstance(profile, dict) and (
            profile.get("profile_confirmed") or profile.get("weak_values") or profile.get("goals")
        ):
            return requested
    picked = latest_play_child_id()
    return picked or requested or "c001"


@app.post("/session/prepare")
def session_prepare(body: PrepareBody) -> dict[str, Any]:
    """Build the next game early (e.g. during intro video)."""
    child_id = _child_for_play(body.child_id)
    try:
        return prepare_session(child_id, body.hero)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/director/probe")
def director_probe() -> dict[str, Any]:
    """Live test: each labeled parent note is read once. Returns value and place accuracy."""
    from director.value_probe import run_value_probe

    return run_value_probe()


@app.get("/director/prepared/{child_id}")
def director_prepared(child_id: str, hero: str = "yusuf") -> dict[str, Any]:
    """The story the writers' room built from the parent's note. Peek, do not consume."""
    from game_memory.agent import load as load_memory
    from orchestrator import _normalize_hero

    memory = load_memory(child_id, _normalize_hero(hero))
    recipe = memory.get("prepared_recipe")
    if not isinstance(recipe, dict) or not recipe.get("recipe_id"):
        raise HTTPException(status_code=404, detail="no prepared story yet")
    return recipe


@app.post("/director/episode")
def director_episode(body: DirectorEpisodeBody) -> dict[str, str]:
    """Start the writers' room and return at once. Poll /director/status/{job_id}."""
    from director.jobs import start_job

    job_id = start_job(body.child_id, body.hero, body.parent_message)
    return {"job_id": job_id}


@app.get("/director/status/{job_id}")
def director_status(job_id: str) -> dict[str, Any]:
    """Live stage and thinking lines for a writers'-room job."""
    from director.jobs import job_status

    row = job_status(job_id)
    if row is None:
        raise HTTPException(status_code=404, detail="job not found")
    return row


@app.post("/session/start")
def session_start(body: StartBody) -> dict[str, Any]:
    child_id = _child_for_play(body.child_id)
    try:
        return start_session(child_id, body.hero)
    except Exception as exc:
        # Corrupted memory JSON must never 500 the game — recover via fallback
        detail = str(exc)
        if "Extra data" in detail or "JSON" in detail or "Expecting" in detail:
            from orchestrator import load_fallback_recipe, load_menu, _pick_value, _normalize_hero
            from game_memory.agent import load as load_memory, default_memory, save as save_memory

            hero = _normalize_hero(body.hero)
            try:
                memory = load_memory(child_id, hero)
            except Exception:
                memory = default_memory(child_id, hero)
                save_memory(memory)
            menu = load_menu()
            value = _pick_value(memory, menu)
            recipe = load_fallback_recipe(value, hero, reason=f"memory_recover:{detail[:80]}")
            return recipe
        # Any other error: save the full error to a file (so it can be checked
        # later) and still give the child a library story instead of a 500.
        import traceback
        from datetime import datetime
        from pathlib import Path

        try:
            log = Path(__file__).resolve().parent / "output" / "last_error.txt"
            log.parent.mkdir(parents=True, exist_ok=True)
            log.write_text(
                f"{datetime.now().isoformat()} /session/start\n{traceback.format_exc()}",
                encoding="utf-8",
            )
        except Exception:
            pass
        traceback.print_exc()
        try:
            from orchestrator import load_fallback_recipe, _normalize_hero

            return load_fallback_recipe("kindness", _normalize_hero(body.hero), reason=f"agent_error:{detail[:120]}")
        except Exception:
            raise HTTPException(status_code=500, detail=detail) from exc


@app.post("/session/events")
def session_events(body: EventsBody) -> dict[str, Any]:
    result = record_events(body.recipe_id, body.events)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


def _mirror_progress_session(recipe_id: str) -> None:
    """Copy a finished game into progress tracking when the child was onboarded."""
    try:
        from progress.sessions import record_game_if_tracked

        session = load_session(recipe_id)
        if isinstance(session, dict):
            record_game_if_tracked(session)
    except Exception as exc:
        print(f"[progress] session mirror skipped: {exc}")


@app.post("/session/end")
def session_end(body: EndBody) -> dict[str, Any]:
    result = end_session(body.recipe_id)
    _mirror_progress_session(body.recipe_id)
    return {
        "reflection_text": result.get("reflection_text")
        or "Thanks for playing. Come back tomorrow!",
        "points": int(result.get("points") or 0),
        "parent_report": result.get("parent_report"),
    }


@app.get("/parent/report/{child_id}")
def parent_report(child_id: str, period: str = "episode") -> dict[str, Any]:
    """Parent report JSON. period=episode|day|week (default episode)."""
    return get_parent_report(child_id, period=period)


# —— Story review desk ——


@app.get("/review/meta")
def review_meta() -> dict[str, Any]:
    menu = load_menu()
    return {
        "review_mode": review_mode_enabled(),
        "heroes": ["Yusuf", "Mariyam"],
        "values": list(menu.get("values", {}).keys()),
        "team_agents": TEAM_AGENTS_META,
    }


@app.get("/review/team-agents")
def review_team_agents() -> dict[str, Any]:
    """Team credit desk: each student agent, owner, job, tests, sample output."""
    from tools.team_agents_status import load_status

    status = load_status()
    # Ensure meta rows exist even before the first status build
    by_id = {a.get("id"): a for a in status.get("agents") or []}
    agents = []
    for meta in TEAM_AGENTS_META:
        row = {**meta, **(by_id.get(meta["id"]) or {})}
        agents.append(row)
    return {"updated_at": status.get("updated_at"), "agents": agents}


@app.get("/review/recipes")
def review_list() -> dict[str, Any]:
    return {"recipes": list_summaries(), "review_mode": review_mode_enabled()}


@app.get("/review/recipes/{recipe_id}")
def review_get(recipe_id: str) -> dict[str, Any]:
    record = load_record(recipe_id)
    if record is None:
        raise HTTPException(status_code=404, detail="recipe not found")
    session = load_session(recipe_id)
    if session:
        record = {**record, "play_timeline": build_play_timeline(session)}
    return record


@app.get("/review/play-sessions")
def review_play_sessions(limit: int = 40) -> dict[str, Any]:
    return {"sessions": list_play_sessions(limit=limit)}


@app.get("/review/play-sessions/{recipe_id}")
def review_play_session(recipe_id: str) -> dict[str, Any]:
    session = load_session(recipe_id)
    if session is None:
        raise HTTPException(status_code=404, detail="session not found")
    return build_play_timeline(session)


@app.post("/review/recipes/{recipe_id}/approve")
def review_approve(recipe_id: str) -> dict[str, Any]:
    try:
        return set_status(recipe_id, "approved")
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="recipe not found") from exc


@app.post("/review/recipes/{recipe_id}/reject")
def review_reject(recipe_id: str, body: RejectBody) -> dict[str, Any]:
    try:
        return set_status(recipe_id, "rejected", note=(body.note or "").strip() or None)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="recipe not found") from exc


@app.post("/review/generate")
def review_generate(body: GenerateBody) -> dict[str, Any]:
    try:
        return generate_for_review(
            hero=body.hero,
            value=body.value,
            child_id=body.child_id or "review",
            test_profile=body.test_profile,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/review/test-lab/generate")
def review_test_lab_generate(body: TestLabBody) -> dict[str, Any]:
    """Test Lab: generate a story from an editable child profile + return reasoning."""
    try:
        profile = {
            "name": body.name,
            "age": body.age,
            "hero": body.hero,
            "value": body.value,
            "weak_values": body.weak_values,
            "strong_values": body.strong_values,
            "goals": body.goals,
            "parent_goals": body.goals,
            "recent_choices": body.recent_choices,
            "interests": body.interests,
            "child_id": body.child_id or f"test_lab_{int(time.time())}",
        }
        return generate_for_review(
            hero=body.hero,
            value=body.value,
            child_id=str(profile["child_id"]),
            test_profile=profile,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# --- Parent endpoints ---

from fastapi.responses import Response  # noqa: E402

from parent import constants as parent_constants  # noqa: E402
from parent.interview import (  # noqa: E402
    confirm_profile,
    send_message as interview_send,
    start_or_status as interview_status,
)
from parent.reports import (  # noqa: E402
    build_daily_report,
    build_weekly_report,
    seed_week_history,
    weekly_report_pdf,
)
from parent.store import (  # noqa: E402
    check_pin,
    hash_pin,
    create_child,
    create_parent,
    ensure_value_state,
    find_parent_by_name,
    get_child,
    get_parent,
    list_children_for_parent,
    list_notifications,
    mark_notification_read,
    save_child,
    save_parent,
)
from parent.tracking import (  # noqa: E402
    ingest_events,
    ingest_session_end,
    install_session_middleware,
    record_real_life_task,
)
from shared.child_profile import get_child_profile  # noqa: E402

install_session_middleware(app)


class ParentSignInBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    pin: str = Field(..., min_length=4, max_length=4, pattern=r"^\d{4}$")


class ParentChildBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    age: int = Field(..., ge=4, le=14)
    hero: str = Field(default="Yusuf", min_length=1)
    family_members: list[str] = Field(default_factory=list)


class ParentChildUpdateBody(BaseModel):
    name: str | None = None
    age: int | None = Field(default=None, ge=4, le=14)
    hero: str | None = None
    family_members: list[str] | None = None
    goals: list[str] | None = None
    weak_values: list[str] | None = None
    interests: list[str] | None = None
    avoid: list[str] | None = None
    struggles: list[str] | None = None
    routine: str | None = None


class InterviewMessageBody(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


class ConfirmProfileBody(BaseModel):
    goals: list[str] | None = None
    weak_values: list[str] | None = None
    interests: list[str] | None = None
    avoid: list[str] | None = None
    struggles: list[str] | None = None
    routine: str | None = None


class RealLifeTaskBody(BaseModel):
    task: str = Field(..., min_length=1, max_length=200)
    done: bool = True


class ParentIngestEventsBody(BaseModel):
    recipe_id: str = Field(..., min_length=1)
    child_id: str = Field(..., min_length=1)
    events: list[Any] = Field(default_factory=list)


class ParentIngestEndBody(BaseModel):
    recipe_id: str = Field(..., min_length=1)
    child_id: str = Field(..., min_length=1)
    abandoned: bool = False


def _public_parent(parent: dict[str, Any]) -> dict[str, Any]:
    return {
        "parent_id": parent.get("parent_id"),
        "name": parent.get("name"),
        "child_ids": list(parent.get("child_ids") or []),
        "created_at": parent.get("created_at"),
    }


@app.get("/parent/meta")
def parent_meta() -> dict[str, Any]:
    return {
        "heroes": list(parent_constants.HEROES),
        "family_options": list(parent_constants.FAMILY_OPTIONS),
        "values": [
            {"id": k, "label": parent_constants.VALUE_LABELS[k]}
            for k in parent_constants.VALUE_KEYS
        ],
    }


@app.post("/parent/auth/signin")
def parent_signin(body: ParentSignInBody) -> dict[str, Any]:
    name = body.name.strip()
    pin = body.pin.strip()
    existing = find_parent_by_name(name)
    if existing is None:
        parent = create_parent(name, pin)
        return {"ok": True, "created": True, "parent": _public_parent(parent)}
    if not check_pin(str(existing.get("pin") or ""), pin):
        raise HTTPException(status_code=401, detail="Wrong PIN for this parent name.")
    if not str(existing.get("pin") or "").startswith("pbkdf2$"):
        existing["pin"] = hash_pin(pin)  # upgrade an old plain PIN to a hash
        save_parent(existing)
    return {"ok": True, "created": False, "parent": _public_parent(existing)}


@app.get("/parent/account/{parent_id}")
def parent_account(parent_id: str) -> dict[str, Any]:
    parent = get_parent(parent_id)
    if parent is None:
        raise HTTPException(status_code=404, detail="parent not found")
    children = list_children_for_parent(parent_id)
    return {"ok": True, "parent": _public_parent(parent), "children": children}


@app.post("/parent/account/{parent_id}/children")
def parent_add_child(parent_id: str, body: ParentChildBody) -> dict[str, Any]:
    parent = get_parent(parent_id)
    if parent is None:
        raise HTTPException(status_code=404, detail="parent not found")
    child = create_child(
        parent_id,
        name=body.name,
        age=body.age,
        hero=body.hero,
        family_members=body.family_members,
    )
    return {"ok": True, "child": child}


@app.patch("/parent/children/{child_id}")
def parent_update_child(child_id: str, body: ParentChildUpdateBody) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        raise HTTPException(status_code=404, detail="child not found")
    data = body.model_dump(exclude_unset=True)
    for key, value in data.items():
        if value is not None:
            child[key] = value
    if "hero" in data and data["hero"]:
        hero = str(data["hero"]).strip().title()
        child["hero"] = hero if hero in parent_constants.HEROES else child.get("hero")
    save_child(child)
    return {"ok": True, "child": child}


@app.get("/parent/children/{child_id}")
def parent_get_child(child_id: str) -> dict[str, Any]:
    child = get_child(child_id)
    if child is None:
        raise HTTPException(status_code=404, detail="child not found")
    values = ensure_value_state(child_id)
    return {"ok": True, "child": child, "values": values}


@app.get("/parent/profile/{child_id}")
def parent_get_profile(child_id: str) -> dict[str, Any]:
    profile = get_child_profile(child_id)
    if profile is None:
        raise HTTPException(status_code=404, detail="profile not found")
    return {"ok": True, "profile": profile}


@app.get("/parent/interview/{child_id}")
def parent_interview_get(child_id: str) -> dict[str, Any]:
    result = interview_status(child_id)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.post("/parent/interview/{child_id}/message")
def parent_interview_message(child_id: str, body: InterviewMessageBody) -> dict[str, Any]:
    result = interview_send(child_id, body.message)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.post("/parent/interview/{child_id}/confirm")
def parent_interview_confirm(child_id: str, body: ConfirmProfileBody) -> dict[str, Any]:
    result = confirm_profile(child_id, body.model_dump(exclude_unset=True))
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.get("/parent/reports/daily/{child_id}")
def parent_daily_report(child_id: str, day: str | None = None) -> dict[str, Any]:
    report = build_daily_report(child_id, day=day)
    if not report.get("ok"):
        raise HTTPException(status_code=404, detail=report.get("error") or "not found")
    return report


@app.get("/parent/reports/weekly/{child_id}")
def parent_weekly_report(child_id: str, week_end: str | None = None) -> dict[str, Any]:
    report = build_weekly_report(child_id, week_end=week_end)
    if not report.get("ok"):
        raise HTTPException(status_code=404, detail=report.get("error") or "not found")
    return report


@app.get("/parent/reports/weekly/{child_id}/pdf")
def parent_weekly_report_pdf(child_id: str, week_end: str | None = None) -> Response:
    report = build_weekly_report(child_id, week_end=week_end)
    if not report.get("ok"):
        raise HTTPException(status_code=404, detail=report.get("error") or "not found")
    pdf = weekly_report_pdf(report)
    filename = f"weekly-{child_id}-{report.get('week_end')}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/parent/notifications/{parent_id}")
def parent_notifications(parent_id: str) -> dict[str, Any]:
    if get_parent(parent_id) is None:
        raise HTTPException(status_code=404, detail="parent not found")
    items = list_notifications(parent_id)
    unread = sum(1 for n in items if not n.get("read"))
    return {"ok": True, "items": items, "unread": unread}


@app.post("/parent/notifications/{parent_id}/{note_id}/read")
def parent_notification_read(parent_id: str, note_id: str) -> dict[str, Any]:
    note = mark_notification_read(parent_id, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="notification not found")
    return {"ok": True, "item": note}


@app.post("/parent/children/{child_id}/real-life-task")
def parent_real_life_task(child_id: str, body: RealLifeTaskBody) -> dict[str, Any]:
    result = record_real_life_task(child_id, body.task, done=body.done)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.post("/parent/track/events")
def parent_track_events(body: ParentIngestEventsBody) -> dict[str, Any]:
    """Explicit ingest used by tests when mirroring game sessions for a parent child."""
    return ingest_events(body.recipe_id, body.events, child_id=body.child_id)


@app.post("/parent/track/end")
def parent_track_end(body: ParentIngestEndBody) -> dict[str, Any]:
    return ingest_session_end(
        body.recipe_id, child_id=body.child_id, abandoned=body.abandoned
    )


@app.post("/parent/test/seed-week/{child_id}")
def parent_seed_week(child_id: str) -> dict[str, Any]:
    """Generate demo history for the past 6 days (final-check / demos)."""
    result = seed_week_history(child_id, days=6)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


# —— Daily real-life tasks + photo proof ——

from fastapi import Request  # noqa: E402

from tasks.complete import parent_confirm_task  # noqa: E402
from tasks.daily import get_today_task  # noqa: E402
from tasks.service import (  # noqa: E402
    decode_data_url,
    get_task,
    photos_for_child,
    read_photo_bytes,
    remove_photo,
    set_photo_tasks_enabled,
    upload_and_check,
)


class PhotoTasksToggleBody(BaseModel):
    enabled: bool = False


class TaskPhotoJsonBody(BaseModel):
    image_base64: str = Field(..., min_length=8)
    content_type: str | None = None
    force: bool = False


class ParentConfirmTaskBody(BaseModel):
    approved: bool = True


@app.get("/tasks/today/{child_id}")
def tasks_today(child_id: str, story_value: str | None = None) -> dict[str, Any]:
    result = get_today_task(child_id, story_value=story_value)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    task = result["task"]
    return {
        "ok": True,
        "task_id": task.get("task_id"),
        "title": task.get("title"),
        "instruction": task.get("instruction"),
        "asked_by": task.get("asked_by"),
        "picture_keyword": task.get("picture_keyword"),
        "value": task.get("value"),
        "hero": task.get("hero"),
        "status": task.get("status"),
        "photo_tasks_required": task.get("photo_tasks_required"),
        "date": task.get("date"),
        "task": task,
        "created": result.get("created"),
    }


@app.get("/tasks/{task_id}")
def tasks_get(task_id: str) -> dict[str, Any]:
    task = get_task(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="task not found")
    return {"ok": True, "task": task}


@app.post("/tasks/{task_id}/photo")
async def tasks_photo_upload(task_id: str, request: Request) -> dict[str, Any]:
    """
    Accept multipart file field "file" OR JSON { image_base64, content_type }.
    Photos are stored only under agent/data/photos/ and sent only to the vision check.
    """
    ctype = (request.headers.get("content-type") or "").lower()
    raw = b""
    content_type = "image/jpeg"
    force = False

    if "application/json" in ctype:
        data = await request.json()
        body = TaskPhotoJsonBody.model_validate(data)
        force = bool(body.force)
        try:
            raw, content_type = decode_data_url(body.image_base64)
            if body.content_type:
                content_type = body.content_type
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"invalid image: {exc}") from exc
    elif "multipart/form-data" in ctype:
        form = await request.form()
        upload = form.get("file")
        force = str(form.get("force") or "").lower() in ("1", "true", "yes")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="multipart field 'file' required")
        raw = await upload.read()  # type: ignore[union-attr]
        content_type = getattr(upload, "content_type", None) or "image/jpeg"
    else:
        raise HTTPException(
            status_code=400,
            detail="Send multipart file or JSON { image_base64 }.",
        )

    result = upload_and_check(task_id, raw, content_type=content_type, force=force)
    if not result.get("ok"):
        code = 403 if result.get("error") == "photo_tasks_disabled" else 400
        if result.get("error") == "task not found":
            code = 404
        raise HTTPException(status_code=code, detail=result.get("message") or result.get("error"))
    return result


@app.post("/tasks/{task_id}/parent-confirm")
def tasks_parent_confirm(task_id: str, body: ParentConfirmTaskBody) -> dict[str, Any]:
    result = parent_confirm_task(task_id, approved=body.approved)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


class UniqueTaskVerifyBody(BaseModel):
    task_title: str = Field(default="", max_length=200)
    image_base64: str = Field(..., min_length=8)


@app.post("/agents/unique_task_verifier")
def unique_task_verifier(body: UniqueTaskVerifyBody) -> dict[str, Any]:
    """Kids Daily Tasks photo check — kind vision pass/fail for a real-life deed."""
    from unique_task_verifier import verify_task

    return verify_task(body.task_title, body.image_base64)


@app.post("/parent/children/{child_id}/photo-tasks")
def parent_photo_tasks_toggle(child_id: str, body: PhotoTasksToggleBody) -> dict[str, Any]:
    result = set_photo_tasks_enabled(child_id, body.enabled)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.get("/parent/photos/{child_id}")
def parent_list_photos(child_id: str) -> dict[str, Any]:
    result = photos_for_child(child_id)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.get("/parent/photo-file/{photo_id}")
def parent_photo_file(photo_id: str) -> Response:
    pair = read_photo_bytes(photo_id)
    if pair is None:
        raise HTTPException(status_code=404, detail="photo not found")
    raw, content_type = pair
    return Response(content=raw, media_type=content_type)


@app.delete("/parent/photos/{photo_id}")
def parent_delete_photo(photo_id: str, parent_id: str | None = None) -> dict[str, Any]:
    result = remove_photo(photo_id, parent_id=parent_id)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result



# —— Kids day planner API ——
from kids.router import router as kids_router  # noqa: E402
app.include_router(kids_router, prefix="/kids")
try:
    from channels.whatsapp import router as whatsapp_router

    app.include_router(whatsapp_router)
except Exception as exc:
    print(f"[whatsapp] routes unavailable: {exc}")
try:
    from progress.routes import router as progress_router

    app.include_router(progress_router)
except Exception as exc:
    print(f"[progress] routes unavailable: {exc}")


@app.on_event("startup")
def _start_progress_scheduler() -> None:
    """Daily/weekly/monthly reports. Failures here must not stop the game API."""
    try:
        from progress.scheduler import start_scheduler

        start_scheduler()
    except Exception as exc:
        print(f"[progress] scheduler not started: {exc}")
    try:
        from channels.scheduler import start_scheduler as start_parent_channels

        start_parent_channels()
    except Exception as exc:
        print(f"[channels] scheduler not started: {exc}")
    try:
        from channels.telegram import start_poller

        start_poller()
    except Exception as exc:
        print(f"[telegram] poller not started: {exc}")


@app.on_event("shutdown")
def _stop_telegram_poller() -> None:
    try:
        from channels.telegram import stop_poller

        stop_poller()
    except Exception as exc:
        print(f"[telegram] poller not stopped: {exc}")


if __name__ == "__main__":
    import os

    import uvicorn

    # Tests must use PORT=8001 — never steal/kill the main agent on 8000.
    port = int(os.getenv("PORT") or os.getenv("AGENT_PORT") or "8000")
    uvicorn.run("api:app", host="0.0.0.0", port=port, reload=False)
