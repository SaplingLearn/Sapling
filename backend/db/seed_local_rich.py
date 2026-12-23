"""LOCAL-ONLY rich seed for E2E / manual testing (#363).

Broad, idempotent, self-contained dataset layered on the canonical terms
(fall-2025 / spring-2026 / fall-2026 — 0019 seeds these and
0032_retire_summer_2026 removes Summer). All ids namespaced
`rich-*`. 🔒 columns via services.encryption so they decrypt with the LOCAL
ENCRYPTION_KEY. Refuses to run against a non-local SUPABASE_URL.

Run (from backend/ with the local stack up and backend/.env active):
    python -m db.seed_local_rich

Pass --owner-email or --owner-user-id after signing in to populate your own
account. Owner mode inserts missing sample rows without resetting existing data.
A local backend does this by itself on sign-in (services/local_seed_watcher.py,
which calls seed_owner); the flags are the manual fallback.

An account's FIRST owner seed also gets the study dataset
(db/seed_local_study.py: a term of guides, quizzes, flashcards, documents and
exams dated around today). Only the first: see seed_owner. The default dataset
(no owner flag) never does; the `rich-*` accounts are the fixed baseline the
E2E journeys, the oracles and the integration suite assert on.
"""
from __future__ import annotations

import os
import sys
import argparse

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from learning.bkt import tier_for            # noqa: E402  (PKG-14b)
from db import seed_helpers as h               # noqa: E402
from db.seed_local_demo import (               # noqa: E402, F401  (re-export: moved, code-size ratchet)
    DEMO_BLURB, LOCAL_DEMO_SOURCE, _seed_owner_chunks, _seed_owner_study, demo_contents, demo_courses,
)
from db.connection import table                # noqa: E402
from typing import TYPE_CHECKING             # noqa: E402

if TYPE_CHECKING:  # the guide models load pydantic-ai: imported where a guide is built
    from models.study_guide import GuideContent, Source
from services.encryption_canary import abort_unless_key_verified  # noqa: E402
from services.encryption import bind, encrypt_if_present, encrypt_json  # noqa: E402


def _guard_local() -> None:
    # The two halves of h.is_local_backend, split only for the message: the
    # CLI, the owner-seed watcher and its status route share one definition.
    if not h.local_app_env():
        sys.exit("REFUSING: rich seeding requires APP_ENV=local or APP_ENV=test.")
    if not h.local_supabase_url():
        url = (os.getenv("SUPABASE_URL") or "").strip()
        sys.exit(f"REFUSING: SUPABASE_URL {url!r} is not local — seed_local_rich only writes to local.")


def _admin_role_id() -> str | None:
    rows = table("roles").select("id", filters={"slug": "eq.admin"}, limit=1) or []
    return rows[0]["id"] if rows else None


# ─── Deterministic ids (everything namespaced `rich-…`) ──────────────────────

SCHOOL_ID = "rich-school-demo"

COURSE_CS = "rich-course-cs101"
COURSE_MATH = "rich-course-math210"
COURSE_BIO = "rich-course-bio110"
COURSE_ENG = "rich-course-eng150"
COURSE_HIST = "rich-course-hist200"
COURSE_CHEM = "rich-course-chem121"

TERM_FALL_2025 = "fall-2025"
TERM_SPRING_2026 = "spring-2026"
# Fall 2026 absorbed the Summer 2026 window when 0032_retire_summer_2026
# deleted that term. There is deliberately no TERM_SUMMER_2026: seeding an
# offering against it fails the terms FK (PostgREST reports it as a 409).
TERM_FALL_2026 = "fall-2026"

OFF_CS_F25 = "rich-off-cs101-f25"
OFF_CS_S26 = "rich-off-cs101-s26"
OFF_ENG_SU26 = "rich-off-eng150-su26"
OFF_MATH_S26 = "rich-off-math210-s26"
OFF_BIO_F25 = "rich-off-bio110-f25"
OFF_HIST_F25 = "rich-off-hist200-f25"
OFF_CHEM_F25 = "rich-off-chem121-f25"
OFF_CHEM_S26 = "rich-off-chem121-s26"

USER_ACTIVE = "rich-user-active"
USER_SECOND = "rich-user-second"
USER_NEW = "rich-user-new"
USER_PENDING = "rich-user-pending"
USER_ADMIN = "rich-user-admin"

ENR_ACTIVE_CS_F25 = "rich-enr-active-cs101-f25"
ENR_ACTIVE_CS_S26 = "rich-enr-active-cs101-s26"
ENR_ACTIVE_MATH_S26 = "rich-enr-active-math210-s26"
ENR_ACTIVE_BIO_F25 = "rich-enr-active-bio110-f25"
ENR_ACTIVE_ENG_SU26 = "rich-enr-active-eng150-su26"
ENR_SECOND_CS_S26 = "rich-enr-second-cs101-s26"
ENR_SECOND_HIST_F25 = "rich-enr-second-hist200-f25"

# The abstract course's `course_code` (_COURSES below): the course key
# course_chunks rows carry (services/document_indexing.py::_course_code).
COURSE_CS_CODE = "CS101"

# Learning loop (PKG-13): the loop users — a prerequisite chain, shared check
# items and (for the capped user) today's spend. The loop is on for every
# student; the `learning_loop_beta` writes below are a retired build-phase
# staff/QA toggle — inert fixture data nothing reads after PKG-14b.
USER_LOOP = "rich-user-loop"
USER_CAPPED = "rich-user-capped"
LOOP_USERS = (USER_LOOP, USER_CAPPED)
ENR_LOOP_CS_S26 = "rich-enr-loop-cs101-s26"
ENR_CAPPED_CS_S26 = "rich-enr-capped-cs101-s26"
SEED_LOOP_CONCEPTS = 3
SEED_LOOP_FORMATS = ("free", "teachback")  # † free-text formats: a journey answers every item by typing
SEED_LOOP_ITEMS_PER_CONCEPT = 6  # † = len(SEED_LOOP_FORMATS) × len(CHECK_ITEM_DIFFICULTIES); the test pins it
SEED_CAPPED_SPEND_FACTOR = 1.5  # † today's seeded spend = the novice daily allowance × this (spec §13 A26)
# (slug, concept_name, course-notes sentence) — a prerequisite chain in order.
# Each loop user gets its own graph_nodes rows (loop_node_id); check items are
# course assets keyed on (course_id, concept_key) and written once for both
# (spec §13 A2). Edges are oriented by
# learning.params.EDGE_PREREQ_SOURCE_IS_PREREQ at write time.
LOOP_NODES = [
    ("binary", "Binary Numbers", "A binary number writes a value in base two, one bit per place."),
    ("bitwise", "Bitwise Operators", "Bitwise operators combine two numbers bit by bit."),
    ("twos", "Two's Complement", "Two's complement stores a negative number by inverting and adding one."),
]
assert len(LOOP_NODES) == SEED_LOOP_CONCEPTS
# The shared course-material document the loop items are drafted from (spec §13
# A23: items come only from shared course material). Uploaded by the loop user,
# who consents (share_class_context), indexed into one course_chunks row per
# concept.
LOOP_DOC_ID = "rich-doc-loop-cs-notes"
LOOP_DOC_CATEGORY = "lecture_notes"
LOOP_DOC_SHAREABILITY_CONFIDENCE = 0.9  # † above chunk_visibility.MIN_SHARE_CONFIDENCE
# (card_id, front, back) — the capped user's one due flashcard; the budget-cap
# journey rates it on /study (review keeps working at the hard level, spec §3.5).
CAPPED_FLASHCARD = ("rich-fc-capped-1", "What is a bit?", "A binary digit: 0 or 1.")


def loop_node_id(user_id: str, slug: str) -> str:
    return f"rich-node-{'loop' if user_id == USER_LOOP else 'capped'}-{slug}"


def loop_item_id(slug: str, fmt: str, difficulty: int) -> str:
    """The id of one placeholder check item (seed_learning_loop). The showcase
    overlay (db/seed_showcase_loop.py) removes exactly these rows."""
    return f"rich-check-{slug}-{fmt}-d{difficulty}"


# ─── Seed steps ──────────────────────────────────────────────────────────────


def seed_school(writer=h) -> None:
    writer.upsert(
        "schools",
        {"id": SCHOOL_ID, "name": "Rich Local University", "slug": "rich-local"},
        on_conflict="slug",
    )


_COURSES = [
    (COURSE_CS, "CS101", "Introduction to Computer Science", "Computer Science", 3,
     "Foundations of programming, control flow, and computational thinking."),
    (COURSE_MATH, "MATH210", "Linear Algebra", "Mathematics", 4,
     "Vectors, matrices, eigenvalues, and linear transformations."),
    (COURSE_BIO, "BIO110", "Cell Biology", "Biology", 3,
     "Structure and function of the living cell."),
    (COURSE_ENG, "ENG150", "College Writing", "English", 3,
     "Expository and argumentative writing for college-level work."),
    (COURSE_HIST, "HIST200", "World History Since 1500", "History", 3,
     "A survey of global history from 1500 to the present."),
    (COURSE_CHEM, "CHEM121", "General Chemistry I", "Chemistry", 4,
     "Atomic structure, bonding, stoichiometry, and reaction chemistry."),
]


def seed_courses(writer=h) -> None:
    for cid, code, name, dept, credits, desc in _COURSES:
        writer.upsert(
            "courses",
            {
                "id": cid,
                "school_id": SCHOOL_ID,
                "course_code": code,
                "course_name": name,
                "department": dept,
                "credits": credits,
                "description": desc,
            },
            on_conflict="school_id,course_code",
        )


