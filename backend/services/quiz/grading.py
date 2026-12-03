"""Deterministic grading for bounded written answers. Never evaluates code.

``normalize_answer`` and ``numeric_value`` moved to services/quiz_v2/shared/
(quiz-v2 plan Phase 2 step 0) so Phase 4 can delete this package without taking
them with it; quiz v2 grades written answers with the same two functions. They
are re-exported here, unchanged, so every caller and every
``patch("services.quiz.grading.<name>")`` still lands where it did.
"""
from __future__ import annotations

from services.quiz.algebra import equivalent_algebra

# Reached through the package __init__, not services.quiz_v2.shared.text: a
# domain imports another domain only through its exports (.importlinter).
from services.quiz_v2 import normalize_answer, numeric_value

WRITTEN_TYPES = {"short_answer", "numeric", "symbolic"}


def grade_written(question: dict, answer: str) -> bool:
    expected = question.get("correct_answer", "")
    if not isinstance(expected, str) or not expected.strip() or not answer.strip():
        return False
    if question.get("type") == "numeric":
        actual = numeric_value(answer)
        target = numeric_value(expected)
        return actual is not None and target is not None and actual == target
    if question.get("type") == "symbolic":
        return equivalent_algebra(answer, expected)
    # W7 kit: order-insensitive / value|unit compare when interaction is present.
    from services.quiz.kit_grade import kit_answers_match
    kit = kit_answers_match(question, answer)
    if kit is not None:
        return kit
    accepted = [expected, *question.get("accepted_answers", [])]
    return any(isinstance(a, str) and normalize_answer(answer) == normalize_answer(a) for a in accepted)


__all__ = [
    "WRITTEN_TYPES",
    "grade_written",
    "normalize_answer",
    "numeric_value",
]
