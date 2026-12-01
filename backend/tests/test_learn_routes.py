"""
Unit tests for routes/learn.py

Tests pure helper functions directly (no HTTP layer needed).
Route-level tests use FastAPI's TestClient with Gemini and DB mocked.
"""
import asyncio

import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient

from main import app
from tests.agent_run_fakes import run_result, textless_run_result
from tests.db_fakes import add_async_twins, fake_table, with_async_twins
from tests.split_patches import patch_tutor

#: #117 wave 3: a sync PostgREST call on the event loop raises here. Spec §11.5
#: (PKG-14b): this module drives the legacy /api/learn/* path, so it runs as an
#: explicit kill-switch test too.
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")


client = TestClient(app)


# ── _get_course_id_for_topic ──────────────────────────────────────────────────

class TestGetCourseIdForTopic:
    def test_empty_topic_returns_empty(self):
        from routes.learn import _get_course_id_for_topic
        with patch_tutor("table"):
            assert asyncio.run(_get_course_id_for_topic("", "u1")) == ""

    def test_matches_enrolled_course_code(self):
        from routes.learn import _get_course_id_for_topic
        # Enrollment keys on an offering; the abstract course id (returned to the
        # session + graph) lives at course_offerings.course_id, behind the offering.
        uc = MagicMock()
        uc.select.return_value = [
            {
                "offering_id": "off-math",
                "course_offerings": {
                    "course_id": "cid-math",
                    "courses": {"course_code": "MATH", "course_name": "Calculus"},
                },
            },
        ]

        def factory(name):
            if name == "enrollments":
                return uc
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            assert asyncio.run(_get_course_id_for_topic("math", "u1")) == "cid-math"

    def test_matches_enrolled_course_name(self):
        from routes.learn import _get_course_id_for_topic
        uc = MagicMock()
        uc.select.return_value = [
            {
                "offering_id": "off-bio",
                "course_offerings": {
                    "course_id": "cid-bio",
                    "courses": {"course_code": "", "course_name": "Biology 101"},
                },
            },
        ]

        def factory(name):
            if name == "enrollments":
                return uc
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            assert asyncio.run(_get_course_id_for_topic("biology 101", "u1")) == "cid-bio"

    def test_matches_graph_subject_label(self):
        from routes.learn import _get_course_id_for_topic
        uc = MagicMock()
        uc.select.return_value = [
            {
                "offering_id": "off-x",
                "course_offerings": {
                    "course_id": "cid-x",
                    "courses": {"course_code": "CS", "course_name": "Intro"},
                },
            },
        ]

        def factory(name):
            if name == "enrollments":
                return uc
            if name == "graph_nodes":
                m = MagicMock()
                m.select.return_value = []
                return m
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            assert asyncio.run(_get_course_id_for_topic("CS - Intro", "u1")) == "cid-x"

    def test_concept_node_with_course_id(self):
        from routes.learn import _get_course_id_for_topic
        uc = MagicMock()
        uc.select.return_value = []

        gn = MagicMock()
        gn.select.return_value = [{"course_id": "cid-from-node"}]

        def factory(name):
            if name == "enrollments":
                return uc
            if name == "graph_nodes":
                return gn
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            assert asyncio.run(_get_course_id_for_topic("Recursion", "u1")) == "cid-from-node"

    def test_unknown_topic_returns_empty(self):
        from routes.learn import _get_course_id_for_topic
        mock = MagicMock()
        mock.select.return_value = []
        with patch_tutor("table", return_value=add_async_twins(mock)):
            assert asyncio.run(_get_course_id_for_topic("UnknownXyzzy", "u1")) == ""


# ── GET /api/learn/sessions/{user_id} ────────────────────────────────────────

