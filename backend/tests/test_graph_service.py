"""
Unit tests for services/graph_service.py

All Supabase calls are mocked so no live DB connection is needed.
"""
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from db.connection import MAX_ROWS
import services.graph_service as gs
from services.graph_service import (
    get_graph,
    get_courses,
    add_course,
    delete_course,
    apply_graph_update,
    get_recommendations,
    ensure_user_exists,
)


# #117: a sync PostgREST call reached on the event loop raises here.
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")


@pytest.fixture(autouse=True)
def atomic_evidence_transport(monkeypatch):
    from learning import evidence_transaction
    from test_learning_evidence_apply import _AtomicEvidenceRPC

    transport = _AtomicEvidenceRPC(lambda name: gs.table(name))
    monkeypatch.setattr(evidence_transaction, "rpc", transport)
    return transport


# ── helpers ───────────────────────────────────────────────────────────────────

def _mock_table(data: dict):
    """
    Return a factory function that, given a table name, returns a MagicMock
    whose .select() returns the matching list from `data`.
    """
    def _factory(name):
        mock = MagicMock()
        mock.select.return_value = data.get(name, [])
        # page_all (the node-events read) pages through select_with_count.
        mock.select_with_count.return_value = (data.get(name, []), len(data.get(name, [])))
        mock.insert.return_value = []
        mock.update.return_value = []
        mock.delete.return_value = []
        mock.upsert.return_value = []
        return mock
    return _factory


def _simple_mock(select_returns=None):
    """Return a single MagicMock SupabaseTable for tests that only use one table."""
    mock = MagicMock()
    mock.select.return_value = select_returns if select_returns is not None else []
    mock.insert.return_value = []
    mock.update.return_value = []
    mock.delete.return_value = []
    return mock


def _cached_mock_table(data: dict):
    """Like `_mock_table` but caches one mock per table name so a test can assert
    on a specific table's `.insert`/`.delete`/`.update` calls (the factory is
    shared between `services.graph_service.table` and `services.academics.table`)."""
    mocks: dict = {}

    def factory(name):
        if name not in mocks:
            m = MagicMock()
            m.select.return_value = data.get(name, [])
            m.select_with_count.return_value = (data.get(name, []), len(data.get(name, [])))
            m.insert.return_value = []
            m.update.return_value = []
            m.delete.return_value = []
            m.upsert.return_value = []
            mocks[name] = m
        return mocks[name]
    return factory, mocks


def _enrollment_row(course_id: str, code: str = "", name: str = "Course",
                    term: str = "Spring 2026", offering_id: str | None = None):
    """A row in the enrollments→course_offerings→courses/terms join shape that
    graph_service._reshape_enrollment expects. `course_id` is the ABSTRACT id."""
    return {
        "id": f"e-{course_id}",
        "offering_id": offering_id or f"off-{course_id}",
        "color": None,
        "nickname": None,
        "enrolled_at": "2026-01-01",
        "course_offerings": {
            "course_id": course_id,
            "courses": {"course_code": code, "course_name": name, "department": ""},
            "terms": {"label": term},
        },
    }


# ── ensure_user_exists ────────────────────────────────────────────────────────

class TestEnsureUserExists:
    def test_insert_payload_omits_name_after_identity_split(self):
        """`name` moved to user_profiles (migration 0024); the users write must
        not reference it or the real-DB write raises."""
        factory, mocks = _cached_mock_table({"users": []})  # no existing row
        with patch("services.graph_service.table", side_effect=factory):
            ensure_user_exists("u1")

        users = mocks["users"]
        users.upsert.assert_called_once()
        payload = users.upsert.call_args[0][0]
        assert "name" not in payload
        assert payload == {"id": "u1", "streak_count": 0}

    def test_create_is_a_do_nothing_upsert_not_a_blind_insert(self):
        """#678 item 1: the race is absorbed by ON CONFLICT DO NOTHING, not by
        `except Exception: pass`. DO NOTHING (not a merge) so a race loser
        does not fire `users`' update triggers for a no-op."""
        factory, mocks = _cached_mock_table({"users": []})
        with patch("services.graph_service.table", side_effect=factory):
            ensure_user_exists("u1")
        mocks["users"].insert.assert_not_called()
        call = mocks["users"].upsert.call_args
        assert call.kwargs["ignore_duplicates"] is True
        assert call.kwargs["on_conflict"] == "id"

    def test_a_write_failure_is_no_longer_swallowed(self):
        """#678 item 1: the old blind `except` could not tell a duplicate from
        a timeout or a 5xx — the caller carried on believing the row existed."""
        factory, mocks = _cached_mock_table({"users": []})
        request = httpx.Request("POST", "http://x")
        factory("users").upsert.side_effect = httpx.HTTPStatusError(
            "boom", request=request, response=httpx.Response(503, request=request),
        )
        with patch("services.graph_service.table", side_effect=factory):
            with pytest.raises(httpx.HTTPStatusError):
                ensure_user_exists("u1")
        assert mocks["users"].upsert.called

    def test_async_twin_is_the_same_do_nothing_upsert(self):
        import asyncio

        calls = {}

        def factory(name):
            mock = MagicMock()
            mock.aselect = AsyncMock(return_value=[])
            mock.aupsert = AsyncMock(return_value=[])
            calls[name] = mock
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            asyncio.run(gs.aensure_user_exists("u1"))
        calls["users"].ainsert.assert_not_called()
        assert calls["users"].aupsert.call_args[0][0] == {"id": "u1", "streak_count": 0}
        assert calls["users"].aupsert.call_args[1]["ignore_duplicates"] is True

    def test_does_not_create_profile_row(self):
        """A stub user has no display name yet; onboarding/oauth own user_profiles."""
        factory, mocks = _cached_mock_table({"users": []})
        with patch("services.graph_service.table", side_effect=factory):
            ensure_user_exists("u1")
        assert "user_profiles" not in mocks

    def test_skips_insert_when_user_exists(self):
        factory, mocks = _cached_mock_table({"users": [{"id": "u1"}]})
        with patch("services.graph_service.table", side_effect=factory):
            ensure_user_exists("u1")
        mocks["users"].insert.assert_not_called()


# ── get_graph ─────────────────────────────────────────────────────────────────

