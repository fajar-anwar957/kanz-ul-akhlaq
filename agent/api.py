"""
Local FastAPI for the Kanz ul Akhlaq game client.

Run:
    python api.py
    # or: uvicorn api:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from orchestrator import (
    end_session,
    get_parent_report,
    prepare_session,
    record_events,
    start_session,
)

load_dotenv()

CORS_ORIGINS = [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:5175",
    "http://localhost:5176",
]

app = FastAPI(title="Gamist API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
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


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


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


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("api:app", host="0.0.0.0", port=8000, reload=False)
