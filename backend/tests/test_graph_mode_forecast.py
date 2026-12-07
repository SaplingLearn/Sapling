"""Graph Mode's forgetting estimate (services/graph_mode/forecast.py)."""

from __future__ import annotations

import pytest

from services.graph_mode.forecast import NOTABLE_DROP, TRACK_MIN, at_risk, project, tier_for
from services.graph_mode.model import Concept


def c(p, ago):
    return Concept(id="x", name="X", course_id="c", color="", p=p, st="progress", ago=ago)


def test_constants():
    assert TRACK_MIN == 0.2
    assert NOTABLE_DROP == 0.1


@pytest.mark.parametrize(
    "p,tier",
    [(1.0, "mastered"), (0.8, "mastered"), (0.7999, "learning"), (0.3, "learning"),
     (0.2999, "struggling"), (0.1, "struggling"), (0.0, "struggling")],
)
def test_tier_for_boundaries(p, tier):
    """The one skill ladder's cuts (learning.params): Developing from 30%,
    Proficient from 80%. A studied concept is never ``unexplored``."""
    assert tier_for(p) == tier


def test_a_never_studied_concept_does_not_slip():
    assert project(c(0.6, None), 30) == 0.6
    assert project(c(0.6, None), 3000) == 0.6


def test_no_days_no_change():
    assert project(c(0.6, 10), 0) == 0.6
    assert project(c(0.6, 10), -5) == 0.6


def test_nothing_to_lose_at_zero_mastery():
    assert project(c(0.0, 10), 30) == 0.0


def test_a_known_value():
    # stability = 1 + 30 * 0.6**2.5 = 9.3; recall(t) = (1 + t / (9 * 9.3)) ** -1.4
    # 0.6 * recall(20) / recall(10) = 0.521031...
    assert project(c(0.6, 10), 10) == pytest.approx(0.521031, abs=1e-6)


def test_more_days_never_raises_the_estimate():
    for p in (0.05, 0.2, 0.45, 0.75, 1.0):
        for ago in (0, 1, 7, 30, 200):
            series = [project(c(p, ago), d) for d in range(0, 400, 7)]
            assert all(b <= a + 1e-12 for a, b in zip(series, series[1:], strict=False)), (p, ago)


def test_the_estimate_never_exceeds_current_mastery_or_goes_negative():
    for p in (0.1, 0.5, 0.9):
        for d in (1, 10, 1000):
            assert 0 <= project(c(p, 5), d) <= p


def test_practice_slows_the_slip():
    plain = project(c(0.5, 10), 30)
    practised = project(c(0.5, 10), 30, practice=10)
    assert practised > plain


def test_stronger_concepts_keep_a_larger_share():
    weak = project(c(0.3, 10), 14) / 0.3
    strong = project(c(0.95, 10), 14) / 0.95
    assert weak < strong


def test_at_risk_when_it_drops_a_tier():
    assert at_risk(c(0.5, 20), 14) is True


def test_not_at_risk_with_a_small_drop_inside_one_tier():
    assert at_risk(c(0.95, 1), 1) is False


def test_at_risk_needs_days():
    assert at_risk(c(0.5, 20), 0) is False
    assert at_risk(c(0.5, 20), -3) is False


def test_at_risk_ignores_what_is_barely_started():
    assert at_risk(c(0.19, 20), 60) is False
    assert at_risk(c(0.0, 20), 60) is False


def test_at_risk_tracks_exactly_point_two():
    # 0.2 is tracked; it slips below 0.1 over a long gap, which is a tier drop
    assert at_risk(c(0.2, 20), 400) is True


def test_at_risk_never_studied_is_never_at_risk():
    assert at_risk(c(0.9, None), 100) is False
