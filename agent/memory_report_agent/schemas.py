"""Pydantic v2 models for Memory and Report Agent inputs and outputs."""

from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator


class GoodAction(BaseModel):
    id: str
    description: str = ""
    points: int = Field(ge=0)


class WrongAction(BaseModel):
    id: str
    description: str = ""


class Recipe(BaseModel):
    max_points: int = Field(gt=0)
    good_actions: list[GoodAction]
    wrong_actions: list[WrongAction] = Field(default_factory=list)
    expected_order: list[str] = Field(default_factory=list)


class PlayLogEntry(BaseModel):
    action: str
    timestamp_ms: int = Field(ge=0)


class ScoreRequest(BaseModel):
    mode: Literal["score"] = "score"
    child_id: str
    game_id: str
    date: str
    language: str = "en"
    recipe: Recipe
    play_log: list[PlayLogEntry]

    @field_validator("child_id", "game_id", "date")
    @classmethod
    def non_empty(cls, v: str) -> str:
        if not v or not str(v).strip():
            raise ValueError("must be a non-empty string")
        return v.strip()


class ScoreResponse(BaseModel):
    mode: Literal["score"] = "score"
    points: int = Field(ge=0)
    max_points: int = Field(gt=0)
    good_actions_done: list[str]
    missed: list[str]
    wrong_actions: list[str]
    random_tapping: bool
    notes: str


class SessionResult(BaseModel):
    """A stored or inline score result used when building reports."""

    child_id: str = ""
    game_id: str = ""
    date: str = ""
    points: int = 0
    max_points: int = 10
    good_actions_done: list[str] = Field(default_factory=list)
    missed: list[str] = Field(default_factory=list)
    wrong_actions: list[str] = Field(default_factory=list)
    random_tapping: bool = False
    notes: str = ""


class ReportRequest(BaseModel):
    mode: Literal["report"] = "report"
    child_id: str
    parent_name: str = "Parent"
    child_name: str = "your child"
    language: str = "en"
    week_start: str
    week_end: str
    results: Optional[list[SessionResult]] = None

    @field_validator("child_id", "week_start", "week_end")
    @classmethod
    def non_empty(cls, v: str) -> str:
        if not v or not str(v).strip():
            raise ValueError("must be a non-empty string")
        return v.strip()


class ReportResponse(BaseModel):
    mode: Literal["report"] = "report"
    summary: str
    wins: list[str]
    working_on: list[str]
    home_challenge: str
    next_focus_for_coach: str


class ErrorResponse(BaseModel):
    mode: Literal["error"] = "error"
    message: str


class ActionMatchResult(BaseModel):
    """LLM helper: map free-form log actions onto recipe action ids."""

    matches: list[dict[str, str]] = Field(
        default_factory=list,
        description='Each item: {"log_action": "...", "recipe_id": "..."} or recipe_id null',
    )


class NotesResult(BaseModel):
    notes: str = ""

    @classmethod
    def model_validate(cls, obj, *args, **kwargs):  # type: ignore[override]
        if isinstance(obj, dict):
            data = dict(obj)
            if not data.get("notes") and data.get("note"):
                data["notes"] = data.get("note")
            obj = data
        return super().model_validate(obj, *args, **kwargs)


class ReportLLMResult(BaseModel):
    summary: str
    wins: list[str]
    working_on: list[str]
    home_challenge: str
    next_focus_for_coach: str = ""

    @classmethod
    def model_validate(cls, obj, *args, **kwargs):  # type: ignore[override]
        if isinstance(obj, dict):
            data = dict(obj)

            def _as_list(val: object) -> list[str]:
                if val is None:
                    return []
                if isinstance(val, list):
                    return [str(x) for x in val if str(x).strip()]
                text = str(val).strip()
                return [text] if text else []

            data["wins"] = _as_list(data.get("wins"))
            data["working_on"] = _as_list(data.get("working_on"))
            if not data.get("next_focus_for_coach"):
                data["next_focus_for_coach"] = "practice kind choices calmly"
            obj = data
        return super().model_validate(obj, *args, **kwargs)


def parse_request(data: dict[str, Any]) -> ScoreRequest | ReportRequest:
    """Validate a raw request dict into the correct mode model."""
    if not isinstance(data, dict):
        raise ValueError("request must be a JSON object")
    mode = data.get("mode")
    if mode == "score":
        return ScoreRequest.model_validate(data)
    if mode == "report":
        return ReportRequest.model_validate(data)
    raise ValueError('mode must be "score" or "report"')
