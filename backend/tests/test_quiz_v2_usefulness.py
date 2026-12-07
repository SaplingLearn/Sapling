"""Is this question worth asking THIS student? (plan Phase 2 step 16c;
spec §16.3, §16.5).

The five minutes of a quiz is the scarcest thing in the product, so the tests
here are mostly about the three components that are about the STUDENT rather
than the question: a perfectly written item about something they already know
is a waste of ninety seconds.
"""
from __future__ import annotations

import pytest

from services.quiz_v2.usefulness import (
    BLOOM_LEVEL,
    GROUNDING_SCORE,
    MIN_SESSION_AVERAGE,
    MIN_USEFULNESS,
    UNKNOWN_OBJECTIVE,
    WEIGHTS,
    Signals,
    components,
    is_useful,
    judge_session,
    keep_best,
    score,
    why_this_question,
)


def signals(**kw) -> Signals:
    base = {"relevance": 0.9, "grounding": "material", "bloom": "apply"}
    base.update(kw)
    return Signals(**base)


# ── The formula ─────────────────────────────────────────────────────────────


def test_the_weights_are_the_specs_and_they_sum_to_one():
    assert WEIGHTS == {
        "relevance": 0.30, "objective": 0.20, "level": 0.15,
        "need": 0.15, "novelty": 0.10, "grounding": 0.10,
    }
    assert sum(WEIGHTS.values()) == pytest.approx(1.0)


def test_relevance_outweighs_every_other_component():
    """An item about the wrong concept is not a bad question, it is the
    WRONG question, and no amount of being well-written rescues it."""
    others = [v for k, v in WEIGHTS.items() if k != "relevance"]
    assert WEIGHTS["relevance"] == max(WEIGHTS.values())
    assert WEIGHTS["relevance"] == pytest.approx(1.5 * max(others))
    assert WEIGHTS["relevance"] == pytest.approx(2 * WEIGHTS["level"])
    assert WEIGHTS["relevance"] == pytest.approx(3 * WEIGHTS["grounding"])


def test_the_score_is_between_zero_and_one():
    assert 0.0 <= score(signals(relevance=0.0, grounding="general", bloom="remember")) <= 1.0
    assert 0.0 <= score(signals(relevance=1.0, mastery=0.0, stale=True,
                                targets_misconception=True, objective=1.0)) <= 1.0


def test_every_component_is_reported_for_the_popover_and_the_analytics():
    assert set(components(signals())) == set(WEIGHTS)
    assert all(0.0 <= v <= 1.0 for v in components(signals()).values())


# ── relevance ───────────────────────────────────────────────────────────────


def test_a_verifier_rejection_makes_relevance_zero_however_similar_the_text():
    """Embedding similarity measures words; the verifier measures whether the
    question is about the concept. When they disagree, the verifier wins."""
    agreed = components(signals(relevance=0.95, verifier_agrees=True))["relevance"]
    rejected = components(signals(relevance=0.95, verifier_agrees=False))["relevance"]
    assert agreed == pytest.approx(0.95)
    assert rejected == 0.0


def test_an_item_the_verifier_rejected_is_not_useful():
    assert not is_useful(signals(relevance=0.95, verifier_agrees=False,
                                 grounding="general", bloom="remember"))


# ── need: the student, not the question ─────────────────────────────────────


def test_a_concept_the_student_has_mastered_is_worth_less_than_a_weak_one():
    """The whole reason `need` is a component: a perfect question about
    something they already know is a waste of their ninety seconds."""
    assert score(signals(mastery=0.1)) > score(signals(mastery=0.95))


def test_a_stale_concept_scores_higher_than_a_fresh_one():
    assert score(signals(stale=True)) > score(signals(stale=False))


def test_an_item_targeting_a_misconception_they_hold_scores_highest():
    """Spec §16.3: the most valuable thing to ask is the thing they are
    confidently wrong about."""
    assert score(signals(targets_misconception=True)) > score(signals(stale=True))


def test_need_is_capped_so_the_bonuses_cannot_overflow_the_component():
    weakest = components(signals(mastery=0.0, stale=True, targets_misconception=True))
    assert weakest["need"] == 1.0


# ── novelty ─────────────────────────────────────────────────────────────────


def test_something_they_saw_last_week_scores_lower():
    assert score(signals(recent_similarity=0.95)) < score(signals(recent_similarity=0.0))


def test_a_brand_new_question_gets_the_full_novelty_component():
    assert components(signals(recent_similarity=0.0))["novelty"] == 1.0


# ── level ───────────────────────────────────────────────────────────────────


def test_applying_scores_higher_than_remembering():
    """Spec §6.4 quality rule 1: at least half of a session needs reasoning,
    and the score is how that preference is expressed."""
    assert BLOOM_LEVEL["apply"] > BLOOM_LEVEL["understand"] > BLOOM_LEVEL["remember"]


def test_create_does_not_outscore_apply():
    """A quiz question asking a student to CREATE something cannot be graded
    in ninety seconds, so scoring it top would reward exactly the questions
    this product cannot ask well."""
    assert BLOOM_LEVEL["create"] <= BLOOM_LEVEL["apply"]
    assert BLOOM_LEVEL["evaluate"] <= BLOOM_LEVEL["analyze"]


def test_an_unknown_bloom_level_falls_back_rather_than_crashing():
    assert components(signals(bloom="invented"))["level"] == BLOOM_LEVEL["understand"]


# ── objective and grounding ─────────────────────────────────────────────────


def test_an_unknown_objective_is_neither_credit_nor_penalty():
    """Most courses have no exam tags, and scoring them 0 would make every
    item in those courses look useless."""
    assert components(signals(objective=None))["objective"] == UNKNOWN_OBJECTIVE
    assert 0 < UNKNOWN_OBJECTIVE < 1


