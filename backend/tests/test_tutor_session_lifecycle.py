"""Tutor session lifecycle (#761): pending -> live -> ended, plus discards.

Pins the state machine routes/learn.py + services/tutor_sessions.py enforce:

* /end-session closes a session at most once (conditional on
  ``ended_at IS NULL``); only the closing call awards XP, emits
  ``session.ended`` and runs the session_* achievements. A repeat returns
  the stored summary and changes nothing.
* Turns (/chat, /chat/stream, /action, /mode-switch) on an ended session
  answer 409 with the typed code ``SESSION_ENDED``.
* /mode-switch persists ``sessions.mode``.
* PENDING_SESSIONS is bounded (TTL + size cap) and a discard leaves a
  tombstone, so a turn racing end/delete gets 409/404 instead of writing
  messages for a session row that will never exist.
* A ``turn_id`` makes a turn's writes idempotent and lets a re-send of an
  already-persisted turn replay instead of running twice.
"""
from __future__ import annotations

import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

import routes.learn as learn
from main import app
from services import tutor_sessions
from tests.agent_run_fakes import run_result
from tests.db_fakes import with_async_twins
from tests.split_patches import patch_tutor

#: #117 wave 3: a sync PostgREST call on the event loop raises here.
pytestmark = pytest.mark.usefixtures("no_sync_db_on_loop")


client = TestClient(app)

USER = "user_life"
SESSION = "sess-life"
STARTED = "2026-01-01T10:00:00+00:00"
ENDED = "2026-01-01T10:45:00+00:00"


class _Tables:
    """Hermetic table() factory with a mutable sessions row."""

    def __init__(self, *, ended_at=None, row=True, close_wins=True, summary_json=None):
        self.row = (
            {
                "id": SESSION, "user_id": USER, "offering_id": None,
                "topic": "Recursion", "mode": "socratic",
                "started_at": STARTED, "ended_at": ended_at,
                "summary_json": summary_json,
            }
            if row else None
        )
        self.close_wins = close_wins
        self.message_rows: list[dict] = []
        self.mocks: dict[str, MagicMock] = {}

    def __call__(self, name):
        if name in self.mocks:
            return self.mocks[name]
        m = MagicMock(name=f"table({name})")
        if name == "sessions":
            m.select.side_effect = lambda *a, **k: [dict(self.row)] if self.row else []

            def update(data, filters, **_k):
                if "ended_at" in data:
                    return [{"id": SESSION}] if self.close_wins else []
                return [{"id": SESSION}]

            m.update.side_effect = update
        elif name == "messages":
            m.select.side_effect = lambda *a, **k: list(self.message_rows)
        else:
            m.select.return_value = []
        for meth in ("insert", "upsert", "delete"):
            getattr(m, meth).return_value = []
        self.mocks[name] = m
        return m

    def called(self, name: str, method: str) -> bool:
        m = self.mocks.get(name)
        return bool(m and getattr(m, method).called)


@pytest.fixture
def h():
    tables = _Tables()
    agent = MagicMock()
    agent.run = AsyncMock(return_value=run_result("A tutor reply."))
    with (
        # These routes are the learning loop's kill-switch path (spec §11.6): the
        # loop owns them while the gate is on, so the legacy lifecycle under test
        # runs with it off. The gate is read in the route (owner decision 00).
        patch("routes.learn.learning_loop_for_request", return_value=False),
        patch_tutor("table", side_effect=with_async_twins(lambda n: tables(n))),
        patch_tutor("agent_for_mode", return_value=agent),
        patch_tutor("get_display_name", return_value="Life Student"),
        patch("services.events_service.log_event") as log_event,
        patch_tutor("award_xp_safe") as award,
        patch_tutor("touch_streak_safe") as streak,
        patch_tutor("offering_course_id", return_value=""),
        patch("services.achievement_service.check_achievements", return_value=[]) as ach,
    ):
        yield {
            "tables": tables, "agent": agent, "log_event": log_event,
            "award": award, "streak": streak, "ach": ach,
        }
    learn.PENDING_SESSIONS.pop(SESSION, None)


def _end():
    return client.post("/api/learn/end-session", json={"session_id": SESSION, "user_id": USER})


def _events(h, name):
    return [c for c in h["log_event"].call_args_list if c.args and c.args[0] == name]


# ── end-session: at most one close ───────────────────────────────────────────









