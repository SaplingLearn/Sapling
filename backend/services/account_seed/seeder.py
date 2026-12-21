"""Seed one existing account with a realistic semester for a chosen major.

Admin-triggered (``POST /api/admin/accounts/{user_id}/seed``) on every
environment, prod included — see
docs/superpowers/specs/2026-11-08-admin-account-tools-design.md.

Shape of a run:

1. Validate the major (``UnknownMajor``) and that a live (not soft-deleted)
   ``users`` row exists (``UnknownAccount``), and resolve the current term
   (``NoCurrentTerm``) — all BEFORE anything is written, so a request that
   cannot succeed changes nothing.
2. Wipe the account's academic/study data (``services/account_wipe.py``).
   Re-seeding replaces, never stacks.
3. Resolve each pack course in the catalog by ``course_code`` (creating the
   ``courses`` row only when a bare stack lacks it) and its offering in the
   current term.
4. Build every row in memory (pure: ``build_rows``; the study layer is
   ``study_rows.py``, the course outline ``outline.py``, dates and times
   ``context.SeedClock``: nothing after the moment of the seed except due
   dates), then insert them one batch per table in FK order.
5. Store each course outline (``topic_checklists``) under the hash of the
   evidence just written, as the app computes it, so the Study hub never
   regenerates it with the model.

The run reports the stage it is on (``stages.STAGES``: prepare, wipe,
courses, coursework, study, finish) through ``on_stage``.

Not atomic — PostgREST has no transactions. Because step 2 always runs first,
re-running after a mid-way failure converges on the same end state.

No LLM calls and no fixed ids: content is the static pack, ids are uuid4, so
the same account can be seeded again (or another account seeded alongside).
Every 🔒 column is encrypted here with the environment's own key.
"""
from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import TYPE_CHECKING

from learning.bkt import tier_for
from db.connection import table
from services.academics import clear_academics_caches, current_term, resolve_offering
from services.account_bundle import account_exists
from services.account_seed import study_rows
from services.account_seed.context import CourseRows, SeedClock, midday
from services.account_seed.outline import outline_rows
from services.account_seed.quiz_v2_rows import quiz_v2_rows
from services.account_seed.sources import is_upcoming
from services.account_seed.stages import OnStage, StageReporter
from services.account_wipe import wipe_account_data
from services.auth_guard import clear_account_state_cache
from services.encryption import bind, encrypt_if_present, encrypt_json
from services.growth import level_for_xp

if TYPE_CHECKING:
    from services.account_seed.schema import Course, MajorPack

logger = logging.getLogger(__name__)

#: The fallback school for a catalog course a bare stack lacks, used only when
#: no ``courses`` row exists at all to borrow a school from.
SAMPLE_SCHOOL_SLUG = "sapling-sample"
SAMPLE_SCHOOL_NAME = "Sapling Sample University"

#: Tables in insert (FK) order. Documents go before enrollments so the
#: syllabus document can be the enrollment's ``syllabus_doc_id``.
INSERT_ORDER = (
    "documents",
    "enrollments",
    "gradebook_categories",
    "assignments",
    "graph_nodes",
    "graph_edges",
    "node_mastery_events",
    "notes",
    "note_concepts",
    "flashcards",
    "flashcard_sets",
    "study_guides",
    "quiz_attempts",
    "quiz_responses",
    "quiz_context",
    # Quiz v2 (docs/design/quiz-v2.md §3), only for a pack course that declares
    # `quiz_v2`. learner_state is what makes a concept "due"; every v2
    # table is wiped by `account_wipe` first, so re-seeding replaces. No
    # quiz_v2_item_events: the table's id column is bigint under one migration
    # and text under the other (see quiz_v2_rows.py), and no frame reads it.
    "learner_state",
    "quiz_v2_sessions",
    "quiz_v2_items",
    "quiz_v2_item_responses",
    "sessions",
    "messages",
    "xp_events",
)


class UnknownMajor(ValueError):
    """No pack for the requested major (raised before anything is written)."""


class UnknownAccount(LookupError):
    """No live (non-deleted) account with this id (raised before anything is written)."""