class TestListSessions:
    def test_returns_sessions_with_message_count(self):
        sessions = [
            {"id": "s1", "topic": "Loops", "mode": "socratic", "started_at": "2026-01-01T10:00:00", "ended_at": None},
        ]

        def factory(name):
            mock = MagicMock()
            if name == "sessions":
                mock.select.return_value = sessions
            elif name == "messages":
                # count=exact over a one-row body: the total, not every id
                mock.select_with_count.return_value = ([{"id": "m1"}], 2)
            else:
                mock.select.return_value = []
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get("/api/learn/sessions/user_andres")

        assert r.status_code == 200
        data = r.json()["sessions"]
        assert len(data) == 1
        assert data[0]["topic"] == "Loops"
        assert data[0]["message_count"] == 2
        assert data[0]["is_active"] is True

    def test_ended_session_is_not_active(self):
        sessions = [{"id": "s1", "topic": "X", "mode": "socratic", "started_at": "2026-01-01T00:00:00", "ended_at": "2026-01-01T01:00:00"}]

        def factory(name):
            mock = MagicMock()
            mock.select.return_value = sessions if name == "sessions" else []
            mock.select_with_count.return_value = ([], 0)
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get("/api/learn/sessions/user_andres")

        assert r.json()["sessions"][0]["is_active"] is False
        assert r.json()["sessions"][0]["message_count"] == 0

    def test_summary_line_names_a_level_reached_or_the_artifacts_made(self):
        """The course page's session rows: a code-built line from the close's
        level move (decrypted under its bind) or the kinds of the artifacts
        made in the session; nothing for a session with neither."""
        from services.encryption import bind, encrypt_json

        close = {"concepts": [{"node_id": "n1", "p_before": 0.5, "p_after": 0.85},
                              {"node_id": "n2", "p_before": 0.2, "p_after": 0.4}]}
        flat = {"concepts": [{"node_id": "n1", "p_before": 0.5, "p_after": 0.6}]}
        sessions = [
            {"id": "up", "topic": "A", "mode": "socratic", "started_at": "2026-01-04T00:00:00", "ended_at": None,
             "close_json": encrypt_json(close, bind=bind("sessions", "close_json", {"id": "up"})), "loop_phase": "close"},
            {"id": "made", "topic": "B", "mode": "socratic", "started_at": "2026-01-03T00:00:00", "ended_at": None,
             "close_json": encrypt_json(flat, bind=bind("sessions", "close_json", {"id": "made"})), "loop_phase": "close"},
            {"id": "one", "topic": "C", "mode": "socratic", "started_at": "2026-01-02T00:00:00", "ended_at": None,
             "close_json": None, "loop_phase": "teach"},
            {"id": "none", "topic": "D", "mode": "socratic", "started_at": "2026-01-01T00:00:00", "ended_at": None,
             "close_json": None, "loop_phase": None},
        ]

        def factory(name):
            mock = MagicMock()
            mock.select.return_value = sessions if name == "sessions" else []
            mock.select_with_count.return_value = ([], 0)
            return mock

        kinds = AsyncMock(return_value={
            "made": ["trace", "trace", "diagram", "sheet", "example", "trace"], "one": ["sheet"]})
        with patch_tutor("table", side_effect=with_async_twins(factory)), \
                patch("services.tutor.sessions.akinds_by_session", kinds):
            r = client.get("/api/learn/sessions/user_andres")
        assert r.status_code == 200
        lines = {s["id"]: s["summary_line"] for s in r.json()["sessions"]}
        assert lines == {
            "up": "Reached Proficient",
            "made": "Six artifacts: a step-through, a diagram, a cheat sheet and a worked example",
            "one": "One artifact: a cheat sheet",
            "none": None,
        }
        assert kinds.await_args.args == ("user_andres", ["up", "made", "one", "none"])

    def test_loop_open_marks_only_resumable_loop_sessions(self):
        """The Tutor's recents mark a loop session "in progress" only while it
        can be resumed: a loop close writes close_json and never ended_at, so
        is_active alone would read a wrapped-up session as open."""
        sessions = [
            {"id": "open", "topic": "A", "mode": "socratic", "started_at": "2026-01-03T00:00:00",
             "ended_at": None, "close_json": None, "loop_phase": "teach"},
            {"id": "closed", "topic": "B", "mode": "socratic", "started_at": "2026-01-02T00:00:00",
             "ended_at": None, "close_json": "ciphertext", "loop_phase": "close"},
            {"id": "legacy", "topic": "C", "mode": "socratic", "started_at": "2026-01-01T00:00:00",
             "ended_at": None, "close_json": None, "loop_phase": None},
        ]
        seen = {}

        def factory(name):
            mock = MagicMock()

            def select(cols, filters=None, order=None, limit=None, **_k):
                if name == "sessions":
                    seen["cols"] = cols
                    return sessions
                return []
            mock.select.side_effect = select
            mock.select_with_count.return_value = ([], 0)
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get("/api/learn/sessions/user_andres")
        assert r.status_code == 200
        rows = {s["id"]: s for s in r.json()["sessions"]}
        assert [rows[k]["loop_open"] for k in ("open", "closed", "legacy")] == [True, False, False]
        assert all(rows[k]["is_active"] for k in rows)  # legacy semantics unchanged
        assert "close_json" not in rows["closed"]  # the ciphertext is never returned
        assert "loop_phase:loop_state->>phase" in seen["cols"]

    def test_message_counts_are_head_counts_with_bounded_concurrency(self):
        """One count=exact read per session with a one-row body (never every
        message id), at most _SESSION_COUNT_CONCURRENCY in flight at once."""
        from routes import learn

        sessions = [{"id": f"s{i}", "topic": "T", "mode": "socratic",
                     "started_at": "2026-01-01T00:00:00", "ended_at": None} for i in range(30)]
        live, peak, calls = [0], [0], []

        async def count(cols, filters=None, limit=None, **_k):
            calls.append((cols, limit))
            live[0] += 1
            peak[0] = max(peak[0], live[0])
            await asyncio.sleep(0.01)
            live[0] -= 1
            return [{"id": "m"}], int(filters["session_id"][4:])

        def factory(name):
            mock = MagicMock()
            mock.select.return_value = sessions if name == "sessions" else []
            mock = add_async_twins(mock)
            mock.aselect_with_count = AsyncMock(side_effect=count)
            return mock

        with patch_tutor("table", side_effect=factory):
            r = client.get("/api/learn/sessions/user_andres?limit=30")
        assert r.status_code == 200
        assert [s["message_count"] for s in r.json()["sessions"]] == list(range(30))
        assert calls == [("id", 1)] * 30
        assert peak[0] == learn._SESSION_COUNT_CONCURRENCY

    @pytest.mark.parametrize("asked,sent", [(10, 10), (500, 100), (0, 100), (-3, 100)])
    def test_limit_is_clamped(self, asked, sent):
        seen = {}

        def factory(name):
            mock = MagicMock()

            def select(cols, filters=None, order=None, limit=None, **_k):
                seen["limit"] = limit
                return []
            mock.select.side_effect = select
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get(f"/api/learn/sessions/user_andres?limit={asked}")
        assert r.status_code == 200 and seen["limit"] == sent

    def test_empty_sessions(self):
        with patch_tutor("table", return_value=fake_table()) as t:
            t.return_value.select.return_value = []
            r = client.get("/api/learn/sessions/user_andres")
        assert r.status_code == 200
        assert r.json()["sessions"] == []


