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

#: #117 wave 3: a sync PostgREST call on the event loop raises here.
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

def _embed_refused(status=400, code="PGRST123", message="Use of aggregate functions is not allowed"):
    """What `db.connection` raises when PostgREST will not build the embedded
    count: httpx's status error, PostgREST's JSON body on the response."""
    import httpx

    request = httpx.Request("GET", "http://test/rest/v1/sessions")
    response = httpx.Response(status, request=request, json={
        "code": code, "details": None, "hint": None, "message": message,
    })
    return httpx.HTTPStatusError(f"Client error '{status}'", request=request, response=response)


class _SessionTables:
    """`sessions` and `messages` as list_sessions reads them. `embed` is what
    the sessions read does with `messages(count)`: "ok" answers each row with
    PostgREST's `"messages": [{"count": n}]`; an exception is raised instead
    (the plain read still answers). Every read is recorded."""

    def __init__(self, sessions, counts, *, embed="ok"):
        self.sessions, self.counts, self.embed = sessions, counts, embed
        self.reads: list[tuple[str, str]] = []

    def _select_sessions(self, cols, filters=None, order=None, limit=None, **_k):
        self.reads.append(("sessions", cols))
        if "messages(count)" not in cols:
            return [dict(s) for s in self.sessions]
        if self.embed != "ok":
            raise self.embed
        return [{**s, "messages": [{"count": self.counts[s["id"]]}]} for s in self.sessions]

    def _count_messages(self, cols, filters=None, limit=None, **_k):
        self.reads.append(("messages", cols))
        return [{"id": "m"}], self.counts[filters["session_id"][3:]]

    def __call__(self, name):
        mock = MagicMock()
        if name == "sessions":
            mock.select.side_effect = self._select_sessions
        elif name == "messages":
            mock.select_with_count.side_effect = self._count_messages
        else:
            mock.select.return_value = []
        return add_async_twins(mock)


def _session_rows(n):
    return [{"id": f"s{i}", "user_id": "user_andres", "topic": f"T{i}", "mode": "socratic",
             "offering_id": None, "started_at": f"2026-01-{i + 1:02d}T00:00:00",
             "ended_at": None if i % 2 else f"2026-01-{i + 1:02d}T01:00:00"} for i in range(n)]


