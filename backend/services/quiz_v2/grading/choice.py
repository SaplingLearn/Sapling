"""Graders for the types whose answer is a choice (spec §4.1-§4.10).

Everything here is decided in code: an index, a set of indices, or a small
grid of them. No model runs, and the same answer grades the same way every
time — which is the reason these types carry most of a session.

The shapes, in the order the spec lists them:

``mc``       exact for one answer; hit-minus-extra for "select all that apply"
``tf``       exact
``predict``  exact
``manip``    exact
``data``     one choice about a chart, or a choice per part
``design``   a choice per role, credit = right/roles
``passage``  choice parts, and evidence parts with a half-credit sentence
``why``      answer and reason, with the "right answer, wrong reason" 0.5
``case``     choice parts here; written parts are left for the AI adapter
"""

from __future__ import annotations

from services.quiz_v2.grading.result import Grade, PartMark, from_parts, graded
from services.quiz_v2.types import case as case_types
from services.quiz_v2.types import passage as passage_types

#: Spec §8.2's channel table, for the parts these graders produce.
MC = "mc"
MC_REASONED = "mc_reasoned"
FREE_RESPONSE = "free_response"


def _tags(key, payload=None) -> list[str]:
    """Per-option tags, only when they can be trusted.

    A list whose length does not match the options cannot be mapped to the
    option the student picked, and a guessed mapping records a misconception
    under the wrong answer — wrong, rather than merely missing.
    """
    tags = list(getattr(key, "distractor_misconceptions", None) or [])
    options = getattr(payload, "options", None)
    if options is not None and len(tags) != len(options):
        return []
    return tags


def _misconception_for(key, chosen: list[int], payload=None) -> str | None:
    """The tag on the distractor the student actually picked (spec §5.5).

    Only when they picked a TAGGED one: an item carrying a misconception is
    not evidence that this student holds it, and recording it from the item
    rather than the answer is how a misconception list fills up with
    everybody's.
    """
    tags = _tags(key, payload)
    for index in chosen:
        if 0 <= index < len(tags) and tags[index].strip():
            return tags[index].strip()
    return key.misconception if chosen else None


def grade_mc(payload, key, answer) -> Grade:
    selected = sorted(set(answer.selected))
    correct = sorted(set(key.correct))
    if not payload.multi:
        right = selected == correct
        return graded(
            1.0 if right else 0.0,
            parts=[PartMark("Answer", right, 1.0 if right else 0.0,
                            expected=payload.options[correct[0]], channel=MC)],
            feedback="" if right else "That isn't the one.",
            misconception=None if right else _misconception_for(key, selected, payload),
        )

    # Select all that apply (spec §4.1): hits minus extras, over the key size.
    hits = len(set(selected) & set(correct))
    extra = len(set(selected) - set(correct))
    if hits == len(correct) and extra == 0:
        credit = 1.0
    elif hits >= 1 and extra <= 1:
        # One stray pick costs a hit. Two strays is guessing broadly, and
        # the formula stops rewarding it.
        credit = max(0.0, (hits - extra) / len(correct))
    else:
        credit = 0.0
    expected = ", ".join(payload.options[i] for i in correct)
    return graded(
        credit,
        parts=[PartMark("Answer", credit >= 1.0, credit, expected=expected,
                        channel=MC_REASONED)],
        feedback=_multi_feedback(hits, extra, len(correct)),
        misconception=None if credit >= 1.0 else _misconception_for(
            key, [i for i in selected if i not in correct], payload
        ),
    )


def _multi_feedback(hits: int, extra: int, needed: int) -> str:
    if hits == needed and not extra:
        return ""
    if extra and hits:
        return f"You found {hits} of {needed}, and picked {extra} that doesn't belong."
    if extra:
        return "None of those belong."
    return f"You found {hits} of {needed}."


def grade_tf(payload, key, answer) -> Grade:
    right = answer.value is key.value
    return graded(
        1.0 if right else 0.0,
        parts=[PartMark("Answer", right, 1.0 if right else 0.0,
                        expected="True" if key.value else "False", channel=MC)],
        feedback="" if right else ("That statement is false." if key.value is False
                                   else "That statement is true."),
        misconception=None if right else key.misconception,
    )


def grade_predict(payload, key, answer) -> Grade:
    right = answer.selected == key.correct
    return graded(
        1.0 if right else 0.0,
        parts=[PartMark("Prediction", right, 1.0 if right else 0.0,
                        expected=payload.options[key.correct], channel=MC)],
        feedback=key.reveal_text,
        misconception=None if right else key.misconception,
    )


def grade_manip(payload, key, answer) -> Grade:
    right = answer.stop == key.stop
    return graded(
        1.0 if right else 0.0,
        parts=[PartMark("Setting", right, 1.0 if right else 0.0,
                        expected=payload.control.stops[key.stop], channel=MC)],
        feedback=key.outcome,
        misconception=None if right else key.misconception,
    )


