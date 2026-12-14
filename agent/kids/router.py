"""Kids HTTP API mounted under /kids."""

from __future__ import annotations

import os
import traceback
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from kids import checker, coach, hadith, planner, scenes, storyteller, store
from kids.store import FOCUS_VALUES, append_log, day_key, ensure_day, remember_like, remember_miss, remember_worked

ROOT = Path(__file__).resolve().parent.parent
ERROR_FILE = ROOT / "output" / "last_error.txt"

router = APIRouter(tags=["kids"])


def _write_error(exc: BaseException) -> None:
    try:
        ERROR_FILE.parent.mkdir(parents=True, exist_ok=True)
        ERROR_FILE.write_text(
            "".join(traceback.format_exception(type(exc), exc, exc.__traceback__)),
            encoding="utf-8",
        )
    except OSError:
        pass


def _safe(handler, fallback: Any):
    try:
        return handler()
    except Exception as exc:  # noqa: BLE001 — never 500 to the kids app
        _write_error(exc)
        if callable(fallback):
            try:
                return fallback()
            except Exception as exc2:  # noqa: BLE001
                _write_error(exc2)
                return {"ok": False, "error": "fallback_failed"}
        return fallback


class ProfileBody(BaseModel):
    child_id: str = Field(..., min_length=1, max_length=80)
    name: str | None = None
    hero: str | None = None
    age_group: str | None = None
    family: list[str] | None = None
    animals: list[str] | None = None
    goal_minutes: int | None = Field(default=None, ge=5, le=60)
    focus_values: list[str] | None = None
    language: str | None = None


class MissionDoneBody(BaseModel):
    child_id: str
    date: str | None = None
    mission_id: str
    proof: str | None = "self"
    mood: str | None = None
    photo_b64: str | None = None


class MissionSwapBody(BaseModel):
    child_id: str
    date: str | None = None
    mission_id: str


class StoryDoneBody(BaseModel):
    child_id: str
    date: str | None = None
    story_id: str
    choice: Any | None = None
    quiz_score: int | None = 0


class GameDoneBody(BaseModel):
    child_id: str
    date: str | None = None
    game_id: str
    stars: int = Field(default=1, ge=0, le=3)


class PrayerBody(BaseModel):
    child_id: str
    date: str | None = None
    prayer: str


class ParentMessageBody(BaseModel):
    child_id: str
    text: str = Field(..., min_length=1, max_length=2000)
    hero: str = "yusuf"


class DemoSeedBody(BaseModel):
    child_id: str = Field(..., min_length=1, max_length=80)


class WhatsAppContactBody(BaseModel):
    child_id: str = Field(..., min_length=1, max_length=80)
    number: str = Field(..., min_length=8, max_length=20)
    consent: bool = False


class TelegramLinkBody(BaseModel):
    child_id: str = Field(..., min_length=1, max_length=80)
    consent: bool = False


class EmailContactBody(BaseModel):
    child_id: str = Field(..., min_length=1, max_length=80)
    address: str = ""
    consent: bool = False
    timezone: str = "Asia/Karachi"


class FeedbackMark(BaseModel):
    id: str
    mark: str = ""


class FeedbackBody(BaseModel):
    token: str = Field(..., min_length=8, max_length=800)
    mood: str = "okay"
    values: list[FeedbackMark] = []
    note: str = ""


class ScreenTimeBody(BaseModel):
    child_id: str = Field(..., min_length=1, max_length=80)
    date: str | None = None
    minutes: int = Field(default=0, ge=0, le=24 * 60)
    limit_minutes: int | None = Field(default=None, ge=0, le=180)
    reached: bool = False