# 8 offerings; CS101 in both fall-2025 and spring-2026, one summer offering
# (ENG150), the rest spread across fall/spring. Do NOT set course_code (0028).
_OFFERINGS = [
    (OFF_CS_F25, COURSE_CS, TERM_FALL_2025, "Dr. Ada Lovelace", "MWF 09:00", "Hall A"),
    (OFF_CS_S26, COURSE_CS, TERM_SPRING_2026, "Dr. Ada Lovelace", "MWF 11:00", "Hall A"),
    # Keeps its `su26` id: 0032 moved Summer offerings into Fall 2026, and the
    # ids are opaque keys, not claims about the term. Renaming them would break
    # an existing local database: this upsert conflicts on
    # (course_id, term_id, section), so a new id does not insert a second row —
    # it UPDATEs the existing one's `id`, and enrollments.offering_id references
    # it with no ON UPDATE clause (so NO ACTION). The rename fails on that FK.
    (OFF_ENG_SU26, COURSE_ENG, TERM_FALL_2026, "Prof. Maya Angelou", "MTWTh 10:00", "Hall C"),
    (OFF_MATH_S26, COURSE_MATH, TERM_SPRING_2026, "Dr. Emmy Noether", "TTh 10:00", "Hall B"),
    (OFF_BIO_F25, COURSE_BIO, TERM_FALL_2025, "Dr. Rosalind Franklin", "TTh 13:00", "Lab 2"),
    (OFF_HIST_F25, COURSE_HIST, TERM_FALL_2025, "Dr. Howard Zinn", "MWF 13:00", "Hall D"),
    (OFF_CHEM_F25, COURSE_CHEM, TERM_FALL_2025, "Dr. Marie Curie", "MWF 14:00", "Lab 1"),
    (OFF_CHEM_S26, COURSE_CHEM, TERM_SPRING_2026, "Dr. Marie Curie", "MWF 14:00", "Lab 1"),
]


def seed_offerings(writer=h) -> None:
    for oid, cid, term_id, instructor, meeting, location in _OFFERINGS:
        writer.upsert(
            "course_offerings",
            {
                "id": oid,
                "course_id": cid,
                "term_id": term_id,
                "section": "",
                "instructor_name": instructor,
                "meeting_times": meeting,
                "location": location,
            },
            on_conflict="course_id,term_id,section",
        )


# (id, email, onboarding_completed, is_approved, streak_count, profile)
# `profile` is None for no profile, or a dict of profile fields to write.
# "minimal" profiles only carry `name`; "full" profiles carry everything.
_USERS = [
    (USER_ACTIVE, "rich.active@richlocal.test", True, True, 12, {
        "name": "Rich Active", "first_name": "Rich", "last_name": "Active",
        "username": "rich-active", "year": "Junior",
        "majors": ["Computer Science"], "minors": ["Mathematics"],
    }),
    (USER_SECOND, "rich.second@richlocal.test", True, True, 5, {
        "name": "Sam Second", "first_name": "Sam", "last_name": "Second",
        "username": "rich-second", "year": "Senior",
        "majors": ["Biology"], "minors": [],
    }),
    (USER_NEW, "rich.new@richlocal.test", False, True, 0, {
        "name": "Newt Newman",
    }),
    (USER_PENDING, "rich.pending@richlocal.test", False, False, 0, {
        "name": "Penny Pending",
    }),
    (USER_LOOP, "rich.loop@richlocal.test", True, True, 3, {
        "name": "Lou Loop", "first_name": "Lou", "last_name": "Loop",
        "username": "rich-loop", "year": "Sophomore",
        "majors": ["Computer Science"], "minors": [],
    }),
    (USER_CAPPED, "rich.capped@richlocal.test", True, True, 1, {
        "name": "Casey Cap", "first_name": "Casey", "last_name": "Cap",
        "username": "rich-capped", "year": "Freshman",
        "majors": ["Computer Science"], "minors": [],
    }),
    (USER_ADMIN, "rich.admin@richlocal.test", True, True, 30, {
        "name": "Ada Admin", "first_name": "Ada", "last_name": "Admin",
        "username": "rich-admin", "year": "Staff",
        "majors": [], "minors": [],
    }),
]

# Profile fields that are 🔒 (column-encrypted) vs. plaintext.
_PROFILE_ENCRYPTED_FIELDS = ("name", "first_name", "last_name")
_PROFILE_PLAIN_FIELDS = ("username", "year", "majors", "minors")  # PKG-14b: no learning_style


def seed_users(writer=h) -> None:
    for uid, email, onboarding_completed, is_approved, streak_count, profile in _USERS:
        writer.upsert(
            "users",
            {
                "id": uid,
                "email": encrypt_if_present(email, bind=bind("users", "email", uid)),
                "onboarding_completed": onboarding_completed,
                "streak_count": streak_count,
                "is_approved": is_approved,
                "auth_provider": "google",
            },
            on_conflict="id",
        )
        if profile:
            row = {"user_id": uid}
            for key in _PROFILE_ENCRYPTED_FIELDS:
                if key in profile:
                    row[key] = encrypt_if_present(profile[key],
                                                  bind=bind("user_profiles", key, uid))
            for key in _PROFILE_PLAIN_FIELDS:
                if key in profile:
                    row[key] = profile[key]
            writer.upsert("user_profiles", row, on_conflict="user_id")

    rid = _admin_role_id()
    if rid:
        # user_roles has PK (user_id, role_id) and no `id` column — upsert on
        # the composite key rather than insert_if_absent (which assumes `id`).
        writer.upsert(
            "user_roles",
            {"user_id": USER_ADMIN, "role_id": rid},
            on_conflict="user_id,role_id",
        )


def seed_feature_flags() -> None:
    """#620: the migration seeds product_analytics=on; the per-test TRUNCATE
    wipes it, so restore the prod-like baseline. No other flag rows: every
    other flag is off (its variants[0]) until a journey configures it."""
    table("feature_flags").upsert(
        {"key": "product_analytics", "default_variant": "on"}, on_conflict="key",
    )


# (id, user_id, offering_id, color, nickname, curve_mode, curve_avg_target, curve_sd_delta)
_ENROLLMENTS = [
    (ENR_ACTIVE_CS_F25, USER_ACTIVE, OFF_CS_F25, "#4f86f7", "Intro CS", "raw", None, None),
    (ENR_ACTIVE_CS_S26, USER_ACTIVE, OFF_CS_S26, "#4f86f7", "Intro CS (S26)", "raw", None, None),
    (ENR_ACTIVE_MATH_S26, USER_ACTIVE, OFF_MATH_S26, "#f7724f", "Lin Alg", "raw", None, None),
    (ENR_ACTIVE_BIO_F25, USER_ACTIVE, OFF_BIO_F25, "#5fbf6b", "Cell Bio", "raw", None, None),
    (ENR_ACTIVE_ENG_SU26, USER_ACTIVE, OFF_ENG_SU26, "#c084fc", "Writing", "curved", 0.85, 0.05),
    (ENR_SECOND_CS_S26, USER_SECOND, OFF_CS_S26, "#4f86f7", "Intro CS (S26)", "raw", None, None),
    (ENR_SECOND_HIST_F25, USER_SECOND, OFF_HIST_F25, "#eab308", "World History", "raw", None, None),
    (ENR_LOOP_CS_S26, USER_LOOP, OFF_CS_S26, "#4f86f7", "Intro CS (loop)", "raw", None, None),
    (ENR_CAPPED_CS_S26, USER_CAPPED, OFF_CS_S26, "#4f86f7", "Intro CS (capped)", "raw", None, None),
]


def seed_enrollments(writer=h) -> None:
    for eid, uid, off_id, color, nickname, curve_mode, avg_target, sd_delta in _ENROLLMENTS:
        row = {
            "id": eid,
            "user_id": uid,
            "offering_id": off_id,
            "color": color,
            "nickname": nickname,
            "curve_mode": curve_mode,
        }
        if curve_mode == "curved":
            row["curve_avg_target"] = avg_target
            row["curve_sd_delta"] = sd_delta
        writer.upsert("enrollments", row, on_conflict="user_id,offering_id")


# Graph nodes keyed on the ABSTRACT course_id (mastery is cumulative across
# terms). (node_id, concept_name, mastery_score) — tier derived from score with
# the launch cuts (learning.bkt.tier_for: mastered ≥ 0.95, learning ≥ 0.30,
# struggling ≥ 0.10; spec §13 A95). Every tier has a node (graph.spec.ts's
# journey guard; tests/test_seed_local_rich.py pins it): "Variables and Types"
# is the one mastered node (0.96 since the PKG-14 final fix round; it was 0.92,
# mastered only on the retired 0.75 cut).
_GRAPH_NODES = {
    COURSE_CS: [
        ("rich-node-cs-variables", "Variables and Types", 0.96),      # mastered
        ("rich-node-cs-controlflow", "Control Flow", 0.6),            # learning
        ("rich-node-cs-recursion", "Recursion", 0.25),                # struggling
        ("rich-node-cs-pointers", "Pointers and Memory", 0.05),       # unexplored
        ("rich-node-cs-algorithms", "Algorithms", 0.8),               # learning
    ],
    COURSE_MATH: [
        ("rich-node-math-vectors", "Vectors", 0.85),                  # learning
        ("rich-node-math-matrices", "Matrices", 0.5),                 # learning
        ("rich-node-math-eigenvalues", "Eigenvalues", 0.2),           # struggling
        ("rich-node-math-determinants", "Determinants", 0.0),         # unexplored
    ],
    COURSE_BIO: [
        ("rich-node-bio-membrane", "Cell Membrane", 0.78),            # learning
        ("rich-node-bio-mitochondria", "Mitochondria", 0.55),         # learning
        ("rich-node-bio-dna", "DNA Replication", 0.15),               # struggling
        ("rich-node-bio-photosynthesis", "Photosynthesis", 0.05),     # unexplored
    ],
}

