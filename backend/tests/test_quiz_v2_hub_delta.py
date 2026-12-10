"""What a finished quiz changed on the Study hub (handoff §8.6).

The hub plays one short update after a quiz. Every number in it is either
the session's own or the learner model's, read at the moment the quiz
ended: a link opened a day later must not animate a change the quiz did
not make.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone

import pytest

from services.quiz_v2 import errors, hub_delta, store, wire


def item(position, *, main=None, retry=None, concept="n1") -> dict:
    responses = []
    if main:
        responses.append({"round": "main", "outcome": main})
    if retry:
        responses.append({"round": "retry", "outcome": retry})
    return {"id": f"qi_{position}", "position": position,
            "concept_node_id": concept, "responses": responses}


SESSION = {
    "id": "qs_1", "status": store.COMPLETED, "elapsed_ms": 14 * 60_000,
    "started_at": "2026-12-06T10:00:00+00:00",
    "completed_at": "2026-12-06T10:20:00+00:00",
    "plan": {"mastery": {"n1": 0.42, "n2": 0.8}},
}


# ── the snapshot ────────────────────────────────────────────────────────────


def test_the_snapshot_is_the_plans_before_against_mastery_at_the_end():
    kept = hub_delta.snapshot(SESSION, [], [
        {"concept_id": "n1", "name": "Meiosis", "mastery": 0.56},
        {"concept_id": "n2", "name": "Mitosis", "mastery": 0.74},
    ])
    assert kept["concepts"] == [
        {"concept_id": "n1", "before": 0.42, "after": 0.56},
        {"concept_id": "n2", "before": 0.8, "after": 0.74},
    ]


def test_a_concept_with_no_starting_value_is_left_out():
    """There is no change to show without a before."""
    kept = hub_delta.snapshot(SESSION, [], [
        {"concept_id": "n9", "name": "Unplanned", "mastery": 0.5}])
    assert kept["concepts"] == []


def test_the_snapshot_holds_no_text():
    kept = hub_delta.snapshot(SESSION, [], [
        {"concept_id": "n1", "name": "Meiosis", "mastery": 0.56}])
    assert set(kept["concepts"][0]) == {"concept_id", "before", "after"}


@pytest.mark.parametrize("items, added", [
    ([item(0, main="wrong")], 1),
    ([item(0, main="wrong", retry="correct")], 0),
    ([item(0, main="wrong", retry="wrong")], 1),
    ([item(0, main="partial"), item(1, main="correct"), item(2)], 0),
])
def test_reviews_added_counts_what_was_missed_and_not_fixed(items, added):
    assert hub_delta.reviews_added(items) == added


# ── the wire shape ──────────────────────────────────────────────────────────


def view(session=None, items=None, **kw):
    options = {"names": {"n1": "Meiosis", "n2": "Mitosis"},
               "today_minutes": 31, "counted_today": True}
    options.update(kw)
    stored = {"hub_delta_json": {
        "concepts": [{"concept_id": "n1", "before": 0.42, "after": 0.56},
                     {"concept_id": "n2", "before": 0.8, "after": 0.74}],
        "reviews_added": 2}}
    return hub_delta.view({**SESSION, **stored, **(session or {})},
                          items if items is not None else
                          [item(0, main="correct"), item(1, main="wrong"), item(2)],
                          **options)


def test_the_activity_row_is_the_sessions_own_numbers():
    assert view()["activity"] == {
        "title": "Meiosis · Mitosis", "questions": 3, "minutes": 14,
        "correct": 1, "answered": 2}


def test_concepts_carry_their_names_and_the_stored_change():
    assert view()["concepts"] == [
        {"concept_id": "n1", "before": 0.42, "after": 0.56, "name": "Meiosis"},
        {"concept_id": "n2", "before": 0.8, "after": 0.74, "name": "Mitosis"},
    ]


def test_a_concept_that_left_the_graph_is_not_listed():
    delta = view(names={"n1": "Meiosis"})
    assert [c["concept_id"] for c in delta["concepts"]] == ["n1"]
    assert delta["activity"]["title"] == "Meiosis"


def test_todays_minutes_move_by_what_the_quiz_took():
    assert view()["minutes"] == {"before": 17, "after": 31}


def test_a_quiz_from_another_day_does_not_move_today():
    assert view(counted_today=False)["minutes"] == {"before": 31, "after": 31}


def test_minutes_that_could_not_be_read_do_not_move():
    assert view(today_minutes=None, counted_today=False)["minutes"] == {
        "before": 0, "after": 0}


def test_before_is_never_below_zero():
    assert view(today_minutes=5)["minutes"] == {"before": 0, "after": 5}


def test_seen_is_whether_the_update_has_been_played():
    assert view()["seen"] is False
    assert view(session={"hub_seen_at": "2026-12-06T10:21:00+00:00"})["seen"] is True


@pytest.mark.parametrize("names, title", [
    ([], "Your quiz"),
    (["Meiosis"], "Meiosis"),
    (["Meiosis", "Mitosis", "Cell cycle", "DNA"], "Meiosis · Mitosis +2 more"),
])
def test_the_title_is_the_previews_own(names, title):
    assert hub_delta.title_of(names) == title


@pytest.mark.parametrize("session, minutes", [
    ({"elapsed_ms": 14 * 60_000}, 14),
    # No stopwatch: start to finish.
    ({"elapsed_ms": 0, "started_at": "2026-12-06T10:00:00Z",
      "completed_at": "2026-12-06T10:06:20Z"}, 6),
    # Any time at all is at least a minute.
    ({"elapsed_ms": 9_000}, 1),
    ({"elapsed_ms": 0}, 0),
])
def test_the_sessions_minutes(session, minutes):
    assert hub_delta.minutes_of(session) == minutes


# ── the wiring ──────────────────────────────────────────────────────────────


class Fake:
    def __init__(self, session):
        self.session = dict(session)
        self.updates: list[dict] = []

    def render(self, session_id, *, user_id):
        return {"session": dict(self.session),
                "items": [item(0, main="correct"), item(1, main="wrong")]}

    def get_session(self, session_id, *, user_id):
        return dict(self.session)

    def update_session(self, session_id, *, user_id, **fields):
        self.updates.append(fields)
        self.session.update(fields)


@pytest.fixture
def fake(monkeypatch):
    fake = Fake(SESSION)
    monkeypatch.setattr(wire.session_service, "render", fake.render)
    monkeypatch.setattr(wire.store, "get_session", fake.get_session)
    monkeypatch.setattr(wire.store, "update_session", fake.update_session)
    monkeypatch.setattr(wire, "_retry_answers", lambda session_id: {})
    monkeypatch.setattr(wire, "_known_concepts", lambda user_id, items: {
        "n1": {"concept_id": "n1", "name": "Meiosis", "mastery": 0.56}})
    monkeypatch.setattr(wire, "_today_minutes", lambda *a: (31, True))
    return fake


def test_the_snapshot_is_kept_once(fake):
    """A second one, taken later, would record a later mastery as this
    quiz's doing."""
    concepts = [{"concept_id": "n1", "name": "Meiosis", "mastery": 0.56}]
    wire._keep_hub_delta(fake.session, [], concepts, user_id="u1")
    assert fake.updates[0]["hub_delta_json"]["concepts"][0]["after"] == 0.56
    later = [{"concept_id": "n1", "name": "Meiosis", "mastery": 0.9}]
    wire._keep_hub_delta(fake.session, [], later, user_id="u1")
    assert len(fake.updates) == 1


