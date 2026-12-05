"""Finishing a grade the deterministic pass could not (plan Phase 2 step 10;
spec §5.3, §5.4).

Two things are being tested. That the SERVER decides the credit from the
criteria the model met, not the model's own verdict. And that not deciding is
a real answer: a timeout, an outage, a refusal or a grader that is not sure
enough all end as "couldn't check", because guessing in either direction
would bias the belief in a way nobody could see.
"""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from learning.params import GRADER_ANSWER_MAX_CHARS, GRADER_LOW_CONFIDENCE
from services.quiz_v2.grading import ai, result

CRITERIA = [
    ai.Criterion("c1", "Names the loss of crossing over", 0.5),
    ai.Criterion("c2", "Predicts aneuploid gametes", 0.5),
]


def request(text: str = "No crossing over, so the gametes are aneuploid.", **kw):
    base = {
        "item_id": "qi-1",
        "label": "Answer",
        "prompt": "What would you expect in the gametes, and why?",
        "model_answer": "Without pairing there is no crossing over, so gametes are aneuploid.",
        "criteria": CRITERIA,
        "student_text": text,
    }
    base.update(kw)
    return ai.RubricRequest(**base)


def grader_result(**kw):
    from agents.grader import GradeResult

    base = {"confidence": 0.9, "item_results": {"c1": True, "c2": True},
            "all_yes": True, "feedback_hint": "", "backend": "claude"}
    base.update(kw)
    return GradeResult(**base)


# ── The server decides the credit ───────────────────────────────────────────


def test_credit_is_the_weighted_share_of_the_criteria_met():
    assert ai.credit_for(CRITERIA, {"c1": True, "c2": True}) == 1.0
    assert ai.credit_for(CRITERIA, {"c1": True, "c2": False}) == 0.5
    assert ai.credit_for(CRITERIA, {}) == 0.0


def test_a_heavier_criterion_carries_more_of_the_credit():
    weighted = [ai.Criterion("c1", "the main point", 0.8),
                ai.Criterion("c2", "a detail", 0.2)]
    assert ai.credit_for(weighted, {"c1": True, "c2": False}) == pytest.approx(0.8)
    assert ai.credit_for(weighted, {"c1": False, "c2": True}) == pytest.approx(0.2)


def test_a_rubric_with_no_weight_scores_nothing_rather_than_dividing_by_zero():
    assert ai.credit_for([], {}) == 0.0


def test_the_models_own_verdict_does_not_decide_the_outcome():
    """Spec §5.3: "the model's verdict is advisory". A grader that said
    "correct" with one of two criteria met does not get to say so."""
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        item_results={"c1": True, "c2": False}, all_yes=True,
    ))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert verdict.decided
    assert verdict.credit == 0.5
    assert result.outcome_for(verdict.credit) == result.PARTIAL


def test_a_criterion_the_model_did_not_answer_is_not_met():
    """Strictness is the safer error: an unanswered criterion credited by
    default would hand out marks for silence."""
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        item_results={"c1": True},
    ))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert verdict.met == {"c1": True, "c2": False}


def test_a_full_pass_is_full_credit():
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result())):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert verdict.credit == 1.0


def test_the_misconception_the_answer_matched_comes_back():
    """Spec §5.5: a wrong answer that asserts a listed wrong reason records
    that key."""
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        item_results={"c1": False, "c2": False}, all_yes=False,
        matched_wrong_key="thinks-chromatids-separate-first",
    ))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert verdict.misconception == "thinks-chromatids-separate-first"


# ── Not deciding is a real answer (spec §5.4) ───────────────────────────────


def test_a_timeout_is_uncheckable_not_wrong():
    """Past eight seconds the student is staring at a spinner and would
    rather be told to try again."""
    async def never(*_args, **_kw):
        import asyncio

        await asyncio.sleep(10)

    with patch("services.quiz_v2.grading.ai.GRADER_TIMEOUT_S", 0.01), \
         patch("agents.grader.grade", never):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert not verdict.decided
    assert verdict.reason == ai.TIMEOUT


def test_a_provider_failure_is_uncheckable_not_wrong():
    """A student must not lose a graded answer to an outage."""
    with patch("agents.grader.grade", AsyncMock(side_effect=RuntimeError("502"))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert not verdict.decided
    assert verdict.reason == ai.UNAVAILABLE


def test_the_loops_own_degrade_is_carried_through():
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        unavailable=True,
    ))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert not verdict.decided
    assert verdict.reason == ai.UNAVAILABLE


def test_a_refused_answer_is_uncheckable_not_wrong():
    """An answer that addresses the grader is refused by the loop (A33).
    Grading it wrong would punish a student for a prompt-injection attempt
    the system already neutralised."""
    from agents.grader import Refusal

    refusal = next(iter(Refusal.__args__)) if hasattr(Refusal, "__args__") else "addresses_grader"
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        unavailable=True, refused=refusal,
    ))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert not verdict.decided
    assert verdict.reason == ai.REFUSED


