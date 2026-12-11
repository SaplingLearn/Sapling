"""Readiness is advice, and wrong advice costs a grade (step 11f; §8.6).

A bar that reads 94% is a summary a student can discount. "Exam ready" is a
sentence they will act on — they will stop studying — so the two are built
differently on purpose, and most of these tests are about the ways a rollup
could read better than the truth.
"""
from __future__ import annotations

from dataclasses import dataclass

from learning.params import BKT_MASTERED, BKT_MASTERED_MIN_STRONG, BKT_PROFICIENT
from services.quiz_v2.rollups import (
    DEFAULT_WEIGHT,
    PROFICIENT_AT,
    by_scope,
    readiness_for,
)


@dataclass
class State:
    """What `read_states` hands back, decayed to now."""

    p_known: float = 0.5
    n_strong_unassisted: int = 0
    opps: int = 1
    retrievability: float | None = None


def mastered() -> State:
    return State(p_known=BKT_MASTERED, n_strong_unassisted=BKT_MASTERED_MIN_STRONG)


def proficient() -> State:
    return State(p_known=BKT_PROFICIENT, n_strong_unassisted=1)


def learning(p: float = 0.5) -> State:
    return State(p_known=p, n_strong_unassisted=1)


def untouched() -> State:
    """Moved only by a neighbour's propagation: never answered."""
    return State(p_known=0.7, opps=0)


# ── the mean (§8.6) ─────────────────────────────────────────────────────────


def test_readiness_is_the_mean_of_what_each_concept_shows():
    result = readiness_for(["a", "b"], {"a": learning(0.4), "b": learning(0.6)})
    assert result.readiness == 0.5


def test_a_mastered_concept_counts_as_one_whatever_its_belief_says():
    """§8.6: mastered concepts at 1.0 — the graph's 100% and the rollup must
    be the same statement."""
    assert readiness_for(["a"], {"a": mastered()}).readiness == 1.0


def test_a_concept_with_no_state_counts_as_nothing_rather_than_being_skipped():
    """Skipping it would make a course with one answered concept read 100%."""
    assert readiness_for(["a", "b"], {"a": mastered()}).readiness == 0.5


def test_a_concept_moved_only_by_a_neighbour_is_not_started():
    assert readiness_for(["a"], {"a": untouched()}).readiness == 0.0


def test_the_percent_is_floored_never_rounded_up():
    """A student told 95% when they are at 94.6 has been told something they
    can check."""
    assert readiness_for(["a"], {"a": learning(0.946)}).percent == 94


# ── exam weights ────────────────────────────────────────────────────────────


def test_exam_coverage_weights_the_mean():
    result = readiness_for(
        ["a", "b"],
        {"a": mastered(), "b": learning(0.0)},
        weights={"a": 3.0, "b": 1.0},
    )
    assert result.readiness == 0.75


def test_a_concept_the_coverage_table_does_not_name_still_counts_once():
    """An exam naming six of nine concepts is a statement about those six,
    not a claim that the other three are worthless."""
    result = readiness_for(["a", "b"], {"a": mastered(), "b": learning(0.0)},
                           weights={"a": DEFAULT_WEIGHT})
    assert result.readiness == 0.5


def test_a_malformed_weight_falls_back_rather_than_dropping_the_concept():
    """Dropping it would make the number quietly optimistic, which is the one
    direction it must never fail in."""
    result = readiness_for(["a", "b"], {"a": mastered(), "b": learning(0.0)},
                           weights={"a": 1.0, "b": "not a number"})
    assert result.readiness == 0.5


def test_a_zero_weight_falls_back_too():
    result = readiness_for(["a", "b"], {"a": mastered(), "b": learning(0.0)},
                           weights={"a": 1.0, "b": 0.0})
    assert result.readiness == 0.5


# ── "fully mastered" is a claim, not an average ─────────────────────────────


def test_every_concept_mastered_is_fully_mastered():
    assert readiness_for(["a", "b"], {"a": mastered(), "b": mastered()}).fully_mastered


