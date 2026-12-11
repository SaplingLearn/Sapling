"""What each lens found, computed once on the server (spec 7.2, 8.3).

``build_lenses`` answers the three lenses' lists and counts from the model the
map itself is built from, so the panel's subtitle, the rows, the hub badges and
the concepts lit on the map can never disagree with each other.

Pure: no I/O. ``map.py`` hands in the model, the exams and whatever is stored
(the plan, the bridges).
"""

from __future__ import annotations

from .exams import Exam, exam_slips
from .forecast import at_risk, project
from .model import Concept, GraphModel

#: Rows the lens result shows; the hub badges and the subtitle count all.
LENS_ROWS = 3


def ready_order(model: GraphModel, plan_ids: list[str] | None = None) -> list[str]:
    """The Ready now list: plan items first (in the order they were added),
    then the ready concepts by how many concepts they unlock, then by mastery.

    "Unlock" counts the concepts further along that are not mastered yet
    (``down``): mastered ones are not waiting on anything.
    """
    planned = [i for i in (plan_ids or []) if i in model.concepts]
    seen = set(planned)
    ready = sorted(
        (c for c in model.concepts.values() if c.ready and c.id not in seen),
        key=lambda c: (-c.down, -c.desc, -c.p, c.id),
    )
    return planned + [c.id for c in ready]


def _exam_lens(model: GraphModel, exam: Exam) -> dict:
    covered: list[Concept] = [
        model.concepts[i] for i in exam.concept_ids if i in model.concepts
    ]
    return {
        "id": exam.id,
        #: Drawn as Fading while this exam is picked (7.1), and what the hub
        #: badge counts as "slipping".
        "at_risk": [c.id for c in covered if at_risk(c, exam.days)],
        #: Mastery on the exam's day if nothing is studied, per covered concept.
        "then": {c.id: round(project(c, exam.days), 4) for c in covered},
        "rows": [
            {"concept_id": r.concept.id, "now": round(r.now, 4), "then": round(r.then, 4)}
            for r in exam_slips(model, exam, LENS_ROWS)
        ],
    }


def concept_slips(model: GraphModel, exams: list[Exam]) -> dict[str, dict]:
    """Per concept, its forecast for the soonest exam that covers it."""
    out: dict[str, dict] = {}
    for exam in sorted(exams, key=lambda e: (e.days, e.id)):
        for concept_id in exam.concept_ids:
            c = model.concepts.get(concept_id)
            if c is None or concept_id in out:
                continue
            out[concept_id] = {
                "exam_id": exam.id,
                "then": round(project(c, exam.days), 4),
                "at_risk": at_risk(c, exam.days),
            }
    return out


def build_lenses(
    model: GraphModel,
    exams: list[Exam],
    plan_ids: list[str] | None = None,
    bridge_count: int = 0,
) -> dict:
    ready = ready_order(model, plan_ids)
    # The counts are of what is ready: a planned concept that still waits on
    # something is in the list (it is the student's plan), not in the count.
    by_course: dict[str, int] = {}
    ready_count = 0
    for concept_id in ready:
        concept = model.concepts[concept_id]
        if not concept.ready:
            continue
        ready_count += 1
        by_course[concept.course_id] = by_course.get(concept.course_id, 0) + 1
    per_exam = [_exam_lens(model, e) for e in exams]
    slipping = {i for x in per_exam for i in x["at_risk"]}
    return {
        "ready": {"ids": ready, "count": ready_count, "by_course": by_course},
        "exam": {"count": len(slipping), "exams": per_exam},
        "bridges": {"count": bridge_count},
    }