def test_a_grader_that_is_not_sure_enough_records_nothing():
    """Spec §5.4: treating a low-confidence verdict as a verdict would
    record evidence the grader itself would not stand behind."""
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        confidence=GRADER_LOW_CONFIDENCE - 0.01,
    ))):
        verdict = asyncio.run(ai.grade_rubric(request(), deps=object()))
    assert not verdict.decided
    assert verdict.reason == ai.LOW_CONFIDENCE
    assert verdict.confidence == pytest.approx(GRADER_LOW_CONFIDENCE - 0.01)


def test_confidence_exactly_at_the_floor_is_graded():
    """The threshold is exclusive, as the loop's own rule is."""
    with patch("agents.grader.grade", AsyncMock(return_value=grader_result(
        confidence=GRADER_LOW_CONFIDENCE,
    ))):
        assert asyncio.run(ai.grade_rubric(request(), deps=object())).decided


def test_an_item_with_no_rubric_is_uncheckable_rather_than_wrong():
    """The checking step should have dropped it; this is the backstop, and a
    student is never told they got it wrong because the item was broken."""
    with patch("agents.grader.grade", AsyncMock()) as called:
        verdict = asyncio.run(ai.grade_rubric(request(criteria=[]), deps=object()))
    assert not verdict.decided
    assert verdict.reason == ai.NO_RUBRIC
    called.assert_not_called()


def test_an_answer_past_the_graders_length_cap_never_reaches_it():
    """The loop refuses it anyway; refusing here saves the call."""
    with patch("agents.grader.grade", AsyncMock()) as called:
        verdict = asyncio.run(ai.grade_rubric(
            request("x" * (GRADER_ANSWER_MAX_CHARS + 1)), deps=object()
        ))
    assert verdict.reason == ai.REFUSED
    called.assert_not_called()


# ── The cache ───────────────────────────────────────────────────────────────


def test_the_same_answer_to_the_same_item_has_the_same_cache_key():
    """Spec §5.3: a retried POST never pays for a second call — and never
    gets a DIFFERENT verdict for the same words, which matters more."""
    assert request("Crossing over stops.").cache_key() == \
        request("  crossing   OVER stops. ").cache_key()


def test_a_different_answer_has_a_different_key():
    assert request("one thing").cache_key() != request("another thing").cache_key()


def test_a_different_item_has_a_different_key():
    assert request().cache_key() != request(item_id="qi-2").cache_key()


def test_a_different_part_of_one_item_has_a_different_key():
    """A case's two written parts are two questions, and one answer to both
    must not be cached as the other's."""
    assert request().cache_key() != request(label="Part 2").cache_key()


# ── Folding a verdict back into the grade ───────────────────────────────────


def _pending_grade():
    return result.from_parts([
        result.PartMark("Choice", True, 1.0, expected="a", channel="mc_reasoned"),
        result.PartMark("Answer", None, 0.0, expected="m", channel="free_response"),
    ])


def test_a_decided_part_is_folded_in_and_the_grade_becomes_final():
    before = _pending_grade()
    assert not before.is_final

    after = ai.apply_verdict(before, "Answer", ai.RubricVerdict(
        decided=True, credit=1.0, met={"c1": True}, confidence=0.9,
        feedback="Good — you named both halves.",
    ))
    assert after.is_final
    assert after.outcome == result.CORRECT
    assert after.parts[1].correct is True
    assert after.parts[1].note == "Good — you named both halves."


def test_a_partly_met_rubric_leaves_the_item_partial():
    after = ai.apply_verdict(_pending_grade(), "Answer", ai.RubricVerdict(
        decided=True, credit=0.5, met={"c1": True, "c2": False}, confidence=0.9,
    ))
    assert after.outcome == result.PARTIAL
    assert after.credit == pytest.approx(0.75)   # 1.0 and 0.5 over two parts


def test_an_undecided_part_stays_pending_rather_than_scoring_zero():
    """The item service turns a grade that is still pending after the AI pass
    into §5.4's ungraded outcome. Quietly scoring the part zero would tell a
    student they were wrong when nobody checked."""
    before = _pending_grade()
    after = ai.apply_verdict(before, "Answer", ai.RubricVerdict(False, reason=ai.TIMEOUT))
    assert after is before
    assert not after.is_final


def test_the_other_parts_are_left_alone():
    after = ai.apply_verdict(_pending_grade(), "Answer", ai.RubricVerdict(
        decided=True, credit=0.0, met={}, confidence=0.9,
    ))
    assert after.parts[0].correct is True
    assert after.parts[0].credit == 1.0


# ── It is the loop's grader, not a new one ──────────────────────────────────


def test_the_adapter_calls_the_loops_grader_and_defines_no_agent():
    """Writing a second grader would mean writing the second opinion, the
    span check, the injection guard and the budget check again — worse — and
    then having two prompts whose verdicts could disagree."""
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "grading" / "ai.py").read_text(encoding="utf-8")
    assert "from agents.grader import grade" in source
    assert "Agent(" not in source
    assert "_SYSTEM_PROMPT" not in source


def test_the_shim_item_is_never_a_stored_check_item():
    """A145: the quiz serves no check item. The shim exists so the loop's
    grader can read a v2 rubric with its own code path, and nothing is
    written to check_items."""
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "grading" / "ai.py").read_text(encoding="utf-8")
    assert 'table("check_items")' not in source
    assert ai._as_check_item(request()).id.startswith("quizv2:")
