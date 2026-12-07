"""#117: lazy tutor sessions that survive two API replicas.

With `stateless_tutor_sessions` on, a pending session and its end/delete
tombstone live in `tutor_pending_sessions` (services/tutor_sessions.py), so a
session started on one replica can be continued, ended or deleted on the
other. Each test wipes the process-local store between steps (`_replica_hop`)
to stand in for "the next request landed on the other replica".

The fake below mirrors the three SQL functions of
20261109024225_tutor_pending_sessions.sql (with the loop document of
20261111030007_tutor_pending_loop_state.sql); tests/integration/
test_tutor_pending_sessions_db.py pins the SQL itself against Postgres.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from services import tutor_sessions as ts
from services.encryption import bind, decrypt_if_present
from tests.agent_run_fakes import run_result
from tests.db_fakes import add_async_twins
from tests.split_patches import patch_tutor

#: #117 wave 3: a sync PostgREST call on the event loop raises here. Spec §11.5
#: (learning loop PKG-14b): these drive the legacy /api/learn/* tutor, so they
#: run as kill-switch tests (with the loop on, the routes hand the turn to it).
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")

client = TestClient(app)

USER, OTHER = "user_store", "user_other"
GREETING = "Welcome! What do you know about recursion?"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _match(row: dict, filters: dict) -> bool:
    for col, cond in (filters or {}).items():
        op, _, val = cond.partition(".")
        cur = row.get(col)
        if op == "eq" and (cur is None or str(cur) != val):
            return False
        if op == "is" and val == "null" and cur is not None:
            return False
        if op == "gte" and (cur is None or datetime.fromisoformat(cur) < datetime.fromisoformat(val)):
            return False
    return True


class _FakeDB:
    """tutor_pending_sessions + sessions + messages, and the three functions."""

    def __init__(self):
        self.rows: dict[str, list[dict]] = {
            "tutor_pending_sessions": [], "sessions": [], "messages": [],
        }
        self.rpcs: list[str] = []
        self.touched: set[str] = set()
        self.reads: list[str] = []

    # ── table() ──
    def table(self, name):
        self.touched.add(name)
        rows = self.rows.setdefault(name, [])
        m = MagicMock(name=f"table({name})")

        def select(_cols="*", filters=None, limit=None, **_k):
            self.reads.append(name)
            out = [dict(r) for r in rows if _match(r, filters)]
            return out[:limit] if limit else out

        def update(data, filters=None, **_k):
            hit = [r for r in rows if _match(r, filters)]
            for r in hit:
                r.update(data)
            return [dict(r) for r in hit]

        def _with_defaults(row):
            if name == "sessions":  # the column defaults the table has
                return {"started_at": _now().isoformat(), "ended_at": None, **row}
            return dict(row)

        def insert(row, **_k):
            rows.extend(_with_defaults(r) for r in (row if isinstance(row, list) else [row]))
            return []

        def upsert(row, on_conflict="id", **_k):
            if not any(r.get(on_conflict) == row.get(on_conflict) for r in rows):
                rows.append(_with_defaults(row))
            return []

        def delete(filters=None, **_k):
            gone = [dict(r) for r in rows if _match(r, filters)]  # Prefer: return=representation
            rows[:] = [r for r in rows if not _match(r, filters)]
            return gone

        m.select.side_effect = select
        m.update.side_effect = update
        m.insert.side_effect = insert
        m.upsert.side_effect = upsert
        m.delete.side_effect = delete
        return add_async_twins(m)

    def store(self, sid=None) -> dict | None:
        rows = self.rows["tutor_pending_sessions"]
        return next((r for r in rows if r["session_id"] == sid), None)

    # ── rpc() ──
    def rpc(self, fn, p, **_k):
        self.rpcs.append(fn)
        return getattr(self, fn)(p)

    def stash_tutor_session(self, p):
        rows, now = self.rows["tutor_pending_sessions"], _now()
        rows[:] = [r for r in rows if not (
            (r["state"] == "pending"
             and datetime.fromisoformat(r["stashed_at"]) < now - timedelta(seconds=p["p_ttl_seconds"]))
            or (r["state"] != "pending" and datetime.fromisoformat(r["discarded_at"])
                < now - timedelta(seconds=p["p_tombstone_ttl_seconds"])))]
        pending = sorted((r for r in rows if r["state"] == "pending"),
                         key=lambda r: r["stashed_at"], reverse=True)
        doomed = {r["session_id"] for r in pending[p["p_max_entries"] - 1:]}
        rows[:] = [r for r in rows if r["session_id"] not in doomed]
        # tutor_pending_sessions_pending_shape_check (20261206010106): no
        # greeting only for a learning-loop session
        assert p["p_assistant_reply"] is not None or p.get("p_loop_state") is not None
        rows.append({
            "session_id": p["p_session_id"], "user_id": p["p_user_id"], "state": "pending",
            "mode": p["p_mode"], "topic": p["p_topic"], "course_id": p["p_course_id"],
            "offering_id": p["p_offering_id"], "use_shared_context": p["p_use_shared_context"],
            "assistant_reply": p["p_assistant_reply"], "graph_update": p["p_graph_update"],
            "loop_state": p.get("p_loop_state"),
            "stashed_at": now.isoformat(), "discarded_at": None,
        })
        return True

    def materialize_tutor_session(self, p):
        r, now = self.store(p["p_session_id"]), _now()
        if r is None:
            return [{"outcome": "none"}]
        if r["state"] != "pending":
            fresh = datetime.fromisoformat(r["discarded_at"]) >= now - timedelta(
                seconds=p["p_tombstone_ttl_seconds"])
            ok = r["user_id"] == p["p_user_id"] and fresh
            return [{"outcome": r["state"] if ok else "none"}]
        if datetime.fromisoformat(r["stashed_at"]) < now - timedelta(seconds=p["p_ttl_seconds"]):
            return [{"outcome": "none"}]
        if r["user_id"] != p["p_user_id"]:
            return [{"outcome": "foreign"}]
        if not any(s["id"] == r["session_id"] for s in self.rows["sessions"]):
            self.rows["sessions"].append({
                "id": r["session_id"], "user_id": r["user_id"], "mode": r["mode"],
                "topic": r["topic"], "offering_id": r["offering_id"] or None,
                "loop_state": r.get("loop_state") or {},
                "started_at": now.isoformat(), "ended_at": None,
            })
        if r["assistant_reply"] is not None:  # 20261206010106: a just-ask chat has no greeting
            self.rows["messages"].append({
                "id": f"m-{len(self.rows['messages'])}", "session_id": r["session_id"],
                "role": "assistant", "content": r["assistant_reply"],
                "graph_update_json": r["graph_update"],
                "created_at": p["p_created_at"] or now.isoformat(),
            })
        self.rows["tutor_pending_sessions"].remove(r)
        return [{"outcome": "materialized", "session_mode": r["mode"],
                 "session_topic": r["topic"], "session_offering_id": r["offering_id"]}]

    def claim_tutor_session(self, p):
        """claim_tutor_session: the caller's own live pending row, returned as
        it was and turned into an "ended" tombstone, in one step."""
        r, now = self.store(p["p_session_id"]), _now()
        if not (r and r["user_id"] == p["p_user_id"] and r["state"] == "pending"
                and datetime.fromisoformat(r["stashed_at"]) >= now - timedelta(seconds=p["p_ttl_seconds"])):
            return []
        claimed = dict(r)
        r.update(state="ended", discarded_at=now.isoformat(), mode=None, topic=None,
                 course_id=None, offering_id=None, assistant_reply=None,
                 graph_update=None, loop_state=None)
        return [claimed]

    def discard_tutor_session(self, p):
        r, now = self.store(p["p_session_id"]), _now()
        was = bool(r and r["state"] == "pending" and datetime.fromisoformat(r["stashed_at"])
                   >= now - timedelta(seconds=p["p_ttl_seconds"]))
        if p["p_only_if_pending"] and not was:
            return False
        if r is not None:
            self.rows["tutor_pending_sessions"].remove(r)
        self.rows["tutor_pending_sessions"].append({
            "session_id": p["p_session_id"], "user_id": p["p_user_id"],
            "state": p["p_reason"], "discarded_at": now.isoformat(),
            "stashed_at": now.isoformat(), "mode": None, "topic": None,
            "assistant_reply": None, "graph_update": None, "loop_state": None,
        })
        return was


def _replica_hop():
    """The next request lands on the other replica: no process memory."""
    ts.PENDING_SESSIONS.clear()
    ts._DISCARDED.clear()


@pytest.fixture
def db(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_STATELESS_TUTOR_SESSIONS", "on")
    fake = _FakeDB()

    async def arpc(fn, p, **k):
        return fake.rpc(fn, p, **k)

    agent = MagicMock()
    agent.run = AsyncMock(side_effect=[run_result(GREETING)] + [run_result("A reply.")] * 5)
    _replica_hop()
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
    _replica_hop()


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
    _replica_hop()
    assert _chat(sid).status_code == 200  # the first turn materialises it
    db.rpcs.clear()
    db.reads.clear()
    _replica_hop()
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


# ── a close racing the first turn (claim_pending under the lock) ────────────


def test_a_close_waits_for_a_materialising_first_turn_and_finds_nothing_pending(monkeypatch):
    """Turn first: it holds the materialisation lock while it writes the row and
    only then drops the pending entry. The close's claim_pending waits for it
    and then sees the session as materialised (None)."""
    import threading
    from concurrent.futures import ThreadPoolExecutor
    from concurrent.futures import TimeoutError as FutureTimeout

    monkeypatch.setattr(ts, "stored", lambda: False)
    monkeypatch.setitem(ts.PENDING_SESSIONS, "s-race", {"user_id": "u1", "stashed_at": "now"})
    inside, release = threading.Event(), threading.Event()

    def first_turn():
        with ts.materialization_lock("s-race"):
            inside.set()
            release.wait(5)
            ts.PENDING_SESSIONS.pop("s-race", None)  # the row is written: no longer pending

    # Futures re-raise a thread's exception at .result(), so a failing
    # claim_pending surfaces as itself; release is set whatever happens.
    with ThreadPoolExecutor(max_workers=2) as pool:
        turn = pool.submit(first_turn)
        try:
            assert inside.wait(5)
            close = pool.submit(ts.claim_pending, "s-race", "u1")
            with pytest.raises(FutureTimeout):
                close.result(timeout=0.2)  # still waiting for the turn's lock
        finally:
            release.set()
        turn.result(timeout=5)
        assert close.result(timeout=5) is None
    assert ts.discarded_reason("s-race", "u1") is None, "nothing was ended: the turn won"


def test_a_close_that_wins_makes_a_waiting_first_turn_answer_409_at_materialisation(monkeypatch):
    """Close first, memory mode: a first turn already past its ownership check
    and waiting on the materialisation lock re-checks under it, finds the entry
    gone and the claim's "ended" tombstone, and refuses with 409 — it never
    writes into (or 404s on) the session being closed."""
    import threading
    from concurrent.futures import ThreadPoolExecutor

    from fastapi import HTTPException

    from services.tutor import pending as tutor_pending

    monkeypatch.setattr(ts, "stored", lambda: False)
    monkeypatch.setitem(ts.PENDING_SESSIONS, "s-won", {"user_id": "u1", "topic": "T"})
    turn_started = threading.Event()
    real_lock = ts.materialization_lock

    def lock_announcing_the_turn(session_id):
        turn_started.set()
        return real_lock(session_id)

    with ThreadPoolExecutor(max_workers=1) as pool:
        with real_lock("s-won"):  # the close holds the lock first...
            monkeypatch.setattr(tutor_pending, "materialization_lock", lock_announcing_the_turn)
            turn = pool.submit(tutor_pending._consume_pending, "s-won", "u1")
            assert turn_started.wait(5), "the turn reached its locked re-check"
            # ...and claims under it, exactly as claim_pending does.
            assert ts.discard_pending("s-won", user_id="u1", reason="ended") == {"user_id": "u1", "topic": "T"}
        with pytest.raises(HTTPException) as exc:
            turn.result(timeout=5)
    assert exc.value.status_code == 409


def test_a_close_that_wins_leaves_a_tombstone_until_its_row_is_stored(monkeypatch):
    """Close first: the claim takes the payload and leaves the "ended"
    tombstone; a later first turn answers 409. Once the close has stored the
    row, release_claim_tombstone drops it — the row's close is the guard."""
    from fastapi import HTTPException

    from services.tutor import pending as tutor_pending

    monkeypatch.setattr(ts, "stored", lambda: False)
    monkeypatch.setitem(ts.PENDING_SESSIONS, "s-won", {"user_id": "u1", "topic": "T"})

    assert ts.claim_pending("s-won", "u1") == {"user_id": "u1", "topic": "T"}
    assert "s-won" not in ts.PENDING_SESSIONS
    assert ts.discarded_reason("s-won", "u1") == "ended"
    with pytest.raises(HTTPException) as exc:
        tutor_pending._consume_pending("s-won", "u1")
    assert exc.value.status_code == 409
    assert ts.claim_pending("s-won", "u1") is None, "a second close finds nothing pending"

    ts.release_claim_tombstone("s-won", "u1")
    assert ts.discarded_reason("s-won", "u1") is None








