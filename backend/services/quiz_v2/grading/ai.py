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

**Jev first** (owner decision 2026-12-09, overriding spec §13 A98 for quiz
v2 only; no flag since 2026-12-10). Wherever Jev can be built (real model
mode and `JEV_ENABLED`), the rubric is asked of TypeSafe's Jev first — one yes/no Choice per criterion, credit still
computed here — after grade()'s own A33 screen; anything Jev does not settle
confidently, and every answer the screen flags, goes to the loop's grader as
before (`services/quiz_v2/jev.py`). Where Jev cannot be built, this is
exactly the old path.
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


def undecided(result) -> RubricVerdict:
    """The verdict for a GradeResult the grader did not give: refused (A33)
    or unavailable (an outage, the grader cap)."""
    return RubricVerdict(
        False, reason=REFUSED if result.refused else UNAVAILABLE,
        backend=result.backend,
    )


async def _from_jev(request: RubricRequest, deps) -> RubricVerdict | None:
    """Jev's grade where Jev can be built (owner decision
    2026-12-09, overriding A98 for quiz v2: `services/quiz_v2/jev.py`), or
    None for the loop's grader below. A refusal it reaches is final."""
    from services.quiz_v2 import jev

    if not await jev.serving(getattr(deps, "user_id", None)):
        return None
    return await jev.grade_rubric(request, deps)


async def grade_rubric(request: RubricRequest, deps) -> RubricVerdict:
    """Ask Jev (where it can be built) and then the loop's grader about one
    pending part.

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
        # One budget for both backends: Jev's own deadline is far inside it,
        # and a Claude fallback after it still stops at GRADER_TIMEOUT_S.
        async with asyncio.timeout(GRADER_TIMEOUT_S):
            served = await _from_jev(request, deps)
            if served is not None:
                return served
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
        return undecided(result)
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


def _rubric(entries: Any) -> list[Criterion]:
    """A key's rubric lines, as criteria.

    A line's sentence is called `criterion` by the types that carry a
    weighted rubric (`types/explain.py`) and is a bare string on `short`.
    This read only `text`, a name no type uses, so every weighted rubric
    came out empty and explain, scenario and dialogue answers were all
    answered "we couldn't check this one" without a grader being asked.
    """
    out = []
    for n, entry in enumerate(entries if isinstance(entries, list) else []):
        if isinstance(entry, dict):
            text = entry.get("criterion") or entry.get("text")
            if text:
                out.append(Criterion(
                    id=str(entry.get("id") or n),
                    text=str(text),
                    weight=float(entry.get("weight") or 1.0),
                ))
        elif isinstance(entry, str) and entry:
            out.append(Criterion(id=str(n), text=entry))
    return out


#: The id of the one criterion a part is given when it has a right answer
#: and no rubric lines of its own.
STAND_IN = "match"


def _stand_in(expected: str, accepted: Any = ()) -> list[Criterion]:
    """The rubric for a part with a right answer and no rubric lines: a
    blank, a free cell, a flaw's fix, a case study's written part.

    One criterion, which asks whether the student said the same thing. The
    reference answer rides beside it on the request; the accepted phrasings
    are spelled out because a blank's reference is only the first of them.
    """
    phrasings = [str(p) for p in dict.fromkeys(accepted or ()) if str(p).strip()]
    if phrasings:
        return [Criterion(STAND_IN, "Means the same as one of these, whatever the "
                          "wording or spelling: " + " | ".join(phrasings))]
    if expected.strip():
        return [Criterion(STAND_IN, "Says what the reference answer says, in the "
                          "student's own words.")]
    return []


@dataclass(frozen=True)
class _Part:
    """One pending part, as the grader needs it: what was asked, what the
    rubric is, and the student's words for THIS part and nothing else
    (invariant 8: nothing but their words is in the answer)."""

    prompt: str
    criteria: list[Criterion]
    student_text: str


def _written_part(payload: dict, key: dict, answer: dict, label: str,
                  expected: str) -> _Part:
    """`short`, `explain`, `scenario`: one written answer, the item's rubric."""
    return _Part(
        str(payload.get("prompt") or ""),
        _rubric(key.get("criteria") or key.get("rubric")) or _stand_in(expected),
        str(answer.get("text") or ""),
    )


def _dialogue_part(payload: dict, key: dict, answer: dict, label: str,
                   expected: str) -> _Part:
    """The student's own turns. The classmate's lines are context for the
    grader, in the prompt, and never part of what is graded."""
    said = [str(turn.get("text") or "") for turn in answer.get("transcript") or []
            if isinstance(turn, dict) and turn.get("speaker") == "student"]
    asked = "\n".join(line for line in (
        str(payload.get("prompt") or ""),
        f"A classmate says: {payload.get('opening')}" if payload.get("opening") else "",
        f"What the classmate wrongly believes: {key.get('held_belief')}"
        if key.get("held_belief") else "",
    ) if line)
    return _Part(asked, _rubric(key.get("rubric")) or _stand_in(expected),
                 "\n".join(line for line in said if line.strip()))