# (edge_id, source_node_id, target_node_id, relationship_type, strength) — all
# four relationship_types covered across courses.
_GRAPH_EDGES = [
    ("rich-edge-cs-variables-controlflow", "rich-node-cs-variables",
     "rich-node-cs-controlflow", "prerequisite", 0.9),
    ("rich-edge-cs-controlflow-recursion", "rich-node-cs-controlflow",
     "rich-node-cs-recursion", "builds_on", 0.8),
    ("rich-edge-cs-recursion-algorithms", "rich-node-cs-recursion",
     "rich-node-cs-algorithms", "related", 0.6),
    ("rich-edge-math-vectors-matrices", "rich-node-math-vectors",
     "rich-node-math-matrices", "part_of", 0.7),
    ("rich-edge-math-matrices-eigenvalues", "rich-node-math-matrices",
     "rich-node-math-eigenvalues", "prerequisite", 0.65),
    ("rich-edge-bio-membrane-mitochondria", "rich-node-bio-membrane",
     "rich-node-bio-mitochondria", "related", 0.5),
    ("rich-edge-bio-mitochondria-dna", "rich-node-bio-mitochondria",
     "rich-node-bio-dna", "builds_on", 0.55),
]

# Append-only mastery events. (node_id, event_id, delta, reason)
_MASTERY_EVENTS = [
    ("rich-node-cs-variables", "rich-evt-cs-variables-1", 0.5, "quiz: intro types"),
    ("rich-node-cs-variables", "rich-evt-cs-variables-2", 0.42, "lecture review"),
    ("rich-node-cs-controlflow", "rich-evt-cs-controlflow-1", 0.3, "homework 2"),
    ("rich-node-math-vectors", "rich-evt-math-vectors-1", 0.45, "problem set 1"),
    ("rich-node-bio-membrane", "rich-evt-bio-membrane-1", 0.4, "reading quiz"),
    ("rich-node-bio-dna", "rich-evt-bio-dna-1", 0.15, "first pass"),
]


def seed_graph(writer=h) -> None:
    for course_id, nodes in _GRAPH_NODES.items():
        for node_id, concept, score in nodes:
            subject = concept.split()[0]
            writer.upsert(
                "graph_nodes",
                {
                    "id": node_id,
                    "user_id": USER_ACTIVE,
                    "course_id": course_id,
                    "concept_name": concept,
                    "subject": subject,
                    "mastery_score": score,
                    "mastery_tier": tier_for(score),
                },
                on_conflict="user_id,course_id,concept_name",
            )

    for edge_id, src_id, tgt_id, rel_type, strength in _GRAPH_EDGES:
        writer.upsert(
            "graph_edges",
            {
                "id": edge_id,
                "user_id": USER_ACTIVE,
                "source_node_id": src_id,
                "target_node_id": tgt_id,
                "relationship_type": rel_type,
                "strength": strength,
            },
            on_conflict="user_id,source_node_id,target_node_id,relationship_type",
        )

    for node_id, event_id, delta, reason in _MASTERY_EVENTS:
        writer.insert_if_absent(
            "node_mastery_events",
            event_id,
            {"node_id": node_id, "delta": delta, "reason": reason},
        )


# (cat_id, enrollment_id, name, weight, drop_lowest)
_CATEGORIES = [
    ("rich-cat-cs-f25-hw", ENR_ACTIVE_CS_F25, "Homework", 0.4, 1),
    ("rich-cat-cs-f25-exams", ENR_ACTIVE_CS_F25, "Exams", 0.6, 0),
    ("rich-cat-cs-s26-hw", ENR_ACTIVE_CS_S26, "Homework", 0.5, 0),
    ("rich-cat-cs-s26-proj", ENR_ACTIVE_CS_S26, "Projects", 0.5, 0),
    ("rich-cat-math-s26-exams", ENR_ACTIVE_MATH_S26, "Exams", 0.7, 0),
    ("rich-cat-math-s26-hw", ENR_ACTIVE_MATH_S26, "Homework", 0.3, 0),
    ("rich-cat-bio-f25-labs", ENR_ACTIVE_BIO_F25, "Labs", 0.5, 1),
    ("rich-cat-bio-f25-exams", ENR_ACTIVE_BIO_F25, "Exams", 0.5, 0),
    ("rich-cat-eng-su26-proj", ENR_ACTIVE_ENG_SU26, "Projects", 1.0, 0),
]

# (asg_id, enrollment_id, category_id, title, due_date, assignment_type, source,
#  points_possible, points_earned). points_earned=None => ungraded.
_ASSIGNMENTS = [
    ("rich-asg-cs-f25-hw1", ENR_ACTIVE_CS_F25, "rich-cat-cs-f25-hw",
     "Homework 1: Variables", "2025-09-05", "homework", "syllabus", "100", "88"),
    ("rich-asg-cs-f25-hw2", ENR_ACTIVE_CS_F25, "rich-cat-cs-f25-hw",
     "Homework 2: Control Flow", "2025-09-19", "homework", "manual", "100", None),
    ("rich-asg-cs-f25-mid", ENR_ACTIVE_CS_F25, "rich-cat-cs-f25-exams",
     "Midterm Exam", "2025-10-15", "exam", "syllabus", "100", "91"),
    ("rich-asg-cs-s26-quiz1", ENR_ACTIVE_CS_S26, "rich-cat-cs-s26-hw",
     "Pop Quiz: Recursion", "2026-02-10", "quiz", "manual", "20", "18"),
    ("rich-asg-cs-s26-proj1", ENR_ACTIVE_CS_S26, "rich-cat-cs-s26-proj",
     "Final Project Proposal", "2026-08-01", "project", "manual", "50", None),
    ("rich-asg-math-s26-hw1", ENR_ACTIVE_MATH_S26, "rich-cat-math-s26-hw",
     "Problem Set 1", "2026-02-01", "homework", "manual", "40", "36"),
    ("rich-asg-math-s26-mid", ENR_ACTIVE_MATH_S26, "rich-cat-math-s26-exams",
     "Midterm Exam", "2026-03-02", "exam", "syllabus", "100", "79"),
    ("rich-asg-bio-f25-lab1", ENR_ACTIVE_BIO_F25, "rich-cat-bio-f25-labs",
     "Lab 1: Microscopy", "2025-09-15", "project", "manual", "50", "47"),
    ("rich-asg-bio-f25-reading", ENR_ACTIVE_BIO_F25, "rich-cat-bio-f25-labs",
     "Chapter 3 Reading Quiz", "2025-09-22", "reading", "manual", "20", "16"),
    ("rich-asg-eng-su26-essay", ENR_ACTIVE_ENG_SU26, "rich-cat-eng-su26-proj",
     "Essay Draft: Rhetorical Analysis", "2026-08-15", "other", "manual", "100", None),
    # Graded + past-due so the only curved enrollment (ENG150, curve_mode="curved")
    # has at least one gradable data point to exercise curve computation.
    ("rich-asg-eng-su26-journal1", ENR_ACTIVE_ENG_SU26, "rich-cat-eng-su26-proj",
     "Journal Entry 1: Reflection", "2026-06-20", "homework", "manual", "20", "18"),
]


def seed_gradebook(writer=h) -> None:
    for cat_id, enr_id, name, weight, drop_lowest in _CATEGORIES:
        writer.insert_if_absent(
            "gradebook_categories",
            cat_id,
            {
                "enrollment_id": enr_id,
                "name": name,
                "weight": weight,
                "drop_lowest": drop_lowest,
            },
        )

    for asg_id, enr_id, cat_id, title, due, atype, source, possible, earned in _ASSIGNMENTS:
        writer.insert_if_absent(
            "assignments",
            asg_id,
            {
                "enrollment_id": enr_id,
                "category_id": cat_id,
                "title": title,
                "due_date": due,
                "assignment_type": atype,
                "source": source,
                # 🔒 points (numeric semantics; decrypt_numeric at read). None (ungraded)
                # stays None — encrypt_if_present(None) is a no-op.
                "points_possible": encrypt_if_present(
                    str(possible), bind=bind("assignments", "points_possible", asg_id)),
                "points_earned": encrypt_if_present(
                    str(earned), bind=bind("assignments", "points_earned", asg_id),
                ) if earned is not None else None,
            },
        )


ROOM_STUDY = "rich-room-study-group"
ROOM_GENERAL = "rich-room-general"

_ROOMS = [
    (ROOM_STUDY, "CS101 Study Group", "RICH-CS101", USER_ACTIVE),
    (ROOM_GENERAL, "Rich Local Lounge", "RICH-LOUNGE", USER_SECOND),
]

# (room_id, user_id) — both active + second users in both rooms.
_ROOM_MEMBERS = [
    (ROOM_STUDY, USER_ACTIVE),
    (ROOM_STUDY, USER_SECOND),
    (ROOM_GENERAL, USER_ACTIVE),
    (ROOM_GENERAL, USER_SECOND),
]