# ── GET /api/learn/sessions/{session_id}/resume ───────────────────────────────

class TestResumeSession:
    def test_returns_404_when_session_not_found(self):
        with patch_tutor("table", return_value=fake_table()) as t:
            t.return_value.select.return_value = []
            r = client.get("/api/learn/sessions/nonexistent-id/resume")
        assert r.status_code == 404

    def test_returns_session_and_messages(self):
        session_data = [{"id": "s1", "user_id": "u1", "topic": "Loops", "mode": "socratic", "started_at": "2026-01-01T00:00:00", "ended_at": None}]
        messages = [{"id": "m1", "role": "assistant", "content": "Hello!", "created_at": "2026-01-01T00:00:01"}]

        call_count = {"n": 0}

        def factory(name):
            mock = MagicMock()
            call_count["n"] += 1
            if name == "sessions":
                mock.select.return_value = session_data
            else:
                mock.select.return_value = messages
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get("/api/learn/sessions/s1/resume?user_id=u1")

        assert r.status_code == 200
        assert r.json()["session"]["topic"] == "Loops"
        assert len(r.json()["messages"]) == 1


# ── POST /api/learn/mode-switch ───────────────────────────────────────────────


# ── PATCH /api/learn/sessions/{session_id} ────────────────────────────────────

