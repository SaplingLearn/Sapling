"""Grading one answer to one item (spec §5).

``grade`` is the single entry point: it parses the three halves through the
type's models, runs that type's grader, and returns a :class:`Grade`. Nothing
outside this package decides an outcome, and nothing inside it writes
anything — a grade is a value, and persisting it is the item service's job.

The registry is checked against the catalog at import, the same way the type
registry is: a type the planner can make and the grader cannot read would
otherwise only show up when a student answered it.

A grade whose ``needs_ai`` is non-empty is PROVISIONAL. The deterministic
pass has done what it can and the rubric grader (``grading/ai.py``) finishes
it. Keeping the two passes separate is what lets a free blank be checked by a
model without the whole answer going to one, and what lets a timeout fall
back to "couldn't check" on exactly the parts that needed it.
"""

from __future__ import annotations

from typing import Any

from services.quiz_v2.catalog import TYPE_KEYS
from services.quiz_v2.grading import choice, ordering, written
from services.quiz_v2.grading.result import (
    CORRECT,
    PARTIAL,
    SKIPPED,
    UNGRADED,
    WRONG,
    Grade,
    PartMark,
    from_parts,
    graded,
    outcome_for,
    skipped,
    unchecked,
    with_parts,
)
from services.quiz_v2.types import ItemInvalid, parse_answer, parse_key, parse_payload

#: type key -> the function that grades it.
GRADERS = {**choice.GRADERS, **ordering.GRADERS, **written.GRADERS}

if set(GRADERS) != set(TYPE_KEYS):  # pragma: no cover - import-time guard
    missing = sorted(TYPE_KEYS - set(GRADERS))
    extra = sorted(set(GRADERS) - TYPE_KEYS)
    raise RuntimeError(
        f"quiz v2 graders and catalog disagree (ungraded types: {missing}; "
        f"graders with no catalog row: {extra})"
    )


def grade(type_key: str, payload: Any, key: Any, answer: Any) -> Grade:
    """Grade one answer. Raises ItemInvalid when the ANSWER will not parse.

    That raise is deliberate and the route turns it into a 400: spec §7 is
    explicit that a malformed answer is a client bug, not a wrong answer, and
    grading it as one would record evidence against a student for a bug in
    their browser.

    A payload or key that will not parse is a different failure — the item is
    broken, not the answer — and comes back as "couldn't check" (spec §5.4)
    so the student is not told they got it wrong.
    """
    parsed_answer = parse_answer(type_key, answer)   # may raise ItemInvalid: a 400
    try:
        parsed_payload = parse_payload(type_key, payload)
        parsed_key = parse_key(type_key, key)
    except ItemInvalid:
        # The ITEM is broken, not the answer — a schema change, a truncated
        # decrypt. The student is never told they were wrong for that.
        return unchecked("item_unreadable")
    return GRADERS[type_key](parsed_payload, parsed_key, parsed_answer)


__all__ = [
    "CORRECT",
    "GRADERS",
    "PARTIAL",
    "SKIPPED",
    "UNGRADED",
    "WRONG",
    "Grade",
    "ItemInvalid",
    "PartMark",
    "from_parts",
    "grade",
    "graded",
    "outcome_for",
    "skipped",
    "unchecked",
    "with_parts",
]
