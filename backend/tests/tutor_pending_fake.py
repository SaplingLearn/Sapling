"""An in-memory stand-in for the ``tutor_pending_sessions`` store (Trov 199).

services/tutor_sessions.py keeps every pending tutor/loop session and every
end/delete tombstone in the service-only ``tutor_pending_sessions`` table,
reached through a handful of private seams (``_store_row`` /
``_astore_row`` / ``_store_stash`` / ``_store_discard`` / ``_store_rename`` /
``_store_claim`` / ``_store_release`` and ``materialize_stored`` /
``amaterialize_stored``). The hermetic suite has no database, so the autouse
``_tutor_pending_store`` fixture in conftest.py replaces those seams with
:class:`FakePendingStore`, which follows the SQL functions' rules
(migration 20261206174653_learning_system.sql) over two module-level dicts:

* :data:`PENDING_SESSIONS` -- session id -> the payload start-session
  stashed (the memory shape ``stash_pending`` is handed). A test seeds a
  pending session by writing it here and reads one back the same way, as it
  did when the app kept these in process memory;
* :data:`DISCARDED` -- session id -> (user id, "ended" | "deleted"), the
  tombstones.

Materialisation writes what ``materialize_tutor_session`` writes (the
``sessions`` row and the greeting) through the tutor's own ``table`` /
``save_message_sync``, so a test's ``patch_tutor("table", ...)`` sees those
writes. TTLs are not modelled: a test of expiry or eviction belongs to the
SQL (tests/integration/test_loop_pending_sessions_db.py).

A test of the real seams (tests/test_tutor_sessions_store.py) asks for the
``tutor_store_db`` fixture and fakes the rpc/table itself.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone

#: session id -> pending payload (the shape `stash_pending` is handed).
PENDING_SESSIONS: dict[str, dict] = {}
#: session id -> (user id, reason), reason "ended" | "deleted".
DISCARDED: dict[str, tuple[str, str]] = {}


def reset() -> None:
    PENDING_SESSIONS.clear()
    DISCARDED.clear()


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class FakePendingStore:
    """The store seams of services/tutor_sessions.py over the two dicts."""

    def __init__(self, ts):
        self.ts = ts

    # ── reads ────────────────────────────────────────────────────────────

    def _row(self, session_id: str) -> dict | None:
        from services.encryption import bind, encrypt_if_present

        pending = PENDING_SESSIONS.get(session_id)
        if pending is not None:
            row = {
                "session_id": session_id,
                "user_id": pending.get("user_id"),
                "state": "pending",
                "mode": pending.get("mode"),
                "topic": pending.get("topic"),
                "course_id": pending.get("course_id"),
                "offering_id": pending.get("offering_id"),
                "use_shared_context": pending.get("use_shared_context", True),
                "stashed_at": _iso_now(),
                "discarded_at": None,
                "loop_state": (
                    dict(pending.get("loop_state") or {})
                    if pending.get("loop") or pending.get("loop_state") else None
                ),
            }
            row["assistant_reply"] = encrypt_if_present(
                pending.get("assistant_reply"),
                bind=bind("tutor_pending_sessions", "assistant_reply", row),
            )
            return row
        tomb = DISCARDED.get(session_id)
        if tomb is not None:
            return {"session_id": session_id, "user_id": tomb[0], "state": tomb[1],
                    "discarded_at": _iso_now(), "stashed_at": None}
        return None

    def store_row(self, session_id: str) -> dict | None:
        return self._row(session_id)

    async def astore_row(self, session_id: str) -> dict | None:
        return self._row(session_id)

    # ── writes (each one SQL function's rule) ────────────────────────────

    def stash(self, session_id: str, payload: dict) -> None:
        DISCARDED.pop(session_id, None)
        PENDING_SESSIONS[session_id] = dict(payload)

    def discard(self, session_id: str, user_id: str, reason: str, *, only_if_pending: bool) -> bool:
        was = session_id in PENDING_SESSIONS
        if only_if_pending and not was:
            return False
        PENDING_SESSIONS.pop(session_id, None)
        DISCARDED[session_id] = (user_id, reason)
        return was

    def rename(self, session_id: str, topic: str) -> bool:
        pending = PENDING_SESSIONS.get(session_id)
        if pending is None:
            return False
        pending["topic"] = topic
        return True

    def claim(self, session_id: str, user_id: str) -> dict | None:
        pending = PENDING_SESSIONS.get(session_id)
        if pending is None or pending.get("user_id") != user_id:
            return None
        payload = self.ts._payload(self._row(session_id))
        PENDING_SESSIONS.pop(session_id, None)
        DISCARDED[session_id] = (user_id, "ended")
        return payload

    def release(self, session_id: str, user_id: str) -> None:
        if DISCARDED.get(session_id) == (user_id, "ended"):
            del DISCARDED[session_id]

    def materialize(self, session_id: str, user_id: str) -> bool:
        """``materialize_tutor_session``: the outcome, then the shared
        ``_materialized`` (409/404, the session.started event)."""
        tomb = DISCARDED.get(session_id)
        pending = PENDING_SESSIONS.get(session_id)
        if pending is None:
            outcome = tomb[1] if tomb is not None and tomb[0] == user_id else "none"
            return self.ts._materialized([{"outcome": outcome}], session_id, user_id)
        if pending.get("user_id") != user_id:
            return self.ts._materialized([{"outcome": "foreign"}], session_id, user_id)
        self._write_rows(session_id, user_id, pending)
        PENDING_SESSIONS.pop(session_id, None)
        return self.ts._materialized([{
            "outcome": "materialized",
            "session_mode": pending.get("mode"),
            "session_topic": pending.get("topic"),
            "session_offering_id": pending.get("offering_id"),
        }], session_id, user_id)

    async def amaterialize(self, session_id: str, user_id: str) -> bool:
        return await asyncio.to_thread(self.materialize, session_id, user_id)

    @staticmethod
    def _write_rows(session_id: str, user_id: str, pending: dict) -> None:
        """The two INSERTs of ``materialize_tutor_session``, through the
        tutor's seams so a test's table mock records them."""
        from db.scope import service_scope
        from services.tutor import messages, sessions

        row = {"id": session_id, "user_id": user_id,
               "mode": pending.get("mode"), "topic": pending.get("topic")}
        if pending.get("offering_id"):
            row["offering_id"] = pending["offering_id"]
        if pending.get("loop_state"):
            row["loop_state"] = pending["loop_state"]
        with service_scope():
            sessions.table("sessions").upsert(row, on_conflict="id", ignore_duplicates=True)
        if pending.get("assistant_reply"):
            messages.save_message_sync(session_id, "assistant", pending["assistant_reply"],
                                       pending.get("graph_update"))

    def install(self, monkeypatch) -> None:
        ts = self.ts
        monkeypatch.setattr(ts, "_store_row", self.store_row)
        monkeypatch.setattr(ts, "_astore_row", self.astore_row)
        monkeypatch.setattr(ts, "_store_stash", self.stash)
        monkeypatch.setattr(ts, "_store_discard", self.discard)
        monkeypatch.setattr(ts, "_store_rename", self.rename)
        monkeypatch.setattr(ts, "_store_claim", self.claim)
        monkeypatch.setattr(ts, "_store_release", self.release)
        monkeypatch.setattr(ts, "materialize_stored", self.materialize)
        monkeypatch.setattr(ts, "amaterialize_stored", self.amaterialize)