# (message id — fixed UUID literal, room_id, user_id, user_name, text)
_ROOM_MESSAGES = [
    ("11111111-1111-4111-8111-000000000001", ROOM_STUDY, USER_ACTIVE, "Rich Active",
     "Anyone up for reviewing recursion before the midterm?"),
    ("11111111-1111-4111-8111-000000000002", ROOM_STUDY, USER_SECOND, "Sam Second",
     "I'm in — want to do it over the summer offering room?"),
    ("11111111-1111-4111-8111-000000000003", ROOM_STUDY, USER_ACTIVE, "Rich Active",
     "Let's meet Thursday at 6pm in Hall A."),
    ("11111111-1111-4111-8111-000000000004", ROOM_GENERAL, USER_SECOND, "Sam Second",
     "Welcome to the Rich Local Lounge!"),
    ("11111111-1111-4111-8111-000000000005", ROOM_GENERAL, USER_ACTIVE, "Rich Active",
     "Glad to be here."),
    ("11111111-1111-4111-8111-000000000006", ROOM_GENERAL, USER_SECOND, "Sam Second",
     "Anyone taking HIST200 this fall?"),
]


def seed_rooms(writer=h) -> None:
    for room_id, name, invite_code, created_by in _ROOMS:
        writer.upsert(
            "rooms",
            # owner_id mirrors create_room's semantics (#405): ownership starts
            # with the creator. 0038 makes it NOT NULL and SQL has no
            # cross-column default, so the seed must set it explicitly or a
            # from-empty replay fails on the INSERT.
            {"id": room_id, "name": name, "invite_code": invite_code,
             "created_by": created_by, "owner_id": created_by},
            # The PK, NOT `invite_code` (#610). `invite_code` is merely UNIQUE,
            # and it is a column other local tooling rewrites —
            # `db/seed_showcase.py::overlay_rooms` renames both the room and
            # its code for the /gallery captures. Keyed on the code, a re-seed
            # of a database the overlay had touched matched nothing, fell
            # through to an INSERT, and collided on `rooms_pkey` instead: a
            # PostgREST 409 that aborted the rich seed (and with it `e2e-up`).
            # The fixed `rich-room-*` ids are what identify these rows, so
            # upserting on them restores the seed's own name/code whatever the
            # overlay left behind, and a second run is a plain no-op update.
            on_conflict="id",
        )

    for room_id, user_id in _ROOM_MEMBERS:
        writer.upsert(
            "room_members",
            {"room_id": room_id, "user_id": user_id},
            on_conflict="room_id,user_id",
        )

    for msg_id, room_id, user_id, user_name, text in _ROOM_MESSAGES:
        writer.insert_if_absent(
            "room_messages",
            msg_id,
            {
                "room_id": room_id,
                "user_id": user_id,
                "user_name": user_name,
                # 🔒 text
                "text": encrypt_if_present(text, bind=bind("room_messages", "text", msg_id)),
            },
        )


# (note_id, user_id, offering_id, title, body, tags)
_NOTES = [
    ("rich-note-cs-week1", USER_ACTIVE, OFF_CS_F25, "Week 1 — Variables",
     "A variable binds a name to a value. Types: int, str, bool, float.",
     ["week1", "basics"]),
    ("rich-note-math-vectors", USER_ACTIVE, OFF_MATH_S26, "Vectors Overview",
     "A vector has magnitude and direction; can be added componentwise.",
     ["vectors", "week2"]),
    ("rich-note-hist-timeline", USER_SECOND, OFF_HIST_F25, "1500-1600 Timeline",
     "Key events: printing press spread, age of exploration, Reformation.",
     ["timeline"]),
]

# (doc_id, user_id, offering_id, file_name, category, summary, concept_name,
#  concept_description, extracted_text)
_DOCUMENTS = [
    ("rich-doc-cs-syllabus", USER_ACTIVE, OFF_CS_F25, "cs101-syllabus.pdf", "syllabus",
     "CS101 syllabus: weekly homework, one midterm, final project.",
     "Variables", "Named storage locations for values.",
     "CS101 — Introduction to Computer Science. Weekly homework due Fridays..."),
    ("rich-doc-math-notes", USER_ACTIVE, OFF_MATH_S26, "linear-algebra-notes.pdf", "lecture_notes",
     "Lecture notes covering vectors, matrices, and linear transformations.",
     "Vectors", "Objects with magnitude and direction in a vector space.",
     "Lecture 1: Vectors are elements of a vector space over a field..."),
    ("rich-doc-bio-studyguide", USER_ACTIVE, OFF_BIO_F25, "cell-bio-study-guide.pdf", "study_guide",
     "Study guide for the cell biology midterm: membrane, mitochondria, DNA.",
     "Cell Membrane", "A selectively permeable barrier surrounding the cell.",
     "Study guide: the plasma membrane regulates what enters and exits the cell..."),
]


#: A document that names more concepts than its one above. The CS101 Fall 2025
#: syllabus names the three CS concepts in rich-user-active's tree. A new study
#: guide is written as the outline planned from its materials' concepts
#: (services/study_guides/plan.py), and the scripted outline the E2E handler
#: titles it with (E2E_STUDY_GUIDE_OUTLINE, frontend/e2e/study-guide.spec.ts)
#: teaches these three in this order.
_DOCUMENT_CONCEPTS: dict[str, list[tuple[str, str]]] = {
    "rich-doc-cs-syllabus": [
        ("Recursion", "A function that solves a problem by calling itself on a smaller one."),
        ("Control Flow", "The order statements run in: conditions and loops."),
        ("Variables and Types", "Named storage locations for values, each of a type."),
    ],
}


#: The share decision the classifier stores at upload, for the seeded documents
#: it would call course material (Trov #176: a study guide's check questions
#: count only when every source document is course material; the CS101 guide
#: journey in frontend/e2e/study-guide.spec.ts answers one). A syllabus is the
#: course's own; the others are left unlabelled, an unknown answer = not
#: course material, as an upload whose classifier omitted the field.
_DOCUMENT_SHAREABILITY: dict[str, tuple[str, float]] = {
    "rich-doc-cs-syllabus": ("course_material", 0.9),
}


def seed_notes_documents(writer=h) -> None:
    for note_id, user_id, off_id, title, body, tags in _NOTES:
        writer.insert_if_absent(
            "notes",
            note_id,
            {
                "user_id": user_id,
                "offering_id": off_id,
                # 🔒 title / body
                "title": encrypt_if_present(title, bind=bind("notes", "title", note_id)),
                "body": encrypt_if_present(body, bind=bind("notes", "body", note_id)),
                "tags": tags,
            },
        )

    for doc_id, user_id, off_id, file_name, category, summary, c_name, c_desc, extracted in _DOCUMENTS:
        writer.insert_if_absent(
            "documents",
            doc_id,
            {
                "user_id": user_id,
                "offering_id": off_id,
                "file_name": file_name,
                "category": category,
                # 🔒 summary / concept_notes / extracted_text
                "summary": encrypt_if_present(summary, bind=bind("documents", "summary", doc_id)),
                "concept_notes": encrypt_json(
                    [{"name": name, "description": desc}
                     for name, desc in _DOCUMENT_CONCEPTS.get(doc_id, [(c_name, c_desc)])],
                    bind=bind("documents", "concept_notes", doc_id)),
                "extracted_text": encrypt_if_present(
                    extracted, bind=bind("documents", "extracted_text", doc_id)),
                **_document_share_decision(doc_id),
            },
        )


def _document_share_decision(doc_id: str) -> dict:
    label = _DOCUMENT_SHAREABILITY.get(doc_id)
    if label is None:
        return {}
    return {"shareability": label[0], "shareability_confidence": label[1]}


# Topic checklists (🔒 content). The Study hub reads these for its roadmap
# column names: a concept's category is the root ancestor of the checklist
# topic whose name matches it, so the parent topics below ARE the columns the
# roadmap draws. Without one, Study falls back to prerequisite layers
# ("Foundations", "Core Methods", …) — which is what every course here without
# an entry exercises. Child names must match _GRAPH_NODES exactly; the service
# joins them by normalized name.
#
# (checklist_key, enrollment_id, source_doc_id, [(parent, [child, …]), …])
_CHECKLISTS = [
    ("cs-f25", ENR_ACTIVE_CS_F25, "rich-doc-cs-syllabus", [
        ("Language Foundations", ["Variables and Types", "Control Flow"]),
        ("Program Structure", ["Recursion", "Algorithms"]),
        ("Memory Model", ["Pointers and Memory"]),
    ]),
    ("cs-s26", ENR_ACTIVE_CS_S26, "rich-doc-cs-syllabus", [
        ("Language Foundations", ["Variables and Types", "Control Flow"]),
        ("Program Structure", ["Recursion", "Algorithms"]),
        ("Memory Model", ["Pointers and Memory"]),
    ]),
    ("math-s26", ENR_ACTIVE_MATH_S26, "rich-doc-math-notes", [
        ("Vector Spaces", ["Vectors", "Matrices"]),
        ("Matrix Analysis", ["Determinants", "Eigenvalues"]),
    ]),
    # Bio is deliberately left out so one course still shows the fallback.
]


def _checklist_topics(groups: list, source_id: str) -> list[dict]:
    """A TopicOutline payload: one parent topic per roadmap column, each child
    naming a tracked concept. Importance is curricular weight, not mastery."""
    topics = []
    for parent, children in groups:
        topics.append({
            "name": parent, "description": f"{parent} for this course.", "parent": "",
            "prerequisites": [], "source_ids": [source_id], "assessment_ids": [],
            "importance": 0.9,
        })
        topics.extend({
            "name": child, "description": f"{child}, covered under {parent}.",
            "parent": parent, "prerequisites": [], "source_ids": [source_id],
            "assessment_ids": [], "importance": 0.7,
        } for child in children)
    return topics


def seed_topic_checklists(writer=h) -> None:
    for key, enrollment_id, source_id, groups in _CHECKLISTS:
        writer.insert_by_keys(
            "topic_checklists",
            {
                "enrollment_id": enrollment_id,
                # Never the real snapshot hash: the checklist reads as stale, so
                # a refresh regenerates it from live evidence instead of this
                # fixture silently standing in for a generated outline.
                "input_hash": f"rich-seed-{key}",
                # 🔒 content
                "content": encrypt_json({"topics": _checklist_topics(groups, source_id)},
                                        bind=bind("topic_checklists", "content", enrollment_id)),
            },
            "enrollment_id",
        )