class TestListSessions:
    def test_returns_sessions_with_message_count(self):
        sessions = [
            {"id": "s1", "topic": "Loops", "mode": "socratic", "started_at": "2026-01-01T10:00:00", "ended_at": None},
        ]
        tables = _SessionTables(sessions, {"s1": 2})

        with patch_tutor("table", side_effect=tables):
            r = client.get("/api/learn/sessions/user_andres")

        assert r.status_code == 200
        data = r.json()["sessions"]
        assert len(data) == 1
        assert data[0]["topic"] == "Loops"
        assert data[0]["message_count"] == 2
        assert data[0]["is_active"] is True

    def test_ended_session_is_not_active(self):
        sessions = [{"id": "s1", "topic": "X", "mode": "socratic", "started_at": "2026-01-01T00:00:00", "ended_at": "2026-01-01T01:00:00"}]

        with patch_tutor("table", side_effect=_SessionTables(sessions, {"s1": 0})):
            r = client.get("/api/learn/sessions/user_andres")

        assert r.json()["sessions"][0]["is_active"] is False
        assert r.json()["sessions"][0]["message_count"] == 0

    def test_the_counts_come_with_the_sessions_in_one_read(self):
        """One PostgREST read for the whole list: each session row carries its
        message count as an embedded `messages(count)`. `messages` is never
        read on its own, however many sessions are listed."""
        sessions = _session_rows(30)
        tables = _SessionTables(sessions, {f"s{i}": i for i in range(30)})

        with patch_tutor("table", side_effect=tables):
            r = client.get("/api/learn/sessions/user_andres?limit=30")

        assert r.status_code == 200
        assert [s["message_count"] for s in r.json()["sessions"]] == list(range(30))
        assert tables.reads == [
            ("sessions", "id,user_id,topic,mode,offering_id,started_at,ended_at,messages(count)"),
        ]

    def test_a_session_with_no_embedded_rows_has_no_messages(self):
        sessions = [{**_session_rows(1)[0], "messages": []}]

        def factory(name):
            mock = MagicMock()
            mock.select.return_value = sessions if name == "sessions" else []
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get("/api/learn/sessions/user_andres")
        assert r.json()["sessions"][0]["message_count"] == 0

    @pytest.mark.parametrize("embed", [
        _embed_refused(),                                             # aggregates switched off
        _embed_refused(400, "PGRST200", "Could not find a relationship between 'sessions' and 'messages'"),
        _embed_refused(300, "PGRST201", "Could not embed because more than one relationship was found"),
    ])
    def test_a_postgrest_that_refuses_the_embed_still_lists_with_the_same_bytes(self, embed):
        """If PostgREST will not build the embedded count, the list falls back
        to the per-session counts and answers exactly what the one read does."""
        sessions = _session_rows(5)
        counts = {f"s{i}": i * 3 for i in range(5)}
        one_read, fallback = _SessionTables(sessions, counts), _SessionTables(sessions, counts, embed=embed)

        with patch_tutor("table", side_effect=one_read):
            a = client.get("/api/learn/sessions/user_andres")
        with patch_tutor("table", side_effect=fallback):
            b = client.get("/api/learn/sessions/user_andres")

        assert a.status_code == b.status_code == 200
        assert a.content == b.content
        assert [name for name, _ in fallback.reads] == ["sessions", "sessions"] + ["messages"] * 5
        assert fallback.reads[1] == ("sessions", "id,user_id,topic,mode,offering_id,started_at,ended_at")

    def test_rows_without_the_embedded_count_are_counted_not_guessed(self):
        """A row that comes back without the count it was asked for is never
        reported as zero messages: the counts are read."""
        sessions = _session_rows(2)

        def factory(name):
            mock = MagicMock()
            mock.select.return_value = sessions if name == "sessions" else []
            mock.select_with_count.return_value = ([{"id": "m"}], 7)
            return mock

        with patch_tutor("table", side_effect=with_async_twins(factory)):
            r = client.get("/api/learn/sessions/user_andres")
        assert [s["message_count"] for s in r.json()["sessions"]] == [7, 7]

    @pytest.mark.parametrize("status", [401, 403, 500, 503])
    def test_any_other_failure_of_the_read_is_not_retried_as_counts(self, status):
        """Only "PostgREST cannot build this read" falls back. A refusal of the
        caller (RLS, a rejected token) or a server error is that request's
        answer; reading `messages` 100 times would not change it."""
        tables = _SessionTables(_session_rows(2), {"s0": 1, "s1": 1},
                                embed=_embed_refused(status, "42501", "permission denied"))
        with patch_tutor("table", side_effect=tables):
            r = TestClient(app, raise_server_exceptions=False).get("/api/learn/sessions/user_andres")
        assert r.status_code >= 400
        assert [name for name, _ in tables.reads] == ["sessions"]

    def test_message_counts_are_head_counts_with_bounded_concurrency(self):
        """The fallback: one count=exact read per session with a one-row body
        (never every message id), at most _SESSION_COUNT_CONCURRENCY in
        flight at once."""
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

        def select(cols, **_k):
            if "messages(count)" in cols:
                raise _embed_refused()
            return sessions

        def factory(name):
            mock = MagicMock()
            if name == "sessions":
                mock.select.side_effect = select
            else:
                mock.select.return_value = []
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

