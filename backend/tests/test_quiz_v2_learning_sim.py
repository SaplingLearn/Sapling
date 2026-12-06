"""The learning simulation (step 21c; §21.4 step 2).

The simulation exists to answer one question before the flag goes on: how
often does the system call a student mastered when they are not? These tests
are about whether it is asking that question HONESTLY — a simulation that
flatters the system is worse than none, because it produces a number
somebody will sign off on.

Run on a small fixed seed, so the suite stays fast and the result is the
same on every machine.
"""
from __future__ import annotations

import pytest

from learning.params import CHANNELS
from scripts.quiz_v2_learning_sim import (
    FALSE_MASTERY_TARGET,
    LEARNER_T,
    STUCK_T,
    answers_correctly,
    passes,
    render,
    run_student,
    simulate,
)


class FixedRandom:
    """A `random.Random` stand-in that returns what the test says."""

    def __init__(self, values):
        self._values = list(values)

    def random(self) -> float:
        return self._values.pop(0) if self._values else 0.5


# ── the answer model is BKT's own ───────────────────────────────────────────


def test_a_student_who_knows_it_slips_at_the_channels_rate():
    slip = float(CHANNELS["free_response"]["S"])
    # Just under S: they slip.
    assert not answers_correctly(True, "free_response", FixedRandom([slip - 0.01]))
    # Just over: they get it right.
    assert answers_correctly(True, "free_response", FixedRandom([slip + 0.01]))


def test_a_student_who_does_not_know_it_guesses_at_the_channels_rate():
    guess = float(CHANNELS["mc"]["G"])
    assert answers_correctly(False, "mc", FixedRandom([guess - 0.01]))
    assert not answers_correctly(False, "mc", FixedRandom([guess + 0.01]))


def test_a_guessable_channel_really_is_guessable():
    """Using the channel's OWN G is what makes this a fair test — an `mc`
    item is guessable a quarter of the time, and a simulation that pretended
    otherwise would flatter the system."""
    assert float(CHANNELS["mc"]["G"]) > float(CHANNELS["free_response"]["G"])


# ── a student who learns, and one who does not ──────────────────────────────


def test_a_student_who_never_learns_is_usually_not_called_mastered():
    import random

    rng = random.Random(1)
    mastered = sum(
        run_student(0.0, "free_response", rng)[1] for _ in range(200)
    )
    assert mastered == 0


def test_a_student_who_learns_usually_is():
    import random

    rng = random.Random(1)
    results = [run_student(LEARNER_T, "free_response", rng) for _ in range(100)]
    knew = [r for r in results if r[2]]
    assert len(knew) > 80, "the learner population did not actually learn"
    assert sum(1 for r in knew if r[1]) / len(knew) > 0.8


def test_the_two_populations_are_meaningfully_different():
    assert LEARNER_T > STUCK_T * 5


# ── the report ──────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def report():
    # Small and fixed: the suite stays fast and every machine agrees.
    return simulate(students=200, seed=0)


def test_false_mastery_is_under_the_spec_target(report):
    """§21.4 step 2's bar. `is_mastered` is what the graph's 100%, the
    Mastered check and a thousand XP all rest on — a student told they have
    mastered something they have not will stop practising it."""
    for channel, row in report["channels"].items():
        assert row["false_mastery"] <= FALSE_MASTERY_TARGET, channel


def test_the_strong_channels_do_reach_mastery(report):
    """Reported beside the false rate because a system that never says
    mastered has a false rate of zero and is useless."""
    for channel in ("mc_reasoned", "free_response"):
        assert report["channels"][channel]["true_mastery"] > 0.8


def test_multiple_choice_alone_never_reaches_mastery(report):
    """§8.4: `mc` cannot supply a strong observation, so a student who only
    ever clicks options never reads as mastered however high the belief
    climbs. 0%/0% here is the rule working, not a broken row."""
    assert report["channels"]["mc"]["true_mastery"] == 0.0
    assert report["channels"]["mc"]["false_mastery"] == 0.0


def test_both_populations_are_actually_present(report):
    """A report where everyone learned would have nothing to measure false
    mastery against."""
    for row in report["channels"].values():
        assert row["knew"] > 0 and row["did_not_know"] > 0


def test_the_same_seed_gives_the_same_report():
    """So a report pasted into a PR can be reproduced."""
    assert simulate(students=100, seed=3) == simulate(students=100, seed=3)


def test_a_different_seed_gives_a_different_one():
    assert simulate(students=100, seed=3) != simulate(students=100, seed=4)


# ── the gate ────────────────────────────────────────────────────────────────


def test_a_passing_report_passes(report):
    assert passes(report)


def test_a_report_over_the_target_fails():
    """The script exits non-zero so a release step can use it as a gate
    rather than something a person has to read."""
    assert not passes({
        "channels": {"free_response": {"false_mastery": 0.2}},
    })


def test_the_rendered_report_states_the_target_and_the_verdict(report):
    text = render(report)
    assert "false mastery" in text
    assert "RESULT:" in text
    assert "§21.4" in text


def test_the_rendered_report_explains_the_mc_row(report):
    """A reader who did not know §8.4 would otherwise think it was broken."""
    assert "never reach mastered" in render(report)
