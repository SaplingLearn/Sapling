"""Regressions from the #985 code review (2026-12-10).

Each test names the finding it pins. The answer-path findings (round, hints,
body validation, a left quiz reopening on an answer) are in
tests/test_quiz_v2_items.py beside the rules they change.
"""
from __future__ import annotations

import asyncio

import pytest

from services import encryption
from services.encryption import encrypt_if_present
from services.quiz_v2 import hub_delta, items, sessions, sources, store, wire
from services.quiz_v2.errors import QuizV2Error, QuizV2ErrorCode
from services.study import daily


class Rows:
    """One table: select by `eq.` filters, update by `eq.` filters."""

    def __init__(self, rows):
        self.rows = rows

    def _match(self, filters):
        out = list(self.rows)
        for key, cond in (filters or {}).items():
            op, _, value = str(cond).partition(".")
            if op == "eq":
                out = [r for r in out if str(r.get(key)) == value]
            elif op == "in":
                wanted = set(value.strip("()").split(","))
                out = [r for r in out if str(r.get(key)) in wanted]
        return out

    def select(self, cols="*", filters=None, order=None, limit=None, **kw):
        out = self._match(filters)
        return out[:limit] if limit else out

    def update(self, fields, filters):
        for row in self._match(filters):
            row.update(fields)


# ── an exam's question summaries open as text ───────────────────────────────


def test_a_source_sets_summaries_read_back_as_text(monkeypatch):
    """Sealed as TEXT, opened as JSON: every set with blueprints was a 500."""
    row = {"id": "b1", "set_id": "s1", "position": 0}
    row["stem_summary"] = encrypt_if_present(
        "Which stage has chromosomes at the equator?",
        bind=encryption.bind(sources.BLUEPRINTS, "stem_summary", row),
    )
    data = {
        sources.SETS: Rows([{"id": "s1", "user_id": "u1", "status": "ready"}]),
        sources.BLUEPRINTS: Rows([row]),
    }
    monkeypatch.setattr(sources, "table", lambda name: data[name])
    out = sources.read_set("s1", user_id="u1")
    assert out["questions"][0]["stem_summary"] == "Which stage has chromosomes at the equator?"


def test_a_failed_set_is_marked_as_service():
    """The sets table is service-only: the one writer without the decorator
    was refused under an enforced user scope, and the set stayed `reading`."""
    assert getattr(sources.mark_failed, "__wrapped__", None) is not None


# ── statuses: Finish, Retry, resuming a left quiz ───────────────────────────


class SessionStore:
    def __init__(self, status, **fields):
        self.row = {"id": "qs_1", "status": status, **fields}
        self.writes = 0

    def get_session(self, session_id, *, user_id):
        return dict(self.row) if session_id == "qs_1" else None

    def update_session(self, session_id, *, user_id, only_if_status=None, **fields):
        if only_if_status and self.row["status"] not in only_if_status:
            return
        self.writes += 1
        self.row.update(fields)

    def reopen(self, session, *, user_id, retry_round=False):
        # The real one's rule, against this fake's write.
        if session.get("status") != store.ABANDONED:
            return session
        fields = {"status": store.RETRY if retry_round else store.IN_PROGRESS,
                  "abandoned_at": None}
        self.update_session("qs_1", user_id=user_id,
                            only_if_status=(store.ABANDONED,), **fields)
        return {**session, **fields}

    def __getattr__(self, name):
        return getattr(store, name)


@pytest.mark.parametrize("status", [store.GENERATING, store.READY, store.FAILED])
def test_finish_refuses_a_quiz_that_was_never_under_way(monkeypatch, status):
    fake = SessionStore(status)
    monkeypatch.setattr(sessions, "store", fake)
    with pytest.raises(QuizV2Error) as caught:
        sessions.complete("qs_1", user_id="u1")
    assert caught.value.code is QuizV2ErrorCode.SESSION_CLOSED
    assert fake.writes == 0


def test_finish_stamps_once(monkeypatch):
    """The second Finish finds it completed and writes nothing."""
    fake = SessionStore(store.IN_PROGRESS)
    monkeypatch.setattr(sessions, "store", fake)
    first = sessions.complete("qs_1", user_id="u1")
    second = sessions.complete("qs_1", user_id="u1")
    assert fake.writes == 1
    assert second["completed_at"] == first["completed_at"]


