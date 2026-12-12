"""Shared constants for the parent lane."""

from __future__ import annotations

VALUE_KEYS: list[str] = [
    "honesty",
    "respect_for_elders",
    "kindness",
    "sharing",
    "helping",
    "patience",
    "keeping_promises",
    "cleanliness",
    "gratitude",
    "kindness_to_animals",
    "staying_safe",
]

VALUE_LABELS: dict[str, str] = {
    "honesty": "Honesty",
    "respect_for_elders": "Respect for elders",
    "kindness": "Kindness",
    "sharing": "Sharing",
    "helping": "Helping",
    "patience": "Patience",
    "keeping_promises": "Keeping promises",
    "cleanliness": "Cleanliness",
    "gratitude": "Gratitude",
    "kindness_to_animals": "Kindness to animals",
    "staying_safe": "Staying safe",
}

HEROES = ("Yusuf", "Mariyam")

FAMILY_OPTIONS = (
    "Ammi",
    "Abbu",
    "Hamza",
    "Dada Jan",
    "Dadi Jan",
    "Uncle Saeed",
    "Aunty Amina",
    "Bilal",
    "Hiba",
    "Shamma",
)

DEFAULT_VALUE_SCORE = 50
DELTA_GOOD = 8
DELTA_BAD = -10
DELTA_HINT = -2
DELTA_ABANDON = -5
DELTA_FINISH = 3