# (fc_id, user_id, offering_id, topic, front, back) — 🔒 front/back, grouped by topic.
_FLASHCARDS = [
    ("rich-fc-cs-1", USER_ACTIVE, OFF_CS_F25, "CS Basics",
     "What is a variable?", "A named storage location for a value."),
    ("rich-fc-cs-2", USER_ACTIVE, OFF_CS_F25, "CS Basics",
     "What is a function?", "A reusable block of code that performs a task."),
    ("rich-fc-cs-3", USER_ACTIVE, OFF_CS_F25, "CS Basics",
     "What is recursion?", "A function that calls itself to solve smaller subproblems."),
    ("rich-fc-math-1", USER_ACTIVE, OFF_MATH_S26, "Linear Algebra",
     "What is a vector?", "An element of a vector space with magnitude and direction."),
    ("rich-fc-math-2", USER_ACTIVE, OFF_MATH_S26, "Linear Algebra",
     "What is a matrix?", "A rectangular array of numbers representing a linear map."),
    ("rich-fc-math-3", USER_ACTIVE, OFF_MATH_S26, "Linear Algebra",
     "What is an eigenvalue?", "A scalar λ such that Av = λv for some nonzero vector v."),
]


def seed_flashcards(writer=h) -> None:
    for fc_id, user_id, off_id, topic, front, back in _FLASHCARDS:
        writer.insert_if_absent(
            "flashcards",
            fc_id,
            {
                "user_id": user_id,
                "offering_id": off_id,
                "topic": topic,
                # 🔒 front / back (#518)
                "front": encrypt_if_present(front, bind=bind("flashcards", "front", fc_id)),
                "back": encrypt_if_present(back, bind=bind("flashcards", "back", fc_id)),
            },
        )


# One finished guide for the active user, so the Study Guides home has a card
# to open and the reader has every kind of content to draw without a
# generation. It is for the real fall-2025 CS101 midterm assignment, made from
# that user's CS101 documents, and its sections teach concepts the seed puts
# in their graph (_GRAPH_NODES), so mastery joins by name. Not saved to the
# Library; no section read; no check answered.
GUIDE_CS_MIDTERM = "rich-guide-cs-f25-mid"
_GUIDE_EXAM = "rich-asg-cs-f25-mid"
_GUIDE_MADE_AT = "2026-03-01T12:00:00Z"


def _written_id(writer, source_id: str) -> str:
    """The id a seeded row was written under: the owner writer remaps `rich-*`
    ids, and only at the top level of a row, not inside a list or ciphertext."""
    return getattr(writer, "ids", {}).get(source_id, source_id)


def _guide_sources(writer, user_id: str, offering_id: str) -> list[Source]:
    """The user's seeded documents in the offering, as the guide's sources."""
    from models.study_guide import Source
    return [
        Source(
            id=f"document:{_written_id(writer, doc_id)}",
            name=file_name,
            kind=file_name.rpartition(".")[2].upper(),
        )
        for doc_id, uid, off_id, file_name, *_ in _DOCUMENTS
        if uid == user_id and off_id == offering_id
    ]


def _cs_midterm_guide(sources: list[Source]) -> GuideContent:
    # Here, not at the top: models.study_guide loads pydantic-ai, and the loop
    # seed must import none of it (tests/test_learning_seed_loop_user.py).
    from models.study_guide import (
        CheckBlock,
        CheckOption,
        ComparisonBlock,
        ComparisonRow,
        ConceptMapBlock,
        ConceptMapNode,
        FormulaBlock,
        GuideContent,
        KeyTerm,
        KeyTermsBlock,
        Paragraph,
        ProseItem,
        Section,
        WorkedExampleBlock,
        WorkedStep,
    )

    tiers = {name: tier_for(score) for _, name, score in _GRAPH_NODES[COURSE_CS]}
    cited = [sources[0].id] if sources else []
    variables = Section(
        id="s1", title="Variables and types", concept="Variables and Types",
        tier=tiers["Variables and Types"], weight=11, status="written",
        one_line="A variable binds a name to a value, and the value's type decides what you can do with it.",
        items=[
            ProseItem(
                id="s1-i1",
                paragraphs=[
                    Paragraph(
                        text="A **variable** binds a name to a value. Assigning again rebinds "
                             "the name; it does not change the old value.",
                        citations=cited,
                    ),
                    Paragraph(
                        text="Every value has a **type**: an integer, a float, a string or a "
                             "boolean. The type decides which operations are allowed.",
                    ),
                ],
                summary="A variable is a name bound to a value. The value's type decides what works on it.",
            ),
            KeyTermsBlock(
                id="s1-i2", title="Key terms",
                terms=[
                    KeyTerm(term="Variable", definition="A name bound to a value."),
                    KeyTerm(term="Assignment", definition="The statement that binds a name to a value."),
                    KeyTerm(term="Type", definition="The kind of a value, which decides what can be done with it."),
                ],
            ),
            ComparisonBlock(
                id="s1-i3", title="Assignment and comparison", columns=["=", "=="],
                rows=[
                    ComparisonRow(label="What it does",
                                  cells=["Binds a name to a value", "Tests whether two values are equal"]),
                    ComparisonRow(label="What you get back",
                                  cells=["Nothing: it is a statement", "True or False"], emphasis=True),
                ],
            ),
        ],
    )
    control_flow = Section(
        id="s2", title="Control flow", concept="Control Flow",
        tier=tiers["Control Flow"], weight=33, status="written",
        one_line="Branches choose which code runs; loops repeat it until a condition turns false.",
        items=[
            ProseItem(
                id="s2-i1",
                paragraphs=[
                    Paragraph(
                        text="**Control flow** is the order statements run in. An if statement "
                             "picks a branch. A loop repeats a block until its condition turns false.",
                        citations=cited,
                    ),
                    Paragraph(
                        text="Midterm questions on this rarely ask what a loop is. They ask how "
                             "many times its body runs and what it prints.",
                    ),
                ],
                summary="Branches choose, loops repeat. Trace a loop by listing the values its variable takes.",
            ),
            FormulaBlock(
                id="s2-i2", name="Passes of a counting loop",
                latex=r"\text{passes} = \left\lceil \frac{\text{stop} - \text{start}}{\text{step}} \right\rceil",
                spoken="Passes equal stop minus start, divided by step, rounded up.",
            ),
            WorkedExampleBlock(
                id="s2-i3", title="Count the passes",
                problem="A loop starts i at 1 and adds 4 while i is below 14. How many times does the body run?",
                steps=[
                    WorkedStep(title="List the values", math="1, 5, 9, 13",
                               why="17 is not below 14, so the loop stops before it."),
                    WorkedStep(title="Count them", math="4 passes",
                               why="One pass for each value listed."),
                ],
            ),
            CheckBlock(
                id="s2-i4",
                question="A loop starts i at 0 and adds 3 while i is below 10. How many times does the body run?",
                options=[CheckOption(id="a", text="3"), CheckOption(id="b", text="4"),
                         CheckOption(id="c", text="10")],
                correct_id="b",
                explain_correct="i takes the values 0, 3, 6 and 9, so the body runs four times.",
                explain_incorrect="List every value i takes while the condition holds, then count them.",
                concept="Control Flow",
            ),
        ],
    )
    recursion = Section(
        id="s3", title="Functions and recursion", concept="Recursion",
        tier=tiers["Recursion"], weight=56, status="written",
        one_line="A recursive function calls itself on a smaller input until it reaches a base case.",
        items=[
            ProseItem(
                id="s3-i1",
                paragraphs=[
                    Paragraph(
                        text="A **function** names a block of code so it can be called with "
                             "different inputs. A **recursive** function calls itself on a "
                             "smaller input until it reaches a **base case**.",
                        citations=cited,
                    ),
                    Paragraph(
                        text="The midterm's hardest questions are recursive traces. Write one "
                             "line per call, then fill in the return values from the bottom up.",
                    ),
                ],
                summary="A recursive function calls itself on a smaller input and stops at a base case.",
            ),
            ConceptMapBlock(
                id="s3-i2", title="What this section builds on",
                nodes=[
                    ConceptMapNode(concept="Variables and Types", step="Foundations"),
                    ConceptMapNode(concept="Control Flow", step="Before this"),
                    ConceptMapNode(concept="Recursion", step="This section"),
                    ConceptMapNode(concept="Algorithms", step="Up next"),
                ],
            ),
            CheckBlock(
                id="s3-i3",
                question="factorial(n) returns 1 when n is 0, and n times factorial(n - 1) "
                         "otherwise. What does factorial(3) return?",
                options=[CheckOption(id="a", text="3"), CheckOption(id="b", text="6"),
                         CheckOption(id="c", text="9")],
                correct_id="b",
                explain_correct="3 times 2 times 1 times 1 is 6: each call multiplies n by the call below it.",
                explain_incorrect="Write out the four calls, from factorial(3) down to factorial(0), "
                                  "then multiply on the way back up.",
                concept="Recursion",
            ),
        ],
    )
    return GuideContent(
        title="Variables, control flow and functions",
        deck="What the midterm covers, with the most room for recursion, your weakest topic here.",
        takeaways=[
            "A variable is a name bound to a value: = binds, == compares.",
            "Trace a loop by listing the values its variable takes.",
            "Every recursive function needs a base case it is certain to reach.",
        ],
        # Shares follow mastery (mastered 1, learning 3, struggling 5 of 9).
        sections=[variables, control_flow, recursion],
        sources=sources,
        scope_label="Midterm Exam",
    )


