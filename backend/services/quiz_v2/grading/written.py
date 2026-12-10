"""Graders for the written and numeric types (spec §4.3, §4.4, §4.14,
§4.22, §4.23), and the hand-off to the rubric grader for the rest.

Two groups:

**Numeric** (``calc``, ``steps``) are fully deterministic. The student's text
goes through the shared parser, the unit is compared without conversion, and
a value that is not a number at all is WRONG — not "couldn't check". "That
isn't a number" is a true and useful thing to say, and routing it to the
model would spend a call to say the same.

**Written** (``short``, ``fill`` free blanks, ``flaw``'s fix) try the
deterministic path first and mark what is left PENDING. The AI adapter
(step 10) finishes those parts. Trying exact matches first is not only
cheaper: the common phrasings then grade identically every time, and only the
answers a human would have to read reach a model.

``scenario``, ``explain`` and ``dialogue`` have no deterministic path at all
and go straight to pending.
"""

from __future__ import annotations

from services.quiz_v2 import parse
from services.quiz_v2.grading.result import Grade, PartMark, from_parts, graded
from services.quiz_v2.types.fill import Blank

FREE_RESPONSE = "free_response"
TEACHBACK = "teachback_llm"
MC_REASONED = "mc_reasoned"


# ── Numeric ─────────────────────────────────────────────────────────────────


def grade_calc(payload, key, answer) -> Grade:
    """Value and unit (spec §4.22). Value right + unit right = 1.0; value
    right + unit wrong = 0.5, with feedback that names the unit; otherwise 0."""
    written = parse.numeric_value(answer.value)
    expected = parse.numeric_value(str(key.value))
    unit_expected = key.unit
    shown = f"{key.value}{' ' + unit_expected if unit_expected else ''}"

    if written is None:
        return graded(
            0.0,
            parts=[PartMark("Answer", False, 0.0, expected=shown, channel=FREE_RESPONSE)],
            feedback="That isn't a number.",
            misconception=key.misconception,
        )
    if expected is None:  # pragma: no cover - the checking step drops such a key
        return graded(0.0, feedback="We couldn't check this one.")

    value_right = parse.numbers_match(written, expected, key.tol_abs, key.tol_rel)
    unit_right = parse.units_match(answer.unit, unit_expected)

    if value_right and unit_right:
        credit, note = 1.0, None
    elif value_right:
        credit, note = 0.5, f"Right number, wrong unit — the answer is in {unit_expected}."
    elif parse.same_quantity(written, answer.unit, expected, unit_expected):
        # The same physical quantity in another unit: the conversion the
        # question asked for is exactly what was not done, so it is the
        # unit half that is missing, not the arithmetic.
        credit, note = 0.5, f"That's the right quantity, but the answer is in {unit_expected}."
    else:
        credit, note = 0.0, None
    return graded(
        credit,
        parts=[PartMark("Answer", credit >= 1.0, credit, expected=shown, note=note,
                        channel=FREE_RESPONSE)],
        feedback=note or "",
        misconception=None if credit >= 1.0 else key.misconception,
    )


def grade_steps(payload, key, answer) -> Grade:
    """Each step against its own value, INDEPENDENTLY (spec §4.23).

    Independently so one wrong step does not cascade into four: a student who
    sets the problem up right and slips in step two still shows they can set
    it up. The feedback names the FIRST wrong step, which is where their
    reasoning left the road.
    """
    parts = []
    for i, (step, step_key) in enumerate(zip(payload.steps, key.steps, strict=True)):
        given = answer.steps[i] if i < len(answer.steps) else ""
        parts.append(_grade_one_step(step, step_key, given))
    first_wrong = next((p for p in parts if p.correct is False), None)
    feedback = ""
    if first_wrong is not None:
        feedback = f"{first_wrong.label}: {first_wrong.expected}."
        if first_wrong.note:
            feedback += f" {first_wrong.note}"
    return from_parts(
        parts,
        feedback=feedback,
        misconception=None if all(p.correct for p in parts) else key.misconception,
    )


def _grade_one_step(step, step_key, given: str) -> PartMark:
    expected = parse.numeric_value(step_key.value)
    written = parse.numeric_value(given)
    shown = step_key.show or step_key.value
    if expected is None:
        # A non-numeric step ("state the formula"): fall back to a text match.
        right = parse.text_matches(given, [step_key.value])
    else:
        right = written is not None and parse.numbers_match(
            written, expected, tol_abs=step_key.tol
        )
    return PartMark(
        step.label, right, 1.0 if right else 0.0,
        expected=shown, note=step_key.why if not right else None,
        channel=FREE_RESPONSE,
    )


# ── Written, deterministic first ────────────────────────────────────────────


def grade_fill(payload, key, answer) -> Grade:
    """Per blank (spec §4.3): normalised match, then a numeric parse, then —
    only for a blank neither settled — the AI equivalence check for THAT
    blank, never for the whole answer."""
    parts = []
    for segment in payload.segments:
        if not isinstance(segment, Blank):
            continue
        blank_key = key.blanks[segment.blank]
        given = (answer.blanks.get(segment.blank) or "").strip()
        expected = blank_key.accepted[0] if blank_key.accepted else str(
            blank_key.numeric.value if blank_key.numeric else ""
        )
        parts.append(_grade_one_blank(segment.blank, blank_key, given, expected))
    return from_parts(
        parts,
        misconception=None if all(p.correct for p in parts) else key.misconception,
    )


