"""Graph Mode signals (services/graph_mode/signals.py): Mix-up, Stuck, Resting.

Resting counts ANSWERS in the 14-day window (``Activity.responses_14d``, read
off ``quiz_responses`` by map.py) and how far mastery moved over the same days
(``net_14d``, off ``node_mastery_events``), as build spec 7.4 puts it.
"""

from __future__ import annotations

import pytest

from services.graph_mode import signals as S
from services.graph_mode.model import Concept
from services.graph_mode.signals import Activity, Response, signals_for

CONCEPT = Concept(id="x", name="Cells", course_id="c", color="", p=0.5, st="progress")


def r(attempt, q="q1", idx=1, ok=False):
    return Response(attempt_id=attempt, question_hash=q, selected_index=idx, is_correct=ok)


def keys(act):
    return [s.key for s in signals_for(CONCEPT, act)]


def test_constants():
    assert (S.STUCK_RESPONSES, S.STUCK_ATTEMPTS, S.STUCK_RUN) == (8, 2, 3)
    assert (S.RESTING_RESPONSES, S.RESTING_DELTA, S.RESTING_WINDOW_DAYS) == (10, 0.05, 14)
    assert S.MIX_UP_ATTEMPTS == 2


def test_no_history_means_no_signal():
    assert signals_for(CONCEPT, None) == []
    assert signals_for(CONCEPT, Activity()) == []


# --- Mix-up -----------------------------------------------------------------


def test_mix_up_same_wrong_option_on_the_same_question_in_two_attempts():
    act = Activity(responses=[r("a1"), r("a2")])
    (sig,) = signals_for(CONCEPT, act)
    assert sig.key == "mix_up" and sig.name == "Mix-up"
    assert "Cells" in sig.says and "2 separate attempts" in sig.says


def test_mix_up_counts_attempts_not_answers():
    assert keys(Activity(responses=[r("a1"), r("a1"), r("a1")])) == []


def test_mix_up_needs_the_same_option():
    assert keys(Activity(responses=[r("a1", idx=1), r("a2", idx=2)])) == []


def test_mix_up_needs_the_same_question():
    assert keys(Activity(responses=[r("a1", q="q1"), r("a2", q="q2")])) == []


def test_mix_up_ignores_correct_answers():
    assert keys(Activity(responses=[r("a1", ok=True), r("a2", ok=True)])) == []
    assert keys(Activity(responses=[r("a1", ok=True), r("a2")])) == []


def test_mix_up_ignores_answers_whose_question_could_not_be_identified():
    assert keys(Activity(responses=[r("a1", q=""), r("a2", q="")])) == []


def test_mix_up_reports_the_worst_repeat():
    act = Activity(responses=[r("a1"), r("a2"), r("a3"), r("a1", q="q2"), r("a2", q="q2")])
    (sig,) = signals_for(CONCEPT, act)
    assert "3 separate attempts" in sig.says


def test_mix_up_one_attempt_is_not_a_pattern_even_across_questions():
    assert keys(Activity(responses=[r("a1", q="q1"), r("a1", q="q2")])) == []


# --- Stuck ------------------------------------------------------------------


def answers(flags, attempts=2):
    return [r(f"a{i % attempts}", q=f"q{i}", idx=i, ok=f) for i, f in enumerate(flags)]


def test_stuck_at_exactly_eight_answers_over_two_attempts():
    act = Activity(responses=answers([False] * 8))
    assert keys(act) == ["stuck"]
    (sig,) = signals_for(CONCEPT, act)
    assert "8 times across 2 attempts" in sig.says and "3 right in a row" in sig.says


def test_not_stuck_at_seven_answers():
    assert keys(Activity(responses=answers([False] * 7))) == []


def test_not_stuck_in_a_single_attempt():
    assert keys(Activity(responses=answers([False] * 12, attempts=1))) == []


def test_not_stuck_after_three_right_in_a_row():
    assert keys(Activity(responses=answers([False] * 5 + [True] * 3))) == []
    assert keys(Activity(responses=answers([True] * 3 + [False] * 5))) == []


def test_two_right_in_a_row_is_still_stuck():
    assert keys(Activity(responses=answers([True, True, False, True, True, False, False, False]))) == ["stuck"]


def test_a_broken_run_does_not_count():
    assert keys(Activity(responses=answers([True, True, False, True, True, False, True, True]))) == ["stuck"]


def test_stuck_counts_correct_answers_toward_the_total():
    assert keys(Activity(responses=answers([True, False] * 4))) == ["stuck"]


# --- Resting ----------------------------------------------------------------


def test_resting_with_ten_answers_and_almost_no_movement():
    (sig,) = signals_for(CONCEPT, Activity(responses_14d=10, net_14d=0.049))
    assert sig.key == "resting" and sig.name == "Resting"
    assert "10 answers" in sig.says and "14 days" in sig.says


def test_not_resting_with_nine_answers():
    assert keys(Activity(responses_14d=9, net_14d=0.0)) == []


def test_not_resting_once_it_moved_five_points():
    assert keys(Activity(responses_14d=10, net_14d=0.05)) == []
    assert keys(Activity(responses_14d=10, net_14d=0.2)) == []


def test_resting_counts_a_fall_as_movement_too():
    assert keys(Activity(responses_14d=10, net_14d=-0.05)) == []
    assert keys(Activity(responses_14d=10, net_14d=-0.049)) == ["resting"]


def test_resting_with_exactly_no_change():
    assert keys(Activity(responses_14d=40, net_14d=0.0)) == ["resting"]


# --- together ---------------------------------------------------------------


def test_signals_come_in_a_fixed_order_and_can_stack():
    act = Activity(responses=answers([False] * 8, attempts=2), responses_14d=12, net_14d=0.0)
    # every wrong answer is on its own question, so no mix-up here
    assert keys(act) == ["stuck", "resting"]
    both = Activity(
        responses=[r(f"a{i % 2}", q="same", idx=2) for i in range(8)],
        responses_14d=12,
        net_14d=0.0,
    )
    assert keys(both) == ["mix_up", "stuck", "resting"]


def test_attempts_property_counts_distinct_attempts():
    assert Activity(responses=[r("a"), r("a"), r("b")]).attempts == 2
    assert Activity().attempts == 0


@pytest.mark.parametrize("n", [0, 1])
def test_silence_is_cheap(n):
    assert signals_for(CONCEPT, Activity(responses=answers([True] * n))) == []


# ── the on-map label (spec M24) ─────────────────────────────────────────────


def test_each_signal_carries_a_short_label_in_the_students_own_numbers():
    mix_up = signals_for(CONCEPT, Activity(responses=[r("a1"), r("a2"), r("a3")]))
    assert [s.label for s in mix_up if s.key == "mix_up"] == ["same mistake ×3"]

    stuck = signals_for(CONCEPT, Activity(responses=answers([False] * 8)))
    assert [s.label for s in stuck if s.key == "stuck"] == ["8 tries, no streak"]

    resting = signals_for(CONCEPT, Activity(responses_14d=31, net_14d=0.012))
    assert [s.label for s in resting] == ["31 answers, +1"]
    slipping = signals_for(CONCEPT, Activity(responses_14d=12, net_14d=-0.02))
    assert [s.label for s in slipping] == ["12 answers, -2"]