class TestRenameSession:
    def test_renames_persisted_session(self):
        sessions_mock = MagicMock()
        sessions_mock.select.return_value = [{"user_id": "u1"}]

        def factory(name):
            if name == "sessions":
                return sessions_mock
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.patch(
                "/api/learn/sessions/s1",
                json={"user_id": "u1", "topic": "  New Topic  "},
            )

        assert r.status_code == 200
        body = r.json()
        assert body == {"updated": True, "session": {"id": "s1", "topic": "New Topic"}}
        sessions_mock.update.assert_called_once_with(
            {"topic": "New Topic"},
            filters={"id": "eq.s1"},
        )

    def test_renames_pending_session(self):
        from routes.learn import PENDING_SESSIONS
        PENDING_SESSIONS["pending-1"] = {
            "user_id": "u1",
            "topic": "Old",
            "mode": "socratic",
            "assistant_reply": "hi",
        }
        try:
            r = client.patch(
                "/api/learn/sessions/pending-1",
                json={"user_id": "u1", "topic": "Renamed"},
            )
            assert r.status_code == 200
            assert r.json() == {"updated": True, "session": {"id": "pending-1", "topic": "Renamed"}}
            assert PENDING_SESSIONS["pending-1"]["topic"] == "Renamed"
        finally:
            PENDING_SESSIONS.pop("pending-1", None)

    def test_empty_topic_returns_400(self):
        r = client.patch(
            "/api/learn/sessions/s1",
            json={"user_id": "u1", "topic": "   "},
        )
        assert r.status_code == 400

    def test_topic_too_long_returns_400(self):
        r = client.patch(
            "/api/learn/sessions/s1",
            json={"user_id": "u1", "topic": "x" * 121},
        )
        assert r.status_code == 400

    def test_wrong_user_returns_404(self):
        """Foreign sessions answer the same 404 as missing ones, so session
        ids can't be probed (see test_learn_session_ownership.py)."""
        sessions_mock = MagicMock()
        sessions_mock.select.return_value = [{"user_id": "other_user"}]

        def factory(name):
            if name == "sessions":
                return sessions_mock
            m = MagicMock()
            m.select.return_value = []
            return m

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.patch(
                "/api/learn/sessions/s1",
                json={"user_id": "u1", "topic": "Renamed"},
            )
        assert r.status_code == 404

    def test_missing_session_returns_404(self):
        with patch_tutor("table", return_value=fake_table()) as t:
            t.return_value.select.return_value = []
            r = client.patch(
                "/api/learn/sessions/nonexistent",
                json={"user_id": "u1", "topic": "Renamed"},
            )
        assert r.status_code == 404


# ── model_pref resolution ─────────────────────────────────────────────────────

# ── POST /api/learn/chat (agent path + legacy fallback) ──────────────────────


