"""Tutor routes must check that the session belongs to the caller.

`require_self(body.user_id, request)` only proves the caller IS
`body.user_id`; it says nothing about `body.session_id`. Before this fix a
student holding another student's session UUID could, on /chat,
/chat/stream, /action and /mode-switch, load that student's decrypted
history into the model context and append messages to their session, and
on /end-session close it out (and write its summary).

Every route that takes a session id now goes through
`services.tutor_sessions.require_session_owner` first. It answers 404, not 403, for
a session that is missing OR owned by someone else, so ids can't be probed.
"""
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from tests.agent_run_fakes import run_result
from tests.db_fakes import TableRegistry, with_async_twins
from tests.split_patches import patch_tutor

#: #117 wave 3: a sync PostgREST call on the event loop raises here. This suite
#: covers the /api/learn session routes; loop ownership has its own regressions.
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")




client = TestClient(app)

OWNER = "user_owner"
INTRUDER = "user_intruder"
SESSION = "sess-owned-by-owner"


class _Tables(TableRegistry):
    """Hermetic `table()` factory that records what each route touched.

    `sessions` answers with one row owned by `session_owner` (or nothing,
    for the missing-session case). `messages` reads return one encrypted-
    looking row so a history load is observable. The memo and `touched`
    come from the shared `TableRegistry` (#927).
    """

    def __init__(self, session_owner: str | None = OWNER):
        super().__init__()
        self.session_owner = session_owner

    def build(self, name):
        m = MagicMock()
        if name == "sessions":
            m.select.return_value = (
                [{
                    "id": SESSION,
                    "user_id": self.session_owner,
                    "offering_id": "off1",
                    "topic": "Recursion",
                    "mode": "socratic",
                    "started_at": "2026-01-01T00:00:00+00:00",
                    "ended_at": None,
                }]
                if self.session_owner
                else []
            )
        elif name == "messages":
            m.select.return_value = [
                {"id": "m1", "role": "user", "content": "secret question",
                 "created_at": "2026-01-01T00:00:01+00:00", "graph_update_json": None},
            ]
        else:
            m.select.return_value = []
        m.insert.return_value = []
        m.upsert.return_value = []
        # A conditional end (#761) reports the row it closed.
        m.update.return_value = [{"id": SESSION}] if name == "sessions" else []
        m.delete.return_value = []
        return m


def _agent():
    agent = MagicMock()
    agent.run = AsyncMock(return_value=run_result("A tutor reply."))
    return agent


# Each route as (label, callable(user_id) -> response). Bodies are the
# smallest valid shape each route accepts.
def _chat(uid, sid=SESSION):
    return client.post("/api/learn/chat", json={
        "session_id": sid, "user_id": uid, "message": "hi", "mode": "socratic",
    })


def _chat_stream(uid, sid=SESSION):
    return client.post("/api/learn/chat/stream", json={
        "session_id": sid, "user_id": uid, "message": "hi", "mode": "socratic",
    })


def _action(uid, sid=SESSION):
    return client.post("/api/learn/action", json={
        "session_id": sid, "user_id": uid, "action_type": "hint", "mode": "socratic",
    })


def _mode_switch(uid, sid=SESSION):
    return client.post("/api/learn/mode-switch", json={
        "session_id": sid, "user_id": uid, "new_mode": "expository",
    })


def _end_session(uid, sid=SESSION):
    return client.post("/api/learn/end-session", json={"session_id": sid, "user_id": uid})


def _rename(uid, sid=SESSION):
    return client.patch(f"/api/learn/sessions/{sid}", json={"user_id": uid, "topic": "New"})


def _delete(uid, sid=SESSION):
    return client.delete(f"/api/learn/sessions/{sid}?user_id={uid}")


def _resume(uid, sid=SESSION):
    # The conftest auth stub reads the session user off ?user_id=.
    return client.get(f"/api/learn/sessions/{sid}/resume?user_id={uid}")


ROUTES = [
    ("chat", _chat),
    ("chat_stream", _chat_stream),
    ("action", _action),
    ("mode_switch", _mode_switch),
    ("end_session", _end_session),
    ("rename", _rename),
    ("resume", _resume),
]


@pytest.fixture
def harness():
    """Patch every side-effect seam a tutor route can reach."""
    tables = _Tables()
    agent = _agent()
    stream = MagicMock(name="stream_agent_turn")
    with (
        patch_tutor("table", side_effect=with_async_twins(tables)),
        patch_tutor("agent_for_mode", return_value=agent),
        patch_tutor("stream_agent_turn", stream),
        patch_tutor("get_display_name", return_value="Owner Person"),
        patch("services.events_service.log_event") as log_event,
        patch_tutor("award_xp_safe") as award,
        patch_tutor("touch_streak_safe") as streak,
        patch_tutor("offering_course_id", return_value="c1"),
    ):
        yield {
            "tables": tables, "agent": agent, "stream": stream,
            "log_event": log_event, "award": award, "streak": streak,
        }


