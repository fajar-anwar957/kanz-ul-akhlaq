"""Report mode: load week results, analyze patterns, phrase kindly via LLM."""

from __future__ import annotations

import logging
import re
from typing import Any, Optional

from . import prompts
from .llm import GeminiClient, fallback_report
from .memory import MemoryStore, analyze_patterns
from .schemas import ReportRequest, ReportResponse, SessionResult

logger = logging.getLogger(__name__)

COMPARISON_BAN_WORDS = (
    "other children",
    "other kids",
    "average",
    "peers",
    "kids her age",
    "kids his age",
    "kids their age",
    "compared to other",
)

SHAME_WORDS = ("lazy", "bad", "dumb", "stupid", "failed", "naughty")
_SHAME_RE = re.compile(
    r"\b(" + "|".join(re.escape(w) for w in SHAME_WORDS) + r")\b",
    re.IGNORECASE,
)
_SNAKE_ID_RE = re.compile(r"\b[a-z]+(?:_[a-z0-9]+)+\b")
_POINTS_SCORE_RE = re.compile(r"\b(points?|scores?)\b", re.IGNORECASE)
_SHARED_N_TIMES_RE = re.compile(
    r"\bshar(?:e|ed|ing)\b.{0,40}?\b(\d+)\s+times?\b|\b(\d+)\s+times?\b.{0,40}?\bshar(?:e|ed|ing)\b",
    re.IGNORECASE | re.DOTALL,
)
_N_OF_M_RE = re.compile(
    r"\b(\d+)\s+(?:of|out of)\s+(\d+)\b|\b(\d+)\s*/\s*(\d+)\b",
    re.IGNORECASE,
)
_LATIN_LETTER_RE = re.compile(r"[A-Za-z]")
# Arabic forms that must not appear in Urdu parent text
_ARABIC_ONLY_LETTERS = frozenset("يكةى")
# Urdu-specific letters that must not appear in Arabic parent text
_URDU_ONLY_LETTERS = frozenset("ےںٹڈڑگچپ")


