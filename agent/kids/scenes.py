"""Optional background generation: Cloudflare Workers AI, then Pollinations."""

from __future__ import annotations

import hashlib
import os
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SCENES_DIR = ROOT / "output" / "kids" / "scenes"

SAFE_STYLE = (
    "soft children's book illustration, warm colours, empty scene, "
    "no people, no humans, no faces, no text, no letters, no watermark"
)

PLACE_PROMPTS = {
    "home_kitchen": "cozy Pakistani home kitchen, clay pots, soft morning light",
    "home_room": "child bedroom with prayer mat corner, neat toys, warm lamp",
    "home_courtyard": "Pakistani home courtyard with plants and charpai, daylight",
    "garden": "small green garden with flowers and a water jug",
    "farm": "village farm yard with hay and wooden fence, gentle light",
    "classroom": "empty classroom desks and chalkboard, bright and friendly",
    "school_yard": "empty school yard with trees and a bench",
    "masjid_courtyard": "peaceful masjid courtyard with arches, no people",
    "street": "quiet neighborhood street with shops closed, soft dusk",
    "park": "small park with grass and a swing, golden hour",
    "night_sky": "night sky over rooftops with crescent moon and stars",
}


def ensure_scenes_dir() -> None:
    SCENES_DIR.mkdir(parents=True, exist_ok=True)


def scene_path(name: str) -> Path:
    safe = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in (name or "scene"))
    return SCENES_DIR / f"{safe}.webp"


def _cf_keys() -> tuple[str, str] | None:
    account = (os.getenv("CF_ACCOUNT_ID") or "").strip()
    token = (os.getenv("CF_API_TOKEN") or "").strip()
    if account and token:
        return account, token
    return None


def _prompt_for(name: str) -> str:
    base = PLACE_PROMPTS.get(name) or f"peaceful {name.replace('_', ' ')} background"
    return f"{base}, {SAFE_STYLE}"


def _try_cloudflare(prompt: str, dest: Path) -> bool:
    keys = _cf_keys()
    if not keys:
        return False
    account, token = keys
    url = (
        f"https://api.cloudflare.com/client/v4/accounts/{account}/"
        "ai/run/@cf/black-forest-labs/flux-1-schnell"
    )
    body = json_dumps({"prompt": prompt})
    req = urllib.request.Request(
        url,
        data=body.encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read()
        # CF may return JSON with base64 or raw image bytes
        if raw[:1] == b"{":
            import base64
            import json

            data = json.loads(raw.decode("utf-8", errors="ignore"))
            result = data.get("result") or data
            b64 = result.get("image") if isinstance(result, dict) else None
            if not b64:
                return False
            dest.write_bytes(base64.b64decode(b64))
            return dest.exists() and dest.stat().st_size > 100
        dest.write_bytes(raw)
        return dest.exists() and dest.stat().st_size > 100
    except Exception:
        return False


def json_dumps(obj: Any) -> str:
    import json

    return json.dumps(obj)


def _try_pollinations(prompt: str, dest: Path) -> bool:
    seed = int(hashlib.sha256(prompt.encode()).hexdigest()[:8], 16) % 100000
    q = urllib.parse.quote(prompt)
    url = f"https://image.pollinations.ai/prompt/{q}?width=768&height=512&seed={seed}&nologo=true"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "kanz-kids/1.0"}, method="GET")
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = resp.read()
        if len(raw) < 100:
            return False
        dest.write_bytes(raw)
        return True
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def generate_scene(name: str) -> Path | None:
    """Generate and cache a people-free background. Skip silently without keys / on failure."""
    ensure_scenes_dir()
    dest = scene_path(name)
    if dest.exists() and dest.stat().st_size > 100:
        return dest
    prompt = _prompt_for(name)
    # Cloudflare first only when keys exist
    if _cf_keys():
        if _try_cloudflare(prompt, dest):
            return dest
    # Pollinations second (no key required; still fail silently)
    if _try_pollinations(prompt, dest):
        return dest
    if dest.exists() and dest.stat().st_size < 100:
        try:
            dest.unlink()
        except OSError:
            pass
    return None


def get_cached_scene(name: str) -> Path | None:
    path = scene_path(name)
    if path.exists() and path.stat().st_size > 100:
        return path
    return None
