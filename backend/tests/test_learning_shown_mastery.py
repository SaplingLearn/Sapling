"""The mastery number a student sees on one concept (`learning/shown_mastery.py`;
quiz v2 spec §8.4).

One function is read by everything that shows mastery, so these pin its three
rules: mastered is exactly 1.0, an unmastered concept shows its decayed
belief, and a concept with no graded answer of its own shows nothing.
"""
from __future__ import annotations

from dataclasses import dataclass

import pytest

from learning.params import BKT_MASTERED, BKT_MASTERED_MIN_STRONG
from learning.shown_mastery import MASTERED_SHOWN, UNMEASURED_SHOWN, shown_mastery


@dataclass
class FakeState:
    """A decayed LearnerState, as `read_states` hands one back."""

    p_known: float = 0.5
    n_strong_unassisted: int = 0
    opps: int = 1


def test_a_mastered_concept_shows_exactly_one():
    """Spec §8.4: every surface that says "Mastered" shows the same 100%."""
    state = FakeState(p_known=BKT_MASTERED, n_strong_unassisted=BKT_MASTERED_MIN_STRONG)
    assert shown_mastery(state) == MASTERED_SHOWN


def test_belief_alone_is_never_mastered():
    """A long run of multiple choice can push p_known high and still not buy
    mastered, because the strong-observation count is part of the rule."""
    state = FakeState(p_known=0.999, n_strong_unassisted=BKT_MASTERED_MIN_STRONG - 1)
    assert shown_mastery(state) < MASTERED_SHOWN
    assert shown_mastery(state) == pytest.approx(0.999)


def test_an_unmastered_concept_shows_its_decayed_belief():
    assert shown_mastery(FakeState(p_known=0.64)) == pytest.approx(0.64)


def test_a_concept_with_no_graded_answer_of_its_own_shows_nothing():
    """"Not started", never the prior: showing the prior would tell a student
    they are a third of the way through something they have never touched."""
    assert shown_mastery(FakeState(p_known=0.35, opps=0)) == UNMEASURED_SHOWN
    assert shown_mastery(None) == UNMEASURED_SHOWN


def test_a_corrupt_belief_is_clamped_rather_than_crashing_a_page():
    assert shown_mastery(FakeState(p_known=1.7)) == 1.0
    assert shown_mastery(FakeState(p_known=-0.2)) == 0.0
