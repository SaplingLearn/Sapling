"""The By exam day lens: for an upcoming exam, which concepts slip the most
before it if nothing is studied.

Exams come from ``assignments``, read with ``exam_proximity.is_exam_strict``
(the stored type is ``exam``, or the title says exam / midterm / final) and
matched to a course by ``course_id``, else by name.

**Coverage.** Where the course has a topic checklist, an exam covers the
concepts whose topic lists it in ``assessment_ids``
(``topic_checklist_service.present`` → ``node_id``), and says so with
``coverage: "topics"``. Where there is no checklist — or it links no concept to
this exam — the exam falls back to the whole course, flagged
``coverage: "course"`` so the UI can caveat it (owner decision, build spec 7.3).
The fallback is deliberate: hiding the lens would make the feature vanish for
courses without a checklist, with nothing said to the student.

Reading the checklist is I/O, so it is done in ``map.py`` and handed in here as
``coverage_by_exam``; this module stays pure.

Ported from ``frontend/src/lib/graphMode/exams.ts``.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from services.exam_proximity import is_exam_strict

from .forecast import TRACK_MIN, project
from .model import Concept, GraphModel

#: What an exam's concept list was built from.
Coverage = str  # "topics" | "course"

#: A slip smaller than this is not worth a row.
MIN_SLIP = 0.02


@dataclass
class Exam:
    id: str
    title: str
    course_id: str
    #: Local due date.
    due: date
    #: Whole days from today; 0 = today.
    days: int
    #: Concepts this exam covers.
    concept_ids: list[str]
    #: Whether that list came from the checklist or the whole course.
    coverage: Coverage


def _parse_due(value: str) -> date | None:
    """A ``YYYY-MM-DD`` due date is a local calendar day, not UTC midnight."""
    if not value:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        pass
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone().date()
    except (TypeError, ValueError):
        return None


def _course_for(assignment: dict, courses: list[dict]) -> str | None:
    """By ``course_id`` where the row has one, else by course name."""
    if assignment.get("course_id"):
        for c in courses:
            if c.get("course_id") == assignment["course_id"]:
                return c["course_id"]
        return None
    for c in courses:
        if c.get("course_name") and c["course_name"] == assignment.get("course_name"):
            return c["course_id"]
    return None


def exams_from(
    assignments: list[dict],
    courses: list[dict],
    model: GraphModel,
    coverage_by_exam: dict[str, set[str]] | None = None,
    now: datetime | None = None,
) -> list[Exam]:
    """Every upcoming exam, soonest first, each with the concepts it covers."""
    today = (now or datetime.now()).date()
    linked = coverage_by_exam or {}
    out: list[Exam] = []
    for a in assignments:
        if not a.get("due_date") or not is_exam_strict(a):
            continue
        due = _parse_due(a["due_date"])
        course_id = _course_for(a, courses)
        if due is None or course_id is None:
            continue
        days = (due - today).days
        if days < 0:
            continue
        from_checklist = {
            cid for cid in linked.get(a["id"], set()) if cid in model.concepts
        }
        if from_checklist:
            concept_ids = sorted(from_checklist)
            coverage = "topics"
        else:
            concept_ids = sorted(
                c.id for c in model.concepts.values() if c.course_id == course_id
            )
            coverage = "course"
        out.append(
            Exam(
                id=a["id"],
                title=a.get("title") or "",
                course_id=course_id,
                due=due,
                days=days,
                concept_ids=concept_ids,
                coverage=coverage,
            )
        )
    out.sort(key=lambda e: (e.days, e.title))
    return out


@dataclass
class ExamRow:
    concept: Concept
    now: float
    then: float


def exam_slips(model: GraphModel, exam: Exam, limit: int = 3) -> list[ExamRow]:
    """The concepts on ``exam`` that lose the most before it, biggest first."""
    rows: list[ExamRow] = []
    for concept_id in exam.concept_ids:
        c = model.concepts.get(concept_id)
        if c is None or c.p < TRACK_MIN:
            continue
        then = project(c, exam.days)
        if c.p - then >= MIN_SLIP:
            rows.append(ExamRow(concept=c, now=c.p, then=then))
    rows.sort(key=lambda r: -(r.now - r.then))
    return rows[:limit]