class NoCurrentTerm(RuntimeError):
    """The environment has no current term (raised before anything is written)."""


def packs() -> dict[str, MajorPack]:
    """The registry of major packs (lazy: the pack modules are heavy, static
    content and only the admin tools need them)."""
    from services.account_seed.packs import PACKS

    return PACKS


# ── helpers ──────────────────────────────────────────────────────────────────


def _new_id() -> str:
    return str(uuid.uuid4())


def _points(value: float) -> str:
    """``100.0`` -> ``"100"``: the string the 🔒 points columns hold."""
    return f"{value:g}"


def _utc_now() -> datetime:
    # UTC calendar days, as streak_service and the XP ledger use.
    return datetime.now(timezone.utc)


@dataclass(frozen=True)
class ResolvedCourse:
    course_id: str  # abstract catalog course (the graph's key)
    offering_id: str  # current-term offering (enrollment / class artifacts)
    name: str  # catalog course_name (the graph's subject label)


# ── catalog resolution ───────────────────────────────────────────────────────


def _fallback_school_id() -> str:
    rows = table("courses").select(
        "school_id", filters={"school_id": "not.is.null"}, limit=1,
    ) or []
    if rows and rows[0].get("school_id"):
        return rows[0]["school_id"]
    school = table("schools").upsert(
        {"name": SAMPLE_SCHOOL_NAME, "slug": SAMPLE_SCHOOL_SLUG}, on_conflict="slug",
    ) or []
    if school and school[0].get("id"):
        return school[0]["id"]
    rows = table("schools").select("id", filters={"slug": f"eq.{SAMPLE_SCHOOL_SLUG}"}, limit=1)
    if not rows:
        raise RuntimeError("could not resolve a school for the sample course")
    return rows[0]["id"]


def _resolve_course(course: Course, term_id: str) -> tuple[ResolvedCourse, bool]:
    """(resolved course, created_catalog_row). Catalog first; a missing code
    (a bare local stack without the pulled catalog) gets one ``courses`` row
    so seeding never fails for lack of catalog."""
    rows = table("courses").select(
        "id,course_name",
        # Catalog courses only: a code a student typed is theirs alone.
        filters={"course_code": f"eq.{course.code}", "owner_user_id": "is.null"},
        order="created_at.asc",
        limit=1,
    ) or []
    created = False
    if rows:
        course_id, name = rows[0]["id"], rows[0].get("course_name") or course.name
    else:
        made = table("courses").upsert(
            {
                "school_id": _fallback_school_id(),
                "course_code": course.code,
                "course_name": course.name,
                "department": course.department,
                "credits": course.credits,
            },
            on_conflict="school_id,course_code",
        ) or []
        if not made or not made[0].get("id"):
            raise RuntimeError(f"could not create catalog course {course.code}")
        course_id, name, created = made[0]["id"], course.name, True
    offering_id = resolve_offering(course_id, term_id, create=True)
    if not offering_id:
        raise RuntimeError(f"could not resolve an offering for {course.code}")
    return ResolvedCourse(course_id=course_id, offering_id=offering_id, name=name), created


# ── row building (pure) ──────────────────────────────────────────────────────


def _document_rows(c: CourseRows) -> str | None:
    """The course's documents; returns the syllabus's id (the enrollment's
    ``syllabus_doc_id``)."""
    syllabus_doc_id = None
    for i, doc in enumerate(c.course.documents):
        doc_id = _new_id()
        c.doc_ids[doc.file_name] = doc_id
        if doc.category == "syllabus" and syllabus_doc_id is None:
            syllabus_doc_id = doc_id
        day = c.clock.in_term(1 + i * 9)
        stamp = c.clock.at(day, 10 + i)
        c.rows["documents"].append({
            "id": doc_id,
            "user_id": c.user_id,
            "offering_id": c.offering_id,
            "file_name": doc.file_name,
            "category": doc.category,
            "summary": encrypt_if_present(doc.summary, bind=bind("documents", "summary", doc_id)),
            "concept_notes": encrypt_json([n.model_dump() for n in doc.concept_notes],
                                          bind=bind("documents", "concept_notes", doc_id)),
            "extracted_text": encrypt_if_present(
                doc.extracted_text, bind=bind("documents", "extracted_text", doc_id)),
            # The sweeper indexes these PRIVATELY: personal_notes at full
            # confidence can never enter a class pool (chunk_visibility).
            "index_status": "pending",
            "index_attempts": 0,
            "shareability": "personal_notes",
            "shareability_confidence": 1.0,
            "created_at": stamp,
            "processed_at": stamp,
        })
        c.activity.append(("document_uploaded", "document", doc_id, day))
    return syllabus_doc_id