def seed_study_guides(writer=h) -> None:
    from models.study_guide import GUIDE_FORMAT

    sources = _guide_sources(writer, USER_ACTIVE, OFF_CS_F25)
    writer.insert_if_absent(
        "study_guides",
        GUIDE_CS_MIDTERM,
        {
            "user_id": USER_ACTIVE,
            "offering_id": OFF_CS_F25,
            "exam_id": _GUIDE_EXAM,
            "scope_kind": "exam",
            "goal": "exam_prep",
            "depth": "standard",
            "use_history": True,
            "status": "ready",
            "format": GUIDE_FORMAT,
            "material_ids": [source.id.removeprefix("document:") for source in sources],
            "generated_at": _GUIDE_MADE_AT,
            "created_at": _GUIDE_MADE_AT,
            # 🔒 content (#518)
            "content": encrypt_json(_cs_midterm_guide(sources).model_dump(mode="json"),
                                    bind=bind("study_guides", "content", GUIDE_CS_MIDTERM)),
        },
    )


def seed_room_summaries(writer=h) -> None:
    # #518: room_summaries.summary is 🔒. PK is room_id (no id column), so this
    # can't go through insert_if_absent.
    writer.insert_by_keys("room_summaries", {
        "room_id": ROOM_STUDY,
        "summary": encrypt_if_present("The group is reviewing recursion before the midterm.",
                                      bind=bind("room_summaries", "summary", ROOM_STUDY)),
        "member_hash": "rich-member-hash-v1",
    }, "room_id")


# (qa_id, concept_node_id, difficulty, score, total, questions_json, answers_json, completed_at)
_QUIZ_ATTEMPTS = [
    ("rich-qa-cs-variables-1", "rich-node-cs-variables", "easy", 9, 10,
     [{"q": "What keyword declares a variable in Python?", "a": "="}],
     [{"q": "What keyword declares a variable in Python?", "given": "=", "correct": True}],
     "2026-05-01T12:00:00Z"),
    ("rich-qa-cs-recursion-1", "rich-node-cs-recursion", "medium", 6, 10,
     [{"q": "What must every recursive function have?", "a": "A base case"}],
     [{"q": "What must every recursive function have?", "given": "A base case", "correct": True}],
     "2026-05-01T12:00:00Z"),
    ("rich-qa-math-eigen-1", "rich-node-math-eigenvalues", "hard", None, None,
     [{"q": "What equation defines an eigenvalue?", "a": "Av = λv"}],
     None, None),
]


# ── offering_concept_stats (#553) ─────────────────────────────────────────
#
# Class-level aggregates, keyed on `course_offerings.id` — a DIFFERENT
# keyspace from the abstract `courses.id` the graph carries. #553 was the
# quiz's misconceptions tool filtering this table's `offering_id` with a
# course id, which matched nothing for every student indefinitely while
# looking exactly like a class that had no misconceptions yet.
#
# The rows are shaped so a test can tell a real fix from a coincidence:
#
#   * OFF_CS_F25 and OFF_CS_S26 are BOTH offerings of the same abstract CS
#     course, and the active user is enrolled in both — so a fix that
#     resolves only one "current" offering still loses half the rows.
#   * OFF_HIST_F25 belongs to a course the active user is NOT enrolled in.
#     Its misconception text must never reach them; that is the negative
#     half of the assertion, and it is what stops a fix from "working" by
#     simply dropping the offering filter altogether.
#   * One row carries an EMPTY array: the aggregation writes a stats row per
#     concept as soon as a class has activity and only fills the array when
#     it has something to say (0 of 72 rows on staging and 0 of 73 on prod
#     carried text on 2026-08-22). Seeding that state keeps the empty-vs-
#     absent distinction exercised.
#
# (stats_id, offering_id, concept_name, misconceptions)
_OFFERING_CONCEPT_STATS = [
    ("rich-ocs-cs-f25-recursion", OFF_CS_F25, "Recursion",
     ["Recursion always costs more memory than a loop",
      "A base case is optional if the input shrinks"]),
    ("rich-ocs-cs-f25-pointers", OFF_CS_F25, "Pointers and Memory",
     ["Freeing a pointer also clears the variable holding it"]),
    ("rich-ocs-cs-s26-controlflow", OFF_CS_S26, "Control Flow",
     ["`else if` evaluates every branch before choosing one"]),
    # Same class, no text yet — a stats row is not the same as a finding.
    ("rich-ocs-cs-s26-variables", OFF_CS_S26, "Variables and Types", []),
    # A class the active user is NOT in. Must never leak into their prompt.
    ("rich-ocs-hist-f25-sources", OFF_HIST_F25, "Primary Sources",
     ["A primary source is any source written by a historian"]),
]


def seed_offering_concept_stats(writer=h) -> None:
    for stats_id, off_id, concept, misconceptions in _OFFERING_CONCEPT_STATS:
        writer.insert_if_absent(
            "offering_concept_stats",
            stats_id,
            {
                "offering_id": off_id,
                "concept_name": concept,
                "student_count": 4,
                "avg_mastery_score": 0.55,
                "pct_mastered": 0.25,
                "pct_struggling": 0.5,
                "pct_unexplored": 0.25,
                "common_misconceptions": misconceptions,
                # M8: stamped as aggregated under the distinct-student floor,
                # which is the only kind of row the quiz's reader serves.
                "min_mistake_contributors": 3,
                # No `effective_explanations` key — #572, see
                # services/course_context_service.py::_parse_quiz_context_to_arrays.
                "prerequisite_gaps": [],
            },
        )


def seed_quiz(writer=h) -> None:
    for qa_id, node_id, difficulty, score, total, questions, answers, completed_at in _QUIZ_ATTEMPTS:
        writer.insert_if_absent(
            "quiz_attempts",
            qa_id,
            {
                "user_id": USER_ACTIVE,
                "concept_node_id": node_id,
                "score": score,
                "total": total,
                "difficulty": difficulty,
                # 🔒 questions_json / answers_json
                "questions_json": encrypt_json(
                    questions, bind=bind("quiz_attempts", "questions_json", qa_id)),
                "answers_json": encrypt_json(
                    answers, bind=bind("quiz_attempts", "answers_json", qa_id),
                ) if answers is not None else None,
                "completed_at": completed_at,
            },
        )

    # #521: quiz_context is 🔒 — one row so the roundtrip test has a baseline.
    writer.insert_if_absent(
        "quiz_context",
        "rich-qc-cs-variables",
        {
            "user_id": USER_ACTIVE,
            "concept_node_id": "rich-node-cs-variables",
            "context_json": encrypt_json(
                {"misconceptions": ["confuses = with =="], "asked": 2},
                bind=bind("quiz_context", "context_json",
                          (USER_ACTIVE, "rich-node-cs-variables")),
            ),
        },
    )


# #520: feedback/issue_reports are 🔒 (comment/topic/description) — seed them
# encrypted so the roundtrip test + ciphertext oracle have baseline rows.
def seed_feedback(writer=h) -> None:
    writer.insert_if_absent(
        "feedback",
        "rich-fb-1",
        {
            "user_id": USER_ACTIVE,
            "type": "global",
            "rating": 4,
            "selected_options": ["tutor"],
            "comment": encrypt_if_present("The tutor cited the wrong lecture.",
                                          bind=bind("feedback", "comment", "rich-fb-1")),
            "topic": encrypt_if_present("chat", bind=bind("feedback", "topic", "rich-fb-1")),
        },
    )
    writer.insert_if_absent(
        "issue_reports",
        "rich-issue-1",
        {
            "user_id": USER_ACTIVE,
            "topic": encrypt_if_present("Upload stuck",
                                        bind=bind("issue_reports", "topic", "rich-issue-1")),
            "description": encrypt_if_present(
                "Syllabus upload spins forever.",
                bind=bind("issue_reports", "description", "rich-issue-1")),
            "screenshot_urls": [],
        },
    )


SESS_CS_RECURSION = "rich-sess-cs-recursion"
SESS_MATH_VECTORS = "rich-sess-math-vectors"

_SESSIONS = [
    (SESS_CS_RECURSION, USER_ACTIVE, OFF_CS_F25, "socratic", "Recursion",
     "Understanding Recursion",
     {"bullets": ["Discussed base cases", "Practiced factorial and fibonacci"]}),
    (SESS_MATH_VECTORS, USER_ACTIVE, OFF_MATH_S26, "expository", "Vectors",
     "Vector Basics",
     {"bullets": ["Covered vector addition", "Covered the dot product"]}),
]

# (msg_id, session_id, role, content)
_MESSAGES = [
    ("rich-msg-cs-recursion-1", SESS_CS_RECURSION, "user", "Can you explain recursion?"),
    ("rich-msg-cs-recursion-2", SESS_CS_RECURSION, "assistant",
     "Sure! Recursion is when a function calls itself to solve a smaller version "
     "of the same problem."),
    ("rich-msg-cs-recursion-3", SESS_CS_RECURSION, "user", "What's a base case?"),
    ("rich-msg-cs-recursion-4", SESS_CS_RECURSION, "assistant",
     "The base case is the condition where the function stops calling itself."),
    ("rich-msg-math-vectors-1", SESS_MATH_VECTORS, "user", "What is a dot product?"),
    ("rich-msg-math-vectors-2", SESS_MATH_VECTORS, "assistant",
     "The dot product of two vectors is the sum of the products of their "
     "corresponding components."),
]