def test_claim_pending_refuses_another_students_session(monkeypatch):
    from fastapi import HTTPException

    monkeypatch.setattr(ts, "stored", lambda: False)
    monkeypatch.setitem(ts.PENDING_SESSIONS, "s-other", {"user_id": "u2"})
    with pytest.raises(HTTPException) as exc:
        ts.claim_pending("s-other", "u1")
    assert exc.value.status_code == 404
    assert "s-other" in ts.PENDING_SESSIONS and ts.discarded_reason("s-other") is None


# ── Tutor hierarchy: a just-ask chat starts with no greeting ────────────────


@pytest.fixture
def store_db(monkeypatch):
    """The table-held store alone (`stateless_tutor_sessions` on), over _FakeDB."""
    monkeypatch.setenv("SAPLING_FLAG_STATELESS_TUTOR_SESSIONS", "on")
    fake = _FakeDB()
    _replica_hop()
    with (
        patch("services.tutor_sessions.table", side_effect=fake.table),
        patch("services.tutor_sessions.rpc", side_effect=fake.rpc),
        patch("services.events_service.log_event"),
    ):
        yield fake
    _replica_hop()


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
    _replica_hop()
    assert ts.materialize_stored("s-chat", USER) is True
    (row,) = [s for s in db.rows["sessions"] if s["id"] == "s-chat"]
    assert row["loop_state"] == just_ask_state()
    assert [m for m in db.rows["messages"] if m["session_id"] == "s-chat"] == []
    assert db.store("s-chat") is None