def test_finish_lost_to_a_concurrent_one_returns_the_stored_row(monkeypatch):
    """The conditional write: a Finish that read `in_progress` but lands
    after another one stamped the row changes nothing."""
    fake = SessionStore(store.IN_PROGRESS)
    monkeypatch.setattr(sessions, "store", fake)
    read = fake.get_session

    def racing_read(session_id, *, user_id):
        row = read(session_id, user_id=user_id)
        # The other request lands between this read and the write.
        fake.row.update(status=store.COMPLETED, completed_at="the winner's")
        fake.get_session = read
        return row

    fake.get_session = racing_read
    out = sessions.complete("qs_1", user_id="u1")
    assert out["completed_at"] == "the winner's"
    assert fake.writes == 0


def test_starting_a_left_quiz_resumes_it_with_its_first_start_time(monkeypatch):
    fake = SessionStore(store.ABANDONED, started_at="2026-12-10T10:00:00Z",
                        abandoned_at="2026-12-10T10:20:00Z")
    monkeypatch.setattr(sessions, "store", fake)
    out = sessions.start("qs_1", user_id="u1")
    assert out["status"] == fake.row["status"] == store.IN_PROGRESS
    assert fake.row["started_at"] == "2026-12-10T10:00:00Z"
    assert fake.row["abandoned_at"] is None


@pytest.mark.parametrize("status", [
    store.COMPLETED, store.ABANDONED, store.FAILED, store.GENERATING, store.READY,
])
def test_retry_opens_only_from_a_quiz_under_way(monkeypatch, status):
    """A stale tab's Retry on a finished quiz flipped it back to `retry`."""
    monkeypatch.setattr(wire.session_service, "render",
                        lambda session_id, *, user_id: {
                            "session": {"id": session_id, "status": status},
                            "items": []})
    with pytest.raises(QuizV2Error) as caught:
        asyncio.run(wire.retry("qs_1", user_id="u1"))
    assert caught.value.code is QuizV2ErrorCode.SESSION_CLOSED


# ── mastery is said to move only when it did ───────────────────────────────


def test_the_writer_says_nothing_was_written_with_the_learning_system_off(monkeypatch):
    monkeypatch.setattr(wire, "LEARNING_SYSTEM", False)
    assert wire._commit_evidence("u1", "c1")(object()) is None


def test_an_answer_with_nothing_written_does_not_claim_mastery_moved():
    from services.quiz_v2.grading.result import Grade

    found = {"type": "mc", "concept_node_id": "n1", "session_id": "qs_1",
             "generation_meta": {"gate": "verified"}}
    graded = Grade(credit=1.0, outcome="correct")
    out = items._commit(found, graded, lambda mapped: None,
                        hints_used=0, attempt=1, round_name=store.MAIN)
    assert out["moved"] is False and out["concepts"] == []


# ── self-assessment after an ungraded Try again ─────────────────────────────


def test_self_assessing_an_ungraded_second_attempt_settles_that_row(monkeypatch):
    """`attempt + 1` was a third attempt, which the table refuses (a 500)."""
    settled = []

    class Fake:
        ABANDONED, COMPLETED, FAILED, MAIN = (
            store.ABANDONED, store.COMPLETED, store.FAILED, store.MAIN)

        def get_item(self, item_id, *, user_id):
            return {"id": "qi_1", "session_id": "qs_1", "type": "explain",
                    "session": {"id": "qs_1", "status": store.IN_PROGRESS}}

        def reopen(self, session, **kw):
            return session

        def responses_for(self, ids):
            return {"qi_1": [
                {"id": "qr_1", "round": "main", "attempt": 1, "outcome": "wrong"},
                {"id": "qr_2", "round": "main", "attempt": 2, "outcome": "ungraded"},
            ]}

        def settle_ungraded(self, response_id, *, outcome, credit):
            settled.append((response_id, outcome, credit))

        def save_response(self, **kw):
            raise AssertionError("a self-assessment is not a new attempt")

    monkeypatch.setattr(items, "store", Fake())
    items.self_assess("qi_1", user_id="u1", got_it=True)
    assert settled == [("qr_2", "correct", 1.0)]


