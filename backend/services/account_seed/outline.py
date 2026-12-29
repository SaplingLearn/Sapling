"""The seeded course outline (``topic_checklists``): the pack's units, the
concepts under each, the documents that teach them and the exams that cover
them, in the shape the outline agent returns (``agents/topic_checklist.py::
TopicOutline``).

The Study hub names its roadmap columns after the units and reads an exam's
concepts from the links here. The row is stored under the hash of the
evidence the app computes for the course (``topic_checklist_service.
build_snapshot``) once the seed's documents, exams and concepts are in, so
the hub treats the outline as current and never regenerates it with the
model — the same approach as the local study seed (``db/seed_local_study.py::
_seed_outline``).
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from services.encryption import bind, encrypt_json

if TYPE_CHECKING:
    from services.account_seed.context import CourseRows
    from services.account_seed.schema import Course

_UNIT_IMPORTANCE = 0.9
_CONCEPT_IMPORTANCE = 0.8
_FINAL = "final"


def _teaching_docs(c: CourseRows, concepts: set[str]) -> list[str]:
    """The outline's evidence for these concepts: the documents whose concept
    notes name one, or the first document (the syllabus) when none does."""
    folded = {n.casefold() for n in concepts}
    teaching = [d for d in c.course.documents
                if any(n.name.casefold() in folded for n in d.concept_notes)]
    return [f"document:{c.doc_ids[d.file_name]}" for d in teaching or c.course.documents[:1]]


def _midterm_concepts(course: Course) -> set[str]:
    """What the midterm covers: the concepts its study guide names."""
    return course.study_guide.covered({k.name for k in course.concepts})


def _exam_ids(c: CourseRows, concept: str) -> list[str]:
    """The exams that cover ``concept``: the midterm (its study guide's
    concepts) and a final exam (every concept). Any other exam is left to the
    app's title and calendar tiers (services/assessment_links.py)."""
    out = []
    for a in c.course.assignments:
        if a.is_midterm and concept in _midterm_concepts(c.course):
            out.append(c.assignment_ids[a.title])
        elif a.type == "exam" and _FINAL in a.title.casefold() and not a.is_midterm:
            out.append(c.assignment_ids[a.title])
    return out


def _prerequisites(course: Course, concept: str) -> list[str]:
    return [e.source for e in course.edges
            if e.relationship == "prerequisite" and e.target == concept]


def outline_topics(c: CourseRows) -> list[dict]:
    """Each unit, followed by its concepts."""
    concepts = {k.name: k for k in c.course.concepts}
    topics: list[dict] = []
    for unit in c.course.units:
        topics.append({
            "name": unit.name,
            "description": f"{unit.name}: the concepts this part of the course builds.",
            "parent": "",
            "prerequisites": [],
            "source_ids": _teaching_docs(c, set(unit.concepts)),
            "assessment_ids": [],
            "concept_ids": [],
            "importance": _UNIT_IMPORTANCE,
        })
        for name in unit.concepts:
            topics.append({
                "name": name,
                "description": concepts[name].description,
                "parent": unit.name,
                "prerequisites": _prerequisites(c.course, name),
                "source_ids": _teaching_docs(c, {name}),
                "assessment_ids": _exam_ids(c, name),
                "concept_ids": [c.node_ids[name]],
                "importance": _CONCEPT_IMPORTANCE,
            })
    return topics


def outline_rows(c: CourseRows) -> None:
    """The course's ``topic_checklists`` row, its ``input_hash`` left for the
    seeder to fill in once the evidence is written (``seeder._outline_hash``)."""
    if not c.course.units:
        return
    row = {"enrollment_id": c.enrollment_id}
    c.rows["topic_checklists"].append({
        **row,
        "input_hash": None,
        "content": encrypt_json({"topics": outline_topics(c)},
                                bind=bind("topic_checklists", "content", row)),
        "generated_at": c.clock.now.isoformat(),
    })
