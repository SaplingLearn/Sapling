"""What of a question leaves for the browser, and when (invariant 6).

Found by reading a real session's `GET /sessions/{id}` body: every
question's explanation was in it before the question was answered, and a
reload after a wrong first attempt returned the marks the answer response
had just held back. Nothing drew them, but a response body is one network
tab away, and an explanation usually states the answer.
"""
from __future__ import annotations

import asyncio

import pytest

from services.quiz_v2 import reveal, wire

FULL = {"verdict": "wrong", "explanation": "It is B because the test comes first.",
        "parts": [{"id": "p1", "correct": False, "expected": "B"}],
        "misconception": "loops_run_once", "unchecked_reason": None}


def item(*responses, explanation="B, because the test comes first.", **extra):
    return {"id": "qi_1", "position": 0, "type": "mc",
            "payload": {"prompt": "Which?", "options": ["A", "B"],
                        "explanation": explanation},
            "responses": list(responses), **extra}


def answer(outcome="wrong", *, attempt=1, round_="main"):
    return {"round": round_, "attempt": attempt, "outcome": outcome,
            "answer": {"selected": [0]}, "feedback": dict(FULL)}


LIVE = {"id": "qs_1", "status": "in_progress", "entry": "builder"}


# ── when a question is still open ───────────────────────────────────────────


def test_an_unanswered_question_is_open():
    assert reveal.is_open(item(), LIVE)


@pytest.mark.parametrize("outcome", ["wrong", "partial"])
def test_a_first_attempt_that_can_be_tried_again_is_open(outcome):
    assert reveal.is_open(item(answer(outcome)), LIVE)


@pytest.mark.parametrize("outcome", ["correct", "ungraded", "skipped"])
def test_a_first_attempt_with_no_second_go_is_closed(outcome):
    assert not reveal.is_open(item(answer(outcome)), LIVE)


def test_a_second_attempt_closes_it():
    assert not reveal.is_open(item(answer(), answer(attempt=2)), LIVE)


@pytest.mark.parametrize("status", ["retry", "completed"])
def test_a_wrong_first_attempt_is_closed_once_the_main_round_is_over(status):
    assert not reveal.is_open(item(answer()), {**LIVE, "status": status})


def test_leaving_does_not_reveal_a_question_that_can_still_be_tried_again():
    """A left quiz is resumable (§9.2): Leave must not hand over the key."""
    assert reveal.is_open(item(answer()), {**LIVE, "status": "abandoned"})


def test_a_quick_review_has_one_attempt():
    assert not reveal.is_open(item(answer()), {**LIVE, "entry": "quick_review"})


def test_an_unanswered_question_stays_open_in_a_finished_session():
    assert reveal.is_open(item(), {**LIVE, "status": "completed"})


# ── what an open question is sent as ────────────────────────────────────────


def test_an_open_question_leaves_without_its_explanation():
    sent = reveal.for_client(item(), LIVE)
    assert "explanation" not in sent["payload"]
    assert sent["payload"]["options"] == ["A", "B"]


def test_an_open_first_attempt_keeps_only_its_verdict():
    sent = reveal.for_client(item(answer(), key={"correct": 1}), LIVE)
    assert sent["responses"][0]["feedback"] == {
        "verdict": "wrong", "explanation": "", "parts": [],
        "misconception": None, "unchecked_reason": None}
    assert sent["responses"][0]["answer"] == {"selected": [0]}
    assert "key" not in sent
    assert "explanation" not in sent["payload"]


def test_a_closed_question_is_sent_whole():
    closed = item(answer(), answer("correct", attempt=2))
    assert reveal.for_client(closed, LIVE) is closed


def test_the_stored_row_is_not_changed():
    row = item(answer())
    reveal.for_client(row, LIVE)
    assert row["payload"]["explanation"]
    assert row["responses"][0]["feedback"] == FULL


def test_the_view_holds_back_what_the_answer_response_holds_back():
    """One definition: if these two drift, a reload undoes the first."""
    from services.quiz_v2 import items

    response = items._held_back({"feedback": dict(FULL), "key": {"correct": 1}})
    viewed = reveal.for_client(item(answer()), LIVE)
    assert viewed["responses"][0]["feedback"] == response["feedback"]


# ── every way item rows leave `wire` ────────────────────────────────────────


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def stored(monkeypatch):
    box = {"session": dict(LIVE), "items": []}
    monkeypatch.setattr(
        wire.session_service, "render",
        lambda session_id, *, user_id: {
            "session": dict(box["session"]),
            "items": [dict(i) for i in box["items"]],
            "resume_position": None})
    monkeypatch.setattr(wire, "_named_concepts", lambda *a, **k: [])
    monkeypatch.setattr(wire.prefs, "read", lambda user_id: {})
    return box


def test_the_session_view_withholds_from_open_questions(stored):
    stored["items"] = [item(), item(answer(), id="qi_2"),
                       item(answer("correct"), id="qi_3")]
    view = run(wire.session_view("qs_1", user_id="u1"))
    unanswered, retryable, done = view["items"]
    assert "explanation" not in unanswered["payload"]
    assert "explanation" not in retryable["payload"]
    assert retryable["responses"][0]["feedback"]["parts"] == []
    assert done["payload"]["explanation"]
    assert done["responses"][0]["feedback"] == FULL


def test_the_items_written_so_far_carry_no_explanation(monkeypatch):
    monkeypatch.setattr(wire.session_service, "ready_items",
                        lambda session_id, *, user_id: {"items": [item()]})
    out = run(wire.ready_items("qs_1", user_id="u1"))
    assert "explanation" not in out["items"][0]["payload"]


def test_the_history_page_gives_no_key_for_a_question_still_open(stored, monkeypatch):
    stored["items"] = [item(answer(), id="qi_open"),
                       item(answer("correct"), id="qi_done")]
    asked = {}

    def keys(ids):
        asked["ids"] = list(ids)
        return {i: {"correct": 1} for i in ids}

    monkeypatch.setattr(wire.store, "item_keys", keys)
    out = run(wire.history_detail("qs_1", user_id="u1"))
    assert asked["ids"] == ["qi_done"]
    still_open, done = out["items"]
    assert "key" not in still_open and "explanation" not in still_open["payload"]
    assert done["key"] == {"correct": 1}


def test_a_finished_session_shows_every_answered_question_whole(stored, monkeypatch):
    stored["session"]["status"] = "completed"
    stored["items"] = [item(answer())]
    monkeypatch.setattr(wire, "_retry_answers", lambda session_id: {})
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["items"][0]["payload"]["explanation"]
    assert view["items"][0]["responses"][0]["feedback"] == FULL
