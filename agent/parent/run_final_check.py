"""Final check for the parent lane (port 8001)."""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
from typing import Any

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8001"


def call(method: str, path: str, body: dict[str, Any] | None = None) -> Any:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(
        f"{BASE}{path}",
        data=data,
        method=method,
        headers={"Content-Type": "application/json"} if body is not None else {},
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        raw = res.read()
        ctype = res.headers.get("Content-Type", "")
        if "pdf" in ctype:
            return {"pdf_bytes": len(raw), "ok": True}
        return json.loads(raw.decode("utf-8"))


def main() -> None:
    print("BASE", BASE)
    health = call("GET", "/health")
    print("health", health)

    meta = call("GET", "/parent/meta")
    print("meta values", len(meta.get("values") or []))

    auth = call("POST", "/parent/auth/signin", {"name": "Test Parent Amina", "pin": "2468"})
    parent = auth["parent"]
    parent_id = parent["parent_id"]
    print("parent", parent_id, "created=", auth.get("created"))

    child_res = call(
        "POST",
        f"/parent/account/{parent_id}/children",
        {
            "name": "Yusuf",
            "age": 9,
            "hero": "Yusuf",
            "family_members": ["Ammi", "Abbu", "Hamza", "Dada Jan"],
        },
    )
    child = child_res["child"]
    child_id = child["child_id"]
    print("child", child_id)

    call("GET", f"/parent/interview/{child_id}")
    answers = [
        "Please focus on honesty and sharing.",
        "He struggles with telling the truth when he breaks something, and sharing toys with Hamza.",
        "He loves cats, football, and adventure stories.",
        "Please avoid anything too scary with strangers.",
        "School in the morning, play after Asr, dinner with family, bedtime after Maghrib stories.",
        "That covers it — thank you!",
    ]
    last = None
    for msg in answers:
        last = call("POST", f"/parent/interview/{child_id}/message", {"message": msg})
        print("interview turn done=", last.get("interview_done"), "reply=", (last.get("reply") or "")[:80])

    if not last or not last.get("interview_done"):
        # Force a completing turn with fallback-friendly long conversation
        last = call(
            "POST",
            f"/parent/interview/{child_id}/message",
            {"message": "Yes, honesty and sharing. He struggles with truth-telling. Interests: cats. Avoid scary scenes. Routine: school then play."},
        )
        print("extra turn done=", last.get("interview_done"))

    draft = last.get("draft_profile") or {}
    confirm = call(
        "POST",
        f"/parent/interview/{child_id}/confirm",
        {
            "goals": draft.get("goals") or ["honesty", "sharing"],
            "weak_values": draft.get("weak_values") or ["honesty", "sharing"],
            "interests": draft.get("interests") or ["cats", "football"],
            "avoid": draft.get("avoid") or ["scary strangers"],
            "struggles": draft.get("struggles") or ["telling the truth", "sharing with siblings"],
            "routine": draft.get("routine") or "School mornings, play after Asr.",
        },
    )
    print("confirmed", confirm["child"].get("profile_confirmed"), confirm["child"].get("goals"))

    profile = call("GET", f"/parent/profile/{child_id}")
    print("profile keys", sorted(profile["profile"].keys()))

    # Two played stories via track endpoints
    story1 = "story-lost-wallet"
    call(
        "POST",
        "/parent/track/events",
        {
            "recipe_id": story1,
            "child_id": child_id,
            "events": [
                {"type": "choice_made", "choice_id": "return_wallet", "points": 5, "t": 12.0},
                {"type": "hint", "t": 8.0},
                {"type": "action", "detail": "gave wallet to Ammi", "t": 20.0},
            ],
        },
    )
    call("POST", "/parent/track/end", {"recipe_id": story1, "child_id": child_id, "abandoned": False})

    story2 = "story-share-swing"
    call(
        "POST",
        "/parent/track/events",
        {
            "recipe_id": story2,
            "child_id": child_id,
            "events": [
                {"type": "choice_made", "choice_id": "keep_swing", "points": -1, "t": 5.0},
                {"type": "choice_made", "choice_id": "share_with_hamza", "points": 4, "t": 15.0},
            ],
        },
    )
    call("POST", "/parent/track/end", {"recipe_id": story2, "child_id": child_id, "abandoned": False})

    call(
        "POST",
        f"/parent/children/{child_id}/real-life-task",
        {"task": "Shared crayons with Hamza", "done": True},
    )

    seed = call("POST", f"/parent/test/seed-week/{child_id}")
    print("seed days", seed.get("days"))

    daily = call("GET", f"/parent/reports/daily/{child_id}")
    weekly = call("GET", f"/parent/reports/weekly/{child_id}")
    pdf = call("GET", f"/parent/reports/weekly/{child_id}/pdf")
    notifs = call("GET", f"/parent/notifications/{parent_id}")

    print("\n=== DAILY REPORT ===")
    print(json.dumps({k: daily[k] for k in ("date", "played", "choices", "value_changes", "real_life_tasks", "suggestion") if k in daily}, indent=2, ensure_ascii=False))

    print("\n=== WEEKLY REPORT ===")
    print(
        json.dumps(
            {
                "week": [weekly.get("week_start"), weekly.get("week_end")],
                "summary": weekly.get("summary"),
                "strongest": weekly.get("strongest"),
                "weakest": weekly.get("weakest"),
                "goal_progress": weekly.get("goal_progress"),
                "next_week_plan": weekly.get("next_week_plan"),
                "stories_played_count": len(weekly.get("stories_played") or []),
                "chart_values": list((weekly.get("chart") or {}).keys())[:3],
                "pdf_bytes": pdf.get("pdf_bytes"),
            },
            indent=2,
            ensure_ascii=False,
        )
    )

    print("\n=== NOTIFICATIONS ===")
    print("unread", notifs.get("unread"), "count", len(notifs.get("items") or []))
    for n in (notifs.get("items") or [])[:5]:
        print("-", n.get("kind"), n.get("title"), "·", n.get("body"))

    print("\nFINAL_CHECK_OK", child_id, parent_id)


if __name__ == "__main__":
    try:
        main()
    except urllib.error.URLError as exc:
        print("FAILED to reach", BASE, exc)
        sys.exit(1)