def _assert_nothing_happened(h):
    t = h["tables"]
    assert not t.touched("messages", "select"), "must not load another student's history"
    assert not t.touched("messages", "insert"), "must not write into another student's session"
    assert not t.touched("messages", "delete")
    assert not t.touched("sessions", "update")
    assert not t.touched("sessions", "delete")
    assert not t.touched("sessions", "insert")
    assert not t.touched("sessions", "upsert")
    assert not h["agent"].run.called, "no model call on someone else's session"
    assert not h["stream"].called, "no streamed model call on someone else's session"
    # The request middleware's own `error.4xx` row is expected; any product
    # event (session.*, chat.*) would mean the route ran past the guard.
    product_events = [
        c.args[0] for c in h["log_event"].call_args_list
        if not str(c.args[0]).startswith("error.")
    ]
    assert product_events == [], f"no product events for a rejected request: {product_events}"
    assert not h["award"].called
    assert not h["streak"].called


# ── Another student's materialised session ───────────────────────────────────





def test_delete_of_a_missing_session_is_a_noop_200():
    """A second delete of the same session (another tab, a double click) succeeds."""
    tables = _Tables(session_owner=None)
    with patch_tutor("table", side_effect=with_async_twins(tables)):
        r = _delete(OWNER, "no-such-session")
    assert r.status_code == 200 and r.json() == {"deleted": True}, r.text
    assert not tables.touched("messages", "delete")
    assert not tables.touched("sessions", "delete")






# ── The owner still works ────────────────────────────────────────────────────























# ── Still-pending lazy sessions ──────────────────────────────────────────────

PENDING = "sess-pending"


@pytest.fixture
def pending_for_owner():
    from tests.tutor_pending_fake import PENDING_SESSIONS
    PENDING_SESSIONS[PENDING] = {
        "user_id": OWNER,
        "mode": "socratic",
        "topic": "Pending topic",
        "course_id": "c1",
        "offering_id": "off1",
        "assistant_reply": "Welcome!",
        "graph_update": {},
    }
    yield PENDING_SESSIONS
    PENDING_SESSIONS.pop(PENDING, None)








# ── The helper itself ────────────────────────────────────────────────────────

class TestRequireSessionOwner:
    def test_owner_passes(self):
        from services.tutor_sessions import require_session_owner
        with patch("services.tutor_sessions.table", side_effect=with_async_twins(_Tables())):
            require_session_owner(SESSION, OWNER)

    @pytest.mark.parametrize("uid", [INTRUDER, "", None])
    def test_non_owner_raises_404(self, uid):
        from fastapi import HTTPException
        from services.tutor_sessions import require_session_owner
        with patch("services.tutor_sessions.table", side_effect=with_async_twins(_Tables())):
            with pytest.raises(HTTPException) as exc:
                require_session_owner(SESSION, uid)
        assert exc.value.status_code == 404

    def test_owner_row_with_null_user_id_is_404(self):
        """A row whose user_id is NULL belongs to nobody — never match it
        against a falsy caller id."""
        from fastapi import HTTPException
        from services.tutor_sessions import require_session_owner
        tables = _Tables()
        tables("sessions").select.return_value = [{"user_id": None}]
        with patch("services.tutor_sessions.table", side_effect=with_async_twins(tables)):
            with pytest.raises(HTTPException) as exc:
                require_session_owner(SESSION, None)
        assert exc.value.status_code == 404

    def test_pending_owner_passes_without_db_read(self, pending_for_owner):
        from services.tutor_sessions import require_session_owner
        tables = _Tables(session_owner=None)
        with patch("services.tutor_sessions.table", side_effect=with_async_twins(tables)):
            require_session_owner(PENDING, OWNER)
        assert not tables.touched("sessions", "select")

    def test_reads_sessions_user_id_by_id(self):
        from services.tutor_sessions import require_session_owner
        tables = _Tables()
        with patch("services.tutor_sessions.table", side_effect=with_async_twins(tables)):
            require_session_owner(SESSION, OWNER)
        call = tables.mocks["sessions"].select.call_args
        assert call.args[0] == "user_id"
        assert call.kwargs["filters"] == {"id": f"eq.{SESSION}", "mode": "neq.review"}


# ── Async routes materialise off the event loop ──────────────────────────────

ASYNC_ROUTES = [("chat", _chat), ("chat_stream", _chat_stream), ("action", _action)]






# ── Resume racing a concurrent pop ───────────────────────────────────────────

