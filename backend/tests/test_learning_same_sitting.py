"""Spec §13 A156: answers on one concept in the same sitting are not
independent evidence. The first graded answer in a sitting counts in full;
every later one in it counts at WEIGHT_SAME_SITTING, right or wrong. A sitting
ends when the concept has had no graded answer of its own for
SITTING_WINDOW_HOURS (learner_state.fsrs_last_review_at, which a neighbour's
propagation never moves). The writer journals the derived weight, so the A123
replay reproduces it without re-deciding the sitting."""

from __future__ import annotations

from datetime import timedelta

import pytest

from learning.params import BKT_L0, SITTING_WINDOW_HOURS, WEIGHT_SAME_SITTING
from tests.test_learning_evidence_apply import (
    NOW,
    _apply,
    _apply_unmeasured,
    _event_rows,
    _ev,
    _state_row,
    _state_writes,
)


class TestSameSittingWeight:
    def test_the_factor_is_named_and_weighed(self):
        from learning.evidence import evidence_weight, weight_factors

        ev = _ev(same_sitting=True)
        assert weight_factors(ev) == ["same_sitting"]
        assert evidence_weight(ev) == WEIGHT_SAME_SITTING
        # right or wrong alike: a later answer in the sitting is a partial observation
        assert evidence_weight(_ev(correct=False, same_sitting=True)) == WEIGHT_SAME_SITTING
        # multiplies with the other factors
        assert evidence_weight(_ev(same_sitting=True, assisted=True, max_rung=1)) == pytest.approx(
            0.5 * WEIGHT_SAME_SITTING
        )

    def test_absent_from_the_dump_when_false(self):
        """Every other observation's dict (a sealed checkpoint, its fingerprint,
        its receipt) is exactly what it was before the field existed."""
        assert "same_sitting" not in _ev().model_dump()
        assert _ev(same_sitting=True).model_dump()["same_sitting"] is True

    def test_the_window(self):
        from learning.evidence import in_same_sitting

        hours = timedelta(hours=SITTING_WINDOW_HOURS)
        assert in_same_sitting(None, NOW) is False
        assert in_same_sitting(NOW, NOW) is True
        assert in_same_sitting(NOW - hours + timedelta(minutes=1), NOW) is True
        assert in_same_sitting(NOW - hours, NOW) is False
        assert in_same_sitting(NOW + timedelta(minutes=1), NOW) is False  # clock skew: not a sitting


def _five(correct=(True, True, True, True, True)):
    return {
        "evidence": [
            {"node_id": "n1", "channel": "mc", "correct": c, "question_hash": f"q{i}"}
            for i, c in enumerate(correct)
        ]
    }


class TestTheWriterDampsTheSitting:
    def test_one_quiz_counts_its_first_answer_in_full_and_the_rest_at_the_sitting_weight(self):
        _, mocks, _ = _apply_unmeasured(_five(), edges=[])
        weights = [r["weight"] for r in _event_rows(mocks) if r["node_id"] == "n1"]
        assert weights == [1.0] + [WEIGHT_SAME_SITTING] * 4

    def test_a_perfect_first_quiz_no_longer_reads_near_certain(self):
        """Owner decision 2026-12-08: five right multiple-choice answers in one
        sitting from scratch land in the mid-80s, not 99.7%."""
        _, mocks, _ = _apply_unmeasured(_five(), edges=[])
        p = next(r for r in _state_writes(mocks) if r["node_id"] == "n1")["p_known"]
        assert BKT_L0 < p < 0.9

    def test_an_answer_soon_after_the_last_one_is_in_the_same_sitting(self):
        state = _state_row(fsrs_last_review_at=(NOW - timedelta(hours=1)).isoformat(),
                           last_evidence_at=(NOW - timedelta(hours=1)).isoformat())
        _, mocks, _ = _apply(_five((True,)), states=[state], edges=[])
        assert [r["weight"] for r in _event_rows(mocks)] == [WEIGHT_SAME_SITTING]

    def test_a_new_sitting_counts_in_full_again(self):
        state = _state_row(fsrs_last_review_at=(NOW - timedelta(hours=SITTING_WINDOW_HOURS + 1)).isoformat())
        _, mocks, _ = _apply(_five((True,)), states=[state], edges=[])
        assert [r["weight"] for r in _event_rows(mocks)] == [1.0]
