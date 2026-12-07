"""Opening a quiz and starting its generation (`wire.create`; handoff §10.3).

`POST /sessions` answers before any question exists, so two things that
used to be visible on its stream now happen out of sight and are pinned
here instead: the day's budget is given back when the quiz could not be
built, and the generation is started exactly once.
"""
from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from services.quiz_v2 import sessions, wire
from services.quiz_v2.errors import QuizV2Error, QuizV2ErrorCode
from services.quiz_v2.planner import ConceptNeed


@pytest.fixture
def wired(monkeypatch):
    """`wire` with its collaborators replaced, and a record of what it did."""
    seen = SimpleNamespace(refunds=[], launched=[], opened=[], concepts=[
        ConceptNeed(node_id="n1", name="Meiosis")])

    monkeypatch.setattr(
        wire, "_claim_generation",
        lambda user_id: SimpleNamespace(retry_after=None, slot="slot-1"))
    monkeypatch.setattr(
        wire, "_refund_generation",
        lambda user_id, slot: seen.refunds.append(slot))

    async def no_blueprints(user_id, set_id):
        return None

    monkeypatch.setattr(wire, "_twin_blueprints", no_blueprints)
    monkeypatch.setattr(
        wire, "_concept_needs",
        lambda user_id, course_id, chosen, **kw: (seen.concepts, course_id or "c1"))
    monkeypatch.setattr(wire, "_preferences", lambda user_id, course_id: {})
    monkeypatch.setattr(wire, "_recent_hashes", lambda user_id, concepts: frozenset())

    async def open_session(**kw):
        seen.opened.append(kw)
        return sessions.Opened(
            session_id="qs_new", wanted=5, planned=SimpleNamespace(items=[]),
            plan={})

    monkeypatch.setattr(sessions, "open_session", open_session)

    def launch(build):
        seen.launched.append(build)
        build.close()  # not run here; `_build` has its own tests below

    monkeypatch.setattr(wire, "_launch", launch)
    return seen


def test_creating_answers_with_the_id_and_starts_one_generation(wired):
    out = asyncio.run(wire.create(user_id="u1", body={"course_id": "c1"}))
    assert out == {"session_id": "qs_new", "wanted": 5}
    assert len(wired.launched) == 1
    assert wired.refunds == []


def test_a_quiz_with_nothing_to_ask_about_gives_the_budget_back(wired):
    """No model was called, so the student has not used one of their twenty."""
    wired.concepts = []
    with pytest.raises(QuizV2Error) as caught:
        asyncio.run(wire.create(user_id="u1", body={}))
    assert caught.value.code is QuizV2ErrorCode.NOT_ENOUGH_ITEMS
    assert wired.refunds == ["slot-1"]
    assert wired.launched == []


def test_a_session_that_could_not_be_opened_gives_the_budget_back(wired, monkeypatch):
    async def refuse(**kw):
        from services.quiz_v2 import errors

        raise errors.generation_failed()

    monkeypatch.setattr(sessions, "open_session", refuse)
    with pytest.raises(QuizV2Error):
        asyncio.run(wire.create(user_id="u1", body={}))
    assert wired.refunds == ["slot-1"]
    assert wired.launched == []


def test_a_student_past_the_days_budget_is_told_before_anything_is_planned(
        wired, monkeypatch):
    monkeypatch.setattr(
        wire, "_claim_generation",
        lambda user_id: SimpleNamespace(retry_after=120, slot=None))
    with pytest.raises(QuizV2Error) as caught:
        asyncio.run(wire.create(user_id="u1", body={}))
    assert caught.value.code is QuizV2ErrorCode.RATE_LIMITED
    assert wired.opened == [] and wired.refunds == []


# ── the generation, after the response has gone ─────────────────────────────


def _run_build(wired, monkeypatch, frames=(), raises=None):
    async def build(opened, **kw):
        for frame in frames:
            yield frame
        if raises:
            raise raises

    monkeypatch.setattr(sessions, "build", build)
    opened = sessions.Opened(
        session_id="qs_new", wanted=5, planned=SimpleNamespace(items=[]), plan={})
    asyncio.run(wire._build(opened, user_id="u1", course_id="c1",
                            concepts=wired.concepts, types=[], slot="slot-1"))


def test_a_generation_that_fails_gives_the_budget_back(wired, monkeypatch):
    _run_build(wired, monkeypatch, frames=[
        {"event": "status", "step": "read", "detail": "general practice"},
        {"event": "error", "code": "QUIZ_V2_GENERATION_FAILED", "retryable": True},
    ])
    assert wired.refunds == ["slot-1"]


def test_a_generation_that_finishes_keeps_the_claim(wired, monkeypatch):
    _run_build(wired, monkeypatch, frames=[
        {"event": "ready", "session_id": "qs_new", "items": 5, "short": False}])
    assert wired.refunds == []


def test_a_build_that_raises_is_caught_and_refunded(wired, monkeypatch):
    """Nobody awaits the task, so an exception that escaped it would be a
    line in a log and a student left with a spent quiz."""
    _run_build(wired, monkeypatch, raises=RuntimeError("unexpected"))
    assert wired.refunds == ["slot-1"]
