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
from datetime import UTC, datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db import seed_helpers as h               # noqa: E402
from db import seed_local_rich as rich          # noqa: E402
from sec_range import personas as p             # noqa: E402
from services.encryption import bind, encrypt_if_present, encrypt_json  # noqa: E402
from services.encryption_canary import abort_unless_key_verified  # noqa: E402

# (id, email, display name, deleted?)
_USERS = [
    (p.OUTSIDER, "sec.outsider@elsewhere.test", "Olive Outsider", False),
    (p.OPTOUT, "sec.optout@richlocal.test", "Otto Optout", False),
    (p.DELETED, "sec.deleted@richlocal.test", "Della Deleted", True),
]


def deleted_at(now: datetime | None = None) -> str:
    """A day before the seed runs: the account is hidden but well inside the
    30-day purge grace, the state a deleted student's stolen cookie would
    meet. Relative, so a seed run on any date lands in the grace."""
    when = (now or datetime.now(UTC)) - timedelta(days=1)
    return when.strftime("%Y-%m-%dT%H:%M:%SZ")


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
    for uid, email, name, deleted in _USERS:
        row = {
            "id": uid,
            "email": encrypt_if_present(email, bind=bind("users", "email", uid)),
            "onboarding_completed": True,
            "streak_count": 0,
            "is_approved": True,
            "auth_provider": "google",
        }
        if deleted:
            row["deleted_at"] = deleted_at()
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


# The current wire shape (services/quiz/wire.py::_is_wire_question).
_ATTEMPT_QUESTIONS = [{
    "id": 1,
    "question": "What must every recursive function have?",
    "options": [
        {"label": "A", "text": "A base case", "correct": True},
        {"label": "B", "text": "A global variable", "correct": False},
    ],
    "explanation": "Without a base case the recursion never stops.",
    "concept_tested": "Recursion",
    "difficulty": "medium",
}]


def seed_victim_objects(writer=h) -> None:
    """One victim-owned object for each path parameter the rich dataset gives
    no example of (see personas.VICTIM_OBJECTS)."""
    writer.upsert(
        "document_folders",
        {"id": p.VICTIM_FOLDER_ID, "user_id": p.VICTIM, "course_id": rich.COURSE_CS, "name": "Exam prep"},
        on_conflict="id",
    )
    writer.upsert(
        "flashcard_sets",
        {"id": p.VICTIM_SET_ID, "user_id": p.VICTIM, "course_id": rich.COURSE_CS,
         "name": "Recursion drill", "concepts": ["Recursion"], "options": {}},
        on_conflict="id",
    )
    for a, b in ((p.VICTIM, p.VICTIM_FRIEND_ID), (p.VICTIM_FRIEND_ID, p.VICTIM)):
        writer.upsert("friendships", {"user_id": a, "friend_id": b}, on_conflict="user_id,friend_id")
    writer.upsert(
        "friend_requests",
        {"id": p.VICTIM_REQUEST_ID, "from_user_id": p.VICTIM, "to_user_id": p.OPTOUT, "status": "pending"},
        on_conflict="id",
    )
    # created_at defaults to now(): inside the 24-hour abandon window, so the
    # attempt reads as in progress for a day after the range boots.
    writer.upsert(
        "quiz_attempts",
        {
            "id": p.VICTIM_ATTEMPT_ID,
            "user_id": p.VICTIM,
            "concept_node_id": "rich-node-cs-recursion",
            "difficulty": "medium",
            # 🔒 questions_json
            "questions_json": encrypt_json(
                _ATTEMPT_QUESTIONS, bind=bind("quiz_attempts", "questions_json", p.VICTIM_ATTEMPT_ID)),
        },
        on_conflict="id",
    )


def main() -> None:
    rich._guard_local()
    abort_unless_key_verified("db.seed_sec_personas", allow_seed=True)
    h.reset_counts()
    seed_outsider_school()
    seed_users()
    seed_enrollments()
    seed_settings()
    seed_victim_objects()
    h.print_summary(
        ["schools", "courses", "course_offerings", "users", "user_profiles",
         "enrollments", "user_settings", "document_folders", "flashcard_sets",
         "friendships", "friend_requests", "quiz_attempts"],
        "Seed summary (security-range personas):",
    )


if __name__ == "__main__":
    main()
