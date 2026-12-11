"""The deterministic graders (plan Phase 2 step 9; spec §4, §5.1, §5.2).

Three layers:

1. a table over EVERY type — a right answer is correct, a wrong one is not,
   and a garbage body is a 400 rather than a wrong answer;
2. the partial-credit rules, one test per rule, because each is a different
   decision about what nearly-knowing means;
3. the places a grader must NOT call a model — a non-number in `calc`, a
   wrong line in `flaw`, an empty answer anywhere.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import catalog, grading
from services.quiz_v2.grading import result
from services.quiz_v2.types import ItemInvalid
from tests.quiz_v2_fixtures import ITEMS

ALL_TYPES = sorted(catalog.TYPE_KEYS)


def g(type_key: str, answer):
    f = ITEMS[type_key]
    return grading.grade(type_key, f["payload"], f["key"], answer)


def right(type_key: str):
    return g(type_key, ITEMS[type_key]["right"])


def wrong(type_key: str):
    return g(type_key, ITEMS[type_key]["wrong"])


# ── Every type ──────────────────────────────────────────────────────────────


def test_every_type_has_a_grader():
    assert set(grading.GRADERS) == set(catalog.TYPE_KEYS)


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_right_answer_is_correct_or_waiting_on_the_rubric(type_key):
    grade = right(type_key)
    if grade.needs_ai:
        # A mixed item (a case, a flaw) can have decided parts worth credit
        # AND parts still pending; what it may never be is final.
        assert not grade.is_final, f"{type_key}: {grade}"
        assert grade.outcome != result.CORRECT, f"{type_key}: {grade}"
    else:
        assert grade.outcome == result.CORRECT, f"{type_key}: {grade}"


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_wrong_answer_never_scores_full_marks(type_key):
    assert wrong(type_key).outcome != result.CORRECT


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_the_outcome_always_agrees_with_the_credit(type_key):
    for grade in (right(type_key), wrong(type_key)):
        if grade.outcome in (result.CORRECT, result.PARTIAL, result.WRONG):
            assert grade.outcome == result.outcome_for(grade.credit)


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_credit_is_always_inside_zero_to_one(type_key):
    for grade in (right(type_key), wrong(type_key)):
        assert 0.0 <= grade.credit <= 1.0


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_malformed_answer_body_is_refused_not_graded_wrong(type_key):
    """Spec §7: a body that is not the type's answer shape is a CLIENT bug.
    Grading it wrong would record evidence against a student for a bug in
    their browser."""
    with pytest.raises(ItemInvalid):
        g(type_key, {"not_a_field": "at all"})


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_an_unreadable_item_is_uncheckable_not_wrong(type_key):
    """A stored item whose halves no longer parse — a schema change, a
    truncated decrypt — is the ITEM's failure. The student is never told they
    were wrong for it."""
    grade = grading.grade(
        type_key, {"prompt": "x"}, ITEMS[type_key]["key"], ITEMS[type_key]["right"]
    )
    assert grade.outcome == result.UNGRADED
    assert grade.unchecked_reason == "item_unreadable"


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_every_part_says_what_was_expected(type_key):
    """The feedback card draws from these, and a part with no expected value
    would show the student a blank where the answer should be."""
    for part in right(type_key).parts:
        assert part.expected is not None, f"{type_key}: {part.label}"


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_correct_answer_records_no_misconception(type_key):
    """Spec §5.5: a misconception is recorded from the ANSWER, never from the
    item. An item that carries a tag is not evidence this student holds it."""
    grade = right(type_key)
    if grade.outcome == result.CORRECT:
        assert grade.misconception in (None, "")


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_every_part_names_the_channel_its_observation_lands_on(type_key):
    """Spec §8.2: the evidence mapping reads the channel off the part rather
    than guessing, because only the grader knows whether a compare cell was a
    choice or free text."""
    for part in right(type_key).parts:
        assert part.channel in ("mc", "mc_reasoned", "free_response", "teachback_llm")


# ── mc ──────────────────────────────────────────────────────────────────────


def test_a_single_answer_mc_is_exact():
    assert g("mc", {"selected": [0]}).credit == 1.0
    assert g("mc", {"selected": [1]}).credit == 0.0


def test_a_multi_select_loses_a_hit_for_a_stray_pick():
    """Spec §4.1: credit = (hits - extras) / |key| when at least one hit and
    at most one extra. Two strays is guessing broadly, and the formula stops
    rewarding it."""
    payload = {**ITEMS["mc"]["payload"], "multi": True}
    key = {"correct": [0, 2]}

    def grade(selected):
        return grading.grade("mc", payload, key, {"selected": selected})

    assert grade([0, 2]).credit == 1.0            # both, nothing extra
    assert grade([0]).credit == 0.5               # one of two
    assert grade([0, 2, 1]).credit == 0.5         # both, one stray
    assert grade([0, 1]).credit == 0.0            # one hit, one stray
    assert grade([1, 3]).credit == 0.0            # no hits


def test_a_confident_wrong_pick_carries_its_distractor_tag():
    payload = ITEMS["mc"]["payload"]
    key = {"correct": [0], "distractor_misconceptions":
           ["", "confuses-mi-and-mii", "", ""]}
    assert grading.grade("mc", payload, key, {"selected": [1]}).misconception == \
        "confuses-mi-and-mii"
    assert grading.grade("mc", payload, key, {"selected": [2]}).misconception is None


# ── why: the half that makes it worth asking ────────────────────────────────


def test_right_answer_wrong_reason_is_exactly_half():
    grade = g("why", {"answer": 0, "reason": 1})
    assert grade.credit == 0.5
    assert grade.outcome == result.PARTIAL
    assert "wrong reason" in grade.feedback.lower()


def test_a_wrong_answer_earns_nothing_even_with_the_right_reason():
    """The reason explains an answer, and it does not explain that one."""
    assert g("why", {"answer": 1, "reason": 0}).credit == 0.0


def test_why_produces_two_parts_on_two_channels():
    """Spec §8.2: the recognition and the reasoning are separate
    observations, so the learner model can see one land and the other not."""
    parts = g("why", {"answer": 0, "reason": 1}).parts
    assert [p.channel for p in parts] == ["mc", "mc_reasoned"]


# ── passage: the half-credit sentence ───────────────────────────────────────


def test_an_also_accepted_sentence_is_half_credit():
    grade = g("passage", {"parts": {0: 0, 1: 4}})
    evidence = grade.parts[1]
    assert evidence.credit == 0.5
    assert "directly" in (evidence.note or "")


def test_a_sentence_that_supports_nothing_is_zero():
    assert g("passage", {"parts": {0: 0, 1: 7}}).parts[1].credit == 0.0


# ── sequence: Kendall ───────────────────────────────────────────────────────


def test_one_adjacent_swap_in_a_four_item_sequence_keeps_most_of_the_credit():
    """1 - 1/6: a student who swaps two neighbours knows the process."""
    grade = g("sequence", {"order": [3, 1, 0, 2]})
    assert grade.credit == pytest.approx(1 - 1 / 6)
    assert grade.outcome == result.PARTIAL


def test_a_reversed_sequence_scores_nothing():
    key_order = ITEMS["sequence"]["key"]["order"]
    assert g("sequence", {"order": list(reversed(key_order))}).credit == 0.0


def test_a_sequence_that_is_not_a_permutation_scores_zero_rather_than_raising():
    """A grader is not the place to refuse an answer the type model already
    accepted."""
    assert g("sequence", {"order": [0, 0]}).credit == 0.0


def test_a_nearly_right_sequence_is_flagged_near():
    """Spec §8.2: credit at or above 0.8 but under full marks counts as
    correct at half weight, because "almost the right order" is not the same
    kind of not-knowing as "the wrong order"."""
    assert g("sequence", {"order": [3, 1, 0, 2]}).near


# ── highlight: F1 ───────────────────────────────────────────────────────────


def test_highlighting_everything_does_not_score_full_marks():
    """Recall alone would give it to them; F1 does not."""
    grade = g("highlight", {"spans": [0, 1, 2]})
    assert 0 < grade.credit < 1.0
    assert "more than you needed" in (grade.parts[0].note or "")


def test_highlighting_nothing_relevant_scores_zero():
    assert g("highlight", {"spans": [0, 2]}).credit == 0.0


# ── position ────────────────────────────────────────────────────────────────


def test_the_right_order_scores_full_marks_even_slightly_off_the_values():
    grade = g("position", {"positions": [0.2, 0.55, 0.95]})
    assert grade.credit == 1.0


def test_the_right_order_with_a_marker_far_off_still_scores_but_says_so():
    """Spec §4.21: knowing the order IS the skill; the values are the
    stricter check, reported rather than required."""
    grade = g("position", {"positions": [0.4, 0.45, 0.99]})
    assert grade.credit == 1.0
    assert "a little off" in (grade.parts[0].note or "")


def test_getting_only_the_first_marker_right_is_partial():
    grade = g("position", {"positions": [0.1, 0.9, 0.5]})
    assert grade.credit == 0.5


# ── sketch ──────────────────────────────────────────────────────────────────


def test_a_curve_that_misses_one_key_point_keeps_the_others():
    grade = g("sketch", {"strokes": [
        [0.1, 0.5], [0.4, 1.0], [0.7, 0.5], [0.95, 0.9],
    ]})
    assert grade.credit == pytest.approx(0.75)


def test_a_curve_that_stops_early_answers_nothing_about_the_rest():
    """Interpolating off the end would invent an answer the student did not
    give."""
    grade = g("sketch", {"strokes": [[0.1, 0.5], [0.4, 1.0]]})
    assert [p.correct for p in grade.parts] == [True, True, False, False]


# ── build ───────────────────────────────────────────────────────────────────


def test_build_is_all_or_nothing():
    """Spec §4.26: the right words in the wrong order are a different claim."""
    assert g("build", {"sequence": [0, 2, 1]}).credit == 0.0
    assert g("build", {"sequence": [0, 1, 2]}).credit == 1.0


# ── calc: value and unit ────────────────────────────────────────────────────


def test_right_number_wrong_unit_is_half_and_names_the_unit():
    grade = g("calc", {"value": "1.6", "unit": "ng"})
    assert grade.credit == 0.5
    assert "pg" in grade.feedback


def test_the_same_quantity_in_another_unit_is_half_not_zero():
    """1600 fg is the right quantity; the conversion the question asked for
    is exactly what was not done."""
    grade = g("calc", {"value": "0.0016", "unit": "ng"})
    assert grade.credit == 0.5
    assert "right quantity" in grade.feedback


def test_a_non_number_is_wrong_and_no_model_is_asked():
    """Spec §5.4: "that isn't a number" is true and useful, and routing it to
    a model would spend a call to say the same."""
    grade = g("calc", {"value": "about half", "unit": "pg"})
    assert grade.outcome == result.WRONG
    assert grade.feedback == "That isn't a number."
    assert not grade.needs_ai


def test_a_fraction_and_a_decimal_are_the_same_answer():
    assert g("calc", {"value": "8/5", "unit": "pg"}).credit == 1.0


# ── steps ───────────────────────────────────────────────────────────────────


def test_each_step_is_graded_independently_so_one_slip_does_not_cascade():
    """A student who sets the problem up right and slips in step two still
    shows they can set it up."""
    grade = g("steps", {"steps": ["3.2", "9.9"]})
    assert grade.credit == 0.5
    assert [p.correct for p in grade.parts] == [True, False]


def test_the_feedback_names_the_first_wrong_step():
    grade = g("steps", {"steps": ["6.4", "1.6"]})
    assert grade.feedback.startswith("DNA per cell after meiosis I: 3.2 pg")
    assert "halves" in grade.feedback


# ── fill ────────────────────────────────────────────────────────────────────


def test_each_blank_is_graded_on_its_own():
    """One right and one blank: the right one keeps its credit, and the
    empty one is settled here rather than sent anywhere."""
    grade = g("fill", {"blanks": {"phase": "Prophase I", "structure": ""}})
    assert grade.credit == 0.5
    assert [p.correct for p in grade.parts] == [True, False]
    assert not grade.needs_ai


def test_an_unmatched_blank_waits_for_the_model_rather_than_being_marked_wrong():
    """Spec §4.3: a synonym or a spelling is the model's call — for THAT
    blank, not for the whole answer."""
    grade = g("fill", {"blanks": {"phase": "first prophase", "structure": "chiasmata"}})
    assert grade.needs_ai == ["phase"]
    assert grade.parts[0].correct is None
    assert grade.parts[1].correct is True


def test_an_empty_blank_is_wrong_without_asking_anyone():
    grade = g("fill", {"blanks": {"phase": "", "structure": "chiasmata"}})
    assert grade.parts[0].correct is False
    assert not grade.needs_ai


def test_a_numeric_blank_answered_with_words_is_wrong_not_pending():
    payload = {
        "prompt": "Fill it in.",
        "concept": {"name": "Meiosis"},
        "source": {"kind": "general"},
        "segments": ["A human gamete has ", {"blank": "n"}, " chromosomes."],
    }
    key = {"blanks": {"n": {"numeric": {"value": 23.0, "tol": 0.0}}}}
    grade = grading.grade("fill", payload, key, {"blanks": {"n": "twenty-three"}})
    assert grade.parts[0].correct is False
    assert not grade.needs_ai
    assert grading.grade("fill", payload, key, {"blanks": {"n": "23"}}).credit == 1.0


# ── flaw ────────────────────────────────────────────────────────────────────


def test_a_wrong_line_scores_zero_and_the_fix_is_never_read():
    """A fix for a line that was not broken is not a fix, and sending it to a
    model would spend a call to reach the same answer."""
    grade = g("flaw", {"line": 0, "fix": "This is a beautifully argued correction."})
    assert grade.credit == 0.0
    assert not grade.needs_ai


def test_the_right_line_with_no_fix_is_half():
    grade = g("flaw", {"line": 1, "fix": "  "})
    assert grade.credit == 0.5
    assert not grade.needs_ai


def test_the_right_line_with_a_fix_waits_for_the_model():
    grade = g("flaw", {"line": 1, "fix": "Homologues separate, not chromatids."})
    assert grade.needs_ai == ["Fix"]


# ── short / scenario / explain / dialogue ───────────────────────────────────


def test_an_accepted_phrasing_is_correct_without_a_model_call():
    """The common phrasings then grade identically every time, and only the
    answers a human would have to read reach a model."""
    grade = g("short", {"text": "Crossing over and independent assortment."})
    assert grade.outcome == result.CORRECT
    assert not grade.needs_ai


def test_an_unlisted_phrasing_waits_for_the_rubric_grader():
    grade = g("short", {"text": "Because the homologues swap bits and sort randomly."})
    assert grade.needs_ai == ["Answer"]


@pytest.mark.parametrize("type_key", ["short", "scenario", "explain"])
def test_an_empty_written_answer_is_wrong_without_a_model_call(type_key):
    grade = g(type_key, {"text": "   "})
    assert grade.outcome == result.WRONG
    assert not grade.needs_ai


def test_a_dialogue_with_no_student_turn_is_wrong_without_a_model_call():
    grade = g("dialogue", {"transcript": [
        {"speaker": "persona", "text": "Meiosis I splits the chromatids, right?"},
    ]})
    assert grade.outcome == result.WRONG
    assert not grade.needs_ai


def test_a_provisional_grade_never_reads_better_than_it_will_turn_out_to_be():
    """Pending parts count as 0 until they come back, so a student is never
    shown a score that then falls."""
    grade = g("explain", {"text": "Meiosis one separates the homologous pairs."})
    assert grade.credit == 0.0
    assert not grade.is_final


# ── compare ─────────────────────────────────────────────────────────────────


def test_option_cells_are_graded_in_code_and_free_cells_wait():
    payload = {**ITEMS["compare"]["payload"]}
    payload.pop("cell_options")
    key = {"cells": [["Two", "Four"], ["No", "Yes"], ["One", "Two"]],
           "accepted": {"0,0": ["2"]}}
    grade = grading.grade("compare", payload, key, {"cells": [
        ["2", "Four"], ["No", "probably yes"], ["One", ""],
    ]})
    assert [p.correct for p in grade.parts] == [True, True, True, None, True, False]
    assert grade.needs_ai == ["Daughter cells / Meiosis"]


# ── the result helpers ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "credit,outcome",
    [(1.0, result.CORRECT), (0.999, result.CORRECT), (0.9989, result.PARTIAL),
     (0.5, result.PARTIAL), (0.0001, result.PARTIAL), (0.0, result.WRONG)],
)
def test_the_outcome_boundary_is_the_spec_boundary(credit, outcome):
    assert result.outcome_for(credit) == outcome


def test_a_credit_summed_from_thirds_still_reads_correct():
    """Three parts of one third each land on 0.9999999999999999, and a
    student who answered every part correctly must not read "partial"."""
    parts = [result.PartMark(str(i), True, 1.0) for i in range(3)]
    assert result.from_parts(parts).outcome == result.CORRECT


def test_credit_is_clamped_rather_than_refused():
    """A grader that computed 1.0000000002 from a sum of fractions is right,
    and refusing it would turn a correct answer into a 500."""
    assert result.graded(1.0000000002).credit == 1.0
    assert result.graded(-0.5).credit == 0.0


def test_an_unchecked_grade_is_ungraded_with_no_credit():
    grade = result.unchecked("grader_timeout")
    assert (grade.outcome, grade.credit) == (result.UNGRADED, 0.0)
    assert grade.unchecked_reason == "grader_timeout"


def test_a_skip_is_its_own_outcome():
    assert result.skipped().outcome == result.SKIPPED


def test_filling_in_a_pending_part_redoes_the_credit_and_the_outcome():
    before = result.from_parts([
        result.PartMark("a", True, 1.0),
        result.PartMark("b", None, 0.0),
    ])
    assert before.credit == 0.5 and before.needs_ai == ["b"]
    after = result.with_parts(before, [
        result.PartMark("a", True, 1.0),
        result.PartMark("b", True, 1.0),
    ])
    assert after.outcome == result.CORRECT
    assert after.is_final