class TestModeSwitch:
    def _make_table_factory(self, topic: str):
        """Return a table() side-effect that answers sessions queries.

        The display name no longer lives on `users` (migration 0024 moved it to
        user_profiles); get_user_name resolves it via services.profiles, which
        these tests patch through `routes.learn.get_display_name`.
        """
        def factory(name):
            mock = MagicMock()
            if name == "sessions":
                mock.select.return_value = [{"topic": topic, "user_id": "u1"}]
            else:
                mock.select.return_value = []
            return mock
        return factory

    def _patches(self, user_name: str, topic: str):
        """table factory + display-name patch for the mode-switch greeting."""
        return (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory(topic))),
            patch_tutor("get_display_name", return_value=user_name),
        )

    def test_returns_200_with_reply(self):
        tbl, name = self._patches("Andres Garcia", "Recursion")
        with tbl, name:
            r = client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "expository"},
            )
        assert r.status_code == 200
        assert "reply" in r.json()

    def test_reply_uses_first_name_only(self):
        """Message must greet with first name only, not full name."""
        tbl, name = self._patches("Andres Garcia", "Recursion")
        with tbl, name:
            r = client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "socratic"},
            )
        reply = r.json()["reply"]
        assert "Andres" in reply
        assert "Garcia" not in reply

    def test_reply_contains_mode_display_name(self):
        tbl, name = self._patches("Maria", "Sorting algorithms")
        with tbl, name:
            r = client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "expository"},
            )
        reply = r.json()["reply"]
        assert "Expository" in reply

    def test_reply_contains_current_topic(self):
        tbl, name = self._patches("Jake", "Binary Search Trees")
        with tbl, name:
            r = client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "teachback"},
            )
        reply = r.json()["reply"]
        assert "Binary Search Trees" in reply

    def test_reply_has_no_em_dash(self):
        tbl, name = self._patches("Sam", "Graphs")
        with tbl, name:
            r = client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "socratic"},
            )
        reply = r.json()["reply"]
        assert "\u2014" not in reply  # em-dash
        assert "\u2013" not in reply  # en-dash (extra guard)

    def test_reply_has_no_markdown_bold(self):
        tbl, name = self._patches("Sam", "Graphs")
        with tbl, name:
            r = client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "socratic"},
            )
        reply = r.json()["reply"]
        assert "**" not in reply

    def test_message_is_saved_to_db(self):
        tbl, name = self._patches("Lea", "Linked Lists")
        with tbl as t, name:
            client.post(
                "/api/learn/mode-switch",
                json={"session_id": "s1", "user_id": "u1", "new_mode": "teachback"},
            )
            # save_message calls table("messages").insert(...)
            insert_calls = [
                call for call in t.call_args_list if call.args and call.args[0] == "messages"
            ]
        assert len(insert_calls) >= 1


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

