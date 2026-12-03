"""Finishing a grade the deterministic pass could not (spec §5.3, §5.4).

The deterministic graders mark what they cannot settle as PENDING — an
unlisted phrasing of a short answer, a free blank, a free compare cell, the
written half of a case, a whole scenario or explanation or dialogue. This
module takes those and asks the learning loop's own grader.

**The loop's grader, not a new one.** ``agents/grader.py`` already has the
things a quiz grader needs and would otherwise have to grow badly: a second
opinion on a low-confidence verdict, a span check that makes the model quote
the words it credited, an injection guard, a refusal path for an answer that
addresses the grader, a budget check, and a crash-safe checkpoint. Writing a
second grader would mean writing all of that again, worse, and then having
two prompts whose verdicts could disagree about the same answer.

**The server decides the credit.** The model answers one yes/no per rubric
criterion; credit is ``Σ weight·met / Σ weight`` computed HERE, and the
outcome comes from the credit (spec §5.3: "the model's verdict is
advisory"). A model that returned "correct" with two of five criteria met
does not get to say so.

**Not deciding is a real answer** (spec §5.4). A timeout, a provider failure,
a refusal, a budget cap, or a verdict the grader itself is not confident
enough in all come back as ``ungraded``: the student sees the model answer
and self-assesses, and NOTHING is recorded as evidence — for a right answer
and a wrong one alike (learning-loop invariant 28). Guessing in either
direction would bias the belief in a way nobody could see.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from dataclasses import dataclass, field

from learning.checks import CheckItem, RubricItem, WrongReason
from learning.params import GRADER_ANSWER_MAX_CHARS, GRADER_LOW_CONFIDENCE
from services.quiz_v2.grading.result import Grade, PartMark, with_parts
from services.quiz_v2.parse import normalize_answer

logger = logging.getLogger(__name__)

#: Spec §5.4: past this the student is staring at a spinner and would rather
#: be told to try again. The request also stops holding a worker slot.
GRADER_TIMEOUT_S = 8.0

#: Spec §5.4's reasons, as they are stored on the response and reported.
TIMEOUT = "grader_timeout"
UNAVAILABLE = "grader_unavailable"
LOW_CONFIDENCE = "grader_low_confidence"
REFUSED = "grader_refused"
NO_RUBRIC = "item_has_no_rubric"


@dataclass(frozen=True)
class Criterion:
    """One rubric line, with the share of the credit it carries."""

    id: str
    text: str
    weight: float = 1.0


@dataclass(frozen=True)
class RubricRequest:
    """What the adapter needs to grade one pending part."""

    item_id: str
    #: The part this is finishing, by its PartMark label.
    label: str
    prompt: str
    model_answer: str
    criteria: list[Criterion]
    student_text: str
    #: The misconception keys the item's criteria can match (spec §5.5).
    wrong_keys: dict[str, str] = field(default_factory=dict)
    #: `free` for prose, `numeric` where the loop's own numeric path applies.
    answer_format: str = "free"

    def cache_key(self) -> str:
        """Spec §5.3: grades are cached by (item, normalised answer), so a
        retried POST never pays for a second model call — and, just as
        importantly, never gets a different verdict for the same words."""
        digest = hashlib.sha256(normalize_answer(self.student_text).encode()).hexdigest()
        return f"{self.item_id}:{self.label}:{digest[:32]}"


@dataclass(frozen=True)
class RubricVerdict:
    """What came back. ``decided`` False is spec §5.4's "couldn't check"."""

    decided: bool
    credit: float = 0.0
    met: dict[str, bool] = field(default_factory=dict)
    confidence: float = 0.0
    feedback: str = ""
    misconception: str | None = None
    reason: str | None = None
    backend: str | None = None


def credit_for(criteria: list[Criterion], met: dict[str, bool]) -> float:
    """``Σ weight·met / Σ weight`` (spec §5.3).

    Computed here and not taken from the model: a grader that returned
    "correct" with two of five criteria met does not get to say so.
    """
    total = sum(c.weight for c in criteria)
    if total <= 0:
        return 0.0
    earned = sum(c.weight for c in criteria if met.get(c.id))
    return min(1.0, max(0.0, earned / total))