# ── the hub's minutes are the Daily Goal's ──────────────────────────────────


def test_the_hub_caps_a_quiz_as_the_daily_goal_does():
    assert hub_delta.QUIZ_CAP_MIN == daily.QUIZ_CAP_MIN


def test_a_quiz_left_open_over_lunch_counts_its_cap():
    session = {"started_at": "2026-12-10T12:00:00Z", "completed_at": "2026-12-10T14:00:00Z"}
    assert hub_delta.minutes_of(session) == int(daily.QUIZ_CAP_MIN)
    assert hub_delta.minutes_of({"elapsed_ms": 3 * 60 * 60_000}) == int(daily.QUIZ_CAP_MIN)


# ── chunk profiles know their course ────────────────────────────────────────


def test_a_chunk_profile_reads_its_course_from_its_document(monkeypatch):
    """The indexer sends no course, so every profile carried no concepts."""
    from services import quiz_v2_chunk_profiles as jobs_mod

    chunk = {"id": "ch1", "doc_id": "d1"}
    chunk["chunk_text"] = encrypt_if_present(
        "Meiosis I separates homologues.",
        bind=encryption.bind("course_chunks", "chunk_text", chunk))
    data = {
        "course_chunks": Rows([chunk]),
        "documents": Rows([{"id": "d1", "file_name": "Lecture 4", "offering_id": "off1"}]),
    }
    monkeypatch.setattr(jobs_mod, "table", lambda name: data[name])
    monkeypatch.setattr(jobs_mod, "offering_course_id",
                        lambda offering_id: "course-bio" if offering_id == "off1" else None)
    text, title, course_id = jobs_mod._chunk_text("ch1")
    assert (text, title, course_id) == ("Meiosis I separates homologues.", "Lecture 4", "course-bio")


# ── the answer's mastery lines are the wire's shape ─────────────────────────


class _State:
    """What `shown_mastery` reads off a learner state."""

    def __init__(self, p_known, opps=1, n_strong_unassisted=0):
        self.p_known = p_known
        self.opps = opps
        self.n_strong_unassisted = n_strong_unassisted


class _Mapped:
    def __init__(self, *node_ids):
        self.evidence = [type("E", (), {"node_id": n})() for n in node_ids]


NAMES = {"n1": "Recursion", "n2": "Control Flow", "n3": "Loops"}


def _commit(monkeypatch, *, before, after, changes, named=None, calls=None):
    """`wire._commit_evidence`'s closure over a fake writer and fake reads."""
    from services import graph_service

    calls = calls if calls is not None else []
    monkeypatch.setattr(wire, "LEARNING_SYSTEM", True)

    def _named(user_id, node_ids):
        calls.append(("named", list(node_ids)))
        return [{"concept_id": n, "name": NAMES[n], "mastery": before[n]} for n in node_ids]

    def _write(user_id, update, course_id):
        calls.append(("write", list(update)))
        if isinstance(changes, Exception):
            raise changes
        return changes

    def _states(user_id, node_ids):
        calls.append(("states", list(node_ids)))
        if isinstance(after, Exception):
            raise after
        return {n: after[n] for n in node_ids if n in after}

    monkeypatch.setattr(wire, "_named_concepts", named or _named)
    monkeypatch.setattr(graph_service, "apply_graph_update", _write)
    monkeypatch.setattr(wire, "_read_states", _states)
    return wire._commit_evidence("u1", "c1"), calls


def test_the_answers_mastery_lines_are_shown_mastery_one_per_concept(monkeypatch):
    """`apply_graph_update` reports raw belief by concept NAME, one change per
    observation. The line is the SHOWN number by id: a first answer starts at
    0 (never the prior) and a mastered concept ends at exactly 1."""
    commit, calls = _commit(
        monkeypatch,
        before={"n1": 0.0, "n2": 0.6},
        after={"n1": _State(0.4), "n2": _State(0.985, n_strong_unassisted=3)},
        changes=[
            {"concept": "Recursion", "before": 0.35, "after": 0.38},
            {"concept": "Recursion", "before": 0.38, "after": 0.4},   # a second part
            {"concept": "Control Flow", "before": 0.6, "after": 0.97},
        ],
    )
    assert commit(_Mapped("n1", "n1", "n2")) == [
        {"concept_id": "n1", "name": "Recursion", "before": 0.0, "after": 0.4},
        {"concept_id": "n2", "name": "Control Flow", "before": 0.6, "after": 1.0},
    ]
    # One heavy read, before the write; only learner state after it.
    assert calls == [("named", ["n1", "n2"]), ("write", ["evidence"]),
                     ("states", ["n1", "n2"])]


