"""One session in two tabs, and an answer half written at a refresh
(handoff §3.6, §6.9, §9.2).

The version is how a tab says what it last saw. It is checked before
anything is graded, so a stale tab never records a second answer to a
question the student has already answered somewhere else.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import errors, store, wire


# ── the check ───────────────────────────────────────────────────────────────


def test_a_tab_on_the_current_number_is_let_through():
    wire._check_version({"version": 4}, 4)
    wire._check_version({"version": 0}, 0)
    # A row from before the column existed reads as 0.
    wire._check_version({}, 0)


def test_a_tab_the_session_has_left_behind_is_refused_with_the_new_number():
    with pytest.raises(errors.QuizV2Error) as refused:
        wire._check_version({"version": 5}, 4)
    assert refused.value.status_code == 409
    assert refused.value.code == errors.QuizV2ErrorCode.STALE
    assert refused.value.machine_detail == {"version": 5}


def test_a_client_that_sends_no_number_is_not_checked():
    """It never read one, so it has nothing to be stale against."""
    wire._check_version({"version": 5}, None)


def test_a_number_that_is_not_a_number_is_stale():
    with pytest.raises(errors.QuizV2Error):
        wire._check_version({"version": 5}, "five")


def test_stale_is_not_worth_sending_again():
    assert errors.stale(1).retryable is False


# ── counting ────────────────────────────────────────────────────────────────


def test_an_answer_moves_the_session_on_by_one(monkeypatch):
    calls = []
    monkeypatch.setattr(wire.store, "bump_version",
                        lambda session_id, user_id, seen: calls.append(
                            (session_id, user_id, seen)) or seen + 1)
    assert wire._moved_on({"id": "qs_1", "version": 4}, user_id="u1") == 5
    assert calls == [("qs_1", "u1", 4)]


def test_a_count_that_cannot_be_written_does_not_lose_the_answer(monkeypatch):
    def down(*_a, **_k):
        raise RuntimeError("postgrest is down")

    monkeypatch.setattr(wire.store, "bump_version", down)
    assert wire._moved_on({"id": "qs_1", "version": 4}, user_id="u1") == 4


def test_the_count_is_conditional_on_the_number_seen(monkeypatch):
    """Two writes that both saw 4 leave the session at 5, not 6."""
    seen = {}

    class Handle:
        def update(self, fields, filters):
            seen.update(fields=fields, filters=filters)

    monkeypatch.setattr(store, "table", lambda name: Handle())
    assert store.bump_version("qs_1", user_id="u1", seen=4) == 5
    assert seen["fields"] == {"version": 5}
    assert seen["filters"] == {"id": "eq.qs_1", "user_id": "eq.u1", "version": "eq.4"}


def test_a_stale_skip_is_refused_before_anything_moves(monkeypatch):
    monkeypatch.setattr(wire.store, "get_item", lambda item_id, user_id: {
        "id": item_id, "session": {"id": "qs_1", "version": 5}})

    def skipped(*_a, **_k):
        raise AssertionError("a stale tab moved a question")

    monkeypatch.setattr(wire.item_service, "skip", skipped)
    with pytest.raises(errors.QuizV2Error) as refused:
        wire.skip("qi_1", user_id="u1", hints_taken=3, last_position=4, version=4)
    assert refused.value.code == errors.QuizV2ErrorCode.STALE


def test_a_skip_says_what_the_session_is_at_now(monkeypatch):
    monkeypatch.setattr(wire.store, "get_item", lambda item_id, user_id: {
        "id": item_id, "session": {"id": "qs_1", "version": 5}})
    monkeypatch.setattr(wire.prefs, "skip_anytime", lambda user_id: False)
    monkeypatch.setattr(wire.item_service, "skip",
                        lambda item_id, **kw: {"returning": True, "position": 9})
    monkeypatch.setattr(wire.store, "bump_version",
                        lambda session_id, user_id, seen: seen + 1)
    assert wire.skip("qi_1", user_id="u1", hints_taken=3, last_position=4,
                     version=5) == {"returning": True, "position": 9, "version": 6}


# ── the draft ───────────────────────────────────────────────────────────────


class Drafts:
    def __init__(self, status=store.IN_PROGRESS, version=2):
        self.session = {"id": "qs_1", "status": status, "version": version}
        self.saved: list = []

    def get_session(self, session_id, *, user_id):
        return dict(self.session) if session_id == "qs_1" else None

    def save_draft(self, session_id, *, user_id, draft):
        self.saved.append(draft)


@pytest.fixture
def drafts(monkeypatch):
    fake = Drafts()
    monkeypatch.setattr(wire.store, "get_session", fake.get_session)
    monkeypatch.setattr(wire.store, "save_draft", fake.save_draft)
    return fake


def save(body, session_id="qs_1"):
    return wire.save_progress(session_id, user_id="u1", body=body)


def test_a_draft_is_kept_for_the_question_it_names(drafts):
    answer = save({"item_id": "qi_3", "draft": {"text": "Crossing over"},
                   "wager": "fairly", "version": 2})
    assert answer == {"saved": True, "version": 2}
    kept = drafts.saved[0]
    assert (kept["item_id"], kept["draft"], kept["wager"]) == (
        "qi_3", {"text": "Crossing over"}, "fairly")
    assert kept["saved_at"]


def test_saving_a_draft_does_not_count_as_a_move(drafts):
    """Two tabs are not made stale by typing."""
    assert save({"item_id": "qi_3", "draft": {"text": "a"}})["version"] == 2


def test_an_empty_draft_clears_the_stored_one(drafts):
    assert save({"item_id": "qi_3", "draft": {}})["saved"] is False
    assert drafts.saved == [None]


def test_a_stale_tab_cannot_overwrite_the_live_tabs_draft(drafts):
    with pytest.raises(errors.QuizV2Error) as refused:
        save({"item_id": "qi_3", "draft": {"text": "old"}, "version": 1})
    assert refused.value.code == errors.QuizV2ErrorCode.STALE
    assert drafts.saved == []


@pytest.mark.parametrize("status", [store.COMPLETED, store.ABANDONED, store.READY])
def test_no_draft_is_kept_for_a_session_nobody_is_answering(monkeypatch, status):
    fake = Drafts(status=status)
    monkeypatch.setattr(wire.store, "get_session", fake.get_session)
    monkeypatch.setattr(wire.store, "save_draft", fake.save_draft)
    assert save({"item_id": "qi_3", "draft": {"text": "a"}})["saved"] is False
    assert fake.saved == []


def test_a_draft_too_large_to_be_an_answer_is_refused(drafts):
    with pytest.raises(errors.QuizV2Error) as refused:
        save({"item_id": "qi_3", "draft": {"text": "x" * (wire.MAX_DRAFT_BYTES + 1)}})
    assert refused.value.code == errors.QuizV2ErrorCode.ANSWER_SHAPE_INVALID
    assert drafts.saved == []


def test_someone_elses_session_is_not_found(drafts):
    with pytest.raises(errors.QuizV2Error) as refused:
        save({"item_id": "qi_3", "draft": {"text": "a"}}, session_id="qs_other")
    assert refused.value.code == errors.QuizV2ErrorCode.SESSION_NOT_FOUND


def test_a_draft_is_sealed_to_its_own_session(monkeypatch):
    """A half-written answer is the student's writing, like the answer it
    becomes."""
    written = {}

    class Handle:
        def update(self, fields, filters):
            written.update(fields=fields, filters=filters)

    monkeypatch.setattr(store, "table", lambda name: Handle())
    store.save_draft("qs_1", user_id="u1", draft={"item_id": "qi_3", "draft": {"text": "secret"}})
    sealed = written["fields"]["draft_json"]
    assert "secret" not in sealed
    assert written["filters"] == {"id": "eq.qs_1", "user_id": "eq.u1"}
    opened = store.decrypt_json_column(
        sealed, bind=store._bind(store.SESSIONS, "draft_json", {"id": "qs_1"}))
    assert opened["draft"] == {"text": "secret"}


def test_the_plain_patch_refuses_a_draft():
    with pytest.raises(ValueError):
        store.update_session("qs_1", user_id="u1", draft_json="x")