class TestChatViaAgent:
    """Pin the chat-tutor agent path: agent.run is called for happy paths,
    and guardrail failures map to HTTP statuses (#151a, the notes precedent
    from routes/notes.py::_run_note_worker): UsageLimitExceeded → 413,
    UnexpectedModelBehavior / unexpected exceptions → 502. The legacy
    `call_gemini_multiturn` fallback is gone.
    """

    def _make_table_factory(self, *, history_rows=None, offering_id="off1"):
        """Default table factory: messages reads return `history_rows` (or
        empty), sessions reads return an offering id (0025), users a name.
        """
        rows = history_rows or []

        def factory(name):
            mock = MagicMock()
            if name == "messages":
                mock.select.return_value = rows
            elif name == "sessions":
                mock.select.return_value = [{"offering_id": offering_id, "user_id": "user_andres"}]
            elif name == "users":
                mock.select.return_value = [{"name": "Andres"}]
            elif name == "graph_nodes":
                mock.select.return_value = []
            elif name == "documents":
                mock.select.return_value = []
            else:
                mock.select.return_value = []
            mock.update.return_value = []
            mock.insert.return_value = []
            return mock

        return factory

    def _post(self, **body_extra):
        return client.post("/api/learn/chat", json={
            "session_id": "s1",
            "user_id": "user_andres",
            "message": "What is recursion?",
            "mode": "socratic",
            "use_shared_context": True,
            **body_extra,
        })


    def test_message_history_loaded_with_decryption(self):
        """`_load_message_history` calls `decrypt_if_present` on each row's
        `content` so the agent never receives ciphertext."""
        from routes.learn import _load_message_history

        history_rows = [
            {"role": "user", "content": "ENC:hello"},
            {"role": "assistant", "content": "ENC:hi back"},
        ]

        def factory(name):
            mock = MagicMock()
            if name == "messages":
                mock.select.return_value = history_rows
            else:
                mock.select.return_value = []
            return mock

        with (
            patch_tutor("table", side_effect=with_async_twins(factory)),
            patch_tutor(
                "decrypt_if_present",
                side_effect=lambda v, **_kw: (v or "").replace("ENC:", "") if v else v,
            ) as decrypt_mock,
        ):
            history = asyncio.run(_load_message_history("s1"))

        # Once per row.
        assert decrypt_mock.call_count == 2
        # Two converted Pydantic AI messages: one ModelRequest, one ModelResponse.
        from pydantic_ai.messages import ModelRequest, ModelResponse
        assert len(history) == 2
        assert isinstance(history[0], ModelRequest)
        assert isinstance(history[1], ModelResponse)
        assert history[0].parts[0].content == "hello"
        assert history[1].parts[0].content == "hi back"


# ── POST /api/learn/start-session (agent path, #151a) ────────────────────────


class TestStartSessionAgent:
    """The JSON opener now runs `_start_session_agent` (chat_tutor_agent via
    _prepare_chat_run) with the same lazy PENDING_SESSIONS contract the
    legacy pipeline had, and the shared guardrail → status mapping."""

    def _post(self, **body_extra):
        return client.post("/api/learn/start-session", json={
            "user_id": "user_andres",
            "topic": "Eigenvalues",
            "mode": "socratic",
            **body_extra,
        })

    @staticmethod
    def _table_factory(mocks: dict):
        """Empty-read table dispatch that records per-table mocks so the
        lazy-session invariant (no `sessions` insert) stays assertable."""
        def factory(name):
            if name not in mocks:
                m = MagicMock()
                m.select.return_value = []
                mocks[name] = m
            return mocks[name]
        return factory

    def _stack(self, agent, mocks):
        return (
            patch_tutor("table", side_effect=with_async_twins(self._table_factory(mocks))),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("_get_course_id_for_topic", return_value="c1"),
            patch_tutor("resolve_offering", return_value="off-1"),
            patch_tutor("get_graph", return_value={"nodes": [], "edges": []}),
        )


# ── POST /api/learn/action (agent path, #151a D3-A1) ─────────────────────────


class TestActionAgent:
    """hint/confused/skip now run chat_tutor_agent on the same
    "[ACTION: ...]" message the legacy pipeline sent, persist
    assistant-only, and share the guardrail → status mapping."""

    def _table_factory(self):
        def factory(name):
            mock = MagicMock()
            if name == "sessions":
                mock.select.return_value = [{"offering_id": "off1", "user_id": "user_andres"}]
            else:
                mock.select.return_value = []
            mock.insert.return_value = []
            mock.update.return_value = []
            return mock
        return factory

    def _post(self, **body_extra):
        return client.post("/api/learn/action", json={
            "session_id": "s1",
            "user_id": "user_andres",
            "action_type": "hint",
            "mode": "socratic",
            **body_extra,
        })


class TestFallbackWriteStateStamp:
    """PR #472 review: the route helpers stamp `sapling_wrote` on any
    exception raised after the agent run, so the streaming fallback's
    terminal error can set retryable correctly."""


