"""`GET /api/quiz/v2/history`: a student's finished quizzes (spec §7).

The list was wired to the Resume card's read, so it returned the sessions a
student had NOT finished, each with its sealed `plan_json`. These pin what it
answers now: finished sessions only, the student's own, newest first, built
from the snapshot taken when each one ended and from nothing else.
"""
from __future__ import annotations

import asyncio

import pytest

from services.quiz_v2 import hub_delta, store, wire

ME = "user_me"
OTHER = "user_someone_else"

SNAPSHOT = {
    "concepts": [{"concept_id": "n1", "before": 0.42, "after": 0.56},
                 {"concept_id": "n2", "before": 0.8, "after": 0.8}],
    "reviews_added": 1,
    "counts": {"questions": 5, "answered": 4, "correct": 3, "concepts": [
        {"concept_id": "n1", "answered": 3, "correct": 2},
        {"concept_id": "n2", "answered": 1, "correct": 1},
    ]},
}


def session(session_id, *, user=ME, status=store.COMPLETED, course="c1",
            completed_at="2026-12-06T10:20:00+00:00", snapshot=None) -> dict:
    return {
        "id": session_id, "user_id": user, "course_id": course, "status": status,
        "plan_json": "enc2:0:sealed", "entry": "builder",
        "created_at": "2026-12-06T10:00:00+00:00", "completed_at": completed_at,
        "hub_delta_json": snapshot,
    }


class FakeTable:
    """The sessions table, answering the way PostgREST would for what the
    reads here ask: `eq.`, `in.(…)` and `gte.` filters, the columns named,
    a descending order and a limit."""

    def __init__(self, rows):
        self.rows = rows
        self.asked: list[dict] = []

    def select(self, columns, *, filters=None, order=None, limit=None):
        self.asked.append({"columns": columns, "filters": dict(filters or {}),
                           "order": order, "limit": limit})
        found = [r for r in self.rows if all(
            self._matches(r.get(key), expr) for key, expr in (filters or {}).items())]
        if order:
            column, _, direction = order.partition(".")
            found.sort(key=lambda r: r.get(column) or "", reverse=direction == "desc")
        wanted = columns.split(",")
        return [{c: r.get(c) for c in wanted} for r in found[:limit]]

    @staticmethod
    def _matches(stored, expr: str) -> bool:
        if expr.startswith("gte."):
            return stored is not None and str(stored) >= expr.removeprefix("gte.")
        if expr.startswith("in.("):
            return str(stored) in expr[4:-1].split(",")
        assert expr.startswith("eq."), expr
        return str(stored) == expr.removeprefix("eq.")


@pytest.fixture
def sessions(monkeypatch):
    fake = FakeTable([
        session("qs_old", completed_at="2026-12-01T09:00:00+00:00"),
        session("qs_new", completed_at="2026-12-06T10:20:00+00:00", snapshot=SNAPSHOT),
        session("qs_other_course", course="c2",
                completed_at="2026-12-03T09:00:00+00:00"),
        session("qs_open", status=store.IN_PROGRESS, completed_at=None),
        session("qs_left", status=store.ABANDONED, completed_at=None),
        session("qs_theirs", user=OTHER, completed_at="2026-12-07T09:00:00+00:00",
                snapshot=SNAPSHOT),
    ])
    monkeypatch.setattr(store, "table", lambda name: fake)
    return fake


@pytest.fixture
def names(monkeypatch):
    import services.graph_service as graph

    monkeypatch.setattr(graph, "get_graph", lambda user_id: {"nodes": [
        {"id": "n1", "concept_name": "Meiosis"},
        {"id": "n2", "concept_name": "Mitosis"}]})


def history(**kw) -> list[dict]:
    options = {"user_id": ME, "course_id": None, "limit": 20}
    options.update(kw)
    return asyncio.run(wire.history(**options))["sessions"]


# ── the read ────────────────────────────────────────────────────────────────


def test_finished_sessions_only_newest_first(sessions):
    found = store.completed_sessions(ME)
    assert [r["id"] for r in found] == ["qs_new", "qs_other_course", "qs_old"]


def test_another_students_sessions_never_appear(sessions):
    assert "qs_theirs" not in [r["id"] for r in store.completed_sessions(ME)]
    assert [r["id"] for r in store.completed_sessions(OTHER)] == ["qs_theirs"]


def test_the_read_never_asks_for_the_sealed_plan_or_the_owner(sessions):
    """Not selected, so not there to serialise by mistake."""
    store.completed_sessions(ME)
    asked = sessions.asked[0]["columns"].split(",")
    assert "plan_json" not in asked and "user_id" not in asked
    assert "draft_json" not in asked


