"""What a plan can be for: the course's exams and assignments still ahead,
with the concepts each covers, then the whole course and the student's own pick.

The exams and assignments are the ones the study guides' scope picker lists
(``services/study_guides/scopes.py``: the student's enrollment's
``assignments`` rows, exam or assignment by ``exam_proximity.is_exam``). The
concepts an item covers are the ones the Study hub's readiness band reads:
``services/assessment_links.py``'s map, which the topic checklist serves as
``assessment_concepts`` (the course outline's links by concept id, else the
concepts the item's title names, else for an exam the calendar: a final the
whole course, another exam what was added since the exam before it). An item
nothing links covers no concepts; the student picks them.

A target's title and date are copied into the plan when it is made, so a
later syllabus change does not move the plan.
"""
from __future__ import annotations

from datetime import date

from fastapi import HTTPException

from db.connection import table
from models.plans import CONCEPTS_MAX, CUSTOM_CONCEPTS_MAX, NOTE_MAX
from services import topic_checklist_service
from services.exam_proximity import is_exam
from services.plans.beliefs import CourseGraph
from services.plans.errors import PlanInvalid

#: Far above a real class's exams and assignments; it only bounds the read.
MAX_ASSIGNMENTS = 200
#: No id of ours is longer; a longer one names nothing and never reaches a query.
MAX_ID_CHARS = 100

COURSE_TITLE = "Whole course"
CUSTOM_TITLE = "My own pick"

#: New plan's pre-filled choices and its toggles (docs/design/tutor-plans-backend.md).
DEFAULT_SESSION_COUNT = 4
SESSION_COUNTS = [3, 4, 5, 6]

_ASSIGNMENT_COLUMNS = "id,title,due_date,assignment_type"


def enrollment_id(user_id: str, course_id: str) -> str | None:
    """The student's enrollment in the course (the current term's, else their
    latest), resolved as the Study hub's outline resolves it; None when they
    are not enrolled (their plans then offer the course and their own pick)."""
    try:
        return topic_checklist_service.resolve_scope(user_id, course_id, None)["enrollment_id"]
    except HTTPException as exc:
        if exc.status_code == 404:
            return None
        raise


def _iso_day(value) -> str | None:
    return str(value)[:10] if value else None


def _target(row: dict, links: dict[str, list[str]]) -> dict:
    return {
        "kind": "exam" if is_exam(row) else "assignment",
        "ref_id": row["id"],
        "title": row.get("title") or "",
        "date": _iso_day(row.get("due_date")),
        "concept_ids": list(links.get(row["id"], [])),
    }


def _upcoming_rows(enrollment: str, today: date) -> list[dict]:
    """The enrollment's exams and assignments due today or later, soonest first."""
    return table("assignments").select(
        _ASSIGNMENT_COLUMNS,
        filters={"enrollment_id": f"eq.{enrollment}", "due_date": f"gte.{today.isoformat()}"},
        order="due_date.asc,title.asc",
        limit=MAX_ASSIGNMENTS,
    ) or []


def _one_row(enrollment: str, ref_id: str) -> dict | None:
    rows = table("assignments").select(
        _ASSIGNMENT_COLUMNS,
        filters={"enrollment_id": f"eq.{enrollment}", "id": f"eq.{ref_id}"},
        limit=1,
    ) or []
    return rows[0] if rows else None


def concept_links(user_id: str, course_id: str, enrollment: str, graph: CourseGraph) -> dict[str, list[str]]:
    """assignment id -> the course concepts it covers, in course order: the
    Study hub's map (``topic_checklist_service.assessment_concepts``), kept to
    the plan's graph."""
    links = topic_checklist_service.assessment_concepts(user_id, course_id, enrollment)
    return {a: [n for n in graph.order if n in set(ids)] for a, ids in links.items()}


def course_target(graph: CourseGraph) -> dict:
    return {"kind": "course", "ref_id": None, "title": COURSE_TITLE, "date": None, "concept_ids": list(graph.order)}


def custom_target() -> dict:
    return {"kind": "custom", "ref_id": None, "title": CUSTOM_TITLE, "date": None, "concept_ids": []}


def _default_index(targets: list[dict]) -> int:
    for kind in ("exam", "assignment"):
        for i, target in enumerate(targets):
            if target["kind"] == kind:
                return i
    return next(i for i, t in enumerate(targets) if t["kind"] == "course")


def plan_options(user_id: str, course_id: str, graph: CourseGraph, today: date) -> dict:
    """``PlanOptions``: the exams and assignments still ahead (soonest
    first), then Whole course and My own pick, with New plan's defaults."""
    enrollment = enrollment_id(user_id, course_id)
    items: list[dict] = []
    if enrollment:
        rows = _upcoming_rows(enrollment, today)
        links = concept_links(user_id, course_id, enrollment, graph) if rows else {}
        items = [_target(row, links) for row in rows if row.get("id")]
    targets = [*items, course_target(graph), custom_target()]
    default = _default_index(targets)
    return {
        "targets": targets,
        "default_index": default,
        "defaults": {
            "session_count": DEFAULT_SESSION_COUNT,
            "check_in": True,
            "practice_exam": targets[default]["kind"] == "exam",
        },
        "session_counts": list(SESSION_COUNTS),
        "concepts_max": CONCEPTS_MAX,
        "custom_concepts_max": CUSTOM_CONCEPTS_MAX,
        "note_max": NOTE_MAX,
    }


def resolve_target(user_id: str, course_id: str, kind: str, ref_id: str | None, graph: CourseGraph) -> dict:
    """The ``PlanTarget`` a draft names, read back now. ``PlanInvalid`` when
    the kind and the id disagree, and when the exam or assignment is not in
    the student's enrollment (a target that does not exist is an invalid
    choice, as ``errors.PlanInvalid`` defines it). Between ``exam`` and
    ``assignment`` the row decides, as the study guides' ``ascope_of`` does."""
    if kind in ("course", "custom"):
        if ref_id:
            raise PlanInvalid("A plan for the whole course or your own pick is not for one exam or assignment.")
        return course_target(graph) if kind == "course" else custom_target()
    if kind not in ("exam", "assignment"):
        raise PlanInvalid("Pick what this plan is for.")
    if not ref_id:
        raise PlanInvalid("Pick the exam or assignment this plan is for.")
    enrollment = enrollment_id(user_id, course_id) if len(ref_id) <= MAX_ID_CHARS else None
    row = _one_row(enrollment, ref_id) if enrollment else None
    if row is None or not enrollment:
        raise PlanInvalid("That exam or assignment was not found. Pick another one.")
    return _target(row, concept_links(user_id, course_id, enrollment, graph))
