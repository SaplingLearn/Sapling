"""Spec §13 A159: GET /api/study/{user_id}/readiness — one exam's covered
concepts, each one's skill today and on the exam's day (the same decay, read
later), and the mean of each; Not started counts as 0, never the prior."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from services.study import readiness as rd

NOW = datetime(2026, 12, 8, 15, tzinfo=timezone.utc)


def _state(p, opps=3):
    return SimpleNamespace(p_known=p, opps=opps)


def _run(states_now, states_exam, *, due="2026-12-20", covered=("a", "b", "c"), item=True):
    assignments = MagicMock()
    assignments.select.return_value = [{"id": "ex1", "title": "Midterm 2", "due_date": due}] if item else []
    calls = []

    def read(user_id, ids, now=None):
        calls.append(now)
        return states_now if len(calls) == 1 else states_exam

    with (
        patch.object(rd, "table", return_value=assignments),
        patch.object(rd.topic_checklist_service, "resolve_scope", return_value={"enrollment_id": "e1"}),
        patch.object(rd.topic_checklist_service, "assessment_concepts", return_value={"ex1": list(covered)}),
        patch.object(rd, "read_states", side_effect=read),
    ):
        return rd.get_readiness("u1", "c1", "ex1", now=NOW), calls


def test_each_concept_today_and_on_the_exam_day_and_the_means():
    out, calls = _run({"a": _state(0.9), "b": _state(0.5)}, {"a": _state(0.8), "b": _state(0.45)})
    assert calls == [NOW, datetime(2026, 12, 20, rd.EXAM_HOUR_UTC, tzinfo=timezone.utc)]
    assert out["concepts"] == [
        {"node_id": "a", "skill": 0.9, "skill_on_exam_day": 0.8},
        {"node_id": "b", "skill": 0.5, "skill_on_exam_day": 0.45},
        {"node_id": "c", "skill": None, "skill_on_exam_day": None},  # Not started
    ]
    assert out["readiness"] == round((0.9 + 0.5) / 3, 4)
    assert out["readiness_on_exam_day"] == round((0.8 + 0.45) / 3, 4)
    assert (out["title"], out["date"]) == ("Midterm 2", "2026-12-20")


def test_a_propagated_prior_is_not_started():
    out, _ = _run({"a": _state(0.4, opps=0)}, {"a": _state(0.39, opps=0)}, covered=("a",))
    assert out["concepts"][0]["skill"] is None and out["readiness"] == 0.0


def test_a_past_or_undated_exam_reads_at_now():
    assert rd.exam_moment("2026-11-01", NOW) == NOW
    assert rd.exam_moment(None, NOW) == NOW
    assert rd.exam_moment("2026-12-08", NOW - timedelta(hours=4)) == datetime(
        2026, 12, 8, rd.EXAM_HOUR_UTC, tzinfo=timezone.utc)


def test_no_covered_concepts_reads_no_figure():
    out, _ = _run({}, {}, covered=())
    assert out["concepts"] == [] and out["readiness"] is None and out["readiness_on_exam_day"] is None


def test_an_item_that_is_not_the_students_is_a_404():
    with pytest.raises(HTTPException) as e:
        _run({}, {}, item=False)
    assert e.value.status_code == 404


def test_an_unread_state_is_a_503_never_a_guess():
    with (
        patch.object(rd, "table", return_value=MagicMock(select=MagicMock(return_value=[{"id": "ex1", "due_date": None}]))),
        patch.object(rd.topic_checklist_service, "resolve_scope", return_value={"enrollment_id": "e1"}),
        patch.object(rd.topic_checklist_service, "assessment_concepts", return_value={"ex1": ["a"]}),
        patch.object(rd, "read_states", side_effect=RuntimeError("down")),
        pytest.raises(HTTPException) as e,
    ):
        rd.get_readiness("u1", "c1", "ex1", now=NOW)
    assert e.value.status_code == 503
