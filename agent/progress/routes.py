"""HTTP routes for onboarding, reports, and the parent dashboard."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from progress.dashboard import dashboard
from progress.db import get_child, list_children
from progress.onboarding import onboard_child
from progress.reports import generate_report
from progress.seed import seed_demo

router = APIRouter(prefix="/progress", tags=["progress"])


class OnboardBody(BaseModel):
    """Parent form. `class` is the school class."""

    name: str
    age: int
    school_class: str = Field(alias="class")
    concern: str = ""
    consent: bool = False
    parent_name: str = "Parent"
    parent_id: str = ""

    model_config = {"populate_by_name": True}


@router.post("/onboard")
def onboard(body: OnboardBody) -> dict[str, Any]:
    """Save a child and choose target values."""
    try:
        return onboard_child(body.model_dump(by_alias=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/parents/{parent_id}/children")
def children(parent_id: str) -> dict[str, Any]:
    return {"ok": True, "children": list_children(parent_id)}


@router.get("/children/{child_id}")
def child(child_id: str) -> dict[str, Any]:
    found = get_child(child_id)
    if found is None:
        raise HTTPException(status_code=404, detail="Child not found.")
    return {"ok": True, "child": found}


@router.get("/dashboard/{child_id}")
def child_dashboard(child_id: str) -> dict[str, Any]:
    try:
        return {"ok": True, **dashboard(child_id)}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/children/{child_id}/reports/{kind}")
def make_report(child_id: str, kind: str) -> dict[str, Any]:
    """Generate a daily, weekly, or monthly report on demand."""
    if kind not in ("daily", "weekly", "monthly"):
        raise HTTPException(status_code=400, detail="Type must be daily, weekly, or monthly.")
    try:
        report = generate_report(child_id, kind, use_llm=True)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"ok": True, "report": report}


@router.post("/demo/seed")
def demo_seed() -> dict[str, Any]:
    """Load 30 days of fake data for the demo child."""
    ids = seed_demo()
    return {"ok": True, **ids}