def _enrollment_rows(c: CourseRows, syllabus_doc_id: str | None) -> None:
    c.enrollment_id = _new_id()
    c.rows["enrollments"].append({
        "id": c.enrollment_id,
        "user_id": c.user_id,
        "offering_id": c.offering_id,
        "color": c.course.color,
        "nickname": c.course.nickname,
        "syllabus_doc_id": syllabus_doc_id,
    })


def _gradebook_rows(c: CourseRows) -> None:
    """Categories, then assignments: graded only once past due."""
    category_ids: dict[str, str] = {}
    for order, cat in enumerate(c.course.categories):
        cat_id = _new_id()
        category_ids[cat.name] = cat_id
        c.rows["gradebook_categories"].append({
            "id": cat_id,
            "enrollment_id": c.enrollment_id,
            "name": cat.name,
            "weight": cat.weight,
            "drop_lowest": cat.drop_lowest,
            "sort_order": order,
        })
    for a in c.course.assignments:
        asg_id = _new_id()
        c.assignment_ids[a.title] = asg_id
        due = c.clock.due(a)
        graded = a.points_earned is not None and due < c.clock.today
        c.rows["assignments"].append({
            "id": asg_id,
            "enrollment_id": c.enrollment_id,
            "category_id": category_ids[a.category],
            "title": a.title,
            "due_date": due.isoformat(),
            "assignment_type": a.type,
            "source": "syllabus",
            "points_possible": encrypt_if_present(
                _points(a.points_possible), bind=bind("assignments", "points_possible", asg_id)),
            "points_earned": encrypt_if_present(
                _points(a.points_earned), bind=bind("assignments", "points_earned", asg_id),
            ) if graded and a.points_earned is not None else None,
        })
        if a.is_midterm:
            c.midterm = (asg_id, a.title, due)


def _graph_rows(c: CourseRows) -> None:
    """The knowledge graph on the ABSTRACT course (mastery is cumulative)."""
    clock = c.clock
    for i, concept in enumerate(c.course.concepts):
        node_id = _new_id()
        c.node_ids[concept.name] = node_id
        studied = concept.mastery > 0
        c.rows["graph_nodes"].append({
            "id": node_id,
            "user_id": c.user_id,
            "course_id": c.course_id,
            "concept_name": concept.name,
            "subject": c.name,
            "mastery_score": concept.mastery,
            "mastery_tier": tier_for(concept.mastery),
            # times_studied = 0 is how the app tells "never studied" apart
            # from "studied, still below the struggling floor".
            "times_studied": (1 + round(concept.mastery * 6)) if studied else 0,
            "last_studied_at": clock.at(clock.past(1 + (i * 3) % 14), 19) if studied else None,
        })
    for e in c.course.edges:
        c.rows["graph_edges"].append({
            "id": _new_id(),
            "user_id": c.user_id,
            "source_node_id": c.node_ids[e.source],
            "target_node_id": c.node_ids[e.target],
            "relationship_type": e.relationship,
            "strength": e.strength,
        })
    for i, m in enumerate(c.course.mastery_events):
        c.rows["node_mastery_events"].append({
            "id": _new_id(),
            "node_id": c.node_ids[m.concept],
            "delta": m.delta,
            "reason": m.reason,
            "created_at": clock.at(clock.past(2 + i * 4), 18),
        })