# ── turns on an ended session → 409 SESSION_ENDED ────────────────────────────

TURNS = [
    ("chat", "/api/learn/chat", {"message": "hi"}),
    ("chat_stream", "/api/learn/chat/stream", {"message": "hi"}),
    ("action", "/api/learn/action", {"action_type": "hint"}),
    ("mode_switch", "/api/learn/mode-switch", {"new_mode": "expository"}),
]




# ── mode-switch persists the mode ────────────────────────────────────────────





# ── PENDING_SESSIONS bounds ─────────────────────────────────────────────────

@pytest.fixture
def clean_pending():
    saved = dict(tutor_sessions.PENDING_SESSIONS)
    tutor_sessions.PENDING_SESSIONS.clear()
    yield tutor_sessions.PENDING_SESSIONS
    tutor_sessions.PENDING_SESSIONS.clear()
    tutor_sessions.PENDING_SESSIONS.update(saved)


def test_pending_entries_expire_after_the_ttl(clean_pending, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(tutor_sessions, "_now", lambda: clock[0])
    tutor_sessions.stash_pending("old", {"user_id": "u"})
    clock[0] += tutor_sessions.PENDING_TTL_SECONDS + 1
    tutor_sessions.stash_pending("new", {"user_id": "u"})
    assert list(clean_pending) == ["new"]


def test_pending_entries_are_capped_oldest_first(clean_pending, monkeypatch):
    monkeypatch.setattr(tutor_sessions, "PENDING_MAX_ENTRIES", 3)
    for sid in ("a", "b", "c", "d", "e"):
        tutor_sessions.stash_pending(sid, {"user_id": "u"})
    assert list(clean_pending) == ["c", "d", "e"]


def test_tombstones_expire(monkeypatch):
    clock = [5000.0]
    monkeypatch.setattr(tutor_sessions, "_now", lambda: clock[0])
    tutor_sessions.discard_pending("gone", user_id="u", reason="deleted")
    assert tutor_sessions.discarded_reason("gone", "u") == "deleted"
    assert tutor_sessions.discarded_reason("gone", "someone-else") is None
    clock[0] += tutor_sessions.DISCARD_TOMBSTONE_TTL_SECONDS + 1
    assert tutor_sessions.discarded_reason("gone", "u") is None


# ── a turn racing end/delete of a pending session ───────────────────────────





# ── turn ids: idempotent writes, replay of a persisted turn ─────────────────

TURN = "turn-0001-abcd"




def test_turn_message_ids_are_session_scoped():
    assert learn._turn_message_id("s1", TURN, "user") != learn._turn_message_id("s2", TURN, "user")










# ── partial persistence on the stream ───────────────────────────────────────

def _stream_with_failing_assistant_write(h, body_extra):
    h["tables"].mocks.pop("messages", None)
    msgs = h["tables"]("messages")

    def fail_assistant(row, *a, **k):
        if row["role"] == "assistant":
            raise RuntimeError("db write failed")
        return []

    msgs.insert.side_effect = fail_assistant
    msgs.upsert.side_effect = fail_assistant

    async def fake_run_stream_events(*_a, **_k):
        from pydantic_ai.messages import PartStartEvent, TextPart
        yield PartStartEvent(index=0, part=TextPart(content="Streamed reply."))

    h["agent"].run_stream_events = fake_run_stream_events
    r = client.post("/api/learn/chat/stream", json={
        "session_id": SESSION, "user_id": USER, "message": "hi", **body_extra,
    })
    assert r.status_code == 200, r.text
    events = [
        json.loads(line[len("data:"):].strip())
        for line in r.text.splitlines() if line.startswith("data:")
    ]
    assert events[-1]["type"] == "error", events
    return events[-1]








# ── error envelope ──────────────────────────────────────────────────────────

def test_error_content_adds_the_error_object_only_for_coded_non_quiz_errors():
    from services.quiz.errors import error_content
    assert error_content("/api/learn/chat", 404, "Session not found", "rid") == {
        "detail": "Session not found", "request_id": "rid",
    }
    assert error_content(
        "/api/learn/chat", 409, "ended", "rid", code="SESSION_ENDED",
    ) == {
        "detail": "ended", "request_id": "rid",
        "error": {"code": "SESSION_ENDED", "message": "ended", "request_id": "rid"},
    }