def test_a_concept_whose_evidence_was_skipped_has_no_line(monkeypatch):
    commit, calls = _commit(
        monkeypatch, before={"n1": 0.2, "n3": 0.5}, after={"n1": _State(0.3)},
        changes=[{"concept": "Recursion", "before": 0.2, "after": 0.3}],
    )
    assert commit(_Mapped("n3", "n1")) == [
        {"concept_id": "n1", "name": "Recursion", "before": 0.2, "after": 0.3}]
    assert calls[-1] == ("states", ["n1"])


def test_no_change_reads_no_state(monkeypatch):
    commit, calls = _commit(monkeypatch, before={"n1": 0.2}, after={}, changes=[])
    assert commit(_Mapped("n1")) == []
    assert [c[0] for c in calls] == ["named", "write"]


def test_a_failed_read_before_the_write_does_not_skip_the_evidence(monkeypatch, caplog):
    def explode(user_id, node_ids):
        raise RuntimeError("graph down")

    commit, calls = _commit(
        monkeypatch, before={}, after={}, named=explode,
        changes=[{"concept": "Recursion", "before": 0.2, "after": 0.3}],
    )
    with caplog.at_level("WARNING", logger="routes.quiz_v2"):
        assert commit(_Mapped("n1")) == []
    assert calls == [("write", ["evidence"])]
    assert "before an answer's evidence" in caplog.text


def test_a_failed_read_after_the_write_answers_no_lines(monkeypatch, caplog):
    commit, calls = _commit(
        monkeypatch, before={"n1": 0.2}, after=RuntimeError("db down"),
        changes=[{"concept": "Recursion", "before": 0.2, "after": 0.3}],
    )
    with caplog.at_level("WARNING", logger="routes.quiz_v2"):
        assert commit(_Mapped("n1")) == []
    assert ("write", ["evidence"]) in calls
    assert "after an answer's evidence" in caplog.text


def test_a_failed_evidence_write_still_raises(monkeypatch):
    commit, _calls = _commit(monkeypatch, before={"n1": 0.2}, after={},
                             changes=RuntimeError("commit refused"))
    with pytest.raises(RuntimeError, match="commit refused"):
        commit(_Mapped("n1"))


# ── a report says what it changed ───────────────────────────────────────────


def _report(monkeypatch, void_evidence):
    monkeypatch.setattr(items, "_item", lambda item_id, user_id: {
        "id": item_id, "session_id": "s1", "type": "mc", "question_hash": "h1"})
    monkeypatch.setattr(items.store, "log_item_event", lambda **kw: None)
    monkeypatch.setattr(items.telemetry, "reported", lambda **kw: None)
    return items.report("qi_1", user_id="u1", reason="wrong_key",
                        void_evidence=void_evidence)


def test_a_refused_void_does_not_claim_the_item_left_mastery(monkeypatch, caplog):
    """Every quiz item's void is refused today (A123 needs a staff retire), so
    the answer still counts and the response must not say otherwise."""
    def refuse(_hash):
        raise RuntimeError("The check item is not retired")

    with caplog.at_level("ERROR", logger=items.logger.name):
        out = _report(monkeypatch, refuse)
    assert out["reported"] is True
    assert out["evidence_voided"] is False
    assert out["excluded_from_mastery"] is False
    assert "NOT voided" in caplog.text


@pytest.mark.parametrize("voided", [True, False])
def test_a_void_that_was_not_refused_keeps_the_claim(monkeypatch, voided):
    out = _report(monkeypatch, lambda _hash: voided)
    assert out["evidence_voided"] is voided
    assert out["excluded_from_mastery"] is True
