"""What a session reports, and what it must never report (step 21; §13).

`events` is a plaintext table an operator reads and PostHog mirrors, so the
tests here are mostly one assertion in eight shapes: no payload carries a
student's words, a model's words, or a question's text. Invariant 14 is the
rule; a fixed key set per builder is how it is kept.
"""
from __future__ import annotations

import pytest

from services import events_service
from services.quiz_v2 import telemetry

SECRET = "the mitochondria is the powerhouse of the cell"


@pytest.fixture
def logged(monkeypatch):
    rows: list[dict] = []
    monkeypatch.setattr(
        events_service, "log_event",
        lambda event_type, **kw: rows.append({"type": event_type, **kw}),
    )
    monkeypatch.setattr(
        telemetry.events_service, "log_event",
        lambda event_type, **kw: rows.append({"type": event_type, **kw}),
    )
    return rows


# ── every event is registered ───────────────────────────────────────────────


def test_every_event_is_in_the_taxonomy():
    """An unregistered type is dropped by log_event, so a telemetry call that
    was never going to be recorded would look exactly like one that was."""
    for name in telemetry.EVENTS:
        assert name in events_service.EVENT_TAXONOMY, name


def test_the_events_are_the_eight_the_spec_names():
    assert len(telemetry.EVENTS) == 8
    assert len(set(telemetry.EVENTS)) == 8


def test_they_share_the_old_quizs_category():
    """The rollout is judged by comparing the two quizzes; a category of its
    own would hide that comparison in the admin analytics."""
    assert telemetry.CATEGORY == "quiz"


# ── the rows ────────────────────────────────────────────────────────────────


def test_a_session_is_counted_before_it_is_built(logged):
    """The gap between `session_created` and `ready` IS the generation
    failure rate; counting only successes would make it unmeasurable."""
    telemetry.session_created(
        user_id="u1", session_id="qs_1", length="standard", preset="learn",
        types=4, concepts=3, entry="builder")
    assert logged[0]["type"] == telemetry.SESSION_CREATED
    assert logged[0]["payload"]["concepts"] == 3


def test_ready_carries_the_drop_rate_by_cause(logged):
    """Which is what tells a bad prompt from a bad model day."""
    telemetry.ready(user_id="u1", session_id="qs_1", served=9, wanted=12,
                    dropped={"shape_invalid": 2, "gate_dropped": 1},
                    grounded=3, ms=9400)
    payload = logged[0]["payload"]
    assert payload["dropped"] == {"shape_invalid": 2, "gate_dropped": 1}
    assert payload["short"] is True


def test_a_full_session_is_not_marked_short(logged):
    telemetry.ready(user_id="u1", session_id="qs_1", served=12, wanted=12,
                    dropped={}, grounded=3, ms=9400)
    assert logged[0]["payload"]["short"] is False


def test_an_answer_row_says_whether_it_moved_anything(logged):
    """"Graded but moved nothing" is the most confusing thing a student can
    report, and an operator should see it without opening a row."""
    telemetry.item_answered(
        user_id="u1", session_id="qs_1", item_id="qi_1", type_key="mc",
        outcome="correct", credit=1.0, grader="deterministic", ms=4000,
        hints=0, wager="certain", round_name="main", attempt=1,
        moved=False, unmoved_reason="not_verified")
    payload = logged[0]["payload"]
    assert payload["moved"] is False
    assert payload["unmoved_reason"] == "not_verified"


def test_credit_is_rounded_rather_than_carrying_float_noise(logged):
    telemetry.item_answered(
        user_id="u1", session_id="qs_1", item_id="qi_1", type_key="case",
        outcome="partial", credit=1 / 3, grader="ai", ms=1, hints=0,
        wager=None, round_name="main", attempt=1, moved=True)
    assert logged[0]["payload"]["credit"] == 0.3333


def test_an_ungraded_answer_is_watched_separately(logged):
    """A wrong answer is a learning signal; an ungraded one is a failure of
    ours, and mixing them would hide our own error rate inside theirs."""
    telemetry.ungraded(user_id="u1", session_id="qs_1", item_id="qi_1",
                       type_key="explain", reason="grader_timeout")
    assert logged[0]["type"] == telemetry.UNGRADED
    assert logged[0]["payload"]["reason"] == "grader_timeout"


def test_abandonment_records_where_they_stopped(logged):
    """The number that says whether twelve items is too many."""
    telemetry.abandoned(user_id="u1", session_id="qs_1", answered=4, total=12)
    assert logged[0]["payload"] == {"session_id": "qs_1", "answered": 4,
                                    "total": 12}


def test_a_failed_generation_records_its_code(logged):
    telemetry.generation_failed(user_id="u1", session_id="qs_1",
                                code="QUIZ_V2_NOT_ENOUGH_ITEMS", step="check")
    assert logged[0]["payload"]["code"] == "QUIZ_V2_NOT_ENOUGH_ITEMS"


# ── invariant 14: nothing anyone wrote ──────────────────────────────────────


def test_no_builder_accepts_the_question_or_the_answer():
    """Not "does not pass it on" — does not TAKE it. A builder that accepted
    text and dropped it would start carrying it the first time someone
    added a field."""
    import inspect

    for name in ("session_created", "ready", "item_answered", "ungraded",
                 "reported", "completed", "abandoned", "generation_failed"):
        params = set(inspect.signature(getattr(telemetry, name)).parameters)
        assert not params & {"prompt", "payload_json", "answer", "text",
                             "feedback", "explanation", "note", "stem"}, name


def test_a_report_records_the_reason_and_not_the_note(logged):
    """The student's words about a bad question belong in the encrypted
    feedback surface, not in a plaintext analytics row."""
    telemetry.reported(user_id="u1", session_id="qs_1", item_id="qi_1",
                       type_key="mc", reason="unclear")
    assert SECRET not in str(logged[0])
    assert set(logged[0]["payload"]) == {"session_id", "item_id", "type",
                                         "reason"}


def test_every_payload_value_is_a_number_an_enum_or_an_id(logged):
    """Spec §13 and invariant 14. A nested dict is allowed in exactly one
    place — `ready`'s per-reason drop counts — and its values are ints."""
    telemetry.session_created(user_id="u1", session_id="qs_1",
                              length="quick", preset="learn", types=1,
                              concepts=1, entry="hub_up_next")
    telemetry.ready(user_id="u1", session_id="qs_1", served=5, wanted=5,
                    dropped={"shape_invalid": 1}, grounded=1, ms=1)
    telemetry.item_answered(
        user_id="u1", session_id="qs_1", item_id="qi_1", type_key="mc",
        outcome="correct", credit=1.0, grader="deterministic", ms=1, hints=0,
        wager="sure", round_name="main", attempt=1, moved=True)
    telemetry.completed(user_id="u1", session_id="qs_1", answered=5,
                        correct=4, elapsed_ms=1, xp_delta=118)
    for row in logged:
        for key, value in row["payload"].items():
            if isinstance(value, dict):
                assert all(isinstance(v, int) for v in value.values()), key
                continue
            assert isinstance(value, (str, int, float, bool, type(None))), key


def test_the_whole_payload_key_set_is_fixed_per_event(logged):
    """A dict the caller fills in eventually gets a prompt put in it."""
    telemetry.completed(user_id="u1", session_id="qs_1", answered=5,
                        correct=4, elapsed_ms=90_000, xp_delta=118)
    assert set(logged[0]["payload"]) == {
        "session_id", "answered", "correct", "elapsed_ms", "xp_delta"}