def test_the_read_is_scoped_by_course_window_and_limit(sessions):
    found = store.completed_sessions(
        ME, course_id="c1", since_iso="2026-12-02T00:00:00+00:00", limit=1)
    assert [r["id"] for r in found] == ["qs_new"]
    asked = sessions.asked[0]
    assert asked["filters"] == {
        "user_id": f"eq.{ME}", "status": "eq.completed", "course_id": "eq.c1",
        "completed_at": "gte.2026-12-02T00:00:00+00:00"}
    assert asked["order"] == "completed_at.desc" and asked["limit"] == 1


def test_the_resume_cards_read_still_leaves_finished_sessions_out(sessions):
    """History has its own read; the card's is unchanged."""
    offered = {r["id"] for r in store.resumable_sessions(ME, limit=20)}
    assert offered == {"qs_open", "qs_left"}


# ── the snapshot's counts ───────────────────────────────────────────────────


def item(position, concept, *, main=None, retry=None) -> dict:
    responses = []
    if main:
        responses.append({"round": "main", "outcome": main})
    if retry:
        responses.append({"round": "retry", "outcome": retry})
    return {"id": f"qi_{position}", "position": position,
            "concept_node_id": concept, "responses": responses}


def test_counts_are_the_main_rounds_whole_and_per_concept():
    kept = hub_delta.counts([
        item(0, "n1", main="correct"),
        # Fixed in the retry round: still a miss in the main one.
        item(1, "n1", main="wrong", retry="correct"),
        item(2, "n2", main="partial"),
        item(3, "n2"),
        item(4, "n3"),
    ])
    assert kept == {"questions": 5, "answered": 3, "correct": 1, "concepts": [
        {"concept_id": "n1", "answered": 2, "correct": 1},
        {"concept_id": "n2", "answered": 1, "correct": 0},
        # Asked and never answered: 0 of 0, not missing.
        {"concept_id": "n3", "answered": 0, "correct": 0},
    ]}


def test_the_snapshot_keeps_the_counts():
    kept = hub_delta.snapshot(
        {"plan": {"mastery": {"n1": 0.4}}},
        [item(0, "n1", main="correct")],
        [{"concept_id": "n1", "name": "Meiosis", "mastery": 0.5}])
    assert kept["counts"] == {"questions": 1, "answered": 1, "correct": 1,
                              "concepts": [{"concept_id": "n1", "answered": 1, "correct": 1}]}
    # Numbers and ids only, as before.
    assert kept["concepts"] == [{"concept_id": "n1", "before": 0.4, "after": 0.5}]


# ── the wire shape ──────────────────────────────────────────────────────────


def test_a_row_is_the_snapshot_with_names(sessions, names):
    newest = history()[0]
    assert newest == {
        "id": "qs_new", "course_id": "c1", "title": None,
        "completed_at": "2026-12-06T10:20:00+00:00",
        "questions": 5, "answered": 4, "correct": 3,
        "concepts": [
            {"concept_id": "n1", "name": "Meiosis", "before": 0.42, "after": 0.56,
             "answered": 3, "correct": 2},
            {"concept_id": "n2", "name": "Mitosis", "before": 0.8, "after": 0.8,
             "answered": 1, "correct": 1},
        ],
    }


def test_no_row_carries_the_plan_or_the_owner(sessions, names):
    rows = history()
    assert rows and all(
        not {"plan_json", "plan", "user_id", "hub_delta_json"} & set(r) for r in rows)


def test_the_list_is_the_students_own_finished_quizzes(sessions, names):
    assert [r["id"] for r in history()] == ["qs_new", "qs_other_course", "qs_old"]
    assert [r["id"] for r in history(course_id="c2")] == ["qs_other_course"]


def test_a_session_with_no_snapshot_has_no_numbers(sessions, names):
    """Finished before snapshots were kept: nothing is worked out for it."""
    oldest = history()[-1]
    assert oldest == {
        "id": "qs_old", "course_id": "c1", "title": None,
        "completed_at": "2026-12-01T09:00:00+00:00",
        "questions": None, "answered": None, "correct": None, "concepts": []}