def _grade_one_blank(blank_id: str, blank_key, given: str, expected: str) -> PartMark:
    if not given:
        return PartMark(blank_id, False, 0.0, expected=expected, channel=FREE_RESPONSE)
    if blank_key.accepted and parse.text_matches(given, blank_key.accepted):
        return PartMark(blank_id, True, 1.0, expected=expected, channel=FREE_RESPONSE)
    if blank_key.numeric is not None:
        written = parse.numeric_value(given)
        target = parse.numeric_value(str(blank_key.numeric.value))
        if written is not None and target is not None:
            right = parse.numbers_match(written, target, tol_abs=blank_key.numeric.tol)
            return PartMark(blank_id, right, 1.0 if right else 0.0, expected=expected,
                            channel=FREE_RESPONSE)
        # A blank whose key is a number and whose answer is not one: wrong,
        # and no model is going to change that.
        return PartMark(blank_id, False, 0.0, expected=expected,
                        note="That isn't a number.", channel=FREE_RESPONSE)
    # A plausible synonym or spelling: the model decides this blank alone.
    return PartMark(blank_id, None, 0.0, expected=expected, channel=FREE_RESPONSE)


def grade_short(payload, key, answer) -> Grade:
    """Deterministic accept first (spec §4.4), then the rubric grader.

    An answer that matches an accepted phrasing is correct without a call. An
    empty one is wrong without a call. Everything else is pending.
    """
    text = answer.text.strip()
    if not text:
        return graded(
            0.0,
            parts=[PartMark("Answer", False, 0.0, expected=key.model_answer,
                            channel=FREE_RESPONSE)],
            misconception=key.misconception,
        )
    if key.accepted and parse.text_matches(text, key.accepted):
        return graded(
            1.0,
            parts=[PartMark("Answer", True, 1.0, expected=key.model_answer,
                            channel=FREE_RESPONSE)],
        )
    return _pending("Answer", key.model_answer, FREE_RESPONSE, key.misconception)


def grade_flaw(payload, key, answer) -> Grade:
    """Line then fix (spec §4.14).

    A wrong line is 0 and the fix is not even read: a fix for a line that was
    not broken is not a fix, and sending it to a model would spend a call to
    reach the same answer. A right line is at least 0.5, and the fix half is
    pending.
    """
    line_right = answer.line == key.wrong_line
    line_part = PartMark(
        "Line", line_right, 1.0 if line_right else 0.0,
        expected=payload.lines[key.wrong_line], channel=MC_REASONED,
    )
    if not line_right:
        return graded(
            0.0,
            parts=[line_part, PartMark("Fix", False, 0.0, expected=key.fix_model,
                                       channel=FREE_RESPONSE)],
            feedback="That line is fine. Look again at what the step before it claims.",
            misconception=key.misconception,
        )
    fix = answer.fix.strip()
    if not fix:
        return graded(
            0.5,
            parts=[line_part, PartMark("Fix", False, 0.0, expected=key.fix_model,
                                       channel=FREE_RESPONSE)],
            feedback="Right line. Say what is wrong with it to get the rest.",
        )
    return from_parts([
        line_part,
        PartMark("Fix", None, 0.0, expected=key.fix_model, channel=FREE_RESPONSE),
    ])


# ── Written, nothing deterministic to try ───────────────────────────────────


def grade_scenario(payload, key, answer) -> Grade:
    return _written_or_empty(answer.text, key, FREE_RESPONSE)


def grade_explain(payload, key, answer) -> Grade:
    return _written_or_empty(answer.text, key, TEACHBACK)


def grade_dialogue(payload, key, answer) -> Grade:
    """Graded over the WHOLE transcript at Finish (spec §4.15), never turn by
    turn: the turns before Finish are the student thinking out loud, and
    grading them would reward talking (learning-loop invariant 2)."""
    if not answer.student_turns:
        return graded(
            0.0,
            parts=[PartMark("Conversation", False, 0.0, expected=key.model_answer,
                            channel=TEACHBACK)],
            misconception=key.misconception,
        )
    return _pending("Conversation", key.model_answer, TEACHBACK, key.misconception)


def _written_or_empty(text: str, key, channel: str) -> Grade:
    if not text.strip():
        return graded(
            0.0,
            parts=[PartMark("Answer", False, 0.0, expected=key.model_answer,
                            channel=channel)],
            misconception=key.misconception,
        )
    return _pending("Answer", key.model_answer, channel, key.misconception)


def _pending(label: str, expected: str, channel: str, misconception: str | None) -> Grade:
    """A grade waiting on the rubric grader. Credit 0 for now, so a
    provisional grade never reads better than it will turn out to be."""
    return from_parts(
        [PartMark(label, None, 0.0, expected=expected, channel=channel)],
        misconception=misconception,
    )


GRADERS = {
    "calc": grade_calc,
    "steps": grade_steps,
    "fill": grade_fill,
    "short": grade_short,
    "flaw": grade_flaw,
    "scenario": grade_scenario,
    "explain": grade_explain,
    "dialogue": grade_dialogue,
}

__all__ = ["GRADERS"]