@router.post("/profile")
def kids_profile(body: ProfileBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.load_child(body.child_id) or store.default_record(body.child_id)
        if body.name is not None:
            child["name"] = body.name.strip() or child.get("name") or "Friend"
        if body.hero is not None:
            hero = body.hero.strip().lower()
            child["hero"] = "mariyam" if hero.startswith("mari") else "yusuf"
        if body.age_group is not None:
            child["age_group"] = body.age_group
        if body.family is not None:
            child["family"] = list(body.family)
        if body.animals is not None:
            child["animals"] = list(body.animals)
        if body.goal_minutes is not None:
            child["goal_minutes"] = int(body.goal_minutes)
        if body.focus_values is not None:
            vals = []
            for v in body.focus_values:
                key = str(v).strip().lower().replace(" ", "_")
                key = {
                    "respect_for_elders": "respect_for_elders",
                    "helping_at_home": "helping",
                    "keeping_promises": "keeping_promises",
                    "kindness_to_animals": "kindness_to_animals",
                }.get(key, key)
                if key in FOCUS_VALUES and key not in vals:
                    vals.append(key)
            child["focus_values"] = vals[:3] or child.get("focus_values") or ["kindness", "honesty", "helping"]
        if body.language is not None:
            lang = body.language.strip().lower()
            child["language"] = "ur" if lang.startswith("ur") else ("roman" if lang.startswith("roman") else "en")
        child = store.save_child(child)
        return {"ok": True, "child": child}

    return _safe(run, {"ok": False, "child": store.default_record(body.child_id)})


@router.get("/today")
def kids_today(
    child_id: str,
    date: str | None = None,
    hijri: str | None = None,
    lat: float | None = None,
    lon: float | None = None,
    city: str | None = None,
    tz: str | None = None,
    prayers: str | None = None,
) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(child_id)
        key = day_key(date)
        day = ensure_day(child, key)
        if day.get("missions"):
            # idempotent: same plan twice on the same day
            return {
                "ok": True,
                "date": key,
                "missions": day.get("missions") or [],
                "done": day.get("done") or [],
                "swapped": day.get("swapped") or [],
                "story_id": day.get("story_id") or "",
                "story": day.get("story"),
                "game_ids": day.get("game_ids") or [],
                "mascot_lines": day.get("mascot_lines") or {},
                "created": False,
            }

        from kids.context import context_from_request
        from kids.store import parse_date

        if city:
            child["city"] = city.strip()[:40]
        if tz in {"Asia/Karachi", "Asia/Dubai"}:
            whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
            whatsapp["timezone"] = tz
            child["whatsapp"] = whatsapp
            telegram = child.get("telegram") if isinstance(child.get("telegram"), dict) else {}
            telegram["timezone"] = tz
            child["telegram"] = telegram
            email = child.get("email") if isinstance(child.get("email"), dict) else {}
            email["timezone"] = tz
            child["email"] = email
        ctx = context_from_request(
            child,
            parse_date(key),
            hijri=hijri,
            lat=lat,
            lon=lon,
            city=city,
            prayers_raw=prayers,
        )
        plan = planner.plan_day(child, key, context=ctx)
        story_value = (plan.get("story") or {}).get("value") or "kindness"
        story = storyteller.story_for(child, str(story_value))
        day["missions"] = plan.get("missions") or []
        day["story_id"] = story.get("story_id") or ""
        day["story"] = story
        day["game_ids"] = plan.get("game_ids") or []
        day["mascot_lines"] = plan.get("mascot_lines") or {}
        child["days"][key] = day
        store.save_child(child)
        return {
            "ok": True,
            "date": key,
            "missions": day["missions"],
            "done": [],
            "swapped": [],
            "story_id": day["story_id"],
            "story": story,
            "game_ids": day["game_ids"],
            "mascot_lines": day["mascot_lines"],
            "created": True,
        }

    def fallback() -> dict[str, Any]:
        child = store.get_or_create(child_id)
        key = day_key(date)
        # minimal offline-ish plan
        bank_plan = planner.plan_day(child, key)
        return {
            "ok": True,
            "date": key,
            "missions": bank_plan.get("missions") or [],
            "done": [],
            "swapped": [],
            "story_id": "",
            "story": None,
            "game_ids": bank_plan.get("game_ids") or [],
            "mascot_lines": bank_plan.get("mascot_lines") or {},
            "created": False,
            "fallback": True,
        }

    return _safe(run, fallback)


@router.post("/mission/done")
def kids_mission_done(body: MissionDoneBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        key = day_key(body.date)
        day = ensure_day(child, key)
        mid = body.mission_id
        done = list(day.get("done") or [])
        if mid not in done:
            done.append(mid)
        day["done"] = done
        moods = dict(day.get("moods") or {})
        if body.mood:
            moods[mid] = body.mood
        day["moods"] = moods

        mission = next((m for m in (day.get("missions") or []) if isinstance(m, dict) and m.get("id") == mid), None)
        value = str((mission or {}).get("value") or "kindness")
        proof = (body.proof or (mission or {}).get("proof") or "self").lower()
        parent_confirmed = proof == "parent"
        photo_result = None
        if body.photo_b64:
            photo_result = checker.check_photo(body.photo_b64, str((mission or {}).get("title") or mid), child)
            body.photo_b64 = None
        if photo_result and photo_result.get("verdict") in {"unclear", "no"}:
            child["days"][key] = day
            store.save_child(child)
            return {
                "ok": True,
                "waiting": photo_result["verdict"],
                "verdict": photo_result["verdict"],
                "child_line": photo_result.get("child_line") or "",
                "needs_parent": photo_result.get("verdict") == "no",
                "done": list(day.get("done") or []),
            }
        if photo_result and photo_result.get("parent_can_confirm"):
            flags = dict(day.get("parent_can_confirm") or {})
            flags[mid] = True
            day["parent_can_confirm"] = flags
        checker.update_value_scores(
            child,
            value=value,
            done=True,
            parent_confirmed=parent_confirmed,
        )
        remember_worked(child, value, str((mission or {}).get("method") or "practice"))
        append_log(child, "Checker", f"Mission {mid} marked done ({proof}).")
        line = coach.mascot_lines(child, "mission_done" if len(done) < len(day.get("missions") or []) else "all_done")
        child["days"][key] = day
        store.save_child(child)
        return {
            "ok": True,
            "done": done,
            "value_scores": child.get("value_scores"),
            "mascot_line": line,
            "verdict": (photo_result or {}).get("verdict") or "yes",
            "child_line": (photo_result or {}).get("child_line") or line,
            "parent_can_confirm": bool((photo_result or {}).get("parent_can_confirm")),
            "coins": int((mission or {}).get("coins") or 10) * (2 if parent_confirmed else 1),
        }

    return _safe(run, {"ok": False, "done": [], "fallback": True})


@router.post("/mission/swap")
def kids_mission_swap(body: MissionSwapBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        key = day_key(body.date)
        day = ensure_day(child, key)
        if not day.get("missions"):
            kids_today(body.child_id, key)
            child = store.get_or_create(body.child_id)
            day = ensure_day(child, key)
        old = next(
            (m for m in (day.get("missions") or []) if isinstance(m, dict) and m.get("id") == body.mission_id),
            None,
        )
        old_value = str((old or {}).get("value") or "kindness")
        new_m = planner.swap_mission(child, key, body.mission_id)
        if new_m is None:
            day = ensure_day(child, key)
            return {
                "ok": False,
                "error": "swap_unavailable",
                "missions": day.get("missions") or [],
                "swapped": day.get("swapped") or [],
            }
        checker.update_value_scores(child, value=old_value, swapped=True)
        remember_miss(child, old_value, "swapped", body.mission_id)
        store.save_child(child)
        day = ensure_day(child, key)
        return {
            "ok": True,
            "mission": new_m,
            "missions": day.get("missions") or [],
            "swapped": day.get("swapped") or [],
            "value_scores": child.get("value_scores"),
        }

    return _safe(run, {"ok": False, "error": "swap_failed", "fallback": True})


@router.post("/story/done")
def kids_story_done(body: StoryDoneBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        key = day_key(body.date)
        day = ensure_day(child, key)
        day["story_done"] = True
        day["story_id"] = body.story_id or day.get("story_id") or ""
        day["story_choice"] = body.choice
        day["quiz_score"] = int(body.quiz_score or 0)
        child["days"][key] = day
        story = day.get("story") if isinstance(day.get("story"), dict) else {}
        story_name = (story.get("title") if isinstance(story, dict) else "") or day["story_id"] or "today's story"
        append_log(child, "Storyteller", f"{child.get('name') or 'The child'} finished \"{story_name}\" with a quiz score of {day['quiz_score']}.")
        pages = story.get("pages") if isinstance(story, dict) else None
        place = ""
        if isinstance(pages, list) and pages and isinstance(pages[0], dict):
            place = str(pages[0].get("place") or "").replace("_", " ")
        if place:
            remember_like(child, "places", place)
        remember_like(child, "activities", "stories")
        star = str(child.get("story_star") or "")
        if star:
            remember_like(child, "characters", star)
        append_log(child, "Memory", f"Story finished, so {place or 'home'} stays in memory.")
        store.save_child(child)
        return {"ok": True, "story_done": True, "quiz_score": day["quiz_score"]}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/game/done")
def kids_game_done(body: GameDoneBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        key = day_key(body.date)
        day = ensure_day(child, key)
        games = list(day.get("games") or [])
        games.append({"id": body.game_id, "stars": int(body.stars)})
        day["games"] = games
        child["days"][key] = day
        label = str(body.game_id or "play").replace("_", " ")
        remember_like(child, "activities", label)
        append_log(child, "Memory", f"Game {label} finished, so that activity is remembered.")
        store.save_child(child)
        return {"ok": True, "games": games}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/whatsapp/contact")
def kids_whatsapp_contact(body: WhatsAppContactBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        if not body.consent:
            return {"ok": False, "error": "consent_required"}
        digits = "".join(ch for ch in body.number if ch.isdigit())
        if len(digits) < 8:
            return {"ok": False, "error": "bad_number"}
        child = store.get_or_create(body.child_id)
        whatsapp = child.get("whatsapp") if isinstance(child.get("whatsapp"), dict) else {}
        whatsapp["number"] = digits[:16]
        whatsapp["consent"] = True
        whatsapp.setdefault("stopped", False)
        whatsapp.setdefault("timezone", "Asia/Karachi")
        child["whatsapp"] = whatsapp
        if child.get("channel") not in {"telegram", "email"}:
            child["channel"] = "whatsapp"
        append_log(child, "WhatsApp", "Parent saved a WhatsApp number with consent.")
        store.save_child(child)
        return {"ok": True}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/telegram/link")
def kids_telegram_link(body: TelegramLinkBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        if not body.consent:
            return {"ok": False, "error": "consent_required"}
        from channels.telegram import create_link

        child = store.get_or_create(body.child_id)
        return create_link(child)

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/telegram/disconnect")
def kids_telegram_disconnect(body: TelegramLinkBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        from channels.telegram import disconnect

        child = store.get_or_create(body.child_id)
        return disconnect(child)

    return _safe(run, {"ok": False, "fallback": True})


@router.get("/channels")
def kids_channels(child_id: str) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        from channels.telegram import public_status
        from channels.whatsapp import dry_run

        child = store.load_child(child_id)
        status = public_status(child)
        status["whatsapp_dry_run"] = bool(dry_run())
        email = (child or {}).get("email") if isinstance((child or {}).get("email"), dict) else {}
        status["email_connected"] = bool(email.get("consent") and str(email.get("address") or "").strip())
        status["ok"] = True
        return status

    return _safe(run, {"ok": False, "whatsapp_dry_run": True})


def _email_ok(address: str) -> bool:
    text = (address or "").strip()
    if " " in text or text.count("@") != 1:
        return False
    local, host = text.split("@", 1)
    return bool(local) and "." in host and not host.startswith(".") and not host.endswith(".")


@router.post("/email/contact")
def kids_email_contact(body: EmailContactBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        if not body.consent:
            return {"ok": False, "error": "consent_required"}
        address = body.address.strip()
        if not _email_ok(address):
            return {"ok": False, "error": "bad_email"}
        child = store.get_or_create(body.child_id)
        email = child.get("email") if isinstance(child.get("email"), dict) else {}
        email["address"] = address[:120]
        email["consent"] = True
        email["stopped"] = False
        zone = body.timezone if body.timezone in {"Asia/Karachi", "Asia/Dubai"} else "Asia/Karachi"
        email["timezone"] = zone
        child["email"] = email
        child["channel"] = "email"
        append_log(child, "Feedback", "Parent saved an email address with consent.")
        store.save_child(child)
        return {"ok": True}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/email/disconnect")
def kids_email_disconnect(body: EmailContactBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        email = child.get("email") if isinstance(child.get("email"), dict) else {}
        email["address"] = ""
        email["consent"] = False
        child["email"] = email
        if child.get("channel") == "email":
            child["channel"] = ""
        append_log(child, "Feedback", "Parent disconnected email.")
        store.save_child(child)
        return {"ok": True}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/email/test")
def kids_email_test(body: EmailContactBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        from channels.email_channel import send_test

        child = store.get_or_create(body.child_id)
        result = send_test(child)
        store.save_child(child)
        return {"ok": bool(result.get("ok")), "error": str(result.get("error") or ""), "dry_run": bool(result.get("dry_run"))}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/email/today")
def kids_email_today(body: EmailContactBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        from channels.email_channel import send_today

        child = store.get_or_create(body.child_id)
        result = send_today(child)
        store.save_child(child)
        return {"ok": bool(result.get("ok")), "error": str(result.get("error") or ""), "dry_run": bool(result.get("dry_run"))}

    return _safe(run, {"ok": False, "fallback": True})


@router.get("/parent/feedback")
def kids_feedback_open(t: str = "") -> dict[str, Any]:
    def run() -> dict[str, Any]:
        from channels.email_channel import _first_name, read_token

        data = read_token(t)
        if not data:
            return {"ok": False, "error": "expired"}
        child = store.load_child(str(data.get("c") or ""))
        if not child:
            return {"ok": False, "error": "expired"}
        focus = [value for value in (child.get("focus_values") or []) if value in FOCUS_VALUES]
        rest = [value for value in FOCUS_VALUES if value not in focus]
        return {
            "ok": True,
            "name": _first_name(child),
            "values": focus + rest,
            "language": str(child.get("language") or "en"),
            "date": str(data.get("d") or ""),
        }

    return _safe(run, {"ok": False, "error": "expired"})


@router.post("/parent/feedback")
def kids_feedback_save(body: FeedbackBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        from channels.email_channel import _first_name, read_token

        data = read_token(body.token)
        if not data:
            return {"ok": False, "error": "expired"}
        child = store.get_or_create(str(data.get("c") or ""))
        mood = body.mood if body.mood in {"great", "okay", "hard"} else "okay"
        marks = [
            {"id": item.id, "mark": item.mark}
            for item in body.values
            if item.mark in {"saw", "needs"} and item.id in FOCUS_VALUES
        ]
        checker.apply_parent_feedback(child, marks)
        key = str(data.get("d") or "")[:10]
        day = ensure_day(child, key)
        day["parent_feedback"] = {"mood": mood, "values": marks, "note": body.note.strip()[:2000]}
        child["days"][key] = day
        needs = [item["id"] for item in marks if item["mark"] == "needs"]
        note = body.note.strip()
        if not note:
            label = (needs[0] if needs else "kindness").replace("_", " ")
            note = f"A {mood} day. {label.capitalize()} needs more practice." if needs else f"A {mood} day at home."
        messages = list(child.get("parent_messages") or [])
        messages.append({"at": datetime.now(timezone.utc).isoformat(), "text": note[:2000], "handled": False})
        child["parent_messages"] = messages[-50:]
        child["latest_feedback"] = {"date": key, "mood": mood, "values": marks, "note": note[:2000], "planned": False}
        value_id = needs[0] if needs else (marks[0]["id"] if marks else "kindness")
        value = value_id.replace("_", " ")
        name = _first_name(child)
        child["feedback_echo"] = f"Because of your note, tomorrow leans toward {value}."
        mood_words = {"great": "a great day", "okay": "an okay day", "hard": "a hard day"}[mood]
        append_log(child, "Feedback", f"Parent said it was {mood_words}. Checker moved the values a little from what the parent saw.")
        append_log(child, "Feedback", f"Planner will lean tomorrow's missions toward {value}.")
        append_log(child, "Feedback", "Storyteller will build tomorrow's story from this note.")
        store.save_child(child)
        # The slow work (planning, story, writers' room) runs in the background,
        # so the parent gets an instant thank-you instead of a frozen button.
        _plan_after_feedback(str(child.get("child_id") or ""), key, note[:2000], str(child.get("hero") or "yusuf"))
        return {"ok": True, "name": name, "value": value_id}

    return _safe(run, {"ok": False, "error": "expired"})


def _plan_after_feedback(child_id: str, key: str, note: str, hero: str) -> None:
    """Plan tomorrow from the parent's feedback in a background thread."""
    import threading

    def work() -> None:
        try:
            child = store.get_or_create(child_id)
            try:
                from director.jobs import start_job

                start_job(child_id, hero, note)
            except Exception as exc:
                append_log(child, "Feedback", f"The writers' room could not start ({exc.__class__.__name__}). The note is saved.")
            try:
                tomorrow = (datetime.fromisoformat(key).date() + timedelta(days=1)).isoformat()
            except ValueError:
                tomorrow = (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat()
            plan = planner.plan_day(child, tomorrow)
            story_value = (plan.get("story") or {}).get("value") or "kindness"
            story = storyteller.story_for(child, str(story_value))
            day_tom = ensure_day(child, tomorrow)
            if not day_tom.get("missions"):
                day_tom["missions"] = plan.get("missions") or []
                day_tom["story_id"] = story.get("story_id") or ""
                day_tom["story"] = story
                day_tom["game_ids"] = plan.get("game_ids") or []
                day_tom["mascot_lines"] = plan.get("mascot_lines") or {}
                child["days"][tomorrow] = day_tom
            titles = [str(item.get("title") or "") for item in (day_tom.get("missions") or []) if isinstance(item, dict)]
            if titles:
                append_log(child, "Feedback", "Planner chose for tomorrow: " + "; ".join(t for t in titles if t)[:300])
            store.save_child(child)
        except Exception as exc:  # noqa: BLE001
            _write_error(exc)

    if os.getenv("PYTEST_CURRENT_TEST"):
        work()
    else:
        threading.Thread(target=work, daemon=True).start()


@router.post("/screen-time")
def kids_screen_time(body: ScreenTimeBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        key = day_key(body.date)
        day = ensure_day(child, key)
        day["screen_minutes"] = int(body.minutes)
        if body.limit_minutes is not None:
            day["screen_limit"] = int(body.limit_minutes)
        child["days"][key] = day
        if body.reached and not day.get("screen_rest_logged"):
            limit = int(body.limit_minutes if body.limit_minutes is not None else day.get("screen_limit") or body.minutes)
            append_log(child, "Coach", f"Screen time reached {limit} minutes. Time to rest.")
            day["screen_rest_logged"] = True
            child["days"][key] = day
        store.save_child(child)
        return {"ok": True, "date": key, "minutes": int(body.minutes)}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/prayer")
def kids_prayer(body: PrayerBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        key = day_key(body.date)
        day = ensure_day(child, key)
        prayers = list(day.get("prayers") or [])
        name = body.prayer.strip().lower()
        if name and name not in prayers:
            prayers.append(name)
        day["prayers"] = prayers
        child["days"][key] = day
        store.save_child(child)
        return {"ok": True, "prayers": prayers}

    return _safe(run, {"ok": False, "fallback": True})


@router.post("/parent/message")
def kids_parent_message(body: ParentMessageBody) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(body.child_id)
        messages = list(child.get("parent_messages") or [])
        messages.append(
            {
                "at": datetime.now(timezone.utc).isoformat(),
                "text": body.text.strip(),
                "handled": False,
            }
        )
        child["parent_messages"] = messages[-50:]
        append_log(child, "Planner", "Parent message received. The writers' room is making today's story.")
        store.save_child(child)
        from director.jobs import start_job

        job_id = start_job(body.child_id, body.hero or "yusuf", body.text.strip())
        return {"ok": True, "job_id": job_id, "messages": child["parent_messages"]}

    return _safe(run, {"ok": False, "fallback": True})


@router.get("/report.pdf")
def kids_report_pdf(child_id: str, days: int = 7) -> Response:
    def run() -> Response:
        from kids.report_pdf import build_pdf

        child = store.get_or_create(child_id)
        data = build_pdf(child, days)
        store.save_child(child)
        filename = "kanz-week.pdf"
        return Response(
            content=data,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    return _safe(run, Response(status_code=204))


@router.get("/report")
def kids_report(child_id: str) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(child_id)
        report = coach.week_report(child)
        store.save_child(child)
        return {"ok": True, "report": report}

    return _safe(run, {"ok": False, "report": {"summary": "Report unavailable.", "tips": []}})


@router.get("/log")
def kids_log(child_id: str) -> dict[str, Any]:
    def run() -> dict[str, Any]:
        child = store.get_or_create(child_id)
        return {"ok": True, "log": list(child.get("log") or [])}

    return _safe(run, {"ok": True, "log": []})


@router.get("/hadith")
def kids_hadith(value: str = "") -> Any:
    def run() -> Any:
        hit = hadith.verified_for_value(value)
        if not hit:
            return Response(status_code=204)
        return {"ok": True, "hadith": hit}

    return _safe(run, Response(status_code=204))


@router.get("/scene/{name}")
def kids_scene(name: str) -> Any:
    def run() -> Any:
        cached = scenes.get_cached_scene(name)
        if cached is None:
            # try generate once; skip silently if keys missing / fail
            cached = scenes.generate_scene(name)
        if cached is None or not cached.exists():
            return Response(status_code=204)
        media = "image/webp" if cached.suffix.lower() == ".webp" else "image/png"
        if cached.suffix.lower() in {".jpg", ".jpeg"}:
            media = "image/jpeg"
        return FileResponse(cached, media_type=media)

    return _safe(run, Response(status_code=204))


@router.post("/demo/seed")
def kids_demo_seed(body: DemoSeedBody) -> dict[str, Any]:
    """Create 7 days of history where honesty starts weak and improves."""

    def run() -> dict[str, Any]:
        child = store.get_or_create(
            body.child_id,
            name="Ayaan",
            hero="yusuf",
            age_group="7-8",
            family=["ammi", "abbu", "dadi"],
            animals=["cat", "plants"],
            focus_values=["honesty", "kindness", "helping"],
            language="en",
        )
        scores = {v: 0.55 for v in FOCUS_VALUES}
        scores["honesty"] = 0.22
        scores["kindness"] = 0.48
        scores["helping"] = 0.50
        child["value_scores"] = scores
        child["log"] = []
        child["parent_messages"] = []
        child["days"] = {}

        today = date.today()
        append_log(child, "Planner", "Demo seed: honesty starts weak after a hard week of fibs.")
        append_log(child, "Coach", "Parent note: please grow honesty gently.")

        for i in range(7, 0, -1):
            d = today - timedelta(days=i)
            key = d.isoformat()
            # Force honesty focus early, then show improvement
            child["value_scores"]["honesty"] = round(0.22 + (7 - i) * 0.09, 3)
            plan = planner.plan_day(child, key)
            story = storyteller.story_for(child, "honesty" if i > 3 else "kindness")
            missions = plan.get("missions") or []
            # complete most honesty missions in later days
            done_ids = []
            for m in missions:
                if not isinstance(m, dict):
                    continue
                if i >= 5 and m.get("value") != "honesty":
                    # early days: miss honesty sometimes
                    if m.get("value") == "helping":
                        done_ids.append(m["id"])
                    continue
                done_ids.append(m["id"])
                checker.update_value_scores(
                    child,
                    value=str(m.get("value") or "kindness"),
                    done=True,
                    parent_confirmed=(i <= 3 and m.get("proof") == "parent"),
                )
            day = {
                "missions": missions,
                "done": done_ids,
                "swapped": [],
                "moods": {mid: "proud" for mid in done_ids},
                "story_id": story.get("story_id") or "",
                "story": story,
                "story_done": True,
                "games": [{"id": "good_or_not", "stars": 2}],
                "prayers": ["fajr", "maghrib"] if i <= 4 else ["maghrib"],
                "game_ids": plan.get("game_ids") or [],
                "mascot_lines": plan.get("mascot_lines") or {},
            }
            child["days"][key] = day
            append_log(
                child,
                "Checker",
                f"Day {key}: honesty score now {child['value_scores'].get('honesty', 0):.2f}.",
            )

        # Day 3 parent message that gets handled on a later plan
        child["parent_messages"] = [
            {
                "at": (today - timedelta(days=4)).isoformat(),
                "text": "He told a small lie about homework. Please grow honesty.",
                "handled": True,
            }
        ]
        append_log(child, "Planner", "Adapted: more honesty missions after parent message.")
        append_log(child, "Coach", "Honesty climbed after gentle practice and parent praise.")
        child = store.save_child(child)
        return {
            "ok": True,
            "child_id": child["child_id"],
            "days": len(child.get("days") or {}),
            "value_scores": child.get("value_scores"),
            "log_len": len(child.get("log") or []),
        }

    return _safe(run, {"ok": False, "fallback": True})