def _note_rows(c: CourseRows) -> None:
    """Notes, with their concept links."""
    for i, note in enumerate(c.course.notes):
        note_id = _new_id()
        day = c.clock.in_term(4 + i * 11)
        c.rows["notes"].append({
            "id": note_id,
            "user_id": c.user_id,
            "offering_id": c.offering_id,
            "title": encrypt_if_present(note.title, bind=bind("notes", "title", note_id)),
            "body": encrypt_if_present(note.body, bind=bind("notes", "body", note_id)),
            "tags": list(note.tags),
            "created_at": c.clock.at(day, 20),
            "updated_at": c.clock.at(day, 20, 30),
        })
        for concept_name in note.concepts:
            c.rows["note_concepts"].append({
                "note_id": note_id,
                "concept_node_id": c.node_ids[concept_name],
            })
        c.activity.append(("note_created", "note", note_id, day))


def _course_rows(c: CourseRows) -> None:
    """Append one course's rows, in the order later builders need ids from
    earlier ones (the enrollment needs the syllabus, the guide the midterm,
    the outline the documents, exams and concepts)."""
    _enrollment_rows(c, _document_rows(c))
    _gradebook_rows(c)
    _graph_rows(c)
    # Quiz v2 sessions, items, answers and the learner state behind "due".
    quiz_v2_rows(
        c.user_id, c.course, course_id=c.course_id, node_ids=c.node_ids, doc_ids=c.doc_ids,
        today=c.clock.today, rows=c.rows,
    )
    _note_rows(c)
    study_rows.flashcard_rows(c)
    study_rows.card_set_rows(c)
    study_rows.study_guide_rows(c)
    study_rows.quiz_rows(c)
    study_rows.tutor_rows(c)
    outline_rows(c)


#: Amounts mirror the xp_rules seed (20260731193214_gamification.sql); the
#: ledger rows are what /activity and the XP achievements sum.
_XP_AMOUNTS = {
    "quiz_completed": 30,
    "session_completed": 25,
    "document_uploaded": 15,
    "note_created": 10,
}
_DAILY_RULE = "daily_goal_met"


def _xp_rows(
    user_id: str,
    activity: list[tuple[str, str, str, date]],
    *,
    total_xp: int,
    streak_days: int,
    clock: SeedClock,
) -> list[dict]:
    """XP ledger rows summing to exactly ``total_xp``: one per seeded activity
    (until the budget runs out), the rest as daily-goal events over the
    streak's days so the activity chart agrees with the streak."""
    out: list[dict] = []
    spent = 0
    for n, (rule, source_type, source_id, day) in enumerate(sorted(activity, key=lambda a: a[3])):
        amount = _XP_AMOUNTS[rule]
        if spent + amount > total_xp:
            break
        spent += amount
        out.append({
            "id": _new_id(),
            "user_id": user_id,
            "rule_key": rule,
            "amount": amount,
            "source_type": source_type,
            "source_id": source_id,
            "idempotency_key": f"seed:{user_id}:{rule}:{n}",
            "created_at": clock.at(day, 21),
        })
    remaining = total_xp - spent
    days = max(1, streak_days)
    for k in range(days):
        amount = remaining // days + (remaining % days if k == days - 1 else 0)
        if amount <= 0:
            continue
        out.append({
            "id": _new_id(),
            "user_id": user_id,
            "rule_key": _DAILY_RULE,
            "amount": amount,
            "source_type": None,
            "source_id": None,
            "idempotency_key": f"seed:{user_id}:{_DAILY_RULE}:{k}",
            "created_at": clock.at(clock.past(k), 22),
        })
    return out


def build_rows(
    user_id: str,
    pack: MajorPack,
    resolved: list[ResolvedCourse],
    *,
    term_start: date,
    today: date,
    now: datetime | None = None,
) -> dict[str, list[dict]]:
    """Every row the seed writes, per table — no I/O. ``now`` is the moment
    of the seed (default: ``today`` at 18:00 UTC); nothing is dated after it
    except due dates. ``topic_checklists`` rows come back without their
    ``input_hash``, which needs the written evidence (``seed_account``)."""
    clock = SeedClock(today=today, now=now or midday(today), term_start=term_start)
    rows: dict[str, list[dict]] = {name: [] for name in (*INSERT_ORDER, "topic_checklists")}
    activity: list[tuple[str, str, str, date]] = []
    for course, rc in zip(pack.courses, resolved, strict=True):
        _course_rows(CourseRows(
            user_id=user_id, course=course, course_id=rc.course_id, offering_id=rc.offering_id,
            name=rc.name, clock=clock, rows=rows, activity=activity,
        ))
    rows["xp_events"] = _xp_rows(
        user_id, activity,
        total_xp=pack.total_xp, streak_days=pack.streak_days, clock=clock,
    )
    return rows