def _flaw_part(payload: dict, key: dict, answer: dict, label: str,
               expected: str) -> _Part:
    lines, wrong = payload.get("lines") or [], key.get("wrong_line")
    line = lines[wrong] if isinstance(wrong, int) and 0 <= wrong < len(lines) else ""
    asked = "\n".join(part for part in (
        str(payload.get("prompt") or ""),
        f"The line that is wrong: {line}" if line else "",
        "Say what is wrong with it.",
    ) if part)
    return _Part(asked, _stand_in(expected), str(answer.get("fix") or ""))


def _fill_part(payload: dict, key: dict, answer: dict, label: str,
               expected: str) -> _Part:
    """One blank. The sentence is shown with THIS blank marked, so the
    grader judges the word in its place."""
    sentence = "".join(
        segment if isinstance(segment, str)
        else ("_____" if isinstance(segment, dict) and segment.get("blank") == label
              else "...")
        for segment in payload.get("segments") or []
    )
    blank = (key.get("blanks") or {}).get(label)
    accepted = blank.get("accepted") if isinstance(blank, dict) else ()
    given = (answer.get("blanks") or {}).get(label) if isinstance(
        answer.get("blanks"), dict) else ""
    return _Part(f"Fill the blank: {sentence}", _stand_in(expected, accepted),
                 str(given or ""))


def _case_part(payload: dict, key: dict, answer: dict, label: str,
               expected: str) -> _Part:
    """A case study's written part, found by its prompt (its part label)."""
    parts = payload.get("parts") or []
    index = next((i for i, part in enumerate(parts)
                  if isinstance(part, dict) and part.get("prompt") == label
                  and "options" not in part), None)
    given = answer.get("parts")
    text = ""
    if index is not None and isinstance(given, dict):
        # JSON object keys are strings; a parsed answer's are ints.
        found = given.get(index, given.get(str(index)))
        text = found if isinstance(found, str) else ""
    stem = str(payload.get("stem") or "")
    return _Part(f"{stem}\n\n{label}".strip(), _stand_in(expected), text)


def _compare_part(payload: dict, key: dict, answer: dict, label: str,
                  expected: str) -> _Part:
    """One free-text cell, found by its "row / column" label."""
    rows, columns = payload.get("rows") or [], payload.get("columns") or []
    at = next(((r, c) for r, row in enumerate(rows) for c, column in enumerate(columns)
               if f"{row} / {column}" == label), None)
    text, accepted = "", [expected]
    if at is not None:
        r, c = at
        cells = answer.get("cells") or []
        if r < len(cells) and isinstance(cells[r], list) and c < len(cells[r]):
            text = cells[r][c] if isinstance(cells[r][c], str) else ""
        extra = (key.get("accepted") or {}).get(f"{r},{c}") if isinstance(
            key.get("accepted"), dict) else None
        accepted += list(extra or [])
    return _Part(f"{payload.get('prompt') or ''}\nFill in the cell: {label}".strip(),
                 _stand_in(expected, accepted), text)


#: How each type's pending part is read. A type not named is one written
#: answer under the item's own rubric.
_PARTS = {
    "dialogue": _dialogue_part,
    "flaw": _flaw_part,
    "fill": _fill_part,
    "case": _case_part,
    "compare": _compare_part,
}


def request_for(item: dict, key: dict, answer: Any, mark: PartMark) -> RubricRequest:
    """What the grader is asked about one pending part.

    The model answer is the pending part's own `expected`: the graders set
    it per part (a blank's first accepted word, a case part's model answer,
    a flaw's fix), and the item-level `model_answer` exists only on the
    single-answer types.
    """
    raw = item.get("payload")
    payload: dict = raw if isinstance(raw, dict) else {}
    given: dict = answer if isinstance(answer, dict) else {}
    expected = str(mark.expected or key.get("model_answer") or key.get("reference") or "")
    build = _PARTS.get(str(item.get("type") or ""), _written_part)
    part = build(payload, key, given, mark.label, expected)
    return RubricRequest(
        item_id=str(item.get("id") or ""),
        label=mark.label,
        prompt=part.prompt,
        model_answer=expected,
        criteria=part.criteria,
        student_text=part.student_text,
        wrong_keys={
            str(k): str(v) for k, v in (key.get("common_wrong") or {}).items()
        } if isinstance(key.get("common_wrong"), dict) else {},
    )


#: The backend named on a verdict no model gave: the part was left empty.
EMPTY = "empty"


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
    marks = {part.label: part for part in provisional.parts}
    for label in list(provisional.needs_ai):
        request = request_for(item, key, answer,
                              marks.get(label) or PartMark(label, None, 0.0))
        if not request.student_text.strip():
            # Nothing was written for this part. That is wrong, not
            # uncheckable, and no model is needed to say so.
            verdict = RubricVerdict(True, credit=0.0, backend=EMPTY)
        else:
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
    "request_for",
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
    "undecided",
]
