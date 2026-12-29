"""#117: lazy tutor sessions that survive two API replicas.

A pending session and its end/delete tombstone live in
`tutor_pending_sessions` (services/tutor_sessions.py; the
`stateless_tutor_sessions` flag graduated, Trov 199), so a session started on
one replica can be continued, ended or deleted on the other: nothing is
process-local.

The fake below mirrors the three SQL functions of
20261109024225_tutor_pending_sessions.sql (with the loop document of
20261111030007_tutor_pending_loop_state.sql); tests/integration/
test_tutor_pending_sessions_db.py pins the SQL itself against Postgres. Only
the function bodies are local: the filter semantics are the shared
`tests/db_fakes.match_filters` (#927).
"""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from services import tutor_sessions as ts
from services.encryption import bind, decrypt_if_present
from tests.agent_run_fakes import run_result
from tests.split_patches import patch_tutor
from tests.support.tutor_sessions import _FakeDB

#: #117 wave 3: a sync PostgREST call on the event loop raises here. Spec §11.5
#: (learning loop PKG-14b): these drive the legacy /api/learn/* tutor, so they
#: run as kill-switch tests (with the loop on, the routes hand the turn to it).
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

client = TestClient(app)

USER, OTHER = "user_store", "user_other"
GREETING = "Welcome! What do you know about recursion?"


@pytest.fixture
def db(monkeypatch, tutor_store_db):
    fake = _FakeDB()

    async def arpc(fn, p, **k):
        return fake.rpc(fn, p, **k)

    agent = MagicMock()
    agent.run = AsyncMock(side_effect=[run_result(GREETING)] + [run_result("A reply.")] * 5)
    with (
        patch_tutor("table", side_effect=fake.table),
        patch("services.tutor_sessions.table", side_effect=fake.table),
        patch("services.tutor_sessions.rpc", side_effect=fake.rpc),
        patch("services.tutor_sessions.arpc", side_effect=arpc),
        patch_tutor("agent_for_mode", return_value=agent),
        patch_tutor("get_graph", return_value={"nodes": [], "edges": []}),
        patch_tutor("get_display_name", return_value="Store Student"),
        patch_tutor("offering_course_id", return_value=""),
        patch("services.events_service.log_event") as log_event,
    ):
        fake.log_event = log_event
        yield fake


def _start(uid=USER) -> str:
    r = client.post("/api/learn/start-session", json={
        "user_id": uid, "topic": "Recursion", "mode": "socratic",
    })
    assert r.status_code == 200, r.text
    assert r.json()["initial_message"] == GREETING
    return r.json()["session_id"]


def _chat(sid, uid=USER):
    return client.post("/api/learn/chat", json={
        "session_id": sid, "user_id": uid, "message": "hi", "mode": "socratic",
    })


def _started_events(db):
    return [c for c in db.log_event.call_args_list if c.args[0] == "session.started"]




















def _live_session(db) -> str:
    sid = _start()
    assert _chat(sid).status_code == 200  # the first turn materialises it
    db.rpcs.clear()
    db.reads.clear()
    return sid










def test_the_stash_carries_the_bounds():
    params = ts._stash_params("s1", {
        "user_id": USER, "mode": "socratic", "topic": "T", "course_id": "",
        "offering_id": "", "use_shared_context": False, "assistant_reply": GREETING,
        "graph_update": {},
    })
    assert (params["p_ttl_seconds"], params["p_tombstone_ttl_seconds"], params["p_max_entries"]) == (
        ts.PENDING_TTL_SECONDS, ts.DISCARD_TOMBSTONE_TTL_SECONDS, ts.PENDING_MAX_ENTRIES)
    assert params["p_graph_update"] is None, "an empty graph update stores NULL, like messages"
    assert params["p_loop_state"] is None, "a tutor session carries no loop document"
    # Sealed for the messages row the materialisation copies it into.
    assert decrypt_if_present(params["p_assistant_reply"],
                              bind=bind("messages", "content", "s1")) == GREETING
    assert decrypt_if_present(params["p_assistant_reply"],
                              bind=bind("messages", "content", "s2")) is None


# ── a close racing the first turn (claim_pending) ───────────────────────────
#
# Over tests/tutor_pending_fake.py (the conftest store); the SQL's own locking
# is pinned against Postgres in tests/integration/.


def test_a_close_that_wins_leaves_a_tombstone_until_its_row_is_stored():
    """Close first: the claim takes the payload and leaves the "ended"
    tombstone; a later first turn answers 409. Once the close has stored the
    row, release_claim_tombstone drops it — the row's close is the guard."""
    from fastapi import HTTPException

    from services.tutor import pending as tutor_pending

    from tests.tutor_pending_fake import PENDING_SESSIONS

    PENDING_SESSIONS["s-won"] = {"user_id": "u1", "topic": "T"}

    assert ts.claim_pending("s-won", "u1")["topic"] == "T"
    assert "s-won" not in PENDING_SESSIONS
    assert ts.discarded_reason("s-won", "u1") == "ended"
    with pytest.raises(HTTPException) as exc:
        tutor_pending._consume_pending("s-won", "u1")
    assert exc.value.status_code == 409
    assert ts.claim_pending("s-won", "u1") is None, "a second close finds nothing pending"

    ts.release_claim_tombstone("s-won", "u1")
    assert ts.discarded_reason("s-won", "u1") is None








def test_claim_pending_refuses_another_students_session():
    from fastapi import HTTPException

    from tests.tutor_pending_fake import PENDING_SESSIONS

    PENDING_SESSIONS["s-other"] = {"user_id": "u2"}
    with pytest.raises(HTTPException) as exc:
        ts.claim_pending("s-other", "u1")
    assert exc.value.status_code == 404
    assert "s-other" in PENDING_SESSIONS and ts.discarded_reason("s-other") is None


# ── Tutor hierarchy: a just-ask chat starts with no greeting ────────────────


@pytest.fixture
def store_db(monkeypatch, tutor_store_db):
    """The table-held store alone, over _FakeDB."""
    fake = _FakeDB()
    with (
        patch("services.tutor_sessions.table", side_effect=fake.table),
        patch("services.tutor_sessions.rpc", side_effect=fake.rpc),
        patch("services.events_service.log_event"),
    ):
        yield fake


def test_a_chat_with_no_greeting_materialises_its_row_and_no_message(store_db):
    """20261206010106: a learning-loop session may be stashed with no greeting
    (a just-ask chat starts on the student's own message); its first turn
    writes the sessions row with its loop document and no assistant row."""
    from services.just_ask import just_ask_state

    db = store_db
    ts.stash_pending("s-chat", {
        "user_id": USER, "mode": "socratic", "topic": "Ask anything", "course_id": "c1",
        "offering_id": "off-1", "use_shared_context": True, "assistant_reply": None,
        "graph_update": {}, "loop": True, "loop_state": just_ask_state(),
    })
    stored = db.store("s-chat")
    assert stored["assistant_reply"] is None and stored["loop_state"] == just_ask_state()
    assert ts.get_pending("s-chat")["assistant_reply"] is None
    assert ts.materialize_stored("s-chat", USER) is True
    (row,) = [s for s in db.rows["sessions"] if s["id"] == "s-chat"]
    assert row["loop_state"] == just_ask_state()
    assert [m for m in db.rows["messages"] if m["session_id"] == "s-chat"] == []
    assert db.store("s-chat") is None
