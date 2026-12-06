"""
Local FastAPI for the Kanz ul Akhlaq game client.

Run:
    python api.py
    # or: uvicorn api:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from orchestrator import (
    end_session,
    generate_for_review,
    get_parent_report,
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


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "review_mode": review_mode_enabled()}


@app.post("/session/prepare")
def session_prepare(body: PrepareBody) -> dict[str, Any]:
    """Build the next game early (e.g. during intro video)."""
    try:
        return prepare_session(body.child_id, body.hero)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/session/start")
def session_start(body: StartBody) -> dict[str, Any]:
    try:
        return start_session(body.child_id, body.hero)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/session/events")
def session_events(body: EventsBody) -> dict[str, Any]:
    result = record_events(body.recipe_id, body.events)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error") or "not found")
    return result


@app.post("/session/end")
def session_end(body: EndBody) -> dict[str, Any]:
    result = end_session(body.recipe_id)
    return {
        "reflection_text": result.get("reflection_text")
        or "Thanks for playing. Come back tomorrow!",
        "points": int(result.get("points") or 0),
    }


@app.get("/parent/report/{child_id}")
def parent_report(child_id: str) -> dict[str, Any]:
    return get_parent_report(child_id)


# —— Story review desk ——


@app.get("/review/meta")
def review_meta() -> dict[str, Any]:
    menu = load_menu()
    return {
        "review_mode": review_mode_enabled(),
        "heroes": ["Yusuf", "Mariyam"],
        "values": list(menu.get("values", {}).keys()),
    }


@app.get("/review/recipes")
def review_list() -> dict[str, Any]:
    return {"recipes": list_summaries(), "review_mode": review_mode_enabled()}


@app.get("/review/recipes/{recipe_id}")
def review_get(recipe_id: str) -> dict[str, Any]:
    record = load_record(recipe_id)
    if record is None:
        raise HTTPException(status_code=404, detail="recipe not found")
    return record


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
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("api:app", host="0.0.0.0", port=8000, reload=False)