def seed_sessions(writer=h) -> None:
    # The label in each tuple is not stored: sessions.name is a dead column
    # on its way out (account_bundle.RETIRED_COLUMNS); the title is `topic`.
    for sess_id, user_id, off_id, mode, topic, _label, summary in _SESSIONS:
        writer.insert_if_absent(
            "sessions",
            sess_id,
            {
                "user_id": user_id,
                "offering_id": off_id,
                "mode": mode,
                "topic": topic,
                # 🔒 summary_json
                "summary_json": encrypt_json(summary,
                                             bind=bind("sessions", "summary_json", sess_id)),
            },
        )

    for msg_id, sess_id, role, content in _MESSAGES:
        writer.insert_if_absent(
            "messages",
            msg_id,
            {
                "session_id": sess_id,
                "role": role,
                # 🔒 content
                "content": encrypt_if_present(content,
                                              bind=bind("messages", "content", sess_id)),
            },
        )


#: One finished Tutor plan for the active student, so every lane that needs
#: "one of A's plans" has one: the cross-user matrix probes the /api/learn
#: plan routes with it (tests/cross_user_matrix.py ID_SOURCES["plan_id"]).
#: Finished, so the student has no active plan and "New plan" stays open; the
#: plan journeys run as the loop student and never see it. Fixed dates keep
#: the dataset's digest stable.
PLAN_CS_ACTIVE = "rich-plan-cs-algorithms"
_PLAN_CONCEPTS = ["rich-node-cs-recursion", "rich-node-cs-algorithms"]


def seed_plans() -> None:
    h.insert_if_absent(
        "plans",
        PLAN_CS_ACTIVE,
        {
            "user_id": USER_ACTIVE,
            "course_id": COURSE_CS,
            "target_kind": "course",
            "target_title": "CS 101",
            "status": "finished",
            "concept_ids": _PLAN_CONCEPTS,
            "prerequisite_ids": [],
            "check_in": False,
            "practice_exam": False,
            "readiness_start": {"rich-node-cs-recursion": 0.25, "rich-node-cs-algorithms": 0.8},
            "readiness_end": {"rich-node-cs-recursion": 0.25, "rich-node-cs-algorithms": 0.8},
            "created_at": "2026-01-20T15:00:00+00:00",
            "ended_at": "2026-01-27T15:00:00+00:00",
        },
    )
    h.insert_by_keys(
        "plan_sessions",
        {
            "plan_id": PLAN_CS_ACTIVE,
            "idx": 1,
            "kind": "learn",
            "concept_ids": _PLAN_CONCEPTS,
            "check_in": False,
            "finished_at": "2026-01-27T15:00:00+00:00",
        },
        "plan_id,idx",
    )


def _seed_embedding(text: str) -> list[float]:
    """A deterministic unit vector of the store's dimension for `text` — what
    the RETRIEVAL_DOCUMENT embedding stands in for on a local seed (no model
    call; a NULL embedding is a `ragstore` finding, #482)."""
    import hashlib
    import math

    from db.chunk_ids import EMBED_OUTPUT_DIM as _OUTPUT_DIM

    raw: list[float] = []
    counter = 0
    while len(raw) < _OUTPUT_DIM:
        digest = hashlib.sha256(f"{counter}::{text}".encode()).digest()
        raw.extend(b / 255.0 - 0.5 for b in digest)
        counter += 1
    raw = raw[:_OUTPUT_DIM]
    norm = math.sqrt(sum(v * v for v in raw))
    return [v / norm for v in raw]