def test_an_item_on_the_next_exam_outscores_one_that_is_not():
    assert score(signals(objective=1.0)) > score(signals(objective=0.0))


def test_material_outranks_catalog_outranks_general():
    assert GROUNDING_SCORE["material"] > GROUNDING_SCORE["catalog"] > GROUNDING_SCORE["general"]


def test_general_practice_is_allowed_just_ranked_lower():
    """A student with no library still gets a quiz. Grounding is a
    preference, not a gate."""
    assert GROUNDING_SCORE["general"] > 0
    assert is_useful(signals(grounding="general", mastery=0.2))


# ── The thresholds ──────────────────────────────────────────────────────────


def test_a_weak_item_is_dropped():
    weak = signals(relevance=0.1, grounding="general", bloom="remember",
                   mastery=0.95, recent_similarity=0.9, objective=0.0)
    assert score(weak) < MIN_USEFULNESS
    assert not is_useful(weak)


def test_a_good_item_clears_the_bar():
    assert is_useful(signals(mastery=0.3, objective=0.8))


def test_a_session_of_barely_acceptable_items_is_still_a_bad_session():
    """Each item passed on its own; the session average is what catches a
    quiz where nothing is quite worth asking."""
    barely = [MIN_USEFULNESS + 0.01] * 12
    verdict = judge_session(barely)
    assert not verdict.good_enough
    assert "average" in verdict.reason


def test_a_strong_session_is_good_enough():
    assert judge_session([0.8] * 12).good_enough


def test_an_exam_preset_needs_items_that_ask_for_thinking():
    """Spec §16.3: an exam-style quiz made of recall questions is not an
    exam-style quiz."""
    recall = judge_session([0.8] * 10, [BLOOM_LEVEL["remember"]] * 10, exam_preset=True)
    assert not recall.good_enough
    assert "level" in recall.reason

    thinking = judge_session([0.8] * 10, [BLOOM_LEVEL["apply"]] * 10, exam_preset=True)
    assert thinking.good_enough


def test_the_level_rule_applies_only_to_the_exam_presets():
    """A Quick recall session is MEANT to be recall."""
    assert judge_session([0.8] * 10, [BLOOM_LEVEL["remember"]] * 10,
                         exam_preset=False).good_enough


def test_no_items_is_not_a_session():
    verdict = judge_session([])
    assert not verdict.good_enough
    assert verdict.reason == "no items"


def test_the_session_bar_is_above_the_item_bar():
    """Otherwise the average check could never fire."""
    assert MIN_SESSION_AVERAGE > MIN_USEFULNESS


# ── Keeping the best ────────────────────────────────────────────────────────


def test_the_highest_scoring_items_are_kept():
    kept = keep_best([("a", 0.5), ("b", 0.9), ("c", 0.7)], 2)
    assert kept == ["b", "c"]


def test_a_tie_breaks_on_the_id_so_a_rebuild_serves_the_same_items():
    """A quiz that reshuffled on a retry would make the repetition guard and
    the E2E journeys meaningless."""
    candidates = [("c", 0.8), ("a", 0.8), ("b", 0.8)]
    assert keep_best(candidates, 2) == ["a", "b"]
    assert keep_best(list(reversed(candidates)), 2) == ["a", "b"]


def test_wanting_more_than_there_are_keeps_them_all():
    assert keep_best([("a", 0.5)], 10) == ["a"]


def test_wanting_none_keeps_none():
    assert keep_best([("a", 0.5)], 0) == []
    assert keep_best([("a", 0.5)], -3) == []


# ── "Why this question?" (§16.5) ────────────────────────────────────────────


def test_the_popover_says_what_is_actually_true_of_this_item():
    reasons = why_this_question(signals(mastery=0.3, stale=True,
                                        targets_misconception=True, objective=0.9))
    assert "You've missed this before" in reasons
    assert "It's on your next exam" in reasons
    assert "Built from your own materials" in reasons


def test_the_popover_does_not_list_every_possible_reason_every_time():
    """A popover that said everything would say nothing."""
    quiet = why_this_question(signals(mastery=0.9, stale=False,
                                      targets_misconception=False, objective=0.1))
    assert "You've missed this before" not in quiet
    assert "This one is still shaky" not in quiet


def test_a_general_item_tells_the_student_how_to_get_better_ones():
    """Spec §17, "new course, empty library": the honest label, plus what to
    do about it."""
    reasons = why_this_question(signals(grounding="general"))
    assert any("add notes" in r.lower() for r in reasons)


def test_the_score_is_pure():
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "usefulness.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "agents", "services.")) for m in modules)


# ── relevance nobody measured ───────────────────────────────────────────────
#
# Relevance is read off the passages an item was written from. A catalog or
# general item has none. Scoring that 0 is scoring it as the WRONG question.


@pytest.mark.parametrize("bloom", ["remember", "understand", "apply"])
@pytest.mark.parametrize("mastery", [0.0, 0.5, 0.9])
def test_a_question_with_no_passages_can_still_be_asked(bloom, mastery):
    assert is_useful(signals(relevance=None, grounding="general",
                             bloom=bloom, mastery=mastery))


def test_unmeasured_relevance_is_not_the_wrong_questions_zero():
    unmeasured = score(signals(relevance=None, grounding="general"))
    wrong = score(signals(relevance=0.0, grounding="general"))
    assert unmeasured > wrong


def test_a_general_question_still_ranks_below_one_from_their_material():
    assert (score(signals(relevance=None, grounding="general"))
            < score(signals(relevance=0.8, grounding="material")))


def test_a_question_the_verifier_rejected_scores_no_relevance_measured_or_not():
    assert components(signals(relevance=None, verifier_agrees=False))["relevance"] == 0.0
