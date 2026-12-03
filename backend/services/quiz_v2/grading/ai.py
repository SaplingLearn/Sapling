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
from typing import Any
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


def _criteria_for(key: dict, label: str) -> list[Criterion]:
    """The rubric for one pending part, from the item's key.

    A part is matched by its label first, and falls back to the item's
    whole-item rubric: single-part written types (`short`, `explain`) carry
    one rubric with no per-part split, and a label lookup that found nothing
    would grade them as "no rubric" and throw the answer away.
    """
    by_label = (key.get("parts") or {}).get(label) if isinstance(
        key.get("parts"), dict) else None
    raw = by_label or key.get("criteria") or key.get("rubric") or []
    out = []
    for n, entry in enumerate(raw):
        if isinstance(entry, dict) and entry.get("text"):
            out.append(Criterion(
                id=str(entry.get("id") or n),
                text=str(entry["text"]),
                weight=float(entry.get("weight") or 1.0),
            ))
        elif isinstance(entry, str) and entry:
            out.append(Criterion(id=str(n), text=entry))
    return out


def _student_text(answer: Any, label: str) -> str:
    """What the student wrote for this part.

    Their words and nothing else — no part label, no prompt, no stated
    confidence. Invariant 8: student words never steer the grader, and
    anything else in this string is context the grader would weigh.
    """
    if isinstance(answer, dict):
        parts = answer.get("parts")
        if isinstance(parts, dict) and label in parts:
            return str(parts[label] or "")
        for field in ("text", "answer", "response"):
            if answer.get(field):
                return str(answer[field])
    return str(answer or "")


def finish_grade(
    item: dict,
    key: dict,
    answer: Any,
    provisional: Grade,
    *,
    user_id: str,
    course_id: str | None = None,
) -> Grade:
    """Finish a provisional grade's pending parts (spec §5.3).

    Sync, because the item service is sync and runs on a worker thread; the
    grader's own call is async underneath. One call per pending part, which
    is how the loop's grader is shaped — a batched rubric call would mix one
    part's criteria into another's verdict.

    A part the grader could not decide stays pending, and a grade that still
    has pending parts after this becomes §5.4's ungraded. Nothing here ever
    scores a part zero because the grader was unavailable: that would record
    a wrong answer the student did not give.
    """
    from agents._run import run_agent_sync
    from agents.deps import SaplingDeps

    deps = SaplingDeps(
        user_id=user_id,
        course_id=course_id,
        supabase=None,
        request_id=f"quiz_v2_grade:{item.get('id')}",
        feature="quiz_v2_grade",
    )
    finished = provisional
    for label in list(provisional.needs_ai):
        request = RubricRequest(
            item_id=str(item.get("id") or ""),
            label=label,
            prompt=str((item.get("payload") or {}).get("prompt") or ""),
            model_answer=str(key.get("model_answer") or key.get("reference") or ""),
            criteria=_criteria_for(key, label),
            student_text=_student_text(answer, label),
            wrong_keys={
                str(k): str(v)
                for k, v in (key.get("common_wrong") or {}).items()
            } if isinstance(key.get("common_wrong"), dict) else {},
        )
        verdict = run_agent_sync(grade_rubric(request, deps))
        finished = apply_verdict(finished, label, verdict)
    if not finished.is_final:
        # Spec §5.4: show the model answer and let them self-assess. Their
        # answer is kept; it is simply not a measurement.
        from services.quiz_v2.grading.result import unchecked

        return unchecked("grader_undecided")
    return finished


__all__ = [
    "GRADER_TIMEOUT_S",
    "finish_grade",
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
