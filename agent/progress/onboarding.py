"""Validate and save a parent's onboarding form."""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from progress.db import create_parent, get_parent, insert_child, new_id
from progress.values import select_target_values

# School class: nursery/KG, or Class/Grade 1–12, or a bare year number.
_CLASS_RE = re.compile(
    r"^(playgroup|nursery|kg|k\.g\.|prep|kindergarten|reception|"
    r"(class|grade|year|std|standard)\s*([1-9]|1[0-2])|"
    r"([1-9]|1[0-2]))$",
    re.IGNORECASE,
)
_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z '\-]{0,39}$")


def validate_onboarding(body: dict[str, Any]) -> dict[str, Any]:
    """Check the form. Raises ValueError with a parent-friendly message."""
    name = str(body.get("name") or body.get("child_name") or "").strip()
    if not _NAME_RE.match(name):
        raise ValueError("Please enter the child's first name using letters only.")

    try:
        age = int(body.get("age"))
    except (TypeError, ValueError):
        raise ValueError("Age must be a whole number from 3 to 16.") from None
    if age < 3 or age > 16:
        raise ValueError("Age must be between 3 and 16.")

    school_class = re.sub(r"\s+", " ", str(body.get("class") or body.get("school_class") or "").strip())
    if not _CLASS_RE.match(school_class):
        raise ValueError("Class must look like KG, Class 3, or Grade 10.")

    concern = str(body.get("concern") or "").strip()
    if len(concern) > 280:
        raise ValueError("Please keep the concern under 280 characters.")

    if body.get("consent") is not True:
        raise ValueError("Please tick the consent box before saving.")

    parent_name = str(body.get("parent_name") or "Parent").strip() or "Parent"
    if len(parent_name) > 40:
        raise ValueError("Please use a shorter parent name.")

    return {
        "name": name,
        "age": age,
        "class": school_class,
        "concern": concern,
        "consent": True,
        "parent_name": parent_name,
        "parent_id": str(body.get("parent_id") or "").strip(),
    }


def onboard_child(body: dict[str, Any]) -> dict[str, Any]:
    """Save the child and choose target values. LLM failure falls back to the age band."""
    fields = validate_onboarding(body)
    parent_id = fields["parent_id"]
    if parent_id:
        if get_parent(parent_id) is None:
            raise ValueError("That parent account was not found.")
    else:
        parent_id = create_parent(fields["parent_name"])["id"]

    chosen = select_target_values(fields["age"], fields["class"], fields["concern"])
    child = {
        "id": new_id("c"),
        "parent_id": parent_id,
        "name": fields["name"],
        "age": fields["age"],
        "class": fields["class"],
        "concern": fields["concern"],
        "target_values": chosen["target_values"],
        "reasoning": chosen["reasoning"],
        "consent": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    saved = insert_child(child)
    return {
        "ok": True,
        "parent_id": parent_id,
        "child": saved,
        "value_source": chosen.get("source") or "mapping",
    }