def test_a_snapshot_that_cannot_be_written_does_not_stop_the_session(fake, monkeypatch):
    def down(*_a, **_k):
        raise RuntimeError("postgrest is down")

    monkeypatch.setattr(wire.store, "update_session", down)
    wire._keep_hub_delta(fake.session, [], [], user_id="u1")


def test_a_session_from_before_snapshots_is_answered_from_the_plan(fake):
    delta = asyncio.run(wire.hub_delta("qs_1", user_id="u1"))
    assert delta["concepts"] == [
        {"concept_id": "n1", "before": 0.42, "after": 0.56, "name": "Meiosis"}]
    assert delta["minutes"] == {"before": 17, "after": 31}
    # Reading is not what records it.
    assert fake.updates == []


@pytest.mark.parametrize("status", [store.IN_PROGRESS, store.ABANDONED, store.READY])
def test_there_is_no_update_for_a_quiz_that_is_not_finished(fake, status):
    fake.session["status"] = status
    with pytest.raises(errors.QuizV2Error):
        asyncio.run(wire.hub_delta("qs_1", user_id="u1"))
    with pytest.raises(errors.QuizV2Error):
        asyncio.run(wire.hub_delta_seen("qs_1", user_id="u1"))


def test_seen_is_stamped_once(fake):
    assert asyncio.run(wire.hub_delta_seen("qs_1", user_id="u1")) == {"seen": True}
    first = fake.session["hub_seen_at"]
    asyncio.run(wire.hub_delta_seen("qs_1", user_id="u1"))
    assert fake.session["hub_seen_at"] == first
    assert len(fake.updates) == 1


def test_the_quiz_counts_on_the_students_local_day(monkeypatch):
    """Ended 01:30 UTC on the 7th: still the 6th in New York."""
    import services.study as study

    monkeypatch.setattr(study, "get_daily", lambda user_id, tz: {
        "today": "2026-12-06",
        "days": [{"date": "2026-12-06", "minutes": 20}]})
    session = {**SESSION, "completed_at": "2026-12-07T01:30:00+00:00"}
    assert wire._today_minutes("u1", session, 300) == (20, True)
    assert wire._today_minutes("u1", session, 0) == (20, False)


def test_a_failed_minutes_read_leaves_the_goal_alone(monkeypatch):
    import services.study as study

    def down(*_a, **_k):
        raise RuntimeError("down")

    monkeypatch.setattr(study, "get_daily", down)
    assert wire._today_minutes("u1", SESSION, 0) == (None, False)


def test_parse_ts_reads_a_stored_timestamp():
    assert hub_delta.parse_ts("2026-12-06T10:00:00Z") == datetime(
        2026, 12, 6, 10, tzinfo=timezone.utc)
    assert hub_delta.parse_ts("") is None
    assert hub_delta.parse_ts("not a time") is None
