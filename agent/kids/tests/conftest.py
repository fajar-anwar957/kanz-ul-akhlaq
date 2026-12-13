"""Kids tests: LLM dry mode, isolated output dir, no API keys required."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

AGENT_ROOT = Path(__file__).resolve().parents[2]
if str(AGENT_ROOT) not in sys.path:
    sys.path.insert(0, str(AGENT_ROOT))

# Must be set before shared.llm imports in app code paths.
os.environ["LLM_DRY"] = "1"
os.environ["WHATSAPP_SCHEDULER"] = "0"
os.environ["WHATSAPP_DRY_RUN"] = "1"
os.environ["TELEGRAM_POLLER"] = "0"
os.environ["TELEGRAM_DRY_RUN"] = "1"
os.environ["EMAIL_DRY_RUN"] = "1"
os.environ["FEEDBACK_SECRET"] = "test-feedback-secret"
os.environ.pop("GMAIL_ADDRESS", None)
os.environ.pop("GMAIL_APP_PASSWORD", None)
os.environ.pop("GROQ_API_KEY", None)
os.environ.pop("GEMINI_API_KEY", None)
os.environ.pop("CF_ACCOUNT_ID", None)
os.environ.pop("CF_API_TOKEN", None)


@pytest.fixture()
def kids_dir(tmp_path, monkeypatch):
    out = tmp_path / "kids"
    out.mkdir(parents=True, exist_ok=True)
    import kids.store as store

    monkeypatch.setattr(store, "OUTPUT_DIR", out)
    return out


@pytest.fixture()
def client(kids_dir, monkeypatch):
    from fastapi.testclient import TestClient

    import api as api_mod

    # Ensure kids store patch is visible to router handlers
    import kids.store as store

    monkeypatch.setattr(store, "OUTPUT_DIR", kids_dir)
    return TestClient(api_mod.app)


@pytest.fixture()
def sample_profile(client):
    payload = {
        "child_id": "test_child_1",
        "name": "Ayaan",
        "hero": "yusuf",
        "age_group": "7-8",
        "family": ["ammi", "abbu", "dadi"],
        "animals": ["cat", "goat", "plants"],
        "goal_minutes": 10,
        "focus_values": ["honesty", "kindness", "helping"],
        "language": "en",
    }
    res = client.post("/kids/profile", json=payload)
    assert res.status_code == 200
    assert res.json().get("ok") is True
    return payload