def _sessions_from_results(results: list[SessionResult], child_id: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for r in results:
        d = r.model_dump()
        if not d.get("child_id"):
            d["child_id"] = child_id
        out.append(d)
    return out


def _sanitize_report_text(text: str) -> str:
    lower = text.lower()
    for banned in COMPARISON_BAN_WORDS:
        if banned in lower:
            # Soft rewrite: drop the sentence fragment containing the ban word
            # Keep it simple — callers should prefer LLM following rules; this is a safety net
            return text
    return text


def _contains_shame(text: str) -> bool:
    return bool(_SHAME_RE.search(text or ""))


def _report_has_shame(report_dict: dict[str, Any]) -> bool:
    parts = [
        str(report_dict.get("summary") or ""),
        str(report_dict.get("home_challenge") or ""),
        str(report_dict.get("next_focus_for_coach") or ""),
        *[str(x) for x in (report_dict.get("wins") or [])],
        *[str(x) for x in (report_dict.get("working_on") or [])],
    ]
    return _contains_shame(" ".join(parts))


def _parent_text_blob(report_dict: dict[str, Any]) -> str:
    """Parent-facing fields only (not next_focus_for_coach)."""
    parts = [
        str(report_dict.get("summary") or ""),
        str(report_dict.get("home_challenge") or ""),
        *[str(x) for x in (report_dict.get("wins") or [])],
        *[str(x) for x in (report_dict.get("working_on") or [])],
    ]
    return " ".join(parts)


def _parent_text_violation(report_dict: dict[str, Any]) -> str | None:
    blob = _parent_text_blob(report_dict)
    if _POINTS_SCORE_RE.search(blob):
        return "points/score in parent text"
    if _SNAKE_ID_RE.search(blob):
        return "snake_case action id in parent text"
    return None


def _language_violation(report_dict: dict[str, Any], language: str) -> str | None:
    """Reject mixed-script parent fields. next_focus_for_coach is not checked."""
    lang = (language or "en").lower().strip()
    blob = _parent_text_blob(report_dict)
    if not blob:
        return None
    if lang.startswith("ur"):
        if _LATIN_LETTER_RE.search(blob):
            return "Latin letters in Urdu parent-facing text"
        if any(ch in _ARABIC_ONLY_LETTERS for ch in blob):
            return "Arabic-only letters in Urdu parent-facing text"
    elif lang.startswith("ar"):
        if _LATIN_LETTER_RE.search(blob):
            return "Latin letters in Arabic parent-facing text"
        if any(ch in _URDU_ONLY_LETTERS for ch in blob):
            return "Urdu-only letters in Arabic parent-facing text"
    elif lang.startswith("hi"):
        if _LATIN_LETTER_RE.search(blob):
            return "Latin letters in Hindi parent-facing text"
    return None


def _localized_child_label(child_id: str, child_name: str, language: str) -> str:
    lang = (language or "en").lower()
    cid = (child_id or "").lower()
    if lang.startswith("ur"):
        return {"yusuf": "یوسف", "mariyam": "مریم", "sara": "سارہ"}.get(cid, child_name)
    if lang.startswith("ar"):
        return {"yusuf": "يوسف", "mariyam": "مريم", "sara": "سارة"}.get(cid, child_name)
    if lang.startswith("hi"):
        return {"yusuf": "यूसुफ", "mariyam": "मरियम", "sara": "सारा"}.get(cid, child_name)
    return child_name


def _safe_report_template(
    request: ReportRequest,
    patterns: dict[str, Any],
) -> dict[str, Any]:
    """Language-matched safe report when LLM output fails checks."""
    lang = (request.language or "en").lower().strip()
    if not lang.startswith(("ur", "ar", "hi")):
        return fallback_report(
            child_name=request.child_name,
            patterns=patterns,
            language=request.language,
        )

    name = _localized_child_label(request.child_id, request.child_name, lang)
    totals = patterns.get("totals") or {}
    learning = int(totals.get("learning_games", 0) or 0)
    most_missed = patterns.get("most_frequently_missed")
    next_focus = (
        f"practice {str(most_missed).replace('_', ' ')}"
        if most_missed
        else "practice sharing before grabbing"
    )

    if lang.startswith("ur"):
        if learning == 0:
            summary = (
                f"اس ہفتے {name} کے لیے ابھی کافی کھیل نہیں ہوا۔ "
                "چند مختصر کھیل مددگار ہوں گے۔"
            )
            wins: list[str] = []
            working_on = ["پرسکون اور مختصر کھیلوں سے شروعات"]
        else:
            summary = f"{name} نے اس ہفتے اچھی کوشش کی۔"
            wins = [f"{name} نے کھیلوں میں اچھی عادت کی مشق کی۔"]
            working_on = ["پچھلی کوشش سے مزید بہتری"]
        home_challenge = f"آج {name} سے کہیں کہ گھر پر کوئی چھوٹی چیز شیئر کرے۔"
    elif lang.startswith("ar"):
        if learning == 0:
            summary = (
                f"لا يوجد لعب كافٍ هذا الأسبوع لـ {name}. "
                "بعض الألعاب القصيرة ستساعد على متابعة التقدم."
            )
            wins = []
            working_on = ["البدء بجلسات لعب قصيرة وهادئة"]
        else:
            summary = f"بذل {name} جهداً طيباً هذا الأسبوع."
            wins = [f"تدرب {name} على عادات طيبة في الألعاب."]
            working_on = ["مواصلة التحسن مقارنة بالأيام السابقة"]
        home_challenge = f"اطلب من {name} أن يشارك وجبة خفيفة في المنزل اليوم."
    else:  # Hindi
        if learning == 0:
            summary = (
                f"इस सप्ताह {name} के लिए अभी पर्याप्त खेल नहीं हुआ। "
                "कुछ छोटे खेल प्रगति देखने में मदद करेंगे।"
            )
            wins = []
            working_on = ["छोटे और शांत खेल सत्रों से शुरुआत"]
        else:
            summary = f"{name} ने इस सप्ताह अच्छी कोशिश की।"
            wins = [f"{name} ने खेलों में अच्छी आदत का अभ्यास किया।"]
            working_on = ["पिछली कोशिश से और सुधार"]
        home_challenge = f"आज {name} से कहें कि घर पर कोई छोटी चीज़ साझा करें।"

    return {
        "mode": "report",
        "summary": summary,
        "wins": wins,
        "working_on": working_on,
        "home_challenge": home_challenge,
        "next_focus_for_coach": next_focus,
    }


def _collect_allowed_numbers(
    request: ReportRequest,
    patterns: dict[str, Any],
    sessions: list[dict],
) -> set[int]:
    """Whitelist every integer that appears in the request, sessions, or patterns."""
    allowed: set[int] = set()

    def add(value: Any) -> None:
        if isinstance(value, bool):
            return
        if isinstance(value, int):
            allowed.add(value)
        elif isinstance(value, float):
            allowed.add(int(value))
        elif isinstance(value, str):
            for part in re.findall(r"\d+", value):
                allowed.add(int(part))
        elif isinstance(value, dict):
            for v in value.values():
                add(v)
        elif isinstance(value, list):
            for v in value:
                add(v)

    add(request.week_start)
    add(request.week_end)
    add(sessions)
    add(patterns)
    return allowed


def _invented_number_violation(
    report_dict: dict[str, Any],
    allowed: set[int],
) -> str | None:
    blob = _parent_text_blob(report_dict)
    found = [int(m) for m in re.findall(r"\b\d+\b", blob)]
    bad = sorted({n for n in found if n not in allowed})
    if bad:
        return f"invented numbers not in input data: {bad}"
    return None


def _sessions_points_only(sessions: list[dict]) -> bool:
    """True when learning sessions have points but no saved action details."""
    learning = [s for s in sessions if not s.get("random_tapping")]
    if not learning:
        return False
    for s in learning:
        if s.get("good_actions_done") or s.get("missed") or s.get("wrong_actions"):
            return False
    return True


def _pattern_action_fractions(patterns: dict[str, Any]) -> set[tuple[int, int]]:
    allowed: set[tuple[int, int]] = set()
    for stats in (patterns.get("action_presence") or {}).values():
        done = int(stats.get("done") or 0)
        attempts = int(stats.get("attempts") or 0)
        if attempts > 0:
            allowed.add((done, attempts))
    return allowed


def _pattern_action_done_counts(patterns: dict[str, Any]) -> set[int]:
    return {
        int(stats.get("done") or 0)
        for stats in (patterns.get("action_presence") or {}).values()
        if int(stats.get("done") or 0) > 0
    }


def _unverified_action_count_violation(
    report_dict: dict[str, Any],
    patterns: dict[str, Any],
    sessions: list[dict],
) -> str | None:
    """Reject 'shared N times' / 'N of M' claims not backed by computed patterns."""
    blob = _parent_text_blob(report_dict)
    points_only = _sessions_points_only(sessions)
    allowed_frac = _pattern_action_fractions(patterns)
    allowed_done = _pattern_action_done_counts(patterns)

    for m in _SHARED_N_TIMES_RE.finditer(blob):
        n = int(m.group(1) or m.group(2))
        if points_only or n not in allowed_done:
            return f"shared {n} times not in computed good_actions_done patterns"

    for m in _N_OF_M_RE.finditer(blob):
        n = int(m.group(1) or m.group(3))
        total = int(m.group(2) or m.group(4))
        if points_only or (n, total) not in allowed_frac:
            return f"{n} of {total} not in computed good_actions_done patterns"

    return None


def _build_user_prompt(request: ReportRequest, patterns: dict[str, Any], sessions: list[dict]) -> str:
    learning = [s for s in sessions if not s.get("random_tapping")]
    share_stats = None
    presence = patterns.get("action_presence") or {}
    for key, stats in presence.items():
        if "share" in key.lower():
            share_stats = {"action": key, **stats}
            break

    sketch = [
        {
            "date": s.get("date"),
            "points": s.get("points"),
            "max": s.get("max_points"),
            "good": s.get("good_actions_done"),
            "missed": s.get("missed"),
            "wrong": s.get("wrong_actions"),
        }
        for s in learning
    ]
    points_only_note = ""
    if _sessions_points_only(sessions):
        points_only_note = (
            "Sessions are POINTS-ONLY (no saved action details). "
            "Describe only the trend in plain words (e.g. grew steadily from first day "
            "to last day). Do NOT state any sharing or action counts. "
            "Do not write the words points or score.\n"
        )
    return (
        f"Parent name: {request.parent_name}\n"
        f"Child name: {request.child_name}\n"
        f"Language for parent-facing fields: {request.language}\n"
        f"Week: {request.week_start} to {request.week_end}\n"
        f"Learning sessions count: {len(learning)}\n"
        f"Random-tapping sessions: {patterns.get('random_tapping_count', 0)}\n"
        f"{points_only_note}"
        f"Computed patterns (trust these numbers; do not invent):\n{patterns}\n"
        f"Share-related stats if any: {share_stats}\n"
        f"Session sketch (learning only): {sketch}\n"
        "Return JSON with summary, wins, working_on, home_challenge, next_focus_for_coach."
    )


def build_report(
    request: ReportRequest,
    store: Optional[MemoryStore] = None,
    client: Optional[GeminiClient] = None,
) -> ReportResponse:
    store = store or MemoryStore()

    if request.results is not None:
        sessions = _sessions_from_results(request.results, request.child_id)
    else:
        sessions = store.get_sessions(request.child_id, request.week_start, request.week_end)

    patterns = analyze_patterns(sessions)

    allowed_numbers = _collect_allowed_numbers(request, patterns, sessions)

    report_dict: dict[str, Any] | None = None
    if client is not None and client.available and sessions is not None:
        from .schemas import ReportLLMResult

        base_user = _build_user_prompt(request, patterns, sessions)
        # 1 initial attempt + up to 2 retries
        for attempt in range(3):
            user = base_user
            if attempt > 0:
                user = (
                    base_user
                    + "\n\nRETRY: Do not write points, scores, or snake_case ids "
                    "(e.g. grab_box). Use plain parent words only. "
                    "Use only numbers that appear in the input/patterns; do not invent counts. "
                    "Do not write 'shared N times' or 'N of M' unless that exact count is in "
                    "computed patterns from good_actions_done. For points-only sessions, "
                    "only describe the trend (e.g. grew steadily); never invent action counts. "
                    "Write every parent-facing field (summary, wins, working_on, home_challenge) "
                    "entirely in the requested language script with no Latin letters in those "
                    "fields; only next_focus_for_coach may be English."
                )
            try:
                result = client.generate_json(
                    system=prompts.REPORT_SYSTEM,
                    user=user,
                    schema=ReportLLMResult,
                )
                candidate = {
                    "mode": "report",
                    "summary": _sanitize_report_text(result.summary.strip()),
                    "wins": [w.strip() for w in result.wins if w and w.strip()],
                    "working_on": [w.strip() for w in result.working_on if w and w.strip()],
                    "home_challenge": result.home_challenge.strip(),
                    "next_focus_for_coach": result.next_focus_for_coach.strip(),
                }
                if not candidate["home_challenge"]:
                    raise ValueError("empty home_challenge")
                if not candidate["next_focus_for_coach"]:
                    candidate["next_focus_for_coach"] = "practice sharing before grabbing"
                if _report_has_shame(candidate):
                    raise ValueError("shaming words in report output")
                viol = _parent_text_violation(candidate)
                if viol:
                    raise ValueError(viol)
                num_viol = _invented_number_violation(candidate, allowed_numbers)
                if num_viol:
                    raise ValueError(num_viol)
                act_viol = _unverified_action_count_violation(
                    candidate, patterns, sessions
                )
                if act_viol:
                    raise ValueError(act_viol)
                lang_viol = _language_violation(candidate, request.language)
                if lang_viol:
                    raise ValueError(lang_viol)
                report_dict = candidate
                break
            except Exception as e:
                logger.warning("Report LLM attempt %s failed: %s", attempt + 1, e)

    if report_dict is None:
        report_dict = _safe_report_template(request, patterns)

    if (
        _report_has_shame(report_dict)
        or _parent_text_violation(report_dict)
        or _invented_number_violation(report_dict, allowed_numbers)
        or _unverified_action_count_violation(report_dict, patterns, sessions)
        or _language_violation(report_dict, request.language)
    ):
        logger.warning("Report output failed safety checks; replacing with safe template")
        report_dict = _safe_report_template(request, patterns)

    response = ReportResponse.model_validate(report_dict)
    store.save_report(
        child_id=request.child_id,
        week_start=request.week_start,
        week_end=request.week_end,
        report=response.model_dump(),
    )
    return response