def pack_contents(
    pack: MajorPack, *, today: date | None = None, term_start: date | None = None,
) -> dict[str, int]:
    """What seeding ``pack`` on ``today`` writes, by the SeedSource ``contents``
    keys (docs/design/seed-unification.md §1), every key present.

    Counted from the pack with the builder's own rules, and pinned against
    ``build_rows``' output for every pack by ``tests/test_seed_sources.py``.
    ``upcoming`` = assignments due in the next ``UPCOMING_DAYS``. Only an
    assignment dated from the term's start (``due_offset_days``) needs
    ``term_start``; without it such an assignment is not counted upcoming.
    """
    today = today or _utc_now().date()
    clock = SeedClock(today=today, now=midday(today), term_start=term_start or today)
    courses = pack.courses
    return {
        "concepts": sum(len(c.concepts) for c in courses),
        "documents": sum(len(c.documents) for c in courses),
        "assignments": sum(len(c.assignments) for c in courses),
        "flashcards": sum(len(c.flashcards) for c in courses),
        "flashcard_sets": sum(len(c.card_sets) for c in courses),
        "quizzes": sum(len(c.quizzes) + (len(c.quiz_v2.sessions) if c.quiz_v2 else 0)
                       for c in courses),
        "study_guides": sum(1 for c in courses if any(a.is_midterm for a in c.assignments)),
        "tutor_sessions": sum(len(c.tutor_sessions) for c in courses),
        "upcoming": sum(
            is_upcoming(clock.due(a), today)
            for c in courses for a in c.assignments
            if a.due_in_days is not None or term_start is not None
        ),
    }


# ── entry point ──────────────────────────────────────────────────────────────


#: The stage a run is on when it first writes a table (docs/design/
#: seed-unification.md §3). Documents go in with the enrollments because the
#: syllabus is the enrollment's ``syllabus_doc_id``.
_STAGE_OF_TABLE = {
    "documents": "courses",
    "enrollments": "courses",
    "gradebook_categories": "coursework",
    "assignments": "coursework",
    "graph_nodes": "coursework",
    "graph_edges": "coursework",
    "node_mastery_events": "coursework",
    "notes": "coursework",
    "note_concepts": "coursework",
}


def _outline_hash(user_id: str, course_id: str, enrollment_id: str, offering_id: str) -> str:
    """The hash of the course outline's evidence as the app computes it NOW
    (``topic_checklist_service.build_snapshot``): stored with the seeded
    outline, it makes the Study hub treat that outline as current instead of
    regenerating it with the model. Read after the documents, exams and
    concepts are written: they are the evidence."""
    # Imported here: the outline service pulls in the agents package, which
    # only a seed run needs.
    from services.topic_checklist_service import build_snapshot

    course = table("courses").select(
        "id,course_code,course_name,description,owner_user_id",
        filters={"id": f"eq.{course_id}"}, limit=1,
    )[0]
    scope = {"course": course, "enrollment_id": enrollment_id, "offering_id": offering_id}
    return build_snapshot(user_id, scope)["hash"]


def _write_outlines(user_id: str, rows: dict[str, list[dict]],
                    resolved: list[ResolvedCourse]) -> dict[str, int]:
    """Stamp each outline with its evidence hash, then write them."""
    outlines = rows["topic_checklists"]
    if not outlines:
        return {}
    offering_of = {e["id"]: e["offering_id"] for e in rows["enrollments"]}
    course_of = {rc.offering_id: rc.course_id for rc in resolved}
    for row in outlines:
        offering_id = offering_of[row["enrollment_id"]]
        row["input_hash"] = _outline_hash(
            user_id, course_of[offering_id], row["enrollment_id"], offering_id)
    table("topic_checklists").insert([
        {"enrollment_id": row["enrollment_id"], "input_hash": row["input_hash"],
         "content": row["content"], "generated_at": row["generated_at"]}
        for row in outlines
    ])
    return {"topic_checklists": len(outlines)}


