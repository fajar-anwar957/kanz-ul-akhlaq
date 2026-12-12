from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
key = os.getenv("GEMINI_API_KEY") or ""
print("gemini_key_len", len(key))
print("gemini_model_env", os.getenv("GEMINI_MODEL"))
if not key:
    raise SystemExit("no key")
c = OpenAI(api_key=key, base_url="https://generativelanguage.googleapis.com/v1beta/openai/")
for m in ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash", "gemini-flash-latest"]:
    try:
        r = c.chat.completions.create(
            model=m,
            messages=[{"role": "user", "content": 'Reply JSON only: {"ok":true}'}],
            max_tokens=30,
        )
        print(m, "OK", (r.choices[0].message.content or "")[:60])
        break
    except Exception as e:
        print(m, "FAIL", str(e)[:140])
