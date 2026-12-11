"""Reporting a bad question (spec §7, §19.2.6, §19.4 row 4).

Until this was wired, the response said `excluded_from_mastery: True` and
nothing was excluded. A student who told us the answer key was wrong kept
the mastery that wrong key had moved — the one case where the product had
been told it was wrong and did nothing about it.

Three things now happen, and the tests are mostly about their ORDER and
their independence: the event is recorded first and survives either of the
other two failing, the student's evidence is voided rather than deleted, and
the report joins the ledger that counts distinct reporters.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import errors, items as item_service

ITEM = {
    "id": "qi_1",
    "session_id": "qs_1",
    "type": "mc",
    "question_hash": "h_abc",
}


@pytest.fixture
def quiet(monkeypatch):
    """The event log and telemetry, stubbed to record rather than write."""
    events, told = [], []
    monkeypatch.setattr(item_service.store, "log_item_event",
                        lambda **kw: events.append(kw))
    monkeypatch.setattr(item_service.telemetry, "reported",
                        lambda **kw: told.append(kw))
    monkeypatch.setattr(item_service, "_item", lambda item_id, user_id: dict(ITEM))
    return events, told


def report(**kw):
    return item_service.report("qi_1", user_id="u1", reason="wrong_key", **kw)


# ── the event is the thing that must not be lost ────────────────────────────


def test_a_report_is_recorded(quiet):
    events, _told = quiet
    assert report()["reported"] is True
    assert events[0]["event_type"] == item_service.EVENT_REPORT
    assert events[0]["meta"]["reason"] == "wrong_key"


def test_the_students_note_is_never_stored(quiet):
    """`quiz_v2_item_events.meta` is plaintext and holds counts and enums
    only (invariant 14). Their words belong in the feedback surface, which
    is encrypted."""
    events, _told = quiet
    report(note="this question is wrong because my professor said X")
    meta = events[0]["meta"]
    assert meta == {"reason": "wrong_key", "had_note": True}
    assert "X" not in str(meta)


def test_an_unknown_reason_is_refused(quiet):
    with pytest.raises(errors.QuizV2Error):
        item_service.report("qi_1", user_id="u1", reason="because")


# ── §19.4 row 4: the evidence is voided ─────────────────────────────────────


def test_the_students_evidence_is_voided(quiet):
    voided = []
    out = report(void_evidence=lambda h: voided.append(h) or True)
    assert voided == ["h_abc"]
    assert out["evidence_voided"] is True


def test_the_void_is_keyed_on_the_questions_identity(quiet):
    """`question_hash` is the E5 cross-attempt identity, so the void reaches
    every answer to this question, not just this item row."""
    seen = []
    report(void_evidence=lambda h: seen.append(h) or True)
    assert seen == [ITEM["question_hash"]]


def test_a_failed_void_does_not_swallow_the_report(quiet):
    """The report is the thing to keep. An item that could not be voided is
    still an item that stops being served."""
    events, _told = quiet

    def explode(_h):
        raise RuntimeError("db down")

    out = report(void_evidence=explode)
    assert out["reported"] is True
    assert out["evidence_voided"] is False
    assert events, "the event was logged before the void was attempted"


def test_the_response_says_what_actually_happened(quiet):
    """Rather than what was intended. The summary shows this, and a mastery
    bar that did not move needs explaining."""
    out = report(void_evidence=lambda _h: False)
    assert out["excluded_from_mastery"] is True
    assert out["evidence_voided"] is False


def test_an_item_with_no_hash_voids_nothing(quiet, monkeypatch):
    monkeypatch.setattr(item_service, "_item",
                        lambda item_id, user_id: {**ITEM, "question_hash": ""})
    called = []
    out = report(void_evidence=lambda h: called.append(h) or True)
    assert called == []
    assert out["evidence_voided"] is False


# ── §19.2.6: the loop's ledger counts distinct reporters ────────────────────


def test_the_report_joins_the_loop_ledger(quiet):
    seen = []
    report(record_report=lambda h, r: seen.append((h, r)) or False)
    assert seen == [("h_abc", "wrong_answer")]


@pytest.mark.parametrize("reason,ledger", [
    ("wrong_key", "wrong_answer"),
    ("unclear", "unclear"),
    ("off_topic", "not_from_my_course"),
])
def test_each_reason_maps_to_the_ledgers_enum(quiet, reason, ledger):
    seen = []
    item_service.report("qi_1", user_id="u1", reason=reason,
                        record_report=lambda h, r: seen.append(r) or False)
    assert seen == [ledger]


def test_other_still_counts_as_a_report(quiet):
    """The ledger has no "other", and its job is counting how many DIFFERENT
    students hit a problem. A student who cannot categorise what is wrong
    has still hit one."""
    seen = []
    item_service.report("qi_1", user_id="u1", reason="other",
                        record_report=lambda h, r: seen.append(r) or False)
    assert seen == ["unclear"]


def test_every_reason_the_api_accepts_has_a_mapping():
    """So a new reason cannot be added to the API and silently fall through
    to "unclear" for everyone."""
    from learning.params import ITEM_REPORT_REASONS

    assert set(item_service.REPORT_REASONS) == set(item_service._LEDGER_REASON)
    assert set(item_service._LEDGER_REASON.values()) <= set(ITEM_REPORT_REASONS)


def test_a_quarantine_is_reported_back(quiet):
    assert report(record_report=lambda h, r: True)["quarantined"] is True


def test_a_failed_ledger_write_does_not_swallow_the_report(quiet):
    def explode(_h, _r):
        raise RuntimeError("rpc down")

    out = report(record_report=explode)
    assert out["reported"] is True
    assert out["quarantined"] is False


# ── the wire supplies the real ones ─────────────────────────────────────────


def test_the_void_goes_through_the_single_writer():
    """Invariant 1: `apply_graph_update` is the only thing that writes
    belief, and A123 applies a void ALONE."""
    import inspect

    from services.quiz_v2 import wire

    source = inspect.getsource(wire._void_evidence)
    assert "apply_graph_update" in source
    assert '{"void_evidence": {"question_hash": question_hash}}' in source


def test_a_void_without_a_course_is_refused():
    """A123 scopes a void to the course whose item was bad. One applied
    without it could reach a same-hash question in a course nobody
    reported."""
    from services.quiz_v2 import wire

    assert wire._void_evidence("u1", None)("h_abc") is False


def test_the_ledger_write_names_the_quiz_as_its_surface():
    import inspect

    from services.quiz_v2 import wire

    assert 'surface="quiz_v2"' in inspect.getsource(wire._record_report)


def test_the_route_goes_through_the_wire():
    """So the route never builds a writer of its own."""
    import inspect

    import routes.quiz_v2 as route

    assert "wire.report(" in inspect.getsource(route.report_item)