def test_one_untouched_concept_keeps_it_false_however_good_the_rest_are():
    result = readiness_for(["a", "b", "c"],
                           {"a": mastered(), "b": mastered(), "c": learning(0.97)})
    assert result.readiness > 0.98
    assert not result.fully_mastered


def test_proficient_is_not_mastered():
    result = readiness_for(["a"], {"a": proficient()})
    assert result.proficient == 1
    assert result.mastered == 0
    assert not result.fully_mastered


def test_proficient_uses_the_learner_models_own_bar():
    """Not a quiz-local number: the two must not be able to drift apart."""
    assert PROFICIENT_AT == BKT_PROFICIENT


# ── "exam ready" is advice ──────────────────────────────────────────────────


def test_every_exam_concept_proficient_and_none_due_is_exam_ready():
    states = {"a": proficient(), "b": mastered()}
    assert readiness_for(["a", "b"], states, exam_scope=True).exam_ready


def test_one_concept_below_proficient_is_not_exam_ready():
    states = {"a": proficient(), "b": learning(0.9)}
    assert not readiness_for(["a", "b"], states, exam_scope=True).exam_ready


def test_a_due_concept_is_not_exam_ready():
    """The half that stops it going green the day after a cram and staying
    green through the decay."""
    crammed = State(p_known=BKT_PROFICIENT, n_strong_unassisted=1, retrievability=0.5)
    assert not readiness_for(["a"], {"a": crammed}, exam_scope=True).exam_ready


def test_exam_ready_is_never_claimed_about_a_scope_with_no_exam():
    """A sentence with no meaning is worse than no sentence."""
    assert not readiness_for(["a"], {"a": mastered()}).exam_ready


def test_an_empty_scope_is_not_ready():
    """"You are ready for the unit we know nothing about" is the most
    dangerous thing this could say."""
    result = readiness_for([], {})
    assert result.readiness == 0.0
    assert not result.fully_mastered
    assert not result.exam_ready


# ── the scope's due count (§8.5) ────────────────────────────────────────────
#
# Whether ONE concept is due for review is `learner_next.is_due`, asked
# through `reviews.is_due_state` and tested with the planner's input. What is
# left here is the count inside a readiness answer, which keeps the retention
# check it was written with.


def test_an_exam_inside_the_window_raises_the_bar():
    faded = {"a": State(retrievability=0.92)}
    assert readiness_for(["a"], faded).due == 0
    assert readiness_for(["a"], faded, exam_within_days=3).due == 1


def test_a_concept_never_learned_is_not_counted_as_due():
    """It has never been learned, so there is nothing to have forgotten;
    counting it as due as well as unmastered would charge it twice and make a
    fresh course look like a backlog."""
    states = {"b": State(retrievability=None)}
    assert readiness_for(["a", "b"], states).due == 0


def test_due_concepts_are_counted_for_the_scope():
    states = {"a": State(retrievability=0.5), "b": State(retrievability=0.99)}
    assert readiness_for(["a", "b"], states).due == 1


# ── several scopes at once ──────────────────────────────────────────────────


def test_each_scope_is_answered_independently():
    states = {"a": mastered(), "b": learning(0.0)}
    result = by_scope({"unit 1": ["a"], "unit 2": ["b"]}, states)
    assert result["unit 1"].readiness == 1.0
    assert result["unit 2"].readiness == 0.0


def test_only_the_named_scopes_claim_exam_readiness():
    states = {"a": mastered(), "b": mastered()}
    result = by_scope({"midterm": ["a"], "course": ["b"]}, states,
                      exam_scopes=frozenset({"midterm"}))
    assert result["midterm"].exam_ready
    assert not result["course"].exam_ready


def test_a_rollup_writes_nothing():
    """Invariant 1: v2 modules never write learner state. The states handed
    in come back untouched."""
    states = {"a": mastered()}
    before = (states["a"].p_known, states["a"].n_strong_unassisted, states["a"].opps)
    readiness_for(["a"], states)
    assert (states["a"].p_known, states["a"].n_strong_unassisted,
            states["a"].opps) == before
    assert list(states) == ["a"]
