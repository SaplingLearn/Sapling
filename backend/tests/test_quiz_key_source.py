"""Quiz v1: only a key written from course material counts (Trov #175).

Generation stamps each question's provenance with `key_source`
(`grounding.provenance.key_source` over the passages in its prompt and the
catalog block); submit's `_lint_gate` keeps a question whose key source is not
`course_material` out of mastery evidence, through the same
`quiz.evidence_excluded` path as a lint or gate code. The score is unchanged.
A question stored before key sources were recorded counts as it did.
"""
from __future__ import annotations

from unittest.mock import patch

import pytest

from services.quiz import submission
from services.quiz.grounding import CourseMaterial, _course_material
from services.quiz.unmoved import mastery_unmoved
from services.grounding import Passage, Passages


def _q(key_source=None, *, lint=None, gate=None, **over):
    question = {
        "id": 1, "question": "What does a base case do?", "question_hash": "h1",
        "options": [
            {"label": "A", "text": "Stops the recursion", "correct": True},
            {"label": "B", "text": "Starts it", "correct": False},
            {"label": "C", "text": "Loops it", "correct": False},
            {"label": "D", "text": "Hides it", "correct": False},
        ],
        "lint_flags": lint or [],
        **over,
    }
    if key_source is not None:
        question["provenance"] = {"key_source": key_source}
    if gate is not None:
        question["gate"] = gate
    return question


@pytest.mark.parametrize("key,codes", [
    (None, []),
    ("course_material", []),
    ("not_course_material", ["key_not_course_material"]),
    ("ungrounded", ["key_ungrounded"]),
    ("from_mars", ["key_unknown"]),
])
def test_key_source_exclusion(key, codes):
    assert submission.key_source_exclusion(_q(key)) == codes


def test_a_question_stored_before_key_sources_counts():
    assert submission.key_source_exclusion({"provenance": {"chunk_ids": []}}) == []
    assert submission.key_source_exclusion({"question": "x"}) == []


def test_practice_only_counts_questions_held_by_their_key_source_alone():
    unverified = {"status": "practice", "alignment": "aligned", "key": "key_unsolved"}
    questions = [
        _q("not_course_material"),                     # practice only
        _q("ungrounded"),                              # practice only
        _q("not_course_material", gate=unverified),    # also unverified: not "only"
        _q("course_material"),                         # counts
        _q(None),                                      # legacy: counts
    ]
    assert submission.practice_only_count(questions) == 2


def test_the_lint_gate_keeps_a_non_course_key_out_and_says_why():
    questions = [_q("course_material"), _q("not_course_material")]
    results = [{"correct": True}, {"correct": True}]
    evidence = [{"question_hash": "h1", "correct": True}, {"question_hash": "h2", "correct": True}]
    with patch("services.events_service.log_event") as log_event:
        kept = submission._lint_gate("u1", "quiz-1", "node-1", questions, results, evidence)
    assert kept == [evidence[0]]
    (call,) = [c for c in log_event.call_args_list if c.args[0] == "quiz.evidence_excluded"]
    assert call.kwargs["payload"]["excluded_by"] == ["key_not_course_material"]
    assert call.kwargs["payload"]["question_hash"] == "h2"


def test_the_results_say_practice_only():
    # two graded, one dropped for its key source alone, one written
    assert mastery_unmoved(graded=2, checked=1, counted=1, written=[], stored=True,
                           practice=1) == ["practice_only"]
    # one unverified and one practice
    assert mastery_unmoved(graded=3, checked=1, counted=1, written=[], stored=True,
                           practice=1) == ["not_verified", "practice_only"]
    # the old call (no practice count) reads as before
    assert mastery_unmoved(graded=2, checked=1, counted=1, written=[], stored=True) == ["not_verified"]


def test_course_material_key_source_reads_its_passages():
    def mat(*kinds, catalog=False):
        return CourseMaterial(
            passages=tuple({"id": f"c{i}", "text": "t", "source_kind": k} for i, k in enumerate(kinds)),
            k_chunks=len(kinds), has_catalog=catalog,
        )

    assert mat("course_material").key_source == "course_material"
    assert mat(catalog=True).key_source == "course_material"
    assert mat("course_material", "your_notes", catalog=True).key_source == "not_course_material"
    assert mat().key_source == "ungrounded"


def test_course_material_carries_each_passages_kind():
    found = Passages(
        passages=(
            Passage(id="c1", text="Slides text", source_kind="course_material", similarity=0.8),
            Passage(id="c2", text="My notes", source_kind="your_notes", similarity=0.7),
        ),
        catalog="CS 111 catalog", bu_code="CS111",
    )
    # `_course_material` resolves the course row first; hand it one.
    from services.quiz.grounding import CourseRow

    with patch("services.quiz.grounding.grounding.read_passages", return_value=found):
        material = _course_material("course-1", "Recursion", course=CourseRow(code="CS111", name="CS"),
                                    user_id="u1")
    assert [p["source_kind"] for p in material.passages] == ["course_material", "your_notes"]
    assert material.key_source == "not_course_material"
