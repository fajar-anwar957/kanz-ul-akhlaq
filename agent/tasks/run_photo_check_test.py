"""Test Photo Check on 5 images + one full endpoint flow (port 8001)."""

from __future__ import annotations

import base64
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8001"
IMAGES = Path(__file__).resolve().parent / "test_images"


def call(method: str, path: str, body: dict[str, Any] | None = None) -> Any:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        f"{BASE}{path}",
        data=data,
        method=method,
        headers={"Content-Type": "application/json"} if body is not None else {},
    )
    with urllib.request.urlopen(req, timeout=120) as res:
        return json.loads(res.read().decode("utf-8"))


def b64_file(path: Path) -> str:
    raw = path.read_bytes()
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")


def main() -> None:
    print("BASE", BASE)
    from tasks.make_test_images import main as make_images
    from tasks.photo_check import ask_vision

    make_images()

    cases = [
        (
            "01_watered_plant.png",
            "watered plant",
            "Water the plants: Water one plant in the garden with an adult nearby.",
        ),
        (
            "02_set_table.png",
            "set table",
            "Help set the table: Help Ammi set the table for dinner — plates and spoons only.",
        ),
        (
            "03_unrelated.png",
            "unrelated",
            "Help set the table: Help Ammi set the table for dinner — plates and spoons only.",
        ),
        (
            "04_blank.png",
            "blank",
            "Water the plants: Water one plant in the garden with an adult nearby.",
        ),
        (
            "05_dark.png",
            "dark",
            "Share a toy: Share a toy with your sibling for a little while.",
        ),
    ]

    print("\n=== PHOTO CHECK RESULTS (5 images) ===")
    print("(vision model preferred; heuristic fallback if needed)")
    for filename, label, task_text in cases:
        path = IMAGES / filename
        raw = path.read_bytes()
        result = ask_vision(task_text, raw, content_type="image/png")
        print(
            f"- {label:14} → {str(result.get('result')):14} | {result.get('description')} "
            f"| child: {result.get('child_message')} | src={result.get('source')}"
        )

    # —— Full HTTP flow ——
    print("\n=== FULL FLOW (endpoints) ===")
    auth = call("POST", "/parent/auth/signin", {"name": "Test Parent Amina", "pin": "2468"})
    parent_id = auth["parent"]["parent_id"]
    account = call("GET", f"/parent/account/{parent_id}")
    children = account.get("children") or []
    if not children:
        child = call(
            "POST",
            f"/parent/account/{parent_id}/children",
            {
                "name": "Mariyam",
                "age": 8,
                "hero": "Mariyam",
                "family_members": ["Ammi", "Abbu", "Hamza", "Dada Jan"],
            },
        )["child"]
    else:
        child = children[0]
    child_id = child["child_id"]
    print("child", child_id, child.get("name"))

    call("POST", f"/parent/children/{child_id}/photo-tasks", {"enabled": True})

    # Prefer a helping/table mission
    today = call("GET", f"/tasks/today/{child_id}?story_value=helping")
    task_id = today["task_id"]
    print(
        "GET /tasks/today →",
        today.get("title"),
        "| asker:",
        today.get("asked_by"),
        "|",
        today.get("instruction"),
        "| keyword:",
        today.get("picture_keyword"),
    )

    kw = (today.get("picture_keyword") or "").lower()
    title = (today.get("title") or "").lower()
    if "plant" in kw or "water" in title:
        proof = IMAGES / "01_watered_plant.png"
    elif "table" in kw or "table" in title:
        proof = IMAGES / "02_set_table.png"
    elif "bird" in kw or "pet" in kw:
        proof = IMAGES / "01_watered_plant.png"
    else:
        # Still upload a related-ish helpful image; parent can confirm if needed
        proof = IMAGES / "02_set_table.png"

    upload = call(
        "POST",
        f"/tasks/{task_id}/photo",
        {"image_base64": b64_file(proof), "content_type": "image/png"},
    )
    check = upload.get("check") or {}
    print("POST /tasks/.../photo →", check.get("result"), "|", check.get("description"))
    print("child_message:", check.get("child_message") or upload.get("child_message"))
    print("photo_id:", (upload.get("photo") or {}).get("photo_id"))

    if check.get("result") == "done":
        print("auto-closed via vision done")
    else:
        # Parent reviews the photo (works for probably_done or unclear) and confirms
        conf = call("POST", f"/tasks/{task_id}/parent-confirm", {"approved": True})
        print(
            "POST parent-confirm → closed",
            conf.get("closed"),
            "status",
            (conf.get("task") or {}).get("status"),
            "thank:",
            (conf.get("yesterday_task_done") or {}).get("thank_you_line"),
        )

    task_state = call("GET", f"/tasks/{task_id}")["task"]
    print("task status:", task_state.get("status"))

    notifs = call("GET", f"/parent/notifications/{parent_id}")
    related = [
        n
        for n in (notifs.get("items") or [])
        if n.get("task_id") == task_id or n.get("kind") in ("real_life_task", "task_confirm")
    ]
    print("parent notifications:")
    for n in related[:4]:
        print(" -", n.get("kind"), "|", n.get("body"), "| desc:", n.get("description"), "| photo:", n.get("photo_id"))

    daily = call("GET", f"/parent/reports/daily/{child_id}")
    print("daily real_life_tasks:", json.dumps(daily.get("real_life_tasks"), ensure_ascii=False)[:400])
    rl_changes = [
        v
        for v in (daily.get("value_changes") or [])
        if "Real-life" in str(v.get("reason") or "") or int(v.get("delta") or 0) >= 12
    ]
    print("daily value boosts:", json.dumps(rl_changes[:3], ensure_ascii=False))

    profile = call("GET", f"/parent/profile/{child_id}")["profile"]
    print("profile yesterday_task_done:", json.dumps(profile.get("yesterday_task_done"), ensure_ascii=False, indent=2))

    print("\nFULL_FLOW_OK", task_id)


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as exc:
        print("HTTP", exc.code, exc.read().decode("utf-8", errors="replace")[:800])
        sys.exit(1)
    except urllib.error.URLError as exc:
        print("URL error", exc)
        sys.exit(1)
