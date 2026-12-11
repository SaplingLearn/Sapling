"""Graph Mode stages (services/graph_mode/status.py).

Rule, first match wins: Struggling, Fading, Growing, Mastered, Learning,
Ready, Not Started.
"""

from __future__ import annotations


import pytest

from services.graph_mode.model import Concept
from services.graph_mode.status import (
    GROWING_WEEK,
    KEY_ORDER,
    ON_MAP,
    REVIEW_AFTER_DAYS,
    STAGE_NAME,
    is_fading,
    is_on_map,
    stage_of,
    stage_reason,
)

ALL_STAGES = ["review", "fading", "growing", "mastered", "progress", "ready", "new"]


def concept(st="progress", ago=1, week_delta=0.0, ready=False, p=0.5):
    return Concept(id="x", name="X", course_id="c", color="", p=p, st=st,
                   week_delta=week_delta, ago=ago, ready=ready)


def test_constants_are_the_specs():
    assert REVIEW_AFTER_DAYS == 7
    assert GROWING_WEEK == 0.08


def test_struggling_is_the_server_tier_struggling():
    assert stage_of(concept("review")) == "review"


def test_struggling_beats_everything():
    c = concept("review", ago=100, week_delta=0.5)
    assert stage_of(c) == "review"
    assert stage_of(c, exam_risk=True) == "review"


def test_fading_at_exactly_seven_days_but_not_six():
    assert stage_of(concept("progress", ago=7)) == "fading"
    assert stage_of(concept("progress", ago=6)) == "progress"
    assert stage_of(concept("progress", ago=8)) == "fading"


def test_mastered_goes_fading_when_stale():
    assert stage_of(concept("mastered", ago=7)) == "fading"
    assert stage_of(concept("mastered", ago=6)) == "mastered"


def test_never_studied_does_not_fade():
    assert stage_of(concept("new", ago=None)) == "new"
    assert stage_of(concept("progress", ago=None)) == "progress"
    assert is_fading(concept("progress", ago=None)) is False


def test_not_started_with_a_stale_date_does_not_fade():
    assert is_fading(concept("new", ago=30)) is False
    assert stage_of(concept("new", ago=30)) == "new"


def test_exam_risk_makes_a_studied_concept_fade():
    assert stage_of(concept("progress", ago=0), exam_risk=True) == "fading"
    assert stage_of(concept("mastered", ago=0), exam_risk=True) == "fading"
    assert stage_of(concept("progress", ago=0, week_delta=0.5), exam_risk=True) == "fading"


def test_fading_beats_growing():
    assert stage_of(concept("progress", ago=9, week_delta=0.3)) == "fading"


def test_growing_at_exactly_eight_points_but_not_just_under():
    assert stage_of(concept("progress", week_delta=0.08)) == "growing"
    assert stage_of(concept("progress", week_delta=0.0799)) == "progress"
    assert stage_of(concept("progress", week_delta=0.079)) == "progress"


def test_growing_beats_mastered_and_learning():
    assert stage_of(concept("mastered", week_delta=0.1)) == "growing"
    assert stage_of(concept("progress", week_delta=0.1)) == "growing"


def test_a_loss_is_not_growing():
    assert stage_of(concept("progress", week_delta=-0.2)) == "progress"


def test_not_started_never_grows():
    assert stage_of(concept("new", ago=None, week_delta=0.5)) == "new"
    assert stage_of(concept("new", ago=None, week_delta=0.5, ready=True)) == "ready"


def test_mastered_and_learning_are_the_server_tiers():
    assert stage_of(concept("mastered")) == "mastered"
    assert stage_of(concept("progress")) == "progress"


def test_ready_is_not_started_with_everything_beneath_it_mastered():
    assert stage_of(concept("new", ago=None, ready=True)) == "ready"
    assert stage_of(concept("new", ago=None, ready=False)) == "new"


def test_a_started_concept_is_never_ready():
    assert stage_of(concept("progress", ready=True)) == "progress"


@pytest.mark.parametrize("st", ["mastered", "progress", "review", "new"])
@pytest.mark.parametrize("ago", [None, 0, 6, 7, 40])
@pytest.mark.parametrize("wd", [0.0, 0.08, 0.5])
@pytest.mark.parametrize("risk", [False, True])
@pytest.mark.parametrize("ready", [False, True])
def test_priority_order_holds_over_every_combination(st, ago, wd, risk, ready):
    got = stage_of(concept(st, ago=ago, week_delta=wd, ready=ready), risk)
    studied = st != "new"
    if st == "review":
        want = "review"
    elif risk or (studied and ago is not None and ago >= 7):
        want = "fading"
    elif studied and wd >= 0.08:
        want = "growing"
    elif studied:
        want = st
    else:
        want = "ready" if ready else "new"
    assert got == want


def test_key_order_and_map_tiles():
    assert ON_MAP == ("review", "fading", "growing", "ready")
    assert KEY_ORDER == ("review", "fading", "growing", "ready", "mastered", "progress", "new")
    assert [is_on_map(s) for s in KEY_ORDER] == [True] * 4 + [False] * 3


def test_stage_names():
    assert STAGE_NAME == {
        "review": "Getting started", "fading": "Fading", "growing": "Growing", "ready": "Ready",
        "mastered": "Proficient", "progress": "Developing", "new": "Not started",
    }


@pytest.mark.parametrize("stage", ALL_STAGES)
def test_every_stage_has_a_reason(stage):
    text = stage_reason(concept(), stage)
    assert isinstance(text, str) and text.strip()


def test_reasons_quote_the_constants():
    assert "7+ days" in stage_reason(concept(), "fading")
    assert "8 or more points" in stage_reason(concept(), "growing")
    assert "30%" in stage_reason(concept(), "review")
    assert "80%" in stage_reason(concept(), "mastered")
    assert stage_reason(concept(), "progress") == "Started, between 30% and 80%."


@pytest.mark.parametrize("stage", ALL_STAGES)
def test_every_status_carries_a_reason(stage):
    """The card shows it on hover (spec 7.1). The copy is the app's own, the
    same words `frontend/src/lib/graphMode/status.ts` holds; four of them are
    two short sentences, and no source gives other words, so only its shape is
    pinned here."""
    text = stage_reason(concept(), stage)
    assert text == text.strip()
    assert text.endswith(".")
    assert len(text) > 10