class TestModelPref:
    def test_no_pref_matches_agent_default_model(self):
        """Default-parity invariant (PR #78/#71, folded here from the deleted
        TestResolveLegacyModel in #151a): when body.model_pref is None,
        `_resolve_model_pref` returns no override, so the run lands on the
        agent's default model — claude-sonnet-5-5 per
        agents/_providers.py:_DEFAULTS["chat_tutor"] — which is exactly the
        tier an explicit "smart" pref selects. A drift in either direction
        (a different agent default, or a "smart" map entry pointing
        elsewhere) breaks the "no pref == smart" contract users see."""
        from agents._providers import _DEFAULTS
        from routes.learn import _PREF_MODEL_NAMES, _resolve_model_pref

        assert _resolve_model_pref(None) is None, (
            "no pref must fall through to the agent default, not build an override"
        )
        assert _PREF_MODEL_NAMES["smart"] == _DEFAULTS["chat_tutor"] == "claude-sonnet-5-5"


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

    def test_returns_agent_reply(self):
        """Happy path: agent.run returns a string; route shapes it into
        the `{reply, graph_update, mastery_changes}` wire dict."""
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("Recursion is a function calling itself."))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post()
        assert r.status_code == 200
        data = r.json()
        assert data["reply"] == "Recursion is a function calling itself."
        assert data["graph_update"] == {}
        assert data["mastery_changes"] == []
        agent.run.assert_called_once()

    def test_usage_limit_returns_413_and_persists_nothing(self):
        """UsageLimitExceeded → 413 with a cause-naming detail (retrying the
        same turn trips the same limit — no "try again" wording), and the
        failed turn writes no message rows."""
        from pydantic_ai.exceptions import UsageLimitExceeded
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=UsageLimitExceeded("token cap"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post()
        assert r.status_code == 413
        assert "budget" in r.json()["detail"]
        save.assert_not_called()

    def test_unexpected_exception_returns_502(self):
        """A bare Exception trips the catch-all → 502 with a retry-friendly
        detail (this rung is the pageable bug, logged via logger.exception)."""
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=RuntimeError("boom"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post()
        assert r.status_code == 502
        assert "try again" in r.json()["detail"].lower()
        save.assert_not_called()

    def test_unexpected_model_behavior_returns_502(self):
        """UnexpectedModelBehavior → 502, retry-friendly (transient upstream
        trouble, not a deterministic client error)."""
        from pydantic_ai.exceptions import UnexpectedModelBehavior
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=UnexpectedModelBehavior("bad output"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post()
        assert r.status_code == 502
        assert "try again" in r.json()["detail"].lower()

    def test_blank_agent_reply_returns_502(self):
        """#153 / ADR-0023 follow-up: a whitespace-only agent reply (the
        bare-newline-after-tool-call quirk on the JSON path) is degenerate
        model output, not a success — it maps to the same retry-friendly 502
        instead of persisting an empty assistant row."""
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("\n"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post()
        assert r.status_code == 502
        save.assert_not_called()

    def test_textless_turn_does_not_return_or_persist_the_prior_reply(self):
        """A turn whose model response carries NO text part must not answer
        with the PREVIOUS turn's reply.

        `_prepare_chat_run` puts `message_history` into `run_kwargs`, so
        `result.output` resolves out of a message list that INCLUDES the
        history: when the model ends its turn after tool calls, `.output`
        hands back the last assistant message from an earlier turn — fully
        formed and non-blank, so a bare `if not reply.strip()` guard never
        sees it. The route would then return and persist a byte-identical
        copy of its own last answer against a completely different question.

        This path matters more than the streamed one: `_chat_turn_json` is
        both POST /api/learn/chat AND the streamed route's Rung-1 fallback,
        which is exactly where textless turns now get sent.
        """
        PRIOR = "Recursion is a function that calls itself until a base case."
        history_rows = [
            {"role": "user", "content": "What is recursion?"},
            {"role": "assistant", "content": PRIOR},
        ]
        agent = MagicMock()
        agent.run = AsyncMock(return_value=textless_run_result(PRIOR))
        with (
            patch_tutor(
                "table",
                side_effect=with_async_twins(self._make_table_factory(history_rows=history_rows)),
            ),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post(message="And what is memoization?")

        assert r.status_code == 502, (
            "a turn that produced no text is a degenerate turn, not a success"
        )
        assert PRIOR not in r.text, "the prior turn's reply must never be replayed"
        assert not [
            c for c in save.call_args_list if c.args[1] == "assistant"
        ], "no assistant row may be persisted for a turn that said nothing"

    def test_message_history_loaded_with_decryption(self):
        """`_load_message_history` calls `decrypt_if_present` on each row's
        `content` so the agent never receives ciphertext."""
        from routes.learn import _load_message_history

        # NEWEST FIRST: since #638 the read is `created_at.desc` with a
        # bound (see tests/test_tutor_history_bound.py), and the loader
        # reverses what it keeps back to oldest-first.
        history_rows = [
            {"role": "assistant", "content": "ENC:hi back"},
            {"role": "user", "content": "ENC:hello"},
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

    def test_user_and_model_messages_persisted_with_encryption(self):
        """Both the user turn and the model turn are encrypted at the
        boundary via `encrypt_if_present` before being inserted into
        the messages table."""

        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("MODEL_REPLY"))

        # Capture every messages.insert payload so we can assert on encrypted values.
        inserts: list[dict] = []

        def factory(name):
            mock = MagicMock()
            if name == "messages":
                mock.select.return_value = []

                def _capture(payload):
                    inserts.append(payload)
                    return [payload]

                mock.insert.side_effect = _capture
            elif name == "sessions":
                mock.select.return_value = [{"offering_id": "off1", "user_id": "user_andres"}]
            elif name == "users":
                mock.select.return_value = [{"name": "Andres"}]
            else:
                mock.select.return_value = []
                mock.insert.return_value = []
            mock.update.return_value = []
            return mock

        with (
            patch_tutor("table", side_effect=with_async_twins(factory)),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor(
                "encrypt_if_present",
                side_effect=lambda v, **_kw: f"ENC:{v}" if v else v,
            ) as encrypt_mock,
        ):
            r = self._post(message="USER_PROMPT")

        assert r.status_code == 200
        # Two inserts: user row + assistant row.
        assert len(inserts) == 2
        roles = [row["role"] for row in inserts]
        assert roles == ["user", "assistant"]
        # encrypt_if_present was invoked on both contents.
        encrypted_values = [c.args[0] for c in encrypt_mock.call_args_list]
        assert "USER_PROMPT" in encrypted_values
        assert "MODEL_REPLY" in encrypted_values
        # And the persisted ciphertext shows the wrap.
        assert inserts[0]["content"] == "ENC:USER_PROMPT"
        assert inserts[1]["content"] == "ENC:MODEL_REPLY"

    def test_text_written_before_a_tool_call_is_persisted_too(self):
        """ADR 0030: Claude explains, calls update_mastery_tool, then adds a
        line — two text parts in two model responses. `.output` is only the
        LAST one; the persisted reply must be the whole turn, joined the way
        the stream renders it (`join_text_parts`)."""
        from pydantic_ai.messages import (
            ModelRequest, ModelResponse, TextPart, ToolCallPart, ToolReturnPart,
        )
        from tests.agent_run_fakes import FakeRunResult

        result = FakeRunResult("I've nudged your mastery.", [
            ModelResponse(parts=[
                TextPart(content="Big-O describes growth."),
                ToolCallPart(tool_name="update_mastery_tool", args={}, tool_call_id="t1"),
            ]),
            ModelRequest(parts=[ToolReturnPart(tool_name="update_mastery_tool", content="ok", tool_call_id="t1")]),
            ModelResponse(parts=[TextPart(content="I've nudged your mastery.")]),
        ])
        agent = MagicMock()
        agent.run = AsyncMock(return_value=result)
        inserts: list[dict] = []

        def factory(name):
            mock = MagicMock()
            if name == "messages":
                mock.select.return_value = []
                mock.insert.side_effect = lambda payload: inserts.append(payload) or [payload]
            elif name == "sessions":
                mock.select.return_value = [{"offering_id": "off1", "user_id": "user_andres"}]
            else:
                mock.select.return_value = []
                mock.insert.return_value = []
            mock.update.return_value = []
            return mock

        with (
            patch_tutor("table", side_effect=with_async_twins(factory)),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("encrypt_if_present", side_effect=lambda v, **_kw: v),
        ):
            r = self._post(message="Explain Big-O")

        assert r.status_code == 200
        assert inserts[1]["content"] == "Big-O describes growth.\n\nI've nudged your mastery."
        assert r.json()["reply"] == inserts[1]["content"]

    def test_smart_pref_overrides_agent_model(self):
        """body.model_pref='smart' → agent.run gets `model=AnthropicModel('claude-sonnet-5-5')`."""
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("ok"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post(model_pref="smart")
        assert r.status_code == 200
        kwargs = agent.run.call_args.kwargs
        assert "model" in kwargs, "smart pref must pass an explicit model override"
        assert kwargs["model"].model_name == "claude-sonnet-5-5"

    def test_fast_pref_overrides_agent_model(self):
        """body.model_pref='fast' → agent.run gets `model=AnthropicModel('claude-haiku-5-5')`."""
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("ok"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post(model_pref="fast")
        assert r.status_code == 200
        kwargs = agent.run.call_args.kwargs
        assert "model" in kwargs
        assert kwargs["model"].model_name == "claude-haiku-5-5"

    def test_no_pref_falls_through_to_agent_default(self):
        """No model_pref → agent.run gets NO `model` kwarg; agent default wins."""
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("ok"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post()
        assert r.status_code == 200
        kwargs = agent.run.call_args.kwargs
        assert "model" not in kwargs

    def test_claude_deep_turns_carry_no_run_level_settings(self):
        """smart pref / no pref on the default Claude slots → no run-level
        model_settings: Claude's depth is the slot's model-level `effort`
        (ADR 0030 — `medium` bought no measurable quality over `low`)."""
        for pref in ("smart", None):
            agent = MagicMock()
            agent.run = AsyncMock(return_value=run_result("ok"))
            with (
                patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
                patch_tutor("agent_for_mode", return_value=agent),
            ):
                r = self._post(**({"model_pref": pref} if pref else {}))
            assert r.status_code == 200
            assert "model_settings" not in agent.run.call_args.kwargs, pref

    def test_a_gemini_deep_turn_gets_the_capped_thinking_budget(self):
        """Rollback path: a deep turn served by a Gemini model (the agent's
        own model here — the no-pref path) still gets Pro's capped budget.
        Pin the value, not just the kwarg's presence: dropping it would
        silently restore unbounded dynamic thinking on Pro."""
        from pydantic_ai.models.google import GoogleModel
        from routes.learn import _PRO_THINKING_BUDGET

        agent = MagicMock()
        agent.model = MagicMock(spec=GoogleModel)
        agent.run = AsyncMock(return_value=run_result("ok"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post()
        assert r.status_code == 200
        kwargs = agent.run.call_args.kwargs
        assert kwargs["model_settings"]["google_thinking_config"].thinking_budget == _PRO_THINKING_BUDGET
        assert _PRO_THINKING_BUDGET == 2048  # pin the literal too

    def test_deep_turn_settings_follow_the_serving_model(self):
        """Direct unit test on the helper: it reads the model that will
        actually serve the turn, so it can't disagree with the pref
        resolution. Gemini → capped budget; Claude / function mode → None."""
        from agents._providers import provider_model
        from pydantic_ai.models.function import FunctionModel
        from routes.learn import _build_deep_turn_model_settings, _PRO_THINKING_BUDGET

        assert _build_deep_turn_model_settings(provider_model("claude-sonnet-5-5")) is None
        assert _build_deep_turn_model_settings(FunctionModel(lambda m, i: None)) is None
        assert _build_deep_turn_model_settings(None) is None
        s = _build_deep_turn_model_settings(provider_model("gemini-2.5-pro"))
        assert s["google_thinking_config"].thinking_budget == _PRO_THINKING_BUDGET

    def test_fast_pref_does_not_attach_deep_turn_settings(self):
        """fast pref → no run-level model_settings, whatever serves it. The
        route's `if model_pref != "fast":` guard is the contract; pin it.
        """
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("ok"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post(model_pref="fast")
        assert r.status_code == 200
        kwargs = agent.run.call_args.kwargs
        assert "model_settings" not in kwargs

    def test_use_shared_context_false_appends_constraint(self):
        """`use_shared_context=False` augments the user message with a
        constraint instructing the agent not to call class-aggregate tools."""
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("ok"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._make_table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
        ):
            r = self._post(message="What is X?", use_shared_context=False)
        assert r.status_code == 200
        sent_message = agent.run.call_args.args[0]
        assert "What is X?" in sent_message
        assert "shared context" in sent_message.lower()


# ── POST /api/learn/start-session (agent path, #151a) ────────────────────────


class TestStartSessionAgent:
    """The JSON opener now runs `_start_session_agent` (chat_tutor_agent via
    _prepare_chat_run) with the same lazy PENDING_SESSIONS contract the
    legacy pipeline had, and the shared guardrail → status mapping."""

    @pytest.fixture(autouse=True)
    def _not_enrolled_in_the_topics_course(self, monkeypatch):
        """A topic-started session lands on the offering the student is
        enrolled in, else on the current-term one (`resolve_offering`, which
        `_stack` pins). Here the student holds no enrollment in the course."""
        monkeypatch.setattr(
            "services.academics.enrolled_offering_for_course", lambda *_a: None
        )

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

    def test_happy_path_stashes_pending_and_returns_greeting(self):
        from routes.learn import PENDING_SESSIONS
        PENDING_SESSIONS.clear()
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("Welcome! Let's begin."))
        mocks: dict = {}
        tbl, afm, topic, off, graph = self._stack(agent, mocks)
        try:
            with tbl, afm, topic, off, graph:
                r = self._post()
            assert r.status_code == 200
            data = r.json()
            assert data["initial_message"] == "Welcome! Let's begin."
            assert data["session_id"]
            assert data["graph_state"] == {"nodes": [], "edges": []}
            # Lazy contract: stashed, never written to `sessions`/`messages`.
            assert len(PENDING_SESSIONS) == 1
            stashed = PENDING_SESSIONS[data["session_id"]]
            assert stashed["assistant_reply"] == "Welcome! Let's begin."
            assert stashed["offering_id"] == "off-1"
            for name, mock in mocks.items():
                assert not mock.insert.called, f"unexpected insert into {name}"
        finally:
            PENDING_SESSIONS.clear()

    def test_usage_limit_returns_413_and_stashes_nothing(self):
        from pydantic_ai.exceptions import UsageLimitExceeded
        from routes.learn import PENDING_SESSIONS
        PENDING_SESSIONS.clear()
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=UsageLimitExceeded("token cap"))
        tbl, afm, topic, off, graph = self._stack(agent, {})
        with tbl, afm, topic, off, graph:
            r = self._post()
        assert r.status_code == 413
        assert "budget" in r.json()["detail"]
        assert PENDING_SESSIONS == {}

    def test_blank_greeting_returns_502_and_stashes_nothing(self):
        """#153: a whitespace-only greeting must never be stashed as the
        session's opening bubble — it maps to the retry-friendly 502.

        Both the opening run AND the #646 continuation come back blank here,
        so the turn still ends on the pre-#646 rung."""
        from routes.learn import PENDING_SESSIONS
        PENDING_SESSIONS.clear()
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("\n"))
        tbl, afm, topic, off, graph = self._stack(agent, {})
        with tbl, afm, topic, off, graph:
            r = self._post()
        assert r.status_code == 502
        assert PENDING_SESSIONS == {}

    def test_textless_greeting_is_rescued_by_the_continuation(self):
        """#646 on the opener. This is the LAST rung on the start-session
        path — the streamed opener's own Rung-1 fallback is this function on
        the fast tier, i.e. the very model that ends turns textless — so
        without a rescue a student's first interaction ends on "The tutor is
        unavailable"."""
        from routes.learn import PENDING_SESSIONS
        PENDING_SESSIONS.clear()
        agent = MagicMock()
        # First call: tools ran, no text part. Note the opener's textless
        # shape is `.output == ""`, NOT the stale-reply shape the chat turns
        # see — `_start_session_agent` passes `message_history=[]`, so there
        # is no earlier assistant message for the library to recover. Second
        # call (the continuation, under override(tools=[])): the greeting.
        agent.run = AsyncMock(side_effect=[
            textless_run_result(""),
            run_result("Welcome! Let's start with eigenvalues."),
        ])
        tbl, afm, topic, off, graph = self._stack(agent, {})
        try:
            with tbl, afm, topic, off, graph:
                r = self._post()
            assert r.status_code == 200, r.text
            data = r.json()
            assert data["initial_message"] == "Welcome! Let's start with eigenvalues."
            assert agent.run.await_count == 2, "the continuation never ran"
            stashed = PENDING_SESSIONS[data["session_id"]]
            assert stashed["assistant_reply"] == (
                "Welcome! Let's start with eigenvalues."
            )
            assert stashed["offering_id"] == "off-1"
        finally:
            PENDING_SESSIONS.clear()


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

    def test_happy_path_persists_assistant_only(self):
        agent = MagicMock()
        agent.run = AsyncMock(return_value=run_result("Here's a scaffold."))
        saved = []
        with (
            patch_tutor("table", side_effect=with_async_twins(self._table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message", side_effect=lambda *a, **k: saved.append(a)),
        ):
            r = self._post()
        assert r.status_code == 200
        body = r.json()
        assert body["reply"] == "Here's a scaffold."
        assert body["graph_update"] == {}
        # #635/#636: an action turn carries the same citation + grounding
        # shape a chat turn does. No course in this fixture, so nothing was
        # retrieved and the verdict is the honest "no course to ground on".
        assert body["sources"] == []
        assert body["grounding"]["status"] == "ungrounded"
        assert body["grounding"]["reason"] == "course_unresolved"
        # Today's shape: ONE assistant row, no user row for action turns.
        assert [s[1] for s in saved] == ["assistant"]
        # The agent got the same [ACTION: ...] message the legacy prompt sent.
        sent = agent.run.call_args.args[0]
        assert sent.startswith("[ACTION:")
        assert "hint" in sent

    def test_usage_limit_returns_413_and_persists_nothing(self):
        from pydantic_ai.exceptions import UsageLimitExceeded
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=UsageLimitExceeded("token cap"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post()
        assert r.status_code == 413
        save.assert_not_called()

    def test_unexpected_exception_returns_502(self):
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=RuntimeError("boom"))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post()
        assert r.status_code == 502
        save.assert_not_called()

    def test_textless_action_turn_does_not_persist_the_prior_reply(self):
        """The action route is the third history-bearing `result.output`
        reader (`_load_message_history` feeds its run), and it persists with
        `save_message` directly — so a textless turn there would write the
        previous assistant message into the transcript a second time. Same
        narrowing, same degrade: 502, nothing persisted."""
        PRIOR = "Try walking through the base case first."
        agent = MagicMock()
        agent.run = AsyncMock(return_value=textless_run_result(PRIOR))
        with (
            patch_tutor("table", side_effect=with_async_twins(self._table_factory())),
            patch_tutor("agent_for_mode", return_value=agent),
            patch_tutor("save_message") as save,
        ):
            r = self._post()
        assert r.status_code == 502
        assert PRIOR not in r.text
        save.assert_not_called()


class TestFallbackWriteStateStamp:
    """PR #472 review: the route helpers stamp `sapling_wrote` on any
    exception raised after the agent run, so the streaming fallback's
    terminal error can set retryable correctly."""

    def test_chat_via_agent_stamps_write_state_on_blank_reply(self):
        import asyncio
        from unittest.mock import AsyncMock, MagicMock

        from pydantic_ai.exceptions import UnexpectedModelBehavior

        deps = MagicMock()
        deps.graph_updates = [{"updated_nodes": [{"concept_name": "X"}]}]
        deps.mastery_changes = []
        agent = MagicMock()
        # Shape-faithful: a bare MagicMock here would iterate empty on
        # `new_messages()` and pass as a TEXTLESS turn instead of the
        # whitespace-only one this test is about.
        agent.run = AsyncMock(return_value=run_result("\n"))

        with (
            patch_tutor("_prepare_chat_run",
                  return_value=(agent, "msg", {}, deps)),
            patch_tutor("record_agent_usage", side_effect=lambda r, **k: r),
        ):
            import routes.learn as learn_routes

            with pytest.raises(UnexpectedModelBehavior) as excinfo:
                asyncio.run(learn_routes._chat_via_agent(
                    user_id="u1", session_id="s1", course_id="c1",
                    mode="socratic", user_message="m", message_history=[],
                    use_shared_context=True, request_id="r1", model_pref=None,
                ))
        assert getattr(excinfo.value, "sapling_wrote", None) is True

    def test_chat_via_agent_stamp_false_without_writes(self):
        import asyncio
        from unittest.mock import AsyncMock, MagicMock

        from pydantic_ai.exceptions import UnexpectedModelBehavior

        deps = MagicMock()
        deps.graph_updates = []
        deps.mastery_changes = []
        agent = MagicMock()
        # Shape-faithful: a bare MagicMock here would iterate empty on
        # `new_messages()` and pass as a TEXTLESS turn instead of the
        # whitespace-only one this test is about.
        agent.run = AsyncMock(return_value=run_result("\n"))

        with (
            patch_tutor("_prepare_chat_run",
                  return_value=(agent, "msg", {}, deps)),
            patch_tutor("record_agent_usage", side_effect=lambda r, **k: r),
        ):
            import routes.learn as learn_routes

            with pytest.raises(UnexpectedModelBehavior) as excinfo:
                asyncio.run(learn_routes._chat_via_agent(
                    user_id="u1", session_id="s1", course_id="c1",
                    mode="socratic", user_message="m", message_history=[],
                    use_shared_context=True, request_id="r1", model_pref=None,
                ))
        assert getattr(excinfo.value, "sapling_wrote", None) is False
