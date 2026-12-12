"""
Task Verifier agent (Unique).

Input: task title + base64 photo.
Output: {"verified": bool, "message": "<short kind sentence for the child>"}.

Uses the same Groq vision pattern as agent/tasks/photo_check.py.
Keys come only from environment variables (never hard-coded).
"""

from __future__ import annotations

import base64
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
load_dotenv(ROOT / ".env")

# Same default as tasks/photo_check.py — override with MODEL_VISION
DEFAULT_VISION_MODEL = "qwen/qwen3.8-27b"

SYSTEM = """You check a child's real-life task photo for a gentle Islamic values game.
Be kind and encouraging. Never call the child a liar or dishonest.
Never ask for photos of faces, people, or personal information.
Only look at whether the photo shows the task done (objects / scene), not who is in it.

Reply with JSON only:
{
  "verified": true or false,
  "message": "one short, kind, child-friendly sentence"
}

Rules:
- verified=true only when the photo clearly shows the task was done.
- verified=false if the photo is unclear, dark, blank, unrelated, or incomplete.
- If not verified, encourage a retry (e.g. "Almost! Can you show the plants after watering?").
- Keep message to one short sentence. No lectures.
"""

UNCLEAR_MESSAGE = "This photo is a bit hard to see — can you try one more time in the light?"
MISSING_IMAGE_MESSAGE = "I need a photo of your task — please take one and try again!"
FALLBACK_ALMOST = "Almost! Can you take another photo that shows the task done?"


def vision_model() -> str:
    return (os.getenv("MODEL_VISION") or "").strip() or DEFAULT_VISION_MODEL


def decode_image_base64(image_base64: str) -> tuple[bytes, str]:
    """Accept raw base64 or a data URL. Returns (bytes, content_type)."""
    raw = (image_base64 or "").strip()
    content_type = "image/jpeg"
    if not raw:
        raise ValueError("empty image")

    if raw.startswith("data:"):
        header, _, payload = raw.partition(",")
        raw = payload.strip()
        mime = header[5:].split(";")[0].strip() if header.startswith("data:") else ""
        if mime.startswith("image/"):
            content_type = mime

    # Strip whitespace / newlines that sometimes sneak into payloads
    raw = re.sub(r"\s+", "", raw)
    data = base64.b64decode(raw, validate=False)
    if not data:
        raise ValueError("empty decoded image")
    return data, content_type


def parse_verifier_reply(text: str, *, task_title: str = "") -> dict[str, Any]:
    """
    Parse model text into {"verified": bool, "message": str}.
    Safe for unit tests — does not call any API.
    """
    cleaned = (text or "").strip()
    if not cleaned:
        return {"verified": False, "message": UNCLEAR_MESSAGE}

    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.I | re.M).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        # Try to find a JSON object inside the reply
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start >= 0 and end > start:
            try:
                parsed = json.loads(cleaned[start : end + 1])
            except json.JSONDecodeError:
                return {"verified": False, "message": UNCLEAR_MESSAGE}
        else:
            return {"verified": False, "message": UNCLEAR_MESSAGE}

    if not isinstance(parsed, dict):
        return {"verified": False, "message": UNCLEAR_MESSAGE}

    verified_raw = parsed.get("verified", None)
    if verified_raw is None and "result" in parsed:
        # Accept photo_check-style "result" if a model slips
        result = str(parsed.get("result") or "").strip().lower()
        verified = result == "done"
    elif isinstance(verified_raw, str):
        verified = verified_raw.strip().lower() in ("true", "yes", "1", "done")
    else:
        verified = bool(verified_raw)

    message = (
        parsed.get("message")
        or parsed.get("child_message")
        or ""
    )
    message = str(message).strip()
    if not message:
        if verified:
            title = (task_title or "your task").strip() or "your task"
            message = f"MashaAllah — that looks like you finished {title}!"
        else:
            title = (task_title or "").strip()
            if "plant" in title.lower() or "water" in title.lower():
                message = "Almost! Can you show the plants after watering?"
            else:
                message = FALLBACK_ALMOST

    # One short sentence; keep child-safe length
    message = message.split("\n")[0].strip()
    if len(message) > 160:
        message = message[:157].rstrip() + "…"

    return {"verified": verified, "message": message}


def _ask_vision(task_title: str, raw: bytes, *, content_type: str = "image/jpeg") -> dict[str, Any]:
    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    if not api_key:
        return {
            "verified": False,
            "message": UNCLEAR_MESSAGE,
            "_error": "missing_GROQ_API_KEY",
        }

    b64 = base64.b64encode(raw).decode("ascii")
    data_url = f"data:{content_type};base64,{b64}"
    model = vision_model()
    try:
        from openai import OpenAI

        client = OpenAI(
            api_key=api_key,
            base_url="https://api.groq.com/openai/v1",
            timeout=45.0,
        )
        reply = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": SYSTEM},
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": (
                                f'Task title: "{task_title}"\n\n'
                                "Does this photo show the task done? "
                                "Do not ask for faces or personal info. "
                                "If unclear, set verified=false with a friendly retry. "
                                "Reply JSON only."
                            ),
                        },
                        {"type": "image_url", "image_url": {"url": data_url}},
                    ],
                },
            ],
            max_tokens=220,
            temperature=0.2,
            response_format={"type": "json_object"},
        )
        text = (reply.choices[0].message.content or "").strip()
        out = parse_verifier_reply(text, task_title=task_title)
        out["_source"] = "vision"
        out["_model"] = model
        return out
    except Exception as exc:
        return {
            "verified": False,
            "message": UNCLEAR_MESSAGE,
            "_error": type(exc).__name__,
        }


def verify_task(task_title: str, image_base64: str) -> dict[str, Any]:
    """
    Check whether the photo shows the task done.

    Returns only the public fields plus optional debug keys starting with _.
    Public contract: {"verified": bool, "message": str}
    """
    title = (task_title or "").strip() or "your task"
    try:
        raw, content_type = decode_image_base64(image_base64)
    except Exception:
        return {"verified": False, "message": MISSING_IMAGE_MESSAGE}

    result = _ask_vision(title, raw, content_type=content_type)
    return {
        "verified": bool(result.get("verified")),
        "message": str(result.get("message") or UNCLEAR_MESSAGE),
    }


def run(message: str) -> dict[str, Any]:
    """
    Optional text entry for router-style tests.
    Expect JSON: {"task_title": "...", "image_base64": "..."}.
    """
    try:
        payload = json.loads(message) if message.strip().startswith("{") else {}
    except json.JSONDecodeError:
        return {"verified": False, "message": MISSING_IMAGE_MESSAGE}
    if not isinstance(payload, dict):
        return {"verified": False, "message": MISSING_IMAGE_MESSAGE}
    return verify_task(
        str(payload.get("task_title") or payload.get("title") or ""),
        str(payload.get("image_base64") or payload.get("photo") or ""),
    )
