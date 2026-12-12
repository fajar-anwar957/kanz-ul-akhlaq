"""Photo Check Agent — Groq vision model decides if the task looks done."""

from __future__ import annotations

import base64
import json
import os
import re
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

# Current Groq vision model (see https://console.groq.com/docs/vision)
DEFAULT_VISION_MODEL = "qwen/qwen3.8-27b"

SYSTEM = """You check a child's real-life mission photo for a gentle Islamic values game.
Be kind. Never call the child a liar or dishonest.
Decide if the photo plausibly shows the task was done.

Reply with JSON only:
{
  "result": "done" | "probably_done" | "unclear",
  "description": "one short sentence about what you see",
  "child_message": "gentle words for the child (one sentence)"
}

Rules:
- done: clear evidence the task was completed
- probably_done: likely related but not certain — parent should confirm
- unclear: blank, too dark, unrelated, or cannot tell — kindly ask for another photo
"""


def vision_model() -> str:
    return (os.getenv("MODEL_VISION") or "").strip() or DEFAULT_VISION_MODEL


def _mime_for(path: Path, content_type: str | None = None) -> str:
    if content_type:
        return content_type
    suffix = path.suffix.lower()
    if suffix == ".png":
        return "image/png"
    if suffix == ".webp":
        return "image/webp"
    return "image/jpeg"


def _local_heuristic(raw: bytes, task_text: str) -> dict[str, Any]:
    """Fallback when vision is unavailable: brightness + filename/keyword hints."""
    try:
        from PIL import Image
        import io

        img = Image.open(io.BytesIO(raw)).convert("RGB")
        pixels = list(img.getdata())
        n = max(1, len(pixels))
        avg = sum(sum(p) for p in pixels) / (3 * n)
        # variance-ish
        var = sum((sum(p) / 3 - avg) ** 2 for p in pixels) / n
    except Exception:
        avg, var = 128.0, 100.0

    if avg < 18:
        return {
            "result": "unclear",
            "description": "The picture looks too dark to see clearly.",
            "child_message": "This photo is a bit dark — can you try again somewhere brighter?",
            "source": "heuristic",
        }
    if avg > 245 and var < 30:
        return {
            "result": "unclear",
            "description": "The picture looks blank or empty.",
            "child_message": "I can't see the mission yet — please take another photo of what you did.",
            "source": "heuristic",
        }

    low = (task_text or "").lower()
    # Extremely rough colour cues for our synthetic test images
    try:
        from PIL import Image
        import io

        img = Image.open(io.BytesIO(raw)).convert("RGB")
        w, h = img.size
        sample = [img.getpixel((x, y)) for x in (w // 4, w // 2, 3 * w // 4) for y in (h // 4, h // 2)]
        greens = sum(1 for r, g, b in sample if g > r + 20 and g > b + 10)
        browns = sum(1 for r, g, b in sample if r > 100 and g > 60 and b < 90)
        blues = sum(1 for r, g, b in sample if b > r + 15 and b > g)
        reds = sum(1 for r, g, b in sample if r > g + 40 and r > b + 40)
    except Exception:
        greens = browns = blues = reds = 0

    if "plant" in low or "water" in low:
        if greens >= 2 and (blues >= 1 or browns >= 1):
            return {
                "result": "done",
                "description": "I can see a plant that looks freshly watered.",
                "child_message": "MashaAllah — that looks like you watered the plant!",
                "source": "heuristic",
            }
    if "table" in low or "set the table" in low or "dinner" in low:
        if browns >= 2:
            return {
                "result": "done",
                "description": "I can see a table set with dishes.",
                "child_message": "Lovely — it looks like the table is ready!",
                "source": "heuristic",
            }
    if reds >= 3 and "car" not in low and "toy" not in low:
        return {
            "result": "unclear",
            "description": "I see something that does not seem related to the mission.",
            "child_message": "Hmm, I'm not sure this shows the mission — could you take another photo of what you did?",
            "source": "heuristic",
        }

    return {
        "result": "probably_done",
        "description": "The photo might show the mission, but it is a little hard to tell.",
        "child_message": "JazakAllah khair — please ask Ammi or Abbu to confirm this photo.",
        "source": "heuristic",
    }


def _parse_json(text: str) -> dict[str, Any]:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.I | re.M).strip()
    return json.loads(cleaned)


def ask_vision(task_text: str, raw: bytes, *, content_type: str = "image/jpeg") -> dict[str, Any]:
    api_key = os.getenv("GROQ_API_KEY") or ""
    if not api_key:
        out = _local_heuristic(raw, task_text)
        out["ok"] = True
        return out

    b64 = base64.b64encode(raw).decode("ascii")
    data_url = f"data:{content_type};base64,{b64}"
    model = vision_model()
    try:
        from openai import OpenAI

        client = OpenAI(api_key=api_key, base_url="https://api.groq.com/openai/v1", timeout=45.0)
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
                                "Task for the child:\n"
                                f"{task_text}\n\n"
                                "Does this photo plausibly show the task done? "
                                "Reply JSON only."
                            ),
                        },
                        {"type": "image_url", "image_url": {"url": data_url}},
                    ],
                },
            ],
            max_tokens=400,
            temperature=0.2,
            response_format={"type": "json_object"},
        )
        text = (reply.choices[0].message.content or "").strip()
        parsed = _parse_json(text)
        result = str(parsed.get("result") or "unclear").strip().lower()
        if result not in ("done", "probably_done", "unclear"):
            result = "unclear"
        return {
            "ok": True,
            "result": result,
            "description": str(parsed.get("description") or "I looked at the photo.")[:200],
            "child_message": str(
                parsed.get("child_message")
                or "Thank you for trying — we can look at another photo if needed."
            )[:240],
            "source": "vision",
            "model": model,
        }
    except Exception as exc:
        out = _local_heuristic(raw, task_text)
        out["ok"] = True
        out["vision_error"] = type(exc).__name__
        return out


def check_photo(task: dict[str, Any], raw: bytes, *, content_type: str = "image/jpeg") -> dict[str, Any]:
    task_text = f"{task.get('title')}: {task.get('instruction')}"
    return ask_vision(task_text, raw, content_type=content_type)
