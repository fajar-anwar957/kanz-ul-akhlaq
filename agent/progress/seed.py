"""Fill 30 days of play for one demo child so the dashboard can be shown immediately.

Run from the agent folder:

    python -m progress.seed
"""

from __future__ import annotations

import random
from datetime import date, datetime, timedelta, timezone

from progress.db import init_db, transaction
from progress.reports import generate_report
from progress.sessions import record_completed_session

DEMO_PARENT = "parent_demo"
DEMO_CHILD = "child_demo"
DEMO_VALUES = ["honesty", "responsibility", "patience"]


def seed_demo() -> dict[str, str]:
    """Replace the demo child with 30 days of sessions and three reports."""
    init_db()
    created = datetime.now(timezone.utc).isoformat()
    with transaction() as conn:
        conn.execute("DELETE FROM game_sessions WHERE child_id = ?", (DEMO_CHILD,))
        conn.execute("DELETE FROM streaks WHERE child_id = ?", (DEMO_CHILD,))
        conn.execute("DELETE FROM reports WHERE child_id = ?", (DEMO_CHILD,))
        conn.execute("DELETE FROM children WHERE id = ?", (DEMO_CHILD,))
        conn.execute(
            """
            INSERT INTO parents (id, name, created_at)
            VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name
            """,
            (DEMO_PARENT, "Demo Parent", created),
        )
        conn.execute(
            """
            INSERT INTO children (
                id, parent_id, name, age, school_class, concern,
                target_values, value_reasoning, consent, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                DEMO_CHILD,
                DEMO_PARENT,
                "Ayesha",
                8,
                "Class 3",
                "sometimes doesn't tell the truth",
                '["honesty", "responsibility", "patience"]',
                "Age 8 focuses on honesty, responsibility, and patience. "
                "The concern about telling the truth puts honesty first.",
                created,
            ),
        )

    rng = random.Random(7)
    start = date.today() - timedelta(days=29)
    missed = {8, 20}  # two gaps so each value's streak resets, then grows again
    for day_index in range(30):
        if day_index in missed:
            continue
        played_on = start + timedelta(days=day_index)
        for value in DEMO_VALUES:
            # Honesty starts lower and climbs, matching the parent's concern.
            base = 42 if value == "honesty" else 58
            score = max(35, min(98, round(base + day_index * 1.5 + rng.randint(-5, 6))))
            record_completed_session(
                DEMO_CHILD,
                value,
                f"demo-{value}-{day_index}",
                score,
                played_on=played_on,
            )
        if day_index == 5:
            # Same calendar day must not increase the streak a second time.
            record_completed_session(
                DEMO_CHILD,
                "honesty",
                "demo-honesty-extra",
                70,
                played_on=played_on,
            )

    today = date.today()
    # Template text so the demo works with no API key.
    for kind in ("daily", "weekly", "monthly"):
        generate_report(DEMO_CHILD, kind, end=today, use_llm=False)

    return {"parent_id": DEMO_PARENT, "child_id": DEMO_CHILD}


if __name__ == "__main__":
    ids = seed_demo()
    print(f"Demo ready. parent_id={ids['parent_id']} child_id={ids['child_id']}")