def grade_data(payload, key, answer) -> Grade:
    if payload.options:
        right = answer.selected == key.correct
        return graded(
            1.0 if right else 0.0,
            parts=[PartMark("Answer", right, 1.0 if right else 0.0,
                            expected=payload.options[key.correct], channel=MC)],
            feedback="" if right else "Read the chart again.",
            misconception=None if right else key.misconception,
        )
    parts = []
    for i, (part, expected) in enumerate(zip(payload.parts, key.parts, strict=True)):
        chosen = answer.parts.get(i)
        right = chosen == expected
        parts.append(PartMark(
            part.prompt, right, 1.0 if right else 0.0,
            expected=part.options[expected], channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_all_right(parts) or key.misconception)


def grade_design(payload, key, answer) -> Grade:
    """Credit = right/roles (spec §4.7). Naming four of six roles is real,
    partial understanding of how a study is put together."""
    parts = []
    for role in payload.roles:
        expected = key.roles[role.key]
        chosen = answer.roles.get(role.key)
        right = chosen == expected
        parts.append(PartMark(
            role.prompt, right, 1.0 if right else 0.0,
            expected=role.options[expected], channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_all_right(parts) or key.misconception)


def grade_passage(payload, key, answer) -> Grade:
    parts = []
    for i, (part, part_key) in enumerate(zip(payload.parts, key.parts, strict=True)):
        chosen = answer.parts.get(i)
        if isinstance(part, passage_types.ChoicePart):
            right = chosen == part_key.correct
            parts.append(PartMark(
                part.prompt, right, 1.0 if right else 0.0,
                expected=part.options[part_key.correct], channel=MC_REASONED,
            ))
            continue
        # An evidence part: the best sentence is 1.0, one that also supports
        # the claim is 0.5, anything else is 0 (spec §4.6).
        if chosen == part_key.sentence:
            credit, note = 1.0, None
        elif chosen in part_key.also_accept:
            credit, note = 0.5, "That sentence supports it, but another says it directly."
        else:
            credit, note = 0.0, None
        parts.append(PartMark(
            part.prompt, credit >= 1.0, credit,
            expected=payload.sentences[part_key.sentence], note=note,
            channel=MC_REASONED,
        ))
    return from_parts(parts, misconception=_all_right(parts) or key.misconception)


def grade_why(payload, key, answer) -> Grade:
    """Spec §4.9. Two observations, not one: the answer half on `mc` and the
    reason half on `mc_reasoned`, so the learner model can see that the
    recognition landed and the reasoning did not."""
    answer_right = answer.answer == key.correct
    reason_right = answer.reason == key.reason
    parts = [
        PartMark("Answer", answer_right, 1.0 if answer_right else 0.0,
                 expected=payload.options[key.correct], channel=MC),
        PartMark("Reason", reason_right, 1.0 if reason_right else 0.0,
                 expected=payload.reasons[key.reason], channel=MC_REASONED),
    ]
    if answer_right and reason_right:
        credit, feedback = 1.0, ""
    elif answer_right:
        credit, feedback = 0.5, "Right answer, wrong reason."
    else:
        # A wrong answer earns nothing even with the right reason: the reason
        # explains an answer, and it does not explain that one.
        credit, feedback = 0.0, "That isn't the one."
    return graded(
        credit, parts=parts, feedback=feedback,
        misconception=None if credit >= 1.0 else key.misconception,
    )


def grade_case(payload, key, answer) -> Grade:
    """Choice parts now; written parts are marked pending for the AI adapter
    (spec §4.10), so this grade is provisional until step 10 finishes it."""
    parts = []
    for i, (part, part_key) in enumerate(zip(payload.parts, key.parts, strict=True)):
        given = answer.parts.get(i)
        if isinstance(part, case_types.ChoicePart):
            right = given == part_key.correct
            parts.append(PartMark(
                part.prompt, right, 1.0 if right else 0.0,
                expected=part.options[part_key.correct], channel=MC_REASONED,
            ))
        else:
            parts.append(PartMark(
                part.prompt, None, 0.0,
                expected=part_key.model_answer, channel=FREE_RESPONSE,
            ))
    return from_parts(parts, misconception=_all_right(parts) or key.misconception)


def _all_right(parts: list[PartMark]) -> str | None:
    """``None`` when a part was missed, so the caller falls through to the
    item's misconception tag; a falsy string when every part was right, so no
    misconception is recorded for a correct answer."""
    return "" if all(p.correct for p in parts) else None


GRADERS = {
    "mc": grade_mc,
    "tf": grade_tf,
    "predict": grade_predict,
    "manip": grade_manip,
    "data": grade_data,
    "design": grade_design,
    "passage": grade_passage,
    "why": grade_why,
    "case": grade_case,
}

__all__ = ["GRADERS"]