class TestGetGraph:
    def test_empty_graph_returns_zero_stats(self):
        today = datetime.now(timezone.utc).date().isoformat()
        factory = _mock_table({
            "users": [{"streak_count": 5, "last_active_date": today}],
            "graph_nodes": [],
            "graph_edges": [],
            "enrollments": [],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        assert result["stats"]["total_nodes"] == 0
        assert result["stats"]["streak"] == 5
        assert result["nodes"] == []
        assert result["edges"] == []

    def test_lapsed_streak_reads_zero(self):
        # #767: the stored count is only reset on next activity; a student last
        # active three days ago has no streak, whatever streak_count says.
        stale = (datetime.now(timezone.utc).date() - timedelta(days=3)).isoformat()
        factory = _mock_table({
            "users": [{"streak_count": 12, "last_active_date": stale}],
            "graph_nodes": [],
            "graph_edges": [],
            "enrollments": [],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")
        assert result["stats"]["streak"] == 0

    def test_counts_each_mastery_tier(self):
        nodes = [
            {"id": "n1", "concept_name": "A", "mastery_tier": "mastered",   "mastery_score": 0.9,  "subject": "Math", "times_studied": 1, "user_id": "u1", "course_id": "c1"},
            {"id": "n2", "concept_name": "B", "mastery_tier": "learning",   "mastery_score": 0.5,  "subject": "Math", "times_studied": 1, "user_id": "u1", "course_id": "c1"},
            {"id": "n3", "concept_name": "C", "mastery_tier": "struggling", "mastery_score": 0.2,  "subject": "Math", "times_studied": 1, "user_id": "u1", "course_id": "c1"},
            {"id": "n4", "concept_name": "D", "mastery_tier": "unexplored", "mastery_score": 0.0,  "subject": "Math", "times_studied": 0, "user_id": "u1", "course_id": "c1"},
        ]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "graph_nodes": nodes,
            "graph_edges": [],
            "enrollments": [_enrollment_row("c1", "M", "Math")],
        })
        with patch("services.graph_service.table", side_effect=factory):
            stats = get_graph("u1")["stats"]

        assert stats["mastered"]   == 1
        assert stats["learning"]   == 1
        assert stats["struggling"] == 1
        assert stats["unexplored"] == 1
        assert stats["total_nodes"] == 4

    def test_adds_subject_root_node_per_subject(self):
        nodes = [
            {"id": "n1", "concept_name": "Loops",     "mastery_tier": "learning", "mastery_score": 0.5,
             "subject": "CS101", "course_id": "c1", "times_studied": 2, "user_id": "u1"},
            {"id": "n2", "concept_name": "Functions", "mastery_tier": "mastered", "mastery_score": 0.8,
             "subject": "CS101", "course_id": "c1", "times_studied": 3, "user_id": "u1"},
        ]
        enrollment = [_enrollment_row("c1", "CS101", "Intro CS")]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "enrollments": enrollment,
            "graph_nodes": nodes,
            "graph_edges": [],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        roots = [n for n in result["nodes"] if n.get("is_subject_root")]
        assert len(roots) == 1
        assert "CS101" in roots[0]["concept_name"]
        assert roots[0]["mastery_tier"] == "subject_root"

    def test_legacy_seed_same_as_course_title_shows_only_subject_hub(self):
        """Course enrolled but no concept nodes — only the subject hub appears."""
        enrollment = [_enrollment_row("c1", "", "EK 103: LINEAR ALGEBRA")]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "enrollments": enrollment,
            "graph_nodes": [],
            "graph_edges": [],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        roots = [n for n in result["nodes"] if n.get("is_subject_root")]
        assert len(roots) == 1
        assert roots[0]["concept_name"] == "EK 103: LINEAR ALGEBRA"
        assert roots[0]["mastery_score"] == 0.0

    def test_course_with_no_graph_nodes_still_shows_subject_hub(self):
        enrollment = [_enrollment_row("c1", "", "Philosophy")]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "enrollments": enrollment,
            "graph_nodes": [],
            "graph_edges": [],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        roots = [n for n in result["nodes"] if n.get("is_subject_root")]
        assert len(roots) == 1
        assert roots[0]["concept_name"] == "Philosophy"
        assert roots[0]["mastery_score"] == 0.0

    def test_edges_are_remapped(self):
        nodes = [{"id": "n1", "concept_name": "A", "mastery_tier": "learning", "mastery_score": 0.5, "subject": "X", "times_studied": 0, "user_id": "u1", "course_id": "c-x"}]
        edges = [{"id": "e1", "source_node_id": "n1", "target_node_id": "n1", "strength": 0.9}]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "graph_nodes": nodes,
            "graph_edges": edges,
            "enrollments": [_enrollment_row("c-x", "", "X")],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        graph_edges = [e for e in result["edges"] if not e["id"].startswith("subject_edge")]
        assert len(graph_edges) == 1
        assert graph_edges[0]["source"] == "n1"
        assert graph_edges[0]["strength"] == 0.9

    def test_streak_defaults_to_zero_when_no_user_row(self):
        factory = _mock_table({"users": [], "graph_nodes": [], "graph_edges": [], "enrollments": []})
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")
        assert result["stats"]["streak"] == 0

    def test_learning_velocity_computed_from_event_rows(self):
        """learning_velocity + trimmed mastery_events come from node_mastery_events
        (the JSON column was dropped in 0023), not from a node column."""
        now = datetime.now(timezone.utc).isoformat()
        nodes = [
            {"id": "n1", "concept_name": "Loops", "mastery_tier": "learning",
             "mastery_score": 0.5, "subject": "CS", "times_studied": 3,
             "user_id": "u1", "course_id": "c1"},
        ]
        events = [
            {"node_id": "n1", "delta": 0.2, "reason": "r1", "created_at": now},
            {"node_id": "n1", "delta": 0.1, "reason": "r2", "created_at": now},
        ]
        factory = _mock_table({
            "users": [{"streak_count": 1}],
            "graph_nodes": nodes,
            "graph_edges": [],
            "node_mastery_events": events,
            "enrollments": [_enrollment_row("c1", "CS", "Intro CS")],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        node = next(n for n in result["nodes"] if n["id"] == "n1")
        assert node["learning_velocity"] > 0
        # API contract preserved: trimmed event tail (<=5) still surfaced per node.
        assert len(node["mastery_events"]) == 2
        assert result["stats"]["avg_learning_velocity"] > 0

    def test_dedupes_subject_root_for_two_offerings_of_same_course(self):
        """#355: a user enrolled in TWO offerings of the same abstract course
        (e.g. re-taking it, or two sections) must get exactly ONE subject-root
        node — synthesis dedupes by abstract course_id, not per-enrollment."""
        nodes = [
            {"id": "n1", "concept_name": "Loops", "mastery_tier": "learning",
             "mastery_score": 0.5, "subject": "CS101", "course_id": "c1",
             "times_studied": 2, "user_id": "u1"},
        ]
        enrollments = [
            _enrollment_row("c1", "CS101", "Intro CS", offering_id="off-1"),
            _enrollment_row("c1", "CS101", "Intro CS", offering_id="off-2"),
        ]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "enrollments": enrollments,
            "graph_nodes": nodes,
            "graph_edges": [],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        node_ids = [n["id"] for n in result["nodes"]]
        assert len(node_ids) == len(set(node_ids)), f"duplicate node ids: {node_ids}"

        roots = [n for n in result["nodes"] if n.get("is_subject_root")]
        assert len(roots) == 1
        assert roots[0]["id"] == "subject_root__c1"

        # No surplus hub-spoke edges either: exactly one subject_edge per
        # concept node under the course, not one per enrollment.
        subject_edges = [e for e in result["edges"] if e["id"].startswith("subject_edge__")]
        assert len(subject_edges) == len(nodes)

    def test_velocity_zero_when_no_events(self):
        nodes = [
            {"id": "n1", "concept_name": "Loops", "mastery_tier": "learning",
             "mastery_score": 0.5, "subject": "CS", "times_studied": 0,
             "user_id": "u1", "course_id": "c1"},
        ]
        factory = _mock_table({
            "users": [{"streak_count": 0}],
            "graph_nodes": nodes,
            "graph_edges": [],
            "node_mastery_events": [],
            "enrollments": [_enrollment_row("c1", "CS", "Intro CS")],
        })
        with patch("services.graph_service.table", side_effect=factory):
            result = get_graph("u1")

        node = next(n for n in result["nodes"] if n["id"] == "n1")
        assert node["learning_velocity"] == 0.0
        assert node["mastery_events"] == []


# ── get_graph: week_delta (the Study hub's "+N% this week") ──────────────────

def _days_ago_iso(days: float) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def _event(node_id: str, delta: float, days_ago: float) -> dict:
    """A graded answer (an evidence row) that moved the belief by `delta`."""
    return {"node_id": node_id, "delta": delta, "reason": "r",
            "created_at": _days_ago_iso(days_ago), "event_type": "evidence",
            "p_before": 0.5, "p_after": 0.5 + delta}


#: The keys a node's `mastery_events` carry on the wire (graph_service._WIRE_EVENT_KEYS).
def _wire_events(rows: list) -> list:
    return [{k: r.get(k) for k in ("node_id", "delta", "reason", "created_at")} for r in rows]


class TestWeekDelta:
    """Each concept node carries ``week_delta``: its summed mastery deltas of
    the last 7 days, over EVERY event of the week. ``mastery_events`` keeps
    only the node's last five, so summing those under-counts a busy week."""

    NODES = [
        {"id": "n1", "concept_name": "Loops", "mastery_tier": "learning",
         "mastery_score": 0.5, "times_studied": 9, "user_id": "u1", "course_id": "c1"},
        {"id": "n2", "concept_name": "Sets", "mastery_tier": "unexplored",
         "mastery_score": 0.0, "times_studied": 0, "user_id": "u1", "course_id": "c1"},
    ]

    def _tables(self, events: list):
        import copy
        return _cached_mock_table({
            "users": [{"streak_count": 1}],
            "graph_nodes": copy.deepcopy(self.NODES),
            "graph_edges": [],
            "node_mastery_events": events,
            "enrollments": [_enrollment_row("c1", "CS", "Intro CS")],
        })

    def _graph(self, events: list) -> dict:
        factory, _ = self._tables(events)
        with patch("services.graph_service.table", side_effect=factory):
            return get_graph("u1")

    @staticmethod
    def _node(graph: dict, node_id: str) -> dict:
        return next(n for n in graph["nodes"] if n["id"] == node_id)

    def test_sums_every_event_of_the_week_not_the_last_five(self):
        # Oldest first, as the read orders them: one from before the window,
        # then eight inside it.
        events = [_event("n1", 0.30, 10)] + [
            _event("n1", 0.05, d) for d in (6, 5, 4, 3, 2, 1, 0.5, 0)]
        n1 = self._node(self._graph(events), "n1")
        assert n1["week_delta"] == pytest.approx(0.40)
        # The trimmed tail the client used to sum holds five of the eight.
        assert len(n1["mastery_events"]) == 5
        assert sum(e["delta"] for e in n1["mastery_events"]) == pytest.approx(0.25)

    def test_is_zero_for_a_node_with_no_event_this_week(self):
        graph = self._graph([_event("n1", 0.2, 30), _event("n1", 0.2, 8)])
        assert self._node(graph, "n1")["week_delta"] == 0.0
        assert self._node(graph, "n2")["week_delta"] == 0.0  # no events at all
        assert isinstance(self._node(graph, "n1")["week_delta"], float)

    def test_the_window_is_a_rolling_seven_days(self):
        graph = self._graph([_event("n1", 0.5, 7.01), _event("n1", 0.1, 6.99)])
        assert self._node(graph, "n1")["week_delta"] == pytest.approx(0.1)

    def test_is_the_net_change_and_never_negative_zero(self):
        graph = self._graph([_event("n1", 0.0, 30), _event("n2", 0.0, 30),
                             _event("n1", 0.2, 3), _event("n1", -0.05, 2),
                             _event("n2", 0.1, 2), _event("n2", -0.1, 1)])
        assert self._node(graph, "n1")["week_delta"] == pytest.approx(0.15)
        assert str(self._node(graph, "n2")["week_delta"]) == "0.0"

    def test_reads_naive_and_z_suffixed_timestamps_as_utc(self):
        now = datetime.now(timezone.utc)
        graph = self._graph([
            _event("n1", 0.0, 30),
            {**_event("n1", 0.1, 0), "created_at": now.replace(tzinfo=None).isoformat()},
            {**_event("n1", 0.2, 0), "created_at": now.strftime("%Y-%m-%dT%H:%M:%SZ")},
            {**_event("n1", 9.0, 0), "created_at": "not a timestamp"},
        ])
        assert self._node(graph, "n1")["week_delta"] == pytest.approx(0.3)

    def test_a_first_answer_moves_from_not_started_and_only_answers_count(self):
        """Spec §13 A160: the change is what the screens showed move — a first
        graded answer from 0, never from the prior — and a row that is not a
        graded answer (legacy, seeded) moves nothing."""
        seeded = {**_event("n2", 0.3, 1), "event_type": "legacy"}
        graph = self._graph([seeded, _event("n2", 0.12, 0.5)])
        assert self._node(graph, "n2")["week_delta"] == pytest.approx(0.62)  # 0 -> 0.62
        assert self._node(self._graph([seeded]), "n2")["week_delta"] == 0.0

    def test_a_subject_root_carries_no_week_delta(self):
        root = self._node(self._graph([_event("n1", 0.2, 1)]), "subject_root__c1")
        assert "week_delta" not in root

    def test_a_short_history_is_one_read(self):
        factory, mocks = self._tables([_event("n1", 0.2, 1)])
        with patch("services.graph_service.table", side_effect=factory):
            get_graph("u1")
        events = mocks["node_mastery_events"]
        events.select_with_count.assert_called_once()
        events.select.assert_not_called()
        kwargs = events.select_with_count.call_args.kwargs
        assert set(kwargs["filters"]["node_id"][4:-1].split(",")) == {"n1", "n2"}
        # Offset paging needs a total order (db.connection.page_all).
        assert kwargs["order"] == "created_at.asc,id.asc"

    # PostgREST caps one response at MAX_ROWS, and the read sorts oldest
    # first: an unpaged read would cut off the NEWEST events, the very ones
    # mastery_events, learning velocity and week_delta are computed from.

    def _paged(self, pages: list):
        """The events read answers ``pages`` (one (rows, total) per page, or
        an exception); an unpaged ``select`` would see only the first page."""
        factory, _ = self._tables(pages[0][0] if isinstance(pages[0], tuple) else [])
        events_tbl = factory("node_mastery_events")
        events_tbl.select_with_count.side_effect = pages
        return factory, events_tbl

    def _long_history(self):
        """MAX_ROWS old events, then this week's three on the second page."""
        recent = [_event("n1", 0.07, 2), _event("n1", 0.02, 1), _event("n2", 0.03, 0.5)]
        return [([_event("n1", 0.001, 400)] * MAX_ROWS, 0), (recent, 0)], recent

    def test_a_history_longer_than_one_response_is_read_to_the_end(self):
        pages, recent = self._long_history()
        factory, events_tbl = self._paged(pages)
        with patch("services.graph_service.table", side_effect=factory):
            graph = get_graph("u1")
        assert events_tbl.select_with_count.call_count == 2
        assert events_tbl.select_with_count.call_args.kwargs["offset"] == MAX_ROWS
        n1, n2 = self._node(graph, "n1"), self._node(graph, "n2")
        assert n1["week_delta"] == pytest.approx(0.09)
        # n2's one answer is its first: it moved from Not started (0), not from
        # its p_before (spec §13 A160)
        assert n2["week_delta"] == pytest.approx(0.53)
        # The kept tail is the NEWEST five, not five 400-day-old rows.
        assert n1["mastery_events"][-2:] == _wire_events(recent[:2])
        assert n2["mastery_events"] == _wire_events(recent[2:])
        assert n1["learning_velocity"] > 0 and n2["learning_velocity"] > 0

    def test_a_failed_history_read_sends_no_week_delta_rather_than_zero(self):
        """A PostgREST blip on the events read is NOT "no events this week":
        sending 0.0 would show "+0% this week" on every concept."""
        import asyncio

        from tests.db_fakes import with_async_twins

        for run in (lambda: get_graph("u1"), lambda: asyncio.run(gs.aget_graph("u1"))):
            factory, _ = self._paged([RuntimeError("PostgREST down")])
            with patch("services.graph_service.table", side_effect=with_async_twins(factory)):
                graph = run()
            for node_id in ("n1", "n2"):
                node = self._node(graph, node_id)
                assert "week_delta" not in node
                assert node["mastery_events"] == []
                assert node["learning_velocity"] == 0.0

    def test_a_failed_second_page_sends_no_week_delta(self):
        pages, _ = self._long_history()
        factory, _ = self._paged([pages[0], RuntimeError("PostgREST down")])
        with patch("services.graph_service.table", side_effect=factory):
            graph = get_graph("u1")
        assert "week_delta" not in self._node(graph, "n1")

    def test_the_async_twin_answers_the_same_long_history(self):
        import asyncio

        from tests.db_fakes import with_async_twins

        answers = []
        for run in (lambda: get_graph("u1"), lambda: asyncio.run(gs.aget_graph("u1"))):
            factory, events_tbl = self._paged(self._long_history()[0])
            with patch("services.graph_service.table", side_effect=with_async_twins(factory)):
                answers.append({
                    n["id"]: (n.get("week_delta"),
                              [e["delta"] for e in n.get("mastery_events") or []])
                    for n in run()["nodes"]})
            assert events_tbl.select_with_count.call_count == 2
        assert answers[0] == answers[1]
        assert answers[0]["n1"][0] == pytest.approx(0.09)


# ── get_courses ───────────────────────────────────────────────────────────────

class TestGetCourses:
    def test_returns_courses_with_node_count(self):
        def factory(name):
            mock = MagicMock()
            if name == "enrollments":
                mock.select.return_value = [_enrollment_row(
                    "c1", "MATH101", "Math", term="Spring 2026", offering_id="off-1")]
            elif name == "graph_nodes":
                mock.select.return_value = [{"id": "n1"}, {"id": "n2"}]
            else:
                mock.select.return_value = []
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            result = get_courses("u1")

        assert len(result) == 1
        assert result[0]["course_id"] == "c1"          # abstract course id
        assert result[0]["course_name"] == "Math"
        assert result[0]["term"] == "Spring 2026"      # term surfaced
        assert result[0]["node_count"] == 2

    def test_carries_the_catalog_description(self):
        """The Tutor's course page shows the catalog blurb (courses.description)."""
        row = _enrollment_row("c1", "CS112", "Intro CS")
        row["course_offerings"]["courses"]["description"] = "  Data structures in Python.  "
        bare = _enrollment_row("c2", "CS113", "More CS")

        def factory(name):
            mock = MagicMock()
            mock.select.return_value = [row, bare] if name == "enrollments" else []
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            result = get_courses("u1")
        assert [c["description"] for c in result] == ["Data structures in Python.", None]

    def test_collapses_duplicate_course_across_terms(self):
        """#449 (findings F1/F3): a user enrolled in the SAME abstract course in
        two terms (CS101 Fall 2025 + CS101 Spring 2026) has two enrollments/
        offerings sharing one abstract course_id. get_courses must collapse them
        to ONE row per course_id — not fan out one row per enrollment."""
        fall = _enrollment_row("cs101", "CS101", "Intro CS",
                               term="Fall 2025", offering_id="off-fall")
        fall["id"] = "enr-fall"
        fall["enrolled_at"] = "2025-09-01"
        spring = _enrollment_row("cs101", "CS101", "Intro CS",
                                 term="Spring 2026", offering_id="off-spring")
        spring["id"] = "enr-spring"
        spring["enrolled_at"] = "2026-01-15"

        def factory(name):
            mock = MagicMock()
            if name == "enrollments":
                # _user_enrolled_courses orders enrolled_at.asc
                mock.select.return_value = [fall, spring]
            elif name == "graph_nodes":
                mock.select.return_value = [{"id": "n1"}, {"id": "n2"}, {"id": "n3"}]
            else:
                mock.select.return_value = []
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            result = get_courses("u1")

        # exactly one row per DISTINCT abstract course_id
        assert len(result) == 1
        course_ids = [c["course_id"] for c in result]
        assert course_ids == ["cs101"]
        row = result[0]
        # representative = most recent enrollment (latest enrolled_at = Spring 2026)
        assert row["term"] == "Spring 2026"
        assert row["enrollment_id"] == "enr-spring"
        # node_count is the abstract course's count, counted ONCE — not doubled
        # across the two offerings.
        assert row["node_count"] == 3
        # per-enrollment detail is preserved (not silently dropped) for any
        # enrollment-keyed consumer.
        assert set(row["enrollment_ids"]) == {"enr-fall", "enr-spring"}
        assert set(row["terms"]) == {"Fall 2025", "Spring 2026"}

    def test_returns_empty_on_exception(self):
        def factory(name):
            mock = MagicMock()
            mock.select.side_effect = Exception("DB error")
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            result = get_courses("u1")
        assert result == []


# ── add_course ────────────────────────────────────────────────────────────────

class TestAddCourse:
    def test_inserts_new_course(self):
        # `courses` (abstract) exists; resolve_offering finds an existing offering
        # in the current term; no existing enrollment → insert against offering_id.
        factory, mocks = _cached_mock_table({
            "courses": [{"id": "c1"}],
            "enrollments": [],                       # existing-enrollment check → none
            "terms": [{"id": "t1", "sort_key": 1}],
            "course_offerings": [{"id": "off-1"}],   # resolve_offering → existing
        })
        with patch("services.graph_service.table", side_effect=factory), \
             patch("services.academics.table", side_effect=factory), \
             patch("services.course_context_service.update_course_context"):
            result = add_course("u1", "c1")

        assert result["course_id"] == "c1"
        assert result["already_existed"] is False
        inserted = mocks["enrollments"].insert.call_args[0][0]
        assert inserted["offering_id"] == "off-1"
        assert "course_id" not in inserted             # enrollments key on the offering

    def test_skips_insert_for_existing_course(self):
        # The up-front no-retake check is the single already-existed path (the
        # redundant per-offering enrollment check was removed): an enrollment in
        # any offering of the course short-circuits before any term resolution.
        factory, mocks = _cached_mock_table({
            "courses": [{"id": "c1"}],
            "enrollments": [{"id": "existing", "offering_id": "off-1"}],
            "terms": [{"id": "t1", "sort_key": 1}],
            "course_offerings": [{"id": "off-1"}],
        })
        with patch("services.graph_service.table", side_effect=factory), \
             patch("services.academics.table", side_effect=factory):
            result = add_course("u1", "c1")

        assert result["already_existed"] is True
        assert "term" in result  # single return contract: duplicate carries term
        mocks["enrollments"].insert.assert_not_called()


# ── delete_course ─────────────────────────────────────────────────────────────

class TestDeleteCourse:
    """#766: a drop removes ONE term's enrollment, never every term's — an
    enrollment cascades to that term's assignments/grades/checklists."""

    _TERMS = {"off-fall": {"id": "fall-2025"}, "off-spring": {"id": "spring-2026"}}

    def _run(self, *, held, term=None, current="spring-2026", label_map=None):
        factory, mocks = _cached_mock_table({})
        label_map = label_map if label_map is not None else {
            "Fall 2025": "fall-2025", "Spring 2026": "spring-2026",
        }
        with patch("services.graph_service.table", side_effect=factory), \
             patch("services.academics.user_offering_ids_for_course", return_value=held), \
             patch("services.academics.term_for_offering", side_effect=self._TERMS.get), \
             patch("services.academics.term_id_for_label", side_effect=label_map.get), \
             patch("services.academics.current_term",
                   return_value={"id": current} if current else None), \
             patch("services.course_context_service.update_course_context") as ucc:
            result = delete_course("u1", "cs101", term)
        deleted = [
            c.args[0]["offering_id"] for c in mocks["enrollments"].delete.call_args_list
        ] if "enrollments" in mocks else []
        return result, deleted, ucc

    def test_default_drops_only_the_current_terms_enrollment(self):
        result, deleted, ucc = self._run(held=["off-fall", "off-spring"])
        assert result == {"deleted": True}
        # The past term's enrollment (and its gradebook) survives.
        assert deleted == ["eq.off-spring"]
        ucc.assert_called_once_with("off-spring")

    def test_explicit_term_drops_only_that_term(self):
        result, deleted, _ = self._run(held=["off-fall", "off-spring"], term="Fall 2025")
        assert result == {"deleted": True}
        assert deleted == ["eq.off-fall"]

    def test_unknown_term_label_is_an_error_and_deletes_nothing(self):
        result, deleted, _ = self._run(held=["off-fall"], term="Winter 1999")
        assert result["deleted"] is False and "error" in result
        assert deleted == []

    def test_no_term_and_only_past_enrollment_refuses(self):
        # Without a term the caller means "this term"; silently dropping the
        # student's Fall gradebook instead is exactly the bug.
        result, deleted, _ = self._run(held=["off-fall"])
        assert result["deleted"] is False and "error" in result
        assert deleted == []

    def test_not_enrolled_is_an_idempotent_noop(self):
        result, deleted, _ = self._run(held=[])
        assert result == {"deleted": False}
        assert deleted == []

    def test_graph_nodes_are_never_touched(self):
        factory, mocks = _cached_mock_table({})
        with patch("services.graph_service.table", side_effect=factory), \
             patch("services.academics.user_offering_ids_for_course", return_value=["off-spring"]), \
             patch("services.academics.term_for_offering", side_effect=self._TERMS.get), \
             patch("services.academics.current_term", return_value={"id": "spring-2026"}), \
             patch("services.course_context_service.update_course_context"):
            delete_course("u1", "cs101")
        assert "graph_nodes" not in mocks and "graph_edges" not in mocks


# ── apply_graph_update ────────────────────────────────────────────────────────

def _bulk_factory(existing_nodes=None, existing_edges=None):
    """Factory that returns a fresh mock per table; bulk-fetch returns the given rows.

    ``graph_nodes.upsert`` echoes back the inserted payload (PostgREST
    ``return=representation``) so apply_graph_update can read the canonical node
    id from the response, matching live Supabase behaviour.
    """
    nodes = list(existing_nodes or [])
    edges = list(existing_edges or [])
    mocks = {}

    def factory(name):
        if name not in mocks:
            m = MagicMock()
            if name == "graph_nodes":
                m.select.return_value = nodes
                m.upsert.side_effect = lambda data, **kw: [data] if isinstance(data, dict) else list(data)
            elif name == "graph_edges":
                m.select.return_value = edges
                m.upsert.return_value = []
            elif name == "users":
                m.select.return_value = [{"streak_count": 0, "last_active_date": None}]
                m.upsert.return_value = []
            else:
                m.select.return_value = []
                m.upsert.return_value = []
            m.insert.return_value = []
            m.update.return_value = []
            m.delete.return_value = []
            mocks[name] = m
        return mocks[name]

    return factory, mocks


class TestApplyGraphUpdate:
    def test_inserts_new_node(self):
        factory, mocks = _bulk_factory(existing_nodes=[])
        graph_update = {
            "new_nodes": [{"concept_name": "Recursion", "initial_mastery": 0.0}],
            "new_edges": [],
        }
        with patch("services.graph_service.table", side_effect=factory):
            result = apply_graph_update("u1", graph_update)

        assert result == []
        # UNIQUE-backed upsert replaces the old select-then-insert (0023).
        mocks["graph_nodes"].insert.assert_not_called()
        mocks["graph_nodes"].upsert.assert_called_once()
        inserted, kwargs = mocks["graph_nodes"].upsert.call_args
        payload = inserted[0]
        assert payload["concept_name"] == "Recursion"
        # The create carries no mastery (audit L6): the columns' defaults are
        # a new concept's starting state, and a student's token cannot write them.
        assert "mastery_score" not in payload and "mastery_tier" not in payload
        mocks["graph_nodes"].update.assert_not_called()
        # mastery_events column is gone (replaced by node_mastery_events).
        assert "mastery_events" not in payload
        assert kwargs["on_conflict"] == "user_id,course_id,concept_name"

    def test_course_context_refresh_runs_inline_by_default(self):
        factory, _ = _bulk_factory(existing_nodes=[])
        # No `updated_nodes` key: PKG-14b refuses it outright (graded evidence is
        # the only mastery writer), and a new node is enough to touch the course.
        update = {"new_nodes": [{"concept_name": "Recursion", "initial_mastery": 0.0}],
                  "new_edges": []}
        with patch("services.graph_service.table", side_effect=factory), \
             patch("services.academics.user_offering_ids_for_course", return_value=["off-1"]), \
             patch("services.course_context_service.refresh_course_context") as refresh:
            apply_graph_update("u1", update, course_id="c1")
        refresh.assert_called_once_with("off-1", user_id="u1")

    def test_course_context_refresh_is_handed_to_defer(self):
        # The refresh can make an LLM call; a route that passes `defer` (the quiz
        # submit passes background_tasks.add_task) must not wait on it.
        factory, _ = _bulk_factory(existing_nodes=[])
        # No `updated_nodes` key: PKG-14b refuses it outright (graded evidence is
        # the only mastery writer), and a new node is enough to touch the course.
        update = {"new_nodes": [{"concept_name": "Recursion", "initial_mastery": 0.0}],
                  "new_edges": []}
        deferred = []
        with patch("services.graph_service.table", side_effect=factory), \
             patch("services.academics.user_offering_ids_for_course", return_value=["off-1"]), \
             patch("services.course_context_service.refresh_course_context") as refresh:
            apply_graph_update("u1", update, course_id="c1", defer=deferred.append)
            refresh.assert_not_called()
            assert len(deferred) == 1
            deferred[0]()
        refresh.assert_called_once_with("off-1", user_id="u1")

    def test_skips_insert_for_existing_node_case_insensitive(self):
        existing = [
            {"id": "n1", "concept_name": "Linear Regression", "mastery_score": 0.3,
             "times_studied": 1, "course_id": "c1"}
        ]
        factory, mocks = _bulk_factory(existing_nodes=existing)
        # The LLM emits the same concept with different casing/whitespace
        graph_update = {
            "new_nodes": [{"concept_name": "  linear   regression ", "initial_mastery": 0.0}],
            "new_edges": [],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        mocks["graph_nodes"].upsert.assert_not_called()
        mocks["graph_nodes"].insert.assert_not_called()

    def test_dedups_within_a_single_batch(self):
        factory, mocks = _bulk_factory(existing_nodes=[])
        graph_update = {
            "new_nodes": [
                {"concept_name": "Gradient Descent", "initial_mastery": 0.0},
                {"concept_name": "gradient descent", "initial_mastery": 0.0},
                {"concept_name": "Gradient  Descent", "initial_mastery": 0.0},
            ],
            "new_edges": [],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        assert mocks["graph_nodes"].upsert.call_count == 1

    def test_skips_blank_concept_names(self):
        factory, mocks = _bulk_factory(existing_nodes=[])
        graph_update = {
            "new_nodes": [
                {"concept_name": "", "initial_mastery": 0.0},
                {"concept_name": "   ", "initial_mastery": 0.0},
                {"concept_name": None, "initial_mastery": 0.0},
            ],
            "new_edges": [],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        mocks["graph_nodes"].upsert.assert_not_called()

    def test_coerces_null_initial_mastery(self):
        factory, mocks = _bulk_factory(existing_nodes=[])
        graph_update = {
            "new_nodes": [{"concept_name": "X", "initial_mastery": None}],
            "new_edges": [],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        payload = mocks["graph_nodes"].upsert.call_args[0][0]
        assert "mastery_score" not in payload
        # None coerces to 0.0, the column default: nothing more is written.
        mocks["graph_nodes"].update.assert_not_called()

    def test_clamps_initial_mastery_above_one(self):
        factory, mocks = _bulk_factory(existing_nodes=[])
        graph_update = {
            "new_nodes": [{"concept_name": "X", "initial_mastery": 5.0}],
            "new_edges": [],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        payload = mocks["graph_nodes"].upsert.call_args[0][0]
        assert "mastery_score" not in payload
        # The clamped value lands in the separate, service-role write.
        fields = mocks["graph_nodes"].update.call_args[0][0]
        assert fields == {"mastery_score": 1.0, "mastery_tier": "mastered"}

    def test_empty_update_returns_empty_list(self):
        factory, _ = _bulk_factory(existing_nodes=[])
        with patch("services.graph_service.table", side_effect=factory):
            result = apply_graph_update("u1", {"new_nodes": [], "new_edges": []})
        assert result == []

    def _apply_with_failing_events(self, fail_times):
        """A journal rejection represents whole-transaction rollback."""
        from learning.evidence import PlanningPersistenceUnavailable
        existing = [{"id": "n1", "concept_name": "X", "mastery_score": 0.5,
                     "times_studied": 0, "course_id": "c1"}]
        factory, mocks = _bulk_factory(existing_nodes=existing)
        attempts = []
        def insert(payload):
            attempts.append(payload)
            if len(attempts) <= fail_times:
                raise RuntimeError("PGRST204 column event_type does not exist")
            return []
        factory("node_mastery_events").insert.side_effect = insert
        graph_update = {"evidence": [{"node_id": "n1", "channel": "mc", "correct": True}]}
        error, result = None, None
        with patch("services.graph_service.table", side_effect=factory), \
             patch("learning.learner_state.table", side_effect=factory), \
             patch("services.graph_service.touch_streak_safe"), \
             patch("services.course_context_service.update_course_context"):
            try:
                result = apply_graph_update("u1", graph_update, course_id="c1")
            except PlanningPersistenceUnavailable as exc:
                error = exc
        return attempts, result, mocks, error

    def test_transient_commit_failure_retries_identical_full_event(self):
        attempts, result, mocks, error = self._apply_with_failing_events(fail_times=1)
        assert error is None and result and result[0]["after"] > result[0]["before"]
        assert len(attempts) == 2 and attempts[0] == attempts[1]
        assert attempts[0]["event_type"] == "evidence"
        assert "grader_backend" in attempts[0] and "evidence_seq" in attempts[0]
        mocks["learner_state"].upsert.assert_called_once()
        mocks["graph_nodes"].update.assert_called_once()

    def test_unavailable_journal_rejects_whole_evidence_batch(self):
        from learning.evidence import PlanningPersistenceUnavailable
        attempts, result, mocks, error = self._apply_with_failing_events(fail_times=99)
        assert isinstance(error, PlanningPersistenceUnavailable) and result is None
        assert len(attempts) == 2 and attempts[0] == attempts[1]
        assert all(row["event_type"] == "evidence" for row in attempts)
        mocks["learner_state"].upsert.assert_not_called()
        mocks["graph_nodes"].update.assert_not_called()

    def test_edge_upsert_uses_unique_conflict(self):
        """A new edge is written via UNIQUE-backed upsert (no select-then-insert);
        the DB dedups on (user_id, source, target, relationship_type) — 0023."""
        existing_nodes = [
            {"id": "n1", "concept_name": "A", "mastery_score": 0.0,
             "times_studied": 0, "course_id": "c1"},
            {"id": "n2", "concept_name": "B", "mastery_score": 0.0,
             "times_studied": 0, "course_id": "c1"},
        ]
        factory, mocks = _bulk_factory(existing_nodes=existing_nodes)
        graph_update = {
            "new_nodes": [],
            "new_edges": [{"source": "A", "target": "B", "strength": 0.7,
                           "relationship_type": "prerequisite"}],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        mocks["graph_edges"].insert.assert_not_called()
        mocks["graph_edges"].upsert.assert_called_once()
        payload, kwargs = mocks["graph_edges"].upsert.call_args
        edge = payload[0]
        assert edge["source_node_id"] == "n1"
        assert edge["target_node_id"] == "n2"
        assert edge["relationship_type"] == "prerequisite"
        assert edge["strength"] == pytest.approx(0.7)
        assert kwargs["on_conflict"] == "user_id,source_node_id,target_node_id,relationship_type"

    def test_duplicate_edge_is_idempotent_via_upsert(self):
        """Re-emitting an existing edge re-upserts it; the DB UNIQUE constraint keeps
        it idempotent (no pre-check select needed)."""
        existing_nodes = [
            {"id": "n1", "concept_name": "A", "mastery_score": 0.0,
             "times_studied": 0, "course_id": "c1"},
            {"id": "n2", "concept_name": "B", "mastery_score": 0.0,
             "times_studied": 0, "course_id": "c1"},
        ]
        factory, mocks = _bulk_factory(
            existing_nodes=existing_nodes,
            existing_edges=[{"id": "e1", "user_id": "u1", "source_node_id": "n1",
                             "target_node_id": "n2", "relationship_type": "related"}],
        )
        graph_update = {
            "new_nodes": [],
            "new_edges": [{"source": "A", "target": "B", "strength": 0.7}],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        # No legacy select-then-insert; the upsert is the single write path.
        mocks["graph_edges"].insert.assert_not_called()
        mocks["graph_edges"].upsert.assert_called_once()

    def test_skips_self_edges(self):
        existing_nodes = [
            {"id": "n1", "concept_name": "A", "mastery_score": 0.0,
             "times_studied": 0, "course_id": "c1"},
        ]
        factory, mocks = _bulk_factory(existing_nodes=existing_nodes)
        graph_update = {
            "new_nodes": [],
            "new_edges": [{"source": "A", "target": "a", "strength": 0.7}],
        }
        with patch("services.graph_service.table", side_effect=factory):
            apply_graph_update("u1", graph_update, course_id="c1")

        # The only edge (A -> a) is a self-edge after case-folding, so it must be
        # skipped — no edge write of any kind.
        if "graph_edges" in mocks:
            mocks["graph_edges"].upsert.assert_not_called()
            mocks["graph_edges"].insert.assert_not_called()

    def test_mastery_change_advances_streak_via_streak_service(self):
        """apply_graph_update's mastery-change path (graph_service.py:750-751)
        now delegates to services.streak_service.touch_streak_safe — the sole
        writer of streak_count/longest_streak — instead of a duplicate local
        implementation. This pins the delegation and its UTC calendar-day
        semantics (matching services.streak_service._today(), not local
        date.today())."""
        existing = [
            {"id": "n1", "concept_name": "Algebra", "mastery_score": 0.4,
             "times_studied": 2, "course_id": "c1"}
        ]
        factory, mocks = _bulk_factory(existing_nodes=existing)
        factory("users")  # seed the lazily-cached mock so it can be configured below
        yesterday_utc = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
        mocks["users"].select.return_value = [
            {"last_active_date": yesterday_utc, "streak_count": 4, "longest_streak": 4}
        ]
        # PKG-14b: graded evidence is the only mastery-moving payload left.
        graph_update = {"evidence": [{"node_id": "n1", "channel": "mc", "correct": True}]}
        with patch("services.graph_service.table", side_effect=factory), \
             patch("learning.learner_state.table", side_effect=factory), \
             patch("services.streak_service.table", side_effect=factory), \
             patch("services.course_context_service.update_course_context"):
            apply_graph_update("u1", graph_update, course_id="c1")

        mocks["users"].update.assert_called_once()
        payload = mocks["users"].update.call_args[0][0]
        assert payload["streak_count"] == 5
        assert payload["longest_streak"] == 5


# ── streak reconciliation (mastery path vs. session-end path) ─────────────────

class _StatefulUsersTable:
    """A `table("users")` stand-in whose row persists across select/update
    calls, unlike a MagicMock's static `select.return_value`. Needed because
    proving two sequential touch_streak calls agree requires the second call
    to see the first call's write (same-day idempotency), not a frozen
    fixture row."""

    def __init__(self, row: dict):
        self.row = dict(row)
        self.update_calls = 0

    def select(self, *_args, **_kwargs):
        return [dict(self.row)]

    def update(self, data, **_kwargs):
        self.update_calls += 1
        self.row.update(data)
        return []


class TestStreakReconciliation:
    def test_mastery_touch_then_session_touch_same_utc_day_increments_once(self):
        """graph_service.apply_graph_update's mastery-driven touch and
        routes/learn.py::end_session's post-session touch both now funnel
        through the same services.streak_service.touch_streak. Firing both
        for the same user on the same UTC day (the ordinary shape of a real
        study session: mastery updates during chat, then session end) must
        advance the streak exactly once, not twice — this was the review
        finding that motivated deleting graph_service's duplicate writer."""
        existing = [
            {"id": "n1", "concept_name": "Algebra", "mastery_score": 0.4,
             "times_studied": 2, "course_id": "c1"}
        ]
        node_factory, mocks = _bulk_factory(existing_nodes=existing)
        yesterday_utc = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
        users_table = _StatefulUsersTable(
            {"last_active_date": yesterday_utc, "streak_count": 4, "longest_streak": 4}
        )

        def factory(name):
            return users_table if name == "users" else node_factory(name)

        # PKG-14b: graded evidence is the only mastery-moving payload left.
        graph_update = {"evidence": [{"node_id": "n1", "channel": "mc", "correct": True}]}

        with patch("services.graph_service.table", side_effect=factory), \
             patch("learning.learner_state.table", side_effect=factory), \
             patch("services.streak_service.table", side_effect=factory), \
             patch("services.course_context_service.update_course_context"):
            apply_graph_update("u1", graph_update, course_id="c1")   # mastery-driven touch

            from services.streak_service import touch_streak_safe
            touch_streak_safe("u1")                                  # session-end touch, same day

        assert users_table.row["streak_count"] == 5
        assert users_table.row["longest_streak"] == 5
        assert users_table.update_calls == 1


# ── get_recommendations ───────────────────────────────────────────────────────

class TestGetRecommendations:
    def test_returns_recommendations(self):
        rows = [
            {"concept_name": "Pointers",   "mastery_score": 0.05, "mastery_tier": "struggling"},
            {"concept_name": "References", "mastery_score": 0.0,  "mastery_tier": "unexplored"},
        ]
        with patch("services.graph_service.table", return_value=_simple_mock(rows)):
            result = get_recommendations("u1")

        assert len(result) == 2
        assert result[0]["concept_name"] == "Pointers"
        assert "struggling" in result[0]["reason"].lower()
        assert "haven't studied" in result[1]["reason"].lower()

    def test_learning_tier_reason(self):
        rows = [{"concept_name": "Loops", "mastery_score": 0.5, "mastery_tier": "learning"}]
        with patch("services.graph_service.table", return_value=_simple_mock(rows)):
            result = get_recommendations("u1")
        assert "progress" in result[0]["reason"].lower()

    def test_empty_when_no_rows(self):
        with patch("services.graph_service.table", return_value=_simple_mock([])):
            result = get_recommendations("u1")
        assert result == []

    def test_each_recommendation_names_its_concept_and_course(self):
        """#866 K05: Learn next starts the learning loop's session on the
        concept, so a recommendation carries its node id and course."""
        rows = [{"id": "n7", "concept_name": "Loops", "mastery_score": 0.5,
                 "mastery_tier": "learning", "course_id": "c1"}]
        mock = _simple_mock(rows)
        with patch("services.graph_service.table", return_value=mock):
            result = get_recommendations("u1")
        assert result[0]["node_id"] == "n7" and result[0]["course_id"] == "c1"
        assert mock.select.call_args.args[0].split(",")[0] == "id"


# ── get_graph semester scoping ─────────────────────────────────────────────────

def test_get_graph_semester_filters_nodes_and_stats():
    """With a semester, only that term's course nodes survive and stats recount."""
    enrolled = [
        {"id": "e1", "offering_id": "o1", "course_id": "bio-101",
         "color": None, "nickname": None, "enrolled_at": "2026-01-01", "term": "Spring 2026",
         "courses": {"course_code": "BIO-101", "course_name": "Biology", "department": "", "school": ""}},
        {"id": "e2", "offering_id": "o2", "course_id": "psy-110",
         "color": None, "nickname": None, "enrolled_at": "2025-09-01", "term": "Fall 2025",
         "courses": {"course_code": "PSY-110", "course_name": "Psych", "department": "", "school": ""}},
    ]
    nodes = [
        {"id": "n1", "course_id": "bio-101", "concept_name": "Cells",
         "mastery_score": 0.4, "mastery_tier": "learning", "times_studied": 1},
        {"id": "n2", "course_id": "psy-110", "concept_name": "Freud",
         "mastery_score": 0.9, "mastery_tier": "mastered", "times_studied": 2},
    ]

    def fake_table(name):
        from unittest.mock import MagicMock
        m = MagicMock(name=f"table({name})")
        m.select.return_value = {"graph_nodes": nodes, "graph_edges": [],
                                 "node_mastery_events": [], "users": [{"streak_count": 3}]}.get(name, [])
        return m

    with patch.object(gs, "_user_enrolled_courses", return_value=enrolled), \
         patch.object(gs, "ensure_user_exists", return_value=None), \
         patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.term_id_for_label", return_value="t-spring"), \
         patch("services.academics.user_course_ids_for_term", return_value={"bio-101"}):
        out = gs.get_graph("user_andres", semester="Spring 2026")

    concept_nodes = [n for n in out["nodes"] if not n.get("is_subject_root")]
    assert {n["course_id"] for n in concept_nodes} == {"bio-101"}
    assert out["stats"]["total_nodes"] == 1
    assert out["stats"]["mastered"] == 0
    # Only the Spring subject-root hub is built.
    roots = [n for n in out["nodes"] if n.get("is_subject_root")]
    assert {r["course_id"] for r in roots} == {"bio-101"}


def test_get_graph_no_semester_returns_all():
    enrolled = []
    nodes = [
        {"id": "n1", "course_id": "bio-101", "concept_name": "Cells",
         "mastery_score": 0.4, "mastery_tier": "learning", "times_studied": 1},
        {"id": "n2", "course_id": "psy-110", "concept_name": "Freud",
         "mastery_score": 0.9, "mastery_tier": "mastered", "times_studied": 2},
    ]

    def fake_table(name):
        from unittest.mock import MagicMock
        m = MagicMock(name=f"table({name})")
        m.select.return_value = {"graph_nodes": nodes, "graph_edges": [],
                                 "node_mastery_events": [], "users": []}.get(name, [])
        return m

    with patch.object(gs, "_user_enrolled_courses", return_value=enrolled), \
         patch.object(gs, "ensure_user_exists", return_value=None), \
         patch.object(gs, "table", side_effect=fake_table):
        out = gs.get_graph("user_andres")

    assert out["stats"]["total_nodes"] == 2


def test_get_recommendations_semester_builds_course_filter():
    """When scoped, the DB query carries a course_id in.(...) filter and limit 5."""
    captured = {}

    def fake_table(name):
        from unittest.mock import MagicMock
        m = MagicMock(name=f"table({name})")
        def _select(cols, filters=None, order=None, limit=None):
            captured["filters"] = filters
            captured["limit"] = limit
            return [{"concept_name": "Cells", "mastery_score": 0.2,
                     "mastery_tier": "struggling", "course_id": "bio-101"}]
        m.select.side_effect = _select
        return m

    with patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.term_id_for_label", return_value="t-spring"), \
         patch("services.academics.user_course_ids_for_term", return_value={"bio-101"}):
        recs = gs.get_recommendations("user_andres", semester="Spring 2026")

    assert captured["filters"]["course_id"] == "in.(bio-101)"
    assert captured["limit"] == 5
    assert [r["concept_name"] for r in recs] == ["Cells"]


def test_get_recommendations_semester_empty_allowed_returns_empty():
    """Unresolved term / no enrollment → [] without querying graph_nodes."""
    def fake_table(name):
        from unittest.mock import MagicMock
        m = MagicMock(name=f"table({name})")
        m.select.side_effect = AssertionError("must not query when no courses in term")
        return m

    with patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.term_id_for_label", return_value=None), \
         patch("services.academics.user_course_ids_for_term", return_value=set()):
        assert gs.get_recommendations("user_andres", semester="Nope 1999") == []


def test_add_course_rejects_course_taken_in_any_term():
    """A course the user already has in a *different* term can't be re-added."""
    def fake_table(name):
        from unittest.mock import MagicMock
        m = MagicMock(name=f"table({name})")
        m.select.return_value = [{"id": "bio-101"}] if name == "courses" else []
        m.insert.side_effect = AssertionError("must not insert a duplicate enrollment")
        return m

    with patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.user_offering_ids_for_course", return_value=["off-old"]), \
         patch("services.academics.term_for_offering", return_value={"label": "Fall 2025"}):
        result = gs.add_course("user_andres", "bio-101")

    assert result["already_existed"] is True
    assert result["term"] == "Fall 2025"


def test_add_course_enrolls_when_never_taken():
    inserted = []

    def fake_table(name):
        from unittest.mock import MagicMock
        m = MagicMock(name=f"table({name})")
        m.select.return_value = [{"id": "bio-101"}] if name == "courses" else []
        def _insert(data):
            inserted.append((name, data))
            return [data]
        m.insert.side_effect = _insert
        return m

    with patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.user_offering_ids_for_course", return_value=[]), \
         patch("services.academics.resolve_offering", return_value="off-new"), \
         patch("services.course_context_service.update_course_context", return_value=None):
        result = gs.add_course("user_andres", "bio-101")

    assert result["already_existed"] is False
    assert any(name == "enrollments" for name, _ in inserted)


def test_graph_route_passes_semester_through():
    from fastapi.testclient import TestClient
    import routes.graph as graph_route
    from main import app

    captured = {}

    async def fake_get_graph(user_id, semester=None, *, skill=False):
        captured["user_id"] = user_id
        captured["semester"] = semester
        return {"nodes": [], "edges": [], "stats": {}}

    with patch.object(graph_route, "aget_graph", side_effect=fake_get_graph):
        client = TestClient(app)
        resp = client.get("/api/graph/user_andres?semester=Spring%202026")

    assert resp.status_code == 200
    assert captured == {"user_id": "user_andres", "semester": "Spring 2026"}


def test_add_course_enrolls_into_requested_term():
    """A term label picks THAT term's offering, not the date-derived current term.

    Regression: the Courses & Semesters hub adds while a semester tab is active;
    without threading the term through, every add landed in current_term and was
    filtered out of the tab the user was viewing.
    """
    from unittest.mock import MagicMock

    def fake_table(name):
        m = MagicMock(name=f"table({name})")
        m.select.return_value = [{"id": "bio-101"}] if name == "courses" else []
        m.insert.side_effect = lambda data: [data]
        return m

    captured = {}

    def fake_resolve(course_id, term_id=None, *, create=False):
        captured["term_id"] = term_id
        captured["create"] = create
        return "off-fall"

    with patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.user_offering_ids_for_course", return_value=[]), \
         patch("services.academics.term_id_for_label", return_value="fall-2026"), \
         patch("services.academics.resolve_offering", side_effect=fake_resolve), \
         patch("services.course_context_service.update_course_context", return_value=None):
        result = gs.add_course("user_andres", "bio-101", term="Fall 2026")

    assert result["already_existed"] is False
    assert captured["term_id"] == "fall-2026"
    assert captured["create"] is True


def test_add_course_no_term_falls_back_to_current_term():
    """No term label → resolve_offering gets term_id=None (its current-term default)."""
    from unittest.mock import MagicMock

    def fake_table(name):
        m = MagicMock(name=f"table({name})")
        m.select.return_value = [{"id": "bio-101"}] if name == "courses" else []
        m.insert.side_effect = lambda data: [data]
        return m

    captured = {}

    def fake_resolve(course_id, term_id=None, *, create=False):
        captured["term_id"] = term_id
        return "off-current"

    with patch.object(gs, "table", side_effect=fake_table), \
         patch("services.academics.user_offering_ids_for_course", return_value=[]), \
         patch("services.academics.resolve_offering", side_effect=fake_resolve), \
         patch("services.course_context_service.update_course_context", return_value=None):
        result = gs.add_course("user_andres", "bio-101")

    assert result["already_existed"] is False
    assert captured["term_id"] is None


def test_create_course_route_passes_term_through():
    from fastapi.testclient import TestClient
    import routes.graph as graph_route
    from main import app

    captured = {}

    def fake_add_course(user_id, course_id, color=None, nickname=None, term=None):
        captured.update(user_id=user_id, course_id=course_id, term=term)
        return {"course_id": course_id, "already_existed": False}

    with patch.object(graph_route, "add_course", side_effect=fake_add_course), \
         patch.object(graph_route, "require_self", return_value=None):
        client = TestClient(app)
        resp = client.post(
            "/api/graph/user_andres/courses",
            json={"course_id": "bio-101", "term": "Fall 2026"},
        )

    assert resp.status_code == 200
    assert captured["term"] == "Fall 2026"


# ── DELETE /api/graph/{user_id}/courses/{course_id} (#766) ───────────────────

class TestRemoveCourseRoute:
    def _client(self):
        from fastapi.testclient import TestClient
        from main import app
        return TestClient(app)

    def test_forwards_term_query_param(self):
        with patch("routes.graph.delete_course", return_value={"deleted": True}) as dc:
            r = self._client().delete("/api/graph/u1/courses/cs101?term=Fall%202025")
        assert r.status_code == 200
        dc.assert_called_once_with("u1", "cs101", "Fall 2025")

    def test_error_is_a_404(self):
        with patch("routes.graph.delete_course",
                   return_value={"deleted": False, "error": "Unknown term: X"}):
            r = self._client().delete("/api/graph/u1/courses/cs101?term=X")
        assert r.status_code == 404


# ── async read twins (#117, docs/design/async-db-client.md §4.1 wave 1) ──────

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


_PARITY_GRAPHS = {
    "empty": {"users": [{"streak_count": 5, "last_active_date": None}],
              "graph_nodes": [], "graph_edges": [], "enrollments": []},
    "full": {
        "users": [{"streak_count": 2,
                   "last_active_date": datetime.now(timezone.utc).date().isoformat()}],
        "enrollments": [
            _enrollment_row("c1", "CS101", "Intro CS", offering_id="off-1"),
            _enrollment_row("c1", "CS101", "Intro CS", offering_id="off-2"),
            _enrollment_row("c2", "MA", "Math", term="Fall 2025"),
        ],
        "graph_nodes": [
            {"id": "n1", "concept_name": "Loops", "mastery_tier": "learning",
             "mastery_score": 0.5, "course_id": "c1", "times_studied": 2, "user_id": "u1"},
            {"id": "n2", "concept_name": "Sets", "mastery_tier": "mastered",
             "mastery_score": 0.9, "course_id": "c2", "times_studied": 1, "user_id": "u1"},
        ],
        "graph_edges": [
            {"id": "e1", "source_node_id": "n1", "target_node_id": "n2", "strength": 0.4},
            {"id": "e2", "source_node_id": "n1", "target_node_id": "gone", "strength": 0.4},
        ],
        "node_mastery_events": [
            {"node_id": "n1", "delta": 0.2, "reason": "r", "created_at": _now_iso()},
        ],
    },
}


class TestAsyncReadTwins:
    """Each `a*` twin returns exactly what its sync sibling returns over the
    same rows (the routes' behaviour must not depend on which one ran)."""

    @staticmethod
    def _both(fn, afn, data, *args, extra_patches=()):
        import asyncio
        import copy
        from contextlib import ExitStack

        from tests.db_fakes import with_async_twins

        out = []
        for run in (lambda: fn(*args), lambda: asyncio.run(afn(*args))):
            factory, mocks = _cached_mock_table(copy.deepcopy(data))
            with ExitStack() as stack:
                stack.enter_context(patch(
                    "services.graph_service.table", side_effect=with_async_twins(factory)))
                for p in extra_patches:
                    stack.enter_context(p())
                out.append((run(), {n: m.method_calls for n, m in mocks.items()}))
        return out

    @pytest.mark.parametrize("scenario", sorted(_PARITY_GRAPHS))
    def test_aget_graph_matches_get_graph(self, scenario):
        (sync, _), (asynced, _) = self._both(
            gs.get_graph, gs.aget_graph, _PARITY_GRAPHS[scenario], "u1")
        assert asynced == sync

    def test_aget_graph_semester_scope_matches(self):
        patches = (
            lambda: patch("services.academics.term_id_for_label", return_value="t-fall"),
            lambda: patch("services.academics.user_course_ids_for_term", return_value={"c2"}),
        )
        (sync, _), (asynced, _) = self._both(
            gs.get_graph, gs.aget_graph, _PARITY_GRAPHS["full"], "u1", "Fall 2025",
            extra_patches=patches)
        assert asynced == sync
        assert {n["id"] for n in asynced["nodes"]} == {"n2", "subject_root__c2"}

    def test_aget_graph_with_skill_matches_get_graph(self):
        from learning.learner_state import LearnerState
        states = {
            "n1": LearnerState(user_id="u1", node_id="n1", p_known=0.81234, opps=3, n_strong_unassisted=1),
            # moved only by a neighbour's propagation: a prior, not a measurement
            "n2": LearnerState(user_id="u1", node_id="n2", p_known=0.6, opps=0),
        }
        patches = (lambda: patch("services.graph_service.read_states", return_value=states),)
        (sync, _), (asynced, _) = self._both(
            lambda *a: gs.get_graph(*a, skill=True), lambda *a: gs.aget_graph(*a, skill=True),
            _PARITY_GRAPHS["full"], "u1", extra_patches=patches)
        assert asynced == sync
        by_id = {n["id"]: n for n in asynced["nodes"]}
        assert (by_id["n1"]["skill"], by_id["n1"]["skill_mastered"]) == (0.8123, False)
        assert (by_id["n2"]["skill"], by_id["n2"]["skill_mastered"]) == (None, False)
        assert all("skill" not in n for n in asynced["nodes"] if n.get("is_subject_root"))
        # the map's own score and tier stay beside it
        assert (by_id["n1"]["mastery_score"], by_id["n1"]["mastery_tier"]) == (0.5, "learning")

    def test_aget_graph_inserts_a_missing_user_like_the_sync_one(self):
        data = {"users": [], "graph_nodes": [], "graph_edges": [], "enrollments": []}
        (_, sync_calls), (_, async_calls) = self._both(gs.get_graph, gs.aget_graph, data, "u1")
        # #678 item 1: a DO NOTHING upsert on both seams, never a blind insert.
        writes = [c for c in async_calls["users"] if c[0] == "aupsert"]
        assert [c.args for c in writes] == [
            c.args for c in sync_calls["users"] if c[0] == "upsert"
        ]
        assert writes and writes[0].args[0] == {"id": "u1", "streak_count": 0}
        assert not [c for c in async_calls["users"] if c[0] in ("insert", "ainsert")]

    def test_aget_courses_matches_get_courses(self):
        data = {**_PARITY_GRAPHS["full"], "graph_nodes": [{"id": "n1"}, {"id": "n2"}]}
        (sync, _), (asynced, _) = self._both(gs.get_courses, gs.aget_courses, data, "u1")
        assert asynced == sync
        assert [c["course_id"] for c in asynced] == ["c1", "c2"]

    def test_aget_graph_runs_its_independent_reads_concurrently(self):
        """#117 review: the enrollments, nodes, edges and streak reads used to
        be awaited one after another. Each waits here until all four have
        started, so a sequential run never gets past the first."""
        import asyncio

        rows = _PARITY_GRAPHS["full"]

        async def go():
            barrier = asyncio.Barrier(4)

            def factory(name):
                mock = MagicMock()

                async def aselect(cols="*", filters=None, **_k):
                    if name == "users" and cols == "id":  # aensure_user_exists: first, alone
                        return [{"id": "u1"}]
                    if name in ("enrollments", "graph_nodes", "graph_edges", "users"):
                        await asyncio.wait_for(barrier.wait(), 2)
                    return rows.get(name, [])
                mock.aselect = AsyncMock(side_effect=aselect)
                return mock

            with patch("services.graph_service.table", side_effect=factory):
                return await gs.aget_graph("u1")

        graph = asyncio.run(go())
        assert {"n1", "n2"} <= {n["id"] for n in graph["nodes"]}

    def test_aget_courses_counts_concurrently_and_keeps_order(self):
        import asyncio

        enrollments = [_enrollment_row(f"c{i}", f"C{i}", f"Course {i}") for i in range(20)]
        live, peak = [0], [0]

        def factory(name):
            mock = MagicMock()

            async def aselect(cols="*", filters=None, **_k):
                if name == "enrollments":
                    return enrollments
                live[0] += 1
                peak[0] = max(peak[0], live[0])
                await asyncio.sleep(0.01)
                live[0] -= 1
                return [{"id": f"n{j}"} for j in range(int(filters["course_id"][len("eq.c"):]))]
            mock.aselect = AsyncMock(side_effect=aselect)
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            courses = asyncio.run(gs.aget_courses("u1"))
        assert [c["course_id"] for c in courses] == [f"c{i}" for i in range(20)]
        assert [c["node_count"] for c in courses] == list(range(20))
        assert peak[0] == gs._COURSE_COUNT_CONCURRENCY

    def test_aget_courses_counts_only_the_courses_it_was_not_handed(self):
        """Graph Mode's map already read the nodes: a course whose count it
        hands over is not counted again; any other course still is."""
        import asyncio

        enrollments = [_enrollment_row("c1", "C1", "Course 1"), _enrollment_row("c2", "C2", "Course 2")]
        counted = []

        def factory(name):
            mock = MagicMock()

            async def aselect(cols="*", filters=None, **_k):
                if name == "enrollments":
                    return enrollments
                counted.append(filters["course_id"])
                return [{"id": "n1"}]
            mock.aselect = AsyncMock(side_effect=aselect)
            return mock

        with patch("services.graph_service.table", side_effect=factory):
            courses = asyncio.run(gs.aget_courses("u1", {"c1": 7}))
        assert [(c["course_id"], c["node_count"]) for c in courses] == [("c1", 7), ("c2", 1)]
        assert counted == ["eq.c2"]

    def test_aget_courses_empty_on_enrollment_read_failure(self):
        import asyncio

        from tests.db_fakes import with_async_twins

        def factory(name):
            mock = MagicMock()
            mock.select.side_effect = Exception("DB error")
            return mock

        with patch("services.graph_service.table", side_effect=with_async_twins(factory)):
            assert asyncio.run(gs.aget_courses("u1")) == []

    @pytest.mark.parametrize("semester,allowed", [
        (None, None), ("Fall 2025", {"c1"}), ("Fall 2025", set()), ("Nope", None),
    ])
    def test_aget_recommendations_matches(self, semester, allowed):
        data = {"graph_nodes": [
            {"concept_name": "A", "mastery_score": 0.1, "mastery_tier": "struggling"},
            {"concept_name": "B", "mastery_score": 0.0, "mastery_tier": "unexplored"},
            {"concept_name": "C", "mastery_score": 0.6, "mastery_tier": "learning"},
        ]}
        term = None if semester == "Nope" else "t-fall"
        patches = (
            lambda: patch("services.academics.term_id_for_label", return_value=term),
            lambda: patch("services.academics.user_course_ids_for_term",
                          return_value=allowed or set()),
        )
        (sync, sync_calls), (asynced, async_calls) = self._both(
            gs.get_recommendations, gs.aget_recommendations, data, "u1", semester,
            extra_patches=patches)
        assert asynced == sync
        sync_reads = [c for c in sync_calls.get("graph_nodes", []) if c[0] == "select"]
        async_reads = [c for c in async_calls.get("graph_nodes", []) if c[0] == "select"]
        assert async_reads == sync_reads
        assert bool(sync) == (semester is None or bool(allowed))


def test_recommendation_percent_rounds_like_every_other_screen():
    """K50 (#866 audit): the dashboard's "Learn next" reason prints the score
    rounded half-up, as Tree and the quiz card do (Math.round), never
    truncated: 0.8787 reads 88%, 0.29 reads 29%, 0.125 reads 13%."""
    rows = [
        {"concept_name": "A", "mastery_score": 0.8787, "mastery_tier": "learning"},
        {"concept_name": "B", "mastery_score": 0.29, "mastery_tier": "struggling"},
        {"concept_name": "C", "mastery_score": 0.125, "mastery_tier": "struggling"},
    ]
    reasons = [r["reason"] for r in gs._recommendations_from(rows)]
    assert "(88%)" in reasons[0]
    assert "(29%)" in reasons[1]
    assert "(13%)" in reasons[2]