def _prepare(user_id: str, major: str, today: date) -> tuple[MajorPack, str, date]:
    """(pack, term id, term start), or the refusal — before anything is written."""
    try:
        pack = packs()[major]
    except KeyError:
        raise UnknownMajor(f"unknown major {major!r}") from None
    if not account_exists(user_id):
        raise UnknownAccount(f"user {user_id!r} not found")
    term = current_term(today)
    if not term:
        raise NoCurrentTerm("no current term is configured; cannot place seeded courses")
    return pack, term["id"], date.fromisoformat(str(term["start_date"])[:10])


def _finish_account(user_id: str, pack: MajorPack, rows: dict[str, list[dict]], today: date) -> None:
    total_xp = sum(r["amount"] for r in rows["xp_events"])
    table("users").update(
        {
            "onboarding_completed": True,
            "total_xp": total_xp,
            "level": level_for_xp(total_xp),
            "streak_count": pack.streak_days,
            "longest_streak": max(pack.streak_days, (pack.streak_days * 3 + 1) // 2),
            "last_active_date": today.isoformat(),
        },
        filters={"id": f"eq.{user_id}"},
    )
    table("user_profiles").upsert(
        {"user_id": user_id, "majors": [pack.label], "year": pack.year},
        on_conflict="user_id",
    )


def seed_account(
    user_id: str, major: str, *, today: date | None = None, on_stage: OnStage | None = None,
) -> dict:
    """Wipe ``user_id``'s study data, then seed a semester of ``major``.

    Returns the SeedResult (docs/design/seed-unification.md §2) plus ``major``
    for older callers: ``{"source", "major", "wiped": {table: n},
    "created": {table: n}}``. ``on_stage`` is told each stage as the run
    reaches it (``stages.STAGES``; a broken callback never fails the seed).
    Raises ``UnknownMajor`` (a ``ValueError``), ``UnknownAccount`` (a
    ``LookupError``; soft-deleted accounts count as unknown) or
    ``NoCurrentTerm`` (a ``RuntimeError``) — each BEFORE the wipe. Anything
    raised after the wipe (e.g. ``AccountWipeIncomplete``) leaves a partly
    seeded account that a re-run converges.
    """
    stage = StageReporter(on_stage)
    stage("prepare")
    now = _utc_now()
    if today is not None and today != now.date():
        now = midday(today)  # a seed for another day: that day's evening
    today = now.date()
    pack, term_id, term_start = _prepare(user_id, major, today)

    stage("wipe")
    wiped = wipe_account_data(user_id)

    stage("courses")
    resolved: list[ResolvedCourse] = []
    made_courses = 0
    for course in pack.courses:
        rc, made = _resolve_course(course, term_id)
        resolved.append(rc)
        made_courses += made

    # A pack's quiz v2 sessions are seeded like the rest of its study data.
    # That includes learner_state rows no answer produced: the seed is the one
    # writer of that table besides the evidence transaction, because a concept
    # can only be made "due" by backdating its last review. A seed replaces an
    # account's study data wholesale, so this is the same act as the rest.
    rows = build_rows(user_id, pack, resolved, term_start=term_start, today=today, now=now)
    created = {"courses": made_courses} if made_courses else {}
    for name in INSERT_ORDER:
        stage(_STAGE_OF_TABLE.get(name, "study"))
        if rows[name]:
            table(name).insert(rows[name])
            created[name] = len(rows[name])
    created |= _write_outlines(user_id, rows, resolved)

    stage("finish")
    _finish_account(user_id, pack, rows, today)
    clear_account_state_cache(user_id)
    if made_courses:
        clear_academics_caches()

    logger.info(
        "account seed: user=%s major=%s term=%s created=%d rows wiped=%d rows",
        user_id, major, term_id, sum(created.values()), sum(wiped.values()),
    )
    return {"source": major, "major": major, "wiped": wiped, "created": created}
