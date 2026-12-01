"""LOCAL-ONLY: the security range's extra personas (docs/security/sec-range.md).

Layered on the rich dataset (`db/seed_local_rich.py`, which must run first):
it adds the accounts that dataset lacks so every trust boundary the access
matrix probes has someone on each side. Who they are and why:
`sec_range/personas.py`. Idempotent; refuses a non-local SUPABASE_URL.

Run (from backend/, local stack up; `make sec` / `make sec-up` do it):
    python -m db.seed_sec_personas
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db import seed_helpers as h               # noqa: E402
from db import seed_local_rich as rich          # noqa: E402
from sec_range import personas as p             # noqa: E402
from services.encryption import bind, encrypt_if_present  # noqa: E402
from services.encryption_canary import abort_unless_key_verified  # noqa: E402

# A fixed, already-past deletion time: the account is hidden but inside the
# 30-day purge grace, the state a deleted student's stolen cookie would meet.
_DELETED_AT = "2026-11-20T12:00:00Z"

# (id, email, display name, deleted_at)
_USERS = [
    (p.OUTSIDER, "sec.outsider@elsewhere.test", "Olive Outsider", None),
    (p.OPTOUT, "sec.optout@richlocal.test", "Otto Optout", None),
    (p.DELETED, "sec.deleted@richlocal.test", "Della Deleted", _DELETED_AT),
]


def seed_outsider_school(writer=h) -> None:
    """Another school whose course has the victim's course code."""
    writer.upsert(
        "schools",
        {"id": p.OUTSIDER_SCHOOL_ID, "name": "Elsewhere State", "slug": "sec-elsewhere"},
        on_conflict="slug",
    )
    writer.upsert(
        "courses",
        {
            "id": p.OUTSIDER_COURSE_ID,
            "school_id": p.OUTSIDER_SCHOOL_ID,
            "course_code": p.OUTSIDER_COURSE_CODE,
            "course_name": "Intro to Programming (Elsewhere)",
            "department": "Computer Science",
            "credits": 3,
            "description": "Same course code as the rich school's CS101, different class.",
        },
        on_conflict="school_id,course_code",
    )
    writer.upsert(
        "course_offerings",
        {
            "id": p.OUTSIDER_OFFERING_ID,
            "course_id": p.OUTSIDER_COURSE_ID,
            "term_id": rich.TERM_SPRING_2026,
            "section": "",
            "instructor_name": "Dr. Elsewhere",
            "meeting_times": "TTh 09:00",
            "location": "Room 1",
        },
        on_conflict="course_id,term_id,section",
    )


def seed_users(writer=h) -> None:
    for uid, email, name, deleted_at in _USERS:
        row = {
            "id": uid,
            "email": encrypt_if_present(email, bind=bind("users", "email", uid)),
            "onboarding_completed": True,
            "streak_count": 0,
            "is_approved": True,
            "auth_provider": "google",
        }
        if deleted_at:
            row["deleted_at"] = deleted_at
        writer.upsert("users", row, on_conflict="id")
        writer.upsert(
            "user_profiles",
            {"user_id": uid, "name": encrypt_if_present(name, bind=bind("user_profiles", "name", uid))},
            on_conflict="user_id",
        )


def seed_enrollments(writer=h) -> None:
    # The outsider: its own school's CS101. The opt-out: the victim's CS101.
    for eid, uid, off_id in (
        (p.OUTSIDER_ENROLLMENT_ID, p.OUTSIDER, p.OUTSIDER_OFFERING_ID),
        (p.OPTOUT_ENROLLMENT_ID, p.OPTOUT, rich.OFF_CS_S26),
    ):
        writer.upsert(
            "enrollments",
            {"id": eid, "user_id": uid, "offering_id": off_id,
             "color": "#64748b", "nickname": "CS101", "curve_mode": "raw"},
            on_conflict="user_id,offering_id",
        )


def seed_settings(writer=h) -> None:
    writer.upsert(
        "user_settings",
        {"user_id": p.OPTOUT, "share_class_context": False},
        on_conflict="user_id",
    )


def main() -> None:
    rich._guard_local()
    abort_unless_key_verified("db.seed_sec_personas", allow_seed=True)
    h.reset_counts()
    seed_outsider_school()
    seed_users()
    seed_enrollments()
    seed_settings()
    h.print_summary(
        ["schools", "courses", "course_offerings", "users", "user_profiles",
         "enrollments", "user_settings"],
        "Seed summary (security-range personas):",
    )


if __name__ == "__main__":
    main()
