"""What a grade IS (spec §5.1), and the one place an outcome is decided.

Every grader in this package returns a :class:`Grade`. The outcome is derived
from the credit by :func:`outcome_for` and never set by hand, because the
boundary between "partial" and "correct" is a product decision (spec §5.1:
``credit >= 0.999`` is correct) and a grader that rounded its own way would
quietly move it for one type.

``parts`` is what the feedback card draws: one mark per blank, step, role,
pair or cell, each saying what was expected. It is also what the evidence
mapping reads to build one observation per part (spec §8.2), so a multi-part
item is worth about one full observation rather than n of them.

``needs_ai`` is how a deterministic grader says "I got this far". A free blank
no accepted phrasing matched, a written part of a case, the fix half of a
flaw: the deterministic pass marks them pending and the AI adapter (step 10)
finishes them. A grade with anything pending is NOT final.

Pure: dataclasses and arithmetic. No I/O, no model, no database.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

from learning.params import NEAR_CREDIT_MIN

#: Spec §5.1. Not 1.0: a credit summed from thirds lands on 0.99999999, and
#: a student who answered every part correctly must not read "partial".
CORRECT_AT = 0.999

#: Spec §8.2: a structured answer this close to right counts as correct at
#: half weight (the `near` flag), because "almost the right order" is not the
#: same kind of not-knowing as "the wrong order". The number is the learning
#: loop's (§13 A157, `params.NEAR_CREDIT_MIN`): the flag and the threshold
#: that sets it must not be able to drift apart.
NEAR_AT = NEAR_CREDIT_MIN

CORRECT = "correct"
PARTIAL = "partial"
WRONG = "wrong"
UNGRADED = "ungraded"
SKIPPED = "skipped"

OUTCOMES = (CORRECT, PARTIAL, WRONG, UNGRADED, SKIPPED)


def outcome_for(credit: float) -> str:
    """Spec §5.1: the outcome a credit means. The ONLY place it is decided."""
    if credit >= CORRECT_AT:
        return CORRECT
    if credit > 0:
        return PARTIAL
    return WRONG


@dataclass(frozen=True)
class PartMark:
    """One mark inside an item: a blank, a step, a role, a pair, a cell.

    ``correct`` is None while a part is waiting for the AI grader, which is
    why it is a tri-state rather than a bool: "not yet" is not "no".
    """

    #: What the student sees this part called ("Step 2", "Independent variable").
    label: str
    correct: bool | None
    credit: float
    #: The right answer, shown with the feedback and never before it.
    expected: str | None = None
    #: One short sentence about THIS part, when there is something to say.
    note: str | None = None
    #: The channel this part's observation lands on (spec §8.2). Set by the
    #: grader because only the grader knows whether a cell was a choice or
    #: free text; the evidence mapping reads it rather than guessing.
    channel: str | None = None


@dataclass(frozen=True)
class Grade:
    """A graded answer. ``outcome`` always agrees with ``credit``."""

    credit: float
    outcome: str
    parts: list[PartMark] = field(default_factory=list)
    #: One or two sentences addressed to the student.
    feedback: str = ""
    #: The key a confident wrong answer records (spec §5.5). Set only when the
    #: answer actually hit the tagged distractor, never because the item has
    #: a tag.
    misconception: str | None = None
    #: Labels of the parts still waiting for the AI grader. Non-empty means
    #: this grade is provisional.
    needs_ai: list[str] = field(default_factory=list)
    #: True when the grader could not decide at all (spec §5.4). The student
    #: sees the model answer and self-assesses, and NOTHING is recorded as
    #: evidence — a self-assessment is not a measurement.
    unchecked_reason: str | None = None

    @property
    def is_final(self) -> bool:
        return not self.needs_ai

    @property
    def near(self) -> bool:
        """Spec §8.2: a structured answer at or above NEAR_AT but not right."""
        return NEAR_AT <= self.credit < CORRECT_AT


def graded(
    credit: float,
    *,
    parts: list[PartMark] | None = None,
    feedback: str = "",
    misconception: str | None = None,
    needs_ai: list[str] | None = None,
) -> Grade:
    """Build a Grade with its outcome derived and its credit clamped.

    Clamping rather than asserting: a grader that computed 1.0000000002 from
    a sum of fractions is right, and refusing it would turn a correct answer
    into a 500.
    """
    value = min(1.0, max(0.0, float(credit)))
    return Grade(
        credit=value,
        outcome=outcome_for(value),
        parts=parts or [],
        feedback=feedback,
        misconception=misconception,
        needs_ai=needs_ai or [],
    )


def unchecked(reason: str, feedback: str = "") -> Grade:
    """Spec §5.4: the grader could not decide.

    Outcome ``ungraded``, credit 0, and the student is shown the model answer
    with "I got it" / "I missed it". Their answer to THAT is stored for the
    score and for calibration and is never evidence — only a graded answer is
    (learning-loop invariant 2).
    """
    return Grade(
        credit=0.0,
        outcome=UNGRADED,
        feedback=feedback or "We couldn't check this one.",
        unchecked_reason=reason,
    )


def skipped() -> Grade:
    """The student skipped and never answered the returning copy (spec §5.1)."""
    return Grade(credit=0.0, outcome=SKIPPED)


def from_parts(
    parts: list[PartMark],
    *,
    feedback: str = "",
    misconception: str | None = None,
) -> Grade:
    """Credit as the mean of the parts, which is what every per-part type uses.

    The mean, not the sum: a five-part case and a two-part why are both worth
    one item. Parts still waiting for the AI grader count as 0 for now and are
    listed in ``needs_ai``, so a provisional grade never reads better than it
    will turn out to be.
    """
    if not parts:
        return graded(0.0, feedback=feedback, misconception=misconception)
    total = sum(p.credit for p in parts) / len(parts)
    pending = [p.label for p in parts if p.correct is None]
    return graded(
        total,
        parts=parts,
        feedback=feedback,
        misconception=misconception,
        needs_ai=pending,
    )


def with_parts(grade: Grade, parts: list[PartMark]) -> Grade:
    """A grade with its parts replaced and its credit and outcome redone.

    Used by the AI adapter when a pending part comes back decided.
    """
    return replace(
        from_parts(parts, feedback=grade.feedback, misconception=grade.misconception),
        unchecked_reason=grade.unchecked_reason,
    )


__all__ = [
    "CORRECT",
    "CORRECT_AT",
    "NEAR_AT",
    "OUTCOMES",
    "PARTIAL",
    "SKIPPED",
    "UNGRADED",
    "WRONG",
    "Grade",
    "PartMark",
    "from_parts",
    "graded",
    "outcome_for",
    "skipped",
    "unchecked",
    "with_parts",
]