def _as_check_item(request: RubricRequest) -> CheckItem:
    """A quiz v2 item in the shape the loop's grader reads.

    A shim, not a stored row: the quiz serves no check item (A145) and
    nothing here is written to ``check_items``. It exists so the loop's
    grader can read a v2 rubric with the same code path it reads its own.
    """
    return CheckItem(
        id=f"quizv2:{request.item_id}",
        course_id="",
        concept_key="",
        format=request.answer_format,
        difficulty=2,
        prompt=request.prompt,
        reference_answer=request.model_answer,
        rubric=[RubricItem(id=c.id, text=c.text) for c in request.criteria],
        common_wrong=[WrongReason(key=k, text=t) for k, t in request.wrong_keys.items()],
        source_chunk_ids=[],
        question_hash=request.item_id,
    )


async def grade_rubric(request: RubricRequest, deps) -> RubricVerdict:
    """Ask the loop's grader about one pending part.

    Never raises: every failure is spec §5.4's "couldn't check", because a
    student must not lose an answer to a provider outage.
    """
    if not request.criteria:
        # An item whose key has no rubric cannot be graded by rubric. The
        # checking step should have dropped it; saying so here is the
        # backstop, and it is ungraded rather than wrong.
        return RubricVerdict(False, reason=NO_RUBRIC)
    if len(request.student_text) > GRADER_ANSWER_MAX_CHARS:
        # The loop's grader refuses it anyway; refusing here saves the call.
        return RubricVerdict(False, reason=REFUSED)

    from agents.grader import grade

    try:
        async with asyncio.timeout(GRADER_TIMEOUT_S):
            result = await grade(
                _as_check_item(request),
                format=request.answer_format,
                student_answer=request.student_text,
                deps=deps,
            )
    except TimeoutError:
        logger.warning("quiz_v2: grader timed out on %s", request.item_id)
        return RubricVerdict(False, reason=TIMEOUT)
    except Exception:  # noqa: BLE001 - a display must not lose a graded answer
        logger.exception("quiz_v2: grader failed on %s", request.item_id)
        return RubricVerdict(False, reason=UNAVAILABLE)

    if result.unavailable:
        return RubricVerdict(
            False, reason=REFUSED if result.refused else UNAVAILABLE,
            backend=result.backend,
        )
    if result.confidence < GRADER_LOW_CONFIDENCE:
        # Spec §5.4: the grader itself is not sure enough. Treating that as a
        # verdict would record evidence the grader would not stand behind.
        return RubricVerdict(
            False, confidence=result.confidence, reason=LOW_CONFIDENCE,
            backend=result.backend,
        )

    met = {c.id: bool(result.item_results.get(c.id)) for c in request.criteria}
    return RubricVerdict(
        decided=True,
        credit=credit_for(request.criteria, met),
        met=met,
        confidence=result.confidence,
        feedback=result.feedback_hint,
        misconception=result.matched_wrong_key or None,
        backend=result.backend,
    )


def apply_verdict(grade: Grade, label: str, verdict: RubricVerdict) -> Grade:
    """Fold one finished part back into the grade.

    An undecided part stays pending: the item service turns a grade that
    still has pending parts after the AI pass into spec §5.4's ungraded
    outcome, rather than quietly scoring the part zero.
    """
    if not verdict.decided:
        return grade
    parts = [
        PartMark(
            label=p.label,
            correct=verdict.credit >= 1.0,
            credit=verdict.credit,
            expected=p.expected,
            note=verdict.feedback or p.note,
            channel=p.channel,
        )
        if p.label == label else p
        for p in grade.parts
    ]
    folded = with_parts(grade, parts)
    if verdict.misconception and not folded.misconception:
        return type(folded)(**{**folded.__dict__, "misconception": verdict.misconception})
    return folded


__all__ = [
    "GRADER_TIMEOUT_S",
    "LOW_CONFIDENCE",
    "NO_RUBRIC",
    "REFUSED",
    "TIMEOUT",
    "UNAVAILABLE",
    "Criterion",
    "RubricRequest",
    "RubricVerdict",
    "apply_verdict",
    "credit_for",
    "grade_rubric",
]
