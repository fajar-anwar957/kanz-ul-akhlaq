from __future__ import annotations

import json
import os
import urllib.request
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
key = os.getenv("GEMINI_API_KEY") or ""
print("key_len", len(key))
url = f"https://generativelanguage.googleapis.com/v1beta/models?key={key}"
try:
    with urllib.request.urlopen(url, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    models = [m.get("name") for m in data.get("models") or [] if "generateContent" in (m.get("supportedGenerationMethods") or [])]
    print("models", len(models))
    for n in models[:20]:
        print(" ", n)
except Exception as e:
    print("list_fail", type(e).__name__, str(e)[:200])