def test_a_snapshot_from_before_counts_keeps_its_concepts_and_no_score():
    row = hub_delta.history_row(
        session("qs_1", snapshot={
            "concepts": [{"concept_id": "n1", "before": 0.42, "after": 0.56}],
            "reviews_added": 0}),
        {"n1": "Meiosis"})
    assert (row["questions"], row["answered"], row["correct"]) == (None, None, None)
    assert row["concepts"] == [{
        "concept_id": "n1", "name": "Meiosis", "before": 0.42, "after": 0.56,
        "answered": None, "correct": None}]


def test_a_concept_the_plan_had_no_start_for_has_answers_and_no_change():
    row = hub_delta.history_row(
        session("qs_1", snapshot={"concepts": [], "reviews_added": 0, "counts": {
            "questions": 2, "answered": 2, "correct": 1,
            "concepts": [{"concept_id": "n9", "answered": 2, "correct": 1}]}}),
        {})
    assert row["concepts"] == [{
        "concept_id": "n9", "name": "", "before": None, "after": None,
        "answered": 2, "correct": 1}]


def test_a_malformed_snapshot_is_a_plain_row_not_an_error():
    row = hub_delta.history_row(
        session("qs_1", snapshot={"concepts": "nope", "counts": [1, 2]}), {})
    assert row["concepts"] == [] and row["answered"] is None
    counted = hub_delta.history_row(
        session("qs_2", snapshot={"counts": {"answered": "four", "correct": True}}), {})
    assert (counted["answered"], counted["correct"]) == (None, None)


def test_names_that_cannot_be_read_leave_the_ids(sessions, monkeypatch):
    import services.graph_service as graph

    def down(user_id):
        raise RuntimeError("graph down")

    monkeypatch.setattr(graph, "get_graph", down)
    newest = history()[0]
    assert [(c["concept_id"], c["name"]) for c in newest["concepts"]] == [
        ("n1", ""), ("n2", "")]
    assert newest["correct"] == 3


def test_the_graph_is_not_read_when_no_row_names_a_concept(monkeypatch):
    import services.graph_service as graph

    fake = FakeTable([session("qs_old")])
    monkeypatch.setattr(store, "table", lambda name: fake)
    monkeypatch.setattr(graph, "get_graph", lambda user_id: pytest.fail("read the graph"))
    assert [r["id"] for r in history()] == ["qs_old"]


@pytest.mark.parametrize("asked, used", [(20, 20), (500, wire.HISTORY_MAX), (0, 1), (-3, 1)])
def test_the_limit_is_capped(sessions, names, asked, used):
    history(limit=asked)
    assert sessions.asked[0]["limit"] == used


def test_the_window_is_a_year_of_finished_quizzes(sessions, names):
    history()
    since = sessions.asked[0]["filters"]["completed_at"]
    assert since.startswith("gte.")
    from datetime import UTC, datetime, timedelta

    asked = datetime.fromisoformat(since.removeprefix("gte."))
    assert abs(datetime.now(UTC) - timedelta(days=wire.HISTORY_DAYS) - asked) < timedelta(minutes=1)


# ── the title (agents/quiz_v2_title.py) ─────────────────────────────────────


def _sealed_title(session_id: str, text: str) -> str:
    from services.encryption import bind, encrypt

    return encrypt(text, bind=bind(store.SESSIONS, "title", {"id": session_id}))


def test_a_row_carries_its_title_opened(monkeypatch, names):
    row = session("qs_titled", snapshot=SNAPSHOT)
    row["title"] = _sealed_title("qs_titled", "Midterm 2: meiosis")
    fake = FakeTable([row, session("qs_plain")])
    monkeypatch.setattr(store, "table", lambda name: fake)
    rows = {r["id"]: r for r in history()}
    assert rows["qs_titled"]["title"] == "Midterm 2: meiosis"
    # No title yet, or it failed: null, and History names the concepts.
    assert rows["qs_plain"]["title"] is None
    assert "title" in fake.asked[0]["columns"].split(",")


def test_a_title_sealed_to_another_session_reads_as_none(monkeypatch, names):
    """Moved between rows, a sealed title does not open (AAD bind)."""
    row = session("qs_mine")
    row["title"] = _sealed_title("qs_someone_elses", "Not this quiz")
    monkeypatch.setattr(store, "table", lambda name: FakeTable([row]))
    assert history()[0]["title"] is None


def test_the_resume_read_opens_the_title(monkeypatch):
    row = session("qs_open", status=store.IN_PROGRESS, completed_at=None)
    row["title"] = _sealed_title("qs_open", "Pointers and memory")
    monkeypatch.setattr(store, "table", lambda name: FakeTable([row]))
    found = store.resumable_sessions(ME)
    assert found[0]["title"] == "Pointers and memory"