def seed_learning_loop() -> None:
    """PKG-13: the loop users — (retired, inert after PKG-14b) staff/QA toggle rows, a prerequisite chain each,
    an indexed shared course document, shared encrypted check items drafted from
    it, and the capped user's spend and due card. Imports are function-local:
    `learning.*`, the `config` budget names, the RAG helpers and the
    function-handler constants are only needed here. Nothing here imports the
    SDK (PKG-13 fix round): this runs in a fresh process before EVERY
    Playwright test, and agents.function_handlers_e2e / services.rag_service
    pull pydantic-ai and google-genai (~2.4 s a test) — the handler constants
    are read from the module's source (db.e2e_handler_constants) and the chunk
    id from db.chunk_ids (rag_service re-exports it). No services import at
    all (spec §13 A149: a db module stays below services): the visibility
    value comes from db.chunk_ids and the concept key from learning.checks'
    `normalize` — graph_service._normalize_concept's rule, byte for byte."""
    from datetime import datetime, timedelta, timezone

    import config
    from db.e2e_handler_constants import read_constants
    from learning.checks import question_hash
    from learning.params import CHECK_ITEM_DIFFICULTIES, EDGE_PREREQ_SOURCE_IS_PREREQ
    from db.chunk_ids import SHARED, chunk_id
    from learning.checks import normalize as _normalize_concept

    E2E_LOOP_FINAL_ANSWER, E2E_LOOP_PROBE_PROMPT, E2E_LOOP_REFERENCE = read_constants(
        "E2E_LOOP_FINAL_ANSWER", "E2E_LOOP_PROBE_PROMPT", "E2E_LOOP_REFERENCE"
    )

    for uid in LOOP_USERS:
        # share_class_context: the uploader's consent the shared chunks rest on (#629).
        # learning_loop_beta: retired build-phase staff/QA toggle; nothing reads it
        # after PKG-14b (spec §7) — kept as inert fixture data.
        h.upsert(
            "user_settings",
            {"user_id": uid, "learning_loop_beta": True, "share_class_context": True},
            on_conflict="user_id",
        )
        for slug, concept, _ in LOOP_NODES:
            h.upsert(
                "graph_nodes",
                {
                    "id": loop_node_id(uid, slug),
                    "user_id": uid,
                    "course_id": COURSE_CS,
                    "concept_name": concept,
                    "subject": concept.split()[0],
                    "mastery_score": 0.0,
                    "mastery_tier": tier_for(0.0),
                },
                on_conflict="user_id,course_id,concept_name",
            )
        for (pre, _, _), (dep, _, _) in zip(LOOP_NODES, LOOP_NODES[1:], strict=False):
            pre_id, dep_id = loop_node_id(uid, pre), loop_node_id(uid, dep)
            src, tgt = (pre_id, dep_id) if EDGE_PREREQ_SOURCE_IS_PREREQ else (dep_id, pre_id)
            h.upsert(
                "graph_edges",
                {
                    "id": f"{pre_id.replace('rich-node-', 'rich-edge-')}-{dep}",
                    "user_id": uid,
                    "source_node_id": src,
                    "target_node_id": tgt,
                    "relationship_type": "prerequisite",
                    "strength": 0.9,
                },
                on_conflict="user_id,source_node_id,target_node_id,relationship_type",
            )

    # The shared course document and its index (spec §13 A23): course_material
    # above MIN_SHARE_CONFIDENCE, uploader consenting → shared chunks, exactly
    # the rows services/document_indexing.py writes — content-addressed ids over
    # the PLAINTEXT, 🔒 chunk_text encrypted after hashing (ADR 0025), an
    # embedding, and the contributor ledger row (#629).
    notes = " ".join(sentence for _, _, sentence in LOOP_NODES)
    chunk_ids: dict[str, str] = {}
    for i, (slug, concept, sentence) in enumerate(LOOP_NODES):
        text = f"{concept}. {sentence}"
        cid = chunk_id(COURSE_CS_CODE, text, visibility=SHARED)
        chunk_ids[slug] = cid
        h.upsert(
            "course_chunks",
            {
                "id": cid,
                "course_id": COURSE_CS_CODE,
                "doc_id": LOOP_DOC_ID,
                "uploader_id": USER_LOOP,
                "chunk_index": i,
                "chunk_text": encrypt_if_present(  # 🔒
                    text, bind=bind("course_chunks", "chunk_text", cid)),
                "chunk_hash": cid,
                "embedding": _seed_embedding(text),
                "category": LOOP_DOC_CATEGORY,
                "visibility": SHARED,
                "semester": "current",
                "section_id": None,
                "school": "",
            },
            on_conflict="id",
        )
        h.upsert(
            "course_chunk_contributors",
            {"chunk_id": cid, "user_id": USER_LOOP},
            on_conflict="chunk_id,user_id",
        )
    h.insert_if_absent(
        "documents",
        LOOP_DOC_ID,
        {
            "user_id": USER_LOOP,
            "offering_id": OFF_CS_S26,
            "file_name": "binary-and-bits-notes.pdf",
            "category": LOOP_DOC_CATEGORY,
            # 🔒 summary / concept_notes / extracted_text
            "summary": encrypt_if_present(
                "Notes on binary numbers, bitwise operators and two's complement.",
                bind=bind("documents", "summary", LOOP_DOC_ID)),
            "concept_notes": encrypt_json(
                [{"name": concept, "description": sentence} for _, concept, sentence in LOOP_NODES],
                bind=bind("documents", "concept_notes", LOOP_DOC_ID),
            ),
            "extracted_text": encrypt_if_present(
                notes, bind=bind("documents", "extracted_text", LOOP_DOC_ID)),
            "shareability": "course_material",
            "shareability_confidence": LOOP_DOC_SHAREABILITY_CONFIDENCE,
            "index_status": "indexed",
            "index_chunk_count": len(LOOP_NODES),
        },
    )

    # Check items are course assets (spec §13 A2): keyed on (course_id,
    # concept_key), written ONCE, served to both loop users through their nodes'
    # concept names. A34: the reference closes with the structured final answer.
    for slug, concept, _ in LOOP_NODES:
        concept_key = _normalize_concept(concept)
        for fmt in SEED_LOOP_FORMATS:
            for difficulty in CHECK_ITEM_DIFFICULTIES:
                prompt = f"{E2E_LOOP_PROBE_PROMPT} [{concept}, {fmt}, difficulty {difficulty}]"
                item_id = loop_item_id(slug, fmt, difficulty)

                def seal(column, value, _id=item_id):
                    return encrypt_if_present(value, bind=bind("check_items", column, _id))

                def seal_json(column, value, _id=item_id):
                    return encrypt_json(value, bind=bind("check_items", column, _id))

                h.upsert(
                    "check_items",
                    {
                        "id": item_id,
                        "course_id": COURSE_CS,
                        "concept_key": concept_key,
                        "document_id": LOOP_DOC_ID,
                        "format": fmt,
                        "difficulty": difficulty,
                        "prompt": seal("prompt", prompt),  # 🔒
                        "reference_answer": seal("reference_answer", E2E_LOOP_REFERENCE),  # 🔒
                        "final_answer": seal("final_answer", E2E_LOOP_FINAL_ANSWER),  # 🔒 A34
                        "rubric_json": seal_json("rubric_json", [  # 🔒
                            {"id": "r1", "text": "States the seeded final answer."},
                            {"id": "r2", "text": f"Names {concept}."},
                        ]),
                        "common_wrong_json": seal_json("common_wrong_json", [  # 🔒
                            {"key": "wrong_token", "text": "Gives a different answer."},
                        ]),
                        "source_chunk_ids": [chunk_ids[slug]],
                        "source_document_ids": [LOOP_DOC_ID],
                        "question_hash": question_hash(prompt),
                        "graded": False,
                    },
                    on_conflict="course_id,concept_key,question_hash",
                )

    # rich-user-capped (spec §13 A26): today's spend past the novice allowance,
    # so the §3.5 hard level applies in every band. ONE row — far below
    # LEARN_RATE_LIMIT_PER_MIN, so the journey hits the $ cap and not the rate
    # limit — on a tutor slot, so the grader cap is untouched. created_at is
    # stamped NOW on every run and the row is upserted (PKG-13 fix round): with
    # insert-if-absent a stack seeded once (make e2e-up, make explore, any run
    # without the per-test truncate) kept yesterday's timestamp after UTC
    # midnight, and the "capped" user was silently no longer capped.
    h.upsert(
        "llm_usage",
        {
            "id": "rich-usage-capped-1",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "user_id": USER_CAPPED,
            "feature": "learn_loop",
            "task": "loop_tutor",
            "model": "gemini-2.5-flash",
            "provider": "gemini",
            "cost_usd": round(
                config.STUDENT_DAILY_BUDGET_USD
                * config.BUDGET_NOVICE_MULTIPLIER
                * SEED_CAPPED_SPEND_FACTOR,
                6,
            ),
        },
        on_conflict="id",
    )
    card_id, front, back = CAPPED_FLASHCARD
    h.insert_if_absent(
        "flashcards",
        card_id,
        {
            "user_id": USER_CAPPED,
            "offering_id": OFF_CS_S26,
            "topic": LOOP_NODES[0][1],
            # 🔒 front / back (#518)
            "front": encrypt_if_present(front, bind=bind("flashcards", "front", card_id)),
            "back": encrypt_if_present(back, bind=bind("flashcards", "back", card_id)),
            "due_at": (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(),  # due (PKG-11)
        },
    )


_SUMMARY_ORDER = [
    "schools", "courses", "course_offerings", "users", "user_profiles", "user_roles",
    "user_settings",
    "enrollments", "graph_nodes", "graph_edges", "node_mastery_events",
    "gradebook_categories", "assignments", "rooms", "room_members", "room_messages",
    "room_summaries",
    "notes", "documents", "course_chunks", "course_chunk_contributors", "check_items",
    "topic_checklists",
    "flashcards", "study_guides", "quiz_attempts", "quiz_context",
    "sessions", "messages", "feedback", "issue_reports",
    "offering_concept_stats", "llm_usage", "plans", "plan_sessions",
]


#: Where the seed stages (services/account_seed/stages.py) start in the step
#: list below: the catalog, accounts and enrollments are `courses`, every
#: other step `coursework`. (The rich copy's few flashcards, quizzes and
#: guides ride along with it; the study layer is the `study` stage.)
_STAGE_AT = {"seed_school": "courses", "seed_graph": "coursework"}


def _seed_dataset(writer=h, stage=None) -> None:
    for step in (
        seed_school, seed_courses, seed_offerings, seed_users, seed_enrollments,
        seed_graph, seed_gradebook, seed_rooms, seed_notes_documents,
        seed_topic_checklists,
        seed_flashcards, seed_study_guides, seed_room_summaries, seed_quiz,
        seed_offering_concept_stats, seed_feedback, seed_sessions,
    ):
        if stage is not None and step.__name__ in _STAGE_AT:
            stage(_STAGE_AT[step.__name__])
        step(writer)


def run_owner_seed(
    owner: dict, *, report: bool = False, on_stage=None, study: bool | None = None,
    wiped: dict[str, int] | None = None,
) -> dict:
    """Copy the rich dataset onto an existing account (and, on its first seed,
    the study dataset); returns a SeedResult (docs/design/seed-unification.md
    §2): ``{"source": "local_demo", "wiped": {...}, "created": {table: n}}``,
    the rich copy's and the study layer's rows merged per table.

    `owner` is a users row with at least `id` (and `onboarding_completed`).
    ``on_stage`` hears the seed stages (services/account_seed/stages.py), in
    order: prepare, courses, coursework, study (only when the study layer
    runs), finish. No `wipe`: the caller that wiped first (the local reseed,
    services/local_seed_watcher.py) reported it, and passes the counts in
    ``wiped``. ``study`` forces the study layer on or off; by default it runs
    exactly when the account is not onboarded yet (the "once" rule below).

    Raises — never exits — when the backend is not local, so a watcher thread
    gets an ordinary exception. ``report=True`` prints the CLI summary.

    An account that is not onboarded yet is on its first seed: it also gets
    the study dataset, and then onboarding is completed, as the last write.
    That one column is the whole "once" rule. The study seed rewrites its rows
    (new dates, answers cleared), so it must never run on an account the
    developer has been let into: a later run here finds the account onboarded
    and adds missing rich rows only. A first seed that stopped before the last
    write is the one case that repeats it, on an account nobody has used yet.
    The local reseed asks for it explicitly (``study=True``) after a wipe.
    """
    from services.account_seed.stages import StageReporter

    stage = StageReporter(on_stage)
    if not h.is_local_backend():
        raise RuntimeError("REFUSING: the owner seed only writes to a local stack.")
    from db.seed_local_owner import OwnerSeedWriter

    stage("prepare")
    writer = OwnerSeedWriter(owner["id"])
    _seed_dataset(writer, stage)
    _seed_owner_chunks(writer, _COURSES, _OFFERINGS, _DOCUMENTS, USER_ACTIVE)
    created = dict(writer.created)
    onboarded = bool(owner.get("onboarding_completed"))
    if (not onboarded) if study is None else study:
        study_rows = _seed_owner_study(owner["id"], report=report, stage=stage, strict=study is True)
        for name, count in study_rows.items():
            created[name] = created.get(name, 0) + count
    stage("finish")
    # OAuth creates the profile; retain its name, email, and settings. Completing
    # onboarding only after seeding succeeds lets a fresh sign-in see the dashboard
    # (and is what tells the watcher a seed finished rather than stopped midway).
    if not onboarded:
        table("users").update({"onboarding_completed": True}, filters={"id": f"eq.{owner['id']}"})
    if report:
        h.print_summary(_SUMMARY_ORDER, f"Seed summary (owner {owner['id']}):")
    return {
        "source": LOCAL_DEMO_SOURCE,
        "wiped": dict(wiped or {}),
        "created": {name: n for name, n in created.items() if n},
    }


def seed_owner(owner: dict, *, report: bool = True, on_stage=None) -> int:
    """The CLI's owner seed (`--owner-email` / `--owner-user-id`); returns the
    rich copy's rows created. `run_owner_seed` is the same seed returning the
    whole SeedResult; see it for the rules."""
    h.reset_counts()
    run_owner_seed(owner, report=report, on_stage=on_stage)
    return sum(h.counts[name]["created"] for name in _SUMMARY_ORDER if name in h.counts)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Seed realistic data into a local Supabase stack.")
    owner_group = parser.add_mutually_exclusive_group()
    owner_group.add_argument("--owner-email", help="Email of an existing local Google account")
    owner_group.add_argument("--owner-user-id", help="ID of an existing local account")
    # Programmatic callers (integration/reset fixtures) retain the no-flag seed.
    args = parser.parse_args(argv if argv is not None else [])
    _guard_local()
    # Abort unless ENCRYPTION_KEY opens this database's key canary
    # (services/encryption_canary.py): a wrong key writes unreadable rows.
    # A fresh local database is seeded before any backend boots, so an empty
    # canary is seeded here, as the first boot would.
    abort_unless_key_verified("db.seed_local_rich", allow_seed=True)
    h.reset_counts()
    if args.owner_email is None and args.owner_user_id is None:
        _seed_dataset()
        # Global config, not per-user data: the owner seed leaves flags alone.
        seed_feature_flags()
        # The deterministic loop QA users/assets belong only to the shared
        # test fixture, never to a signed-in developer's owner dataset.
        seed_learning_loop()
        # Fixture-only like the loop users: an owner's account gets no plan.
        seed_plans()
        h.print_summary(_SUMMARY_ORDER, "Seed summary (rich local dataset):")
        return

    from db.seed_local_owner import resolve_owner

    try:
        owner = resolve_owner(email=args.owner_email, user_id=args.owner_user_id)
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
    seed_owner(owner)


if __name__ == "__main__":
    main(sys.argv[1:])
