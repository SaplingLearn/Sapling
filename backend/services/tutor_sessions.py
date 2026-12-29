"""Who owns a tutor session.

`require_self(body.user_id)` only proves the caller IS `body.user_id`; it
says nothing about a `session_id` in the same request. Any route that
takes a tutor session id from the client answers "is this the caller's
session?" here, before it reads, decrypts or writes anything keyed on it.

The pending store lives here (not in routes/learn.py) so non-tutor routes
can apply the same rule without importing a router module. A session is
pending between start-session and the first chat turn: it has no
`sessions` row yet, only a ``tutor_pending_sessions`` row saying who started
it.

Lifecycle (#761):

    pending --first turn--> live (row, ended_at NULL) --end--> ended
       |                                                  (ended_at set;
       +--end / delete / TTL / size cap--> gone            turns -> 409)

A pending entry is bounded in time and count (the store's TTL and cap): it
holds a greeting, and a session nobody chats in must not live forever. A
discard (end-session or delete) leaves a short-lived tombstone, so a turn that
passed its ownership check just before the discard answers 409/404 instead of
carrying on as if the session row existed.

Every replica shares the store (#117; the ``stateless_tutor_sessions``
rollout flag graduated, Trov ticket 199): pending sessions and tombstones live
in the service-only ``tutor_pending_sessions`` table (migration
20261109024225_tutor_pending_sessions.sql), so a session started on one
replica can be continued, ended or deleted on another. The first turn
materialises in ONE transaction (``materialize_tutor_session``) and a discard
is one atomic call (``discard_tutor_session``).

Learning-loop sessions (routes/learn_loop.py) use the same store: their
pending payload also carries the loop document the session starts with
(``loop_state``, the ``sessions.loop_state`` format; migration
20261111030007_tutor_pending_loop_state.sql), which materialisation writes
onto the row. The loop's first write materialises through
``services/tutor/pending.py::_consume_pending`` (``materialize_tutor_session``)
and its close of a never-answered session claims the payload with
:func:`claim_pending`.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from db.async_connection import arpc
from db.connection import rpc, table
from db.scope import runs_as_service
from services.encryption import bind, decrypt_if_present, encrypt_if_present
from services.session_modes import NOT_REVIEW, REVIEW_MODE

SESSION_NOT_FOUND = "Session not found"

#: A pending session nobody chatted in for this long is dropped on the next
#: stash. Long enough for a tab left open over a lecture; short enough that a
#: greeting doesn't sit in the store forever.
PENDING_TTL_SECONDS = 12 * 60 * 60
#: Hard cap on pending entries (and on tombstones); oldest go first.
PENDING_MAX_ENTRIES = 2000
#: How long a discard is remembered. Covers any turn already in flight (an
#: agent turn is bounded well under this) without growing without bound.
DISCARD_TOMBSTONE_TTL_SECONDS = 10 * 60

#: The typed code a turn on an ended session answers with (409). It rides the
#: error body as ``error.code`` (services/quiz/errors.py::error_content), which
#: the frontend's ``ApiError.code`` already reads.
SESSION_ENDED_CODE = "SESSION_ENDED"
SESSION_ENDED_MESSAGE = (
    "This tutoring session has ended. Start a new session to keep learning."
)

# ── The Postgres store ──────────────────────────────────────────────────────

STORE_TABLE = "tutor_pending_sessions"
_STORE_COLS = (
    "session_id,user_id,state,mode,topic,course_id,offering_id,"
    "use_shared_context,assistant_reply,stashed_at,discarded_at,loop_state"
)


def _within(ts: str | None, seconds: int) -> bool:
    """Whether the stored timestamp ``ts`` is less than ``seconds`` old."""
    if not ts:
        return False
    at = datetime.fromisoformat(ts)
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    return at >= datetime.now(timezone.utc) - timedelta(seconds=seconds)


def _view(row: dict | None, user_id: str | None = None) -> tuple[dict | None, str | None]:
    """(live pending payload, live tombstone reason for ``user_id``) of a
    store row; an expired pending row or tombstone reads as absent."""
    if not row:
        return None, None
    if row.get("state") == "pending":
        if not _within(row.get("stashed_at"), PENDING_TTL_SECONDS):
            return None, None
        return _payload(row), None
    if not _within(row.get("discarded_at"), DISCARD_TOMBSTONE_TTL_SECONDS):
        return None, None
    if user_id is not None and row.get("user_id") != user_id:
        return None, None
    return None, row.get("state")


def _payload(row: dict) -> dict:
    """The memory-shaped payload of a pending store row (no liveness check:
    `_view` decides that from the app clock; `_store_claim` takes the RPC's
    word, decided on the database clock)."""
    payload = {
        "user_id": row.get("user_id"),
        "mode": row.get("mode"),
        "topic": row.get("topic"),
        "course_id": row.get("course_id"),
        "offering_id": row.get("offering_id"),
        "use_shared_context": row.get("use_shared_context"),
        # Sealed for messages.content (the materialisation copies it there).
        "assistant_reply": decrypt_if_present(
            row.get("assistant_reply"),
            bind=bind("tutor_pending_sessions", "assistant_reply", row),
        ),
    }
    # A learning-loop session (stored with a document, `{}` when it starts
    # empty) reads back as the memory payload it was stashed from. Its
    # ciphertexts (a goal's text) are bound to the session id, which the
    # materialised `sessions` row keeps (encryption.nested_bind).
    loop_state = row.get("loop_state")
    if loop_state is not None:
        payload["loop"] = True
        if loop_state:
            payload["loop_state"] = loop_state
    return payload


@runs_as_service  # tutor_pending_sessions is service-only (RLS bucket E)
def _store_row(session_id: str) -> dict | None:
    rows = table(STORE_TABLE).select(
        _STORE_COLS, filters={"session_id": f"eq.{session_id}"}, limit=1
    )
    return rows[0] if rows else None


@runs_as_service
async def _astore_row(session_id: str) -> dict | None:
    rows = await table(STORE_TABLE).aselect(
        _STORE_COLS, filters={"session_id": f"eq.{session_id}"}, limit=1
    )
    return rows[0] if rows else None


def _stash_params(session_id: str, payload: dict) -> dict:
    return {
        "p_session_id": session_id,
        "p_user_id": payload["user_id"],
        "p_mode": payload["mode"],
        "p_topic": payload["topic"],
        "p_course_id": payload.get("course_id"),
        "p_offering_id": payload.get("offering_id"),
        "p_use_shared_context": bool(payload.get("use_shared_context", True)),
        # The messages.content format: materialisation copies it as is.
        # Bound to messages.content of this session (the AAD key is the
        # session id, which the SQL copy keeps), so the copied value opens there.
        "p_assistant_reply": encrypt_if_present(
            payload["assistant_reply"], bind=bind("messages", "content", session_id),
        ),
        "p_graph_update": payload.get("graph_update") or None,
        # A learning-loop session's starting document (sessions.loop_state's
        # format: the goal text inside is already encrypted); NULL for a tutor
        # session, {} for a loop session that starts empty.
        "p_loop_state": (
            dict(payload.get("loop_state") or {}) if payload.get("loop") else None
        ),
        "p_ttl_seconds": PENDING_TTL_SECONDS,
        "p_tombstone_ttl_seconds": DISCARD_TOMBSTONE_TTL_SECONDS,
        "p_max_entries": PENDING_MAX_ENTRIES,
    }


@runs_as_service
def _store_stash(session_id: str, payload: dict) -> None:
    rpc("stash_tutor_session", _stash_params(session_id, payload))


@runs_as_service
def _store_discard(session_id: str, user_id: str, reason: str, *, only_if_pending: bool) -> bool:
    out = rpc("discard_tutor_session", {
        "p_session_id": session_id,
        "p_user_id": user_id,
        "p_reason": reason,
        "p_only_if_pending": only_if_pending,
        "p_ttl_seconds": PENDING_TTL_SECONDS,
    })
    return bool(out[0] if isinstance(out, list) and out else out)


@runs_as_service
def _store_rename(session_id: str, topic: str) -> bool:
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=PENDING_TTL_SECONDS)
    return bool(table(STORE_TABLE).update(
        {"topic": topic},
        filters={
            "session_id": f"eq.{session_id}",
            "state": "eq.pending",
            "stashed_at": f"gte.{cutoff.isoformat()}",
        },
    ))


def _materialize_params(session_id: str, user_id: str) -> dict:
    return {
        "p_session_id": session_id,
        "p_user_id": user_id,
        "p_ttl_seconds": PENDING_TTL_SECONDS,
        "p_tombstone_ttl_seconds": DISCARD_TOMBSTONE_TTL_SECONDS,
        # The greeting's created_at, on the app clock the turn's own rows
        # use (routes/learn.py::_message_row), so it always sorts first.
        "p_created_at": datetime.now(timezone.utc).isoformat(),
    }


@runs_as_service
async def amaterialize_stored(session_id: str, user_id: str) -> bool:
    """The first turn of a pending session, in one call.

    True when THIS call wrote the ``sessions`` row and the greeting (it logs
    ``session.started``); False when the session is not pending (never was,
    expired, or another turn materialised it first). Raises 409
    SESSION_ENDED / 404 for the caller's ended / deleted tombstone, and 404
    for another student's pending session.
    """
    rows = await arpc("materialize_tutor_session", _materialize_params(session_id, user_id))
    return _materialized(rows, session_id, user_id)


@runs_as_service
def materialize_stored(session_id: str, user_id: str) -> bool:
    """:func:`amaterialize_stored` for threadpool callers (the learning loop's
    sync routes and ``_consume_pending``)."""
    rows = rpc("materialize_tutor_session", _materialize_params(session_id, user_id))
    return _materialized(rows, session_id, user_id)


def _materialized(rows, session_id: str, user_id: str) -> bool:
    from services import events_service

    row = rows[0] if isinstance(rows, list) and rows else {}
    outcome = row.get("outcome")
    if outcome == "ended":
        raise session_ended_error()
    if outcome in ("deleted", "foreign"):
        raise HTTPException(status_code=404, detail=SESSION_NOT_FOUND)
    if outcome != "materialized":
        return False
    # #117: session.started once the lazy row materialises; the topic is free
    # text -> content= (fingerprint only), as in routes/learn._consume_pending.
    events_service.log_event(
        "session.started",
        category="usage",
        user_id=user_id,
        payload={
            "session_id": session_id,
            "mode": row.get("session_mode"),
            "offering_id": row.get("session_offering_id"),
        },
        content=row.get("session_topic"),
    )
    return True


# ── The store API ───────────────────────────────────────────────────────────

def get_pending(session_id: str | None) -> dict | None:
    """``session_id``'s live pending payload, or None."""
    return _view(_store_row(session_id))[0] if session_id else None


async def aget_pending(session_id: str | None) -> dict | None:
    """:func:`get_pending` over the async seam."""
    return _view(await _astore_row(session_id))[0] if session_id else None


def row_may_exist(pending: dict | None) -> bool:
    """True when the session has (or may have) a ``sessions`` row: it is not
    pending (a pending row in the store never has one; materialisation
    writes the row and drops the pending one in one transaction)."""
    return pending is None


def discard_if_pending(
    session_id: str, *, user_id: str, reason: str, always: bool = False
) -> dict | None:
    """End or delete a session's pending state; returns the popped pending
    payload, or None if it was not pending. ``always`` leaves the tombstone
    even for a session that is not pending (delete: a turn already past its
    ownership check must not write into the deleted row). A popped payload
    without ``row_may_exist`` means there is no ``sessions`` row to act on.
    """
    # Atomic in the table; a pending row there never has a sessions row.
    was = _store_discard(session_id, user_id, reason, only_if_pending=not always)
    return {} if was else None


def rename_pending(session_id: str, topic: str) -> bool:
    """Rename a pending session's stored topic, for the row a later
    materialisation writes. True when that is all there is to rename (no
    ``sessions`` row can exist yet); False to rename the real row."""
    return _store_rename(session_id, topic)


@runs_as_service
def _store_claim(session_id: str, user_id: str) -> dict | None:
    """The caller's own live pending row's payload, the row turned into an
    "ended" tombstone in the same locked statement (claim_tutor_session); None
    when there is none to claim."""
    out = rpc("claim_tutor_session", {
        "p_session_id": session_id,
        "p_user_id": user_id,
        "p_ttl_seconds": PENDING_TTL_SECONDS,
    })
    rows = out if isinstance(out, list) else ([out] if out else [])
    # The RPC returned the row only because, under its lock and on the
    # DATABASE clock, it was this caller's live pending row, and it has
    # already tombstoned it: trust that. Re-checking `stashed_at` against this
    # process's clock (`_view`) could call a just-claimed row expired at the
    # TTL's edge and 404 the close of a real session.
    return _payload(rows[0]) if rows else None


@runs_as_service
def _store_release(session_id: str, user_id: str) -> None:
    table(STORE_TABLE).delete({
        "session_id": f"eq.{session_id}",
        "user_id": f"eq.{user_id}",
        "state": "eq.ended",
    })


def claim_pending(session_id: str, user_id: str) -> dict | None:
    """Take ``session_id``'s pending payload away for good, without
    materialising it (the learning loop's close of a session nobody answered
    in: its row is written by the close itself). None when the session is not
    pending; 404 when it is another student's.

    The claim leaves an ``"ended"`` tombstone, as an end-session discard does,
    covering the window until the close has written the row
    (:func:`release_claim_tombstone`, after which the stored close is the
    durable guard: the loop refuses every turn on a closed session). So either
    order of a close racing the session's first turn is safe: a turn that
    materialises first wins the row, and the close then finds nothing pending
    and acts on the row; a
    close that wins tombstones it, and the turn — even one already past its
    ownership check — answers 409 (ended) instead of writing into, or 404ing
    on, a session whose row does not exist yet. The store takes the payload
    and leaves the tombstone in one locked statement."""
    claimed = _store_claim(session_id, user_id)
    if claimed is None and (other := _view(_store_row(session_id))[0]) is not None:
        if other.get("user_id") != user_id:
            raise HTTPException(status_code=404, detail=SESSION_NOT_FOUND)
    return claimed


def release_claim_tombstone(session_id: str, user_id: str) -> None:
    """Drop the tombstone :func:`claim_pending` left, once the close has
    stored the session's row (its close, phase ``close``): from then on the
    row is the guard, not a 10-minute tombstone that would refuse, then later
    allow, the same turns depending on the clock."""
    _store_release(session_id, user_id)


def stash_pending(session_id: str, payload: dict) -> None:
    """Record a freshly started session as pending. The store enforces the
    bounds: expired entries (older than ``PENDING_TTL_SECONDS``) are dropped,
    then the oldest are evicted until there is room under
    ``PENDING_MAX_ENTRIES``. An evicted session answers 404 on its first
    turn, like any unknown id."""
    _store_stash(session_id, payload)


def discarded_reason(session_id: str | None, user_id: str | None = None) -> str | None:
    """``"ended"`` / ``"deleted"`` if ``session_id`` was discarded within the
    tombstone TTL (by ``user_id``, when one is given), else None."""
    if not session_id:
        return None
    return _view(_store_row(session_id), user_id)[1]


async def adiscarded_reason(session_id: str | None, user_id: str | None = None) -> str | None:
    """:func:`discarded_reason` over the async seam."""
    if not session_id:
        return None
    return _view(await _astore_row(session_id), user_id)[1]


def session_ended_error() -> HTTPException:
    """The one 409 for a turn on an ended session (code SESSION_ENDED)."""
    exc = HTTPException(status_code=409, detail=SESSION_ENDED_MESSAGE)
    exc.code = SESSION_ENDED_CODE  # main.py's handler puts it in the body
    return exc


def _raise_for(reason: str | None) -> None:
    if reason == "ended":
        raise session_ended_error()
    if reason is not None:
        raise HTTPException(status_code=404, detail=SESSION_NOT_FOUND)


def raise_if_discarded(session_id: str | None, user_id: str | None = None) -> None:
    """409 SESSION_ENDED for an ended discard, 404 for a deleted one."""
    _raise_for(discarded_reason(session_id, user_id))


async def araise_if_discarded(session_id: str | None, user_id: str | None = None) -> None:
    """:func:`raise_if_discarded` for event-loop callers (#117 wave 3)."""
    _raise_for(await adiscarded_reason(session_id, user_id))


async def aowned_live_row(session_id: str, user_id: str) -> bool:
    """The learning loop's split turn entry
    (services/tutor/pending.py::_require_turn_session, spec §13 A149): True
    when the session has a `sessions` row, after a 404 unless it is
    `user_id`'s; False when it has none (the caller then checks the store).
    Never materialises and never answers the ended 409 (the turn's open does,
    after the loop hand-off)."""
    rows = await table("sessions").aselect(
        "user_id", filters={"id": f"eq.{session_id}", **NOT_REVIEW}, limit=1
    )
    if not rows:
        return False
    if not _row_owned_by(rows, user_id):
        raise HTTPException(status_code=404, detail=SESSION_NOT_FOUND)
    return True


def session_owned_by(
    session_id: str | None, user_id: str | None, *, allow_pending: bool = True
) -> bool:
    """True only if ``session_id`` is ``user_id``'s tutor session.

    A pending session counts only when the store recorded the same user, and only with ``allow_pending`` (a caller that needs a real
    ``sessions`` row, e.g. for a foreign key, passes False). A NULL owner
    or an empty caller id never matches.
    """
    if not session_id or not user_id:
        return False
    pending = get_pending(session_id)
    if pending is not None:
        # a daily review session is never a tutor session (learning loop A73)
        return allow_pending and pending.get("user_id") == user_id and pending.get("mode") != REVIEW_MODE
    return _row_owned_by(table("sessions").select(
        "user_id", filters={"id": f"eq.{session_id}", **NOT_REVIEW}, limit=1
    ), user_id)


def _row_owned_by(rows: list, user_id: str) -> bool:
    owner = rows[0].get("user_id") if rows else None
    return bool(owner) and owner == user_id


async def asession_owned_by(
    session_id: str | None, user_id: str | None, *, allow_pending: bool = True
) -> bool:
    """:func:`session_owned_by` over the async seam (#117 wave 3)."""
    if not session_id or not user_id:
        return False
    pending = await aget_pending(session_id)
    if pending is not None:
        # a daily review session is never a tutor session (learning loop A73)
        return allow_pending and pending.get("user_id") == user_id and pending.get("mode") != REVIEW_MODE
    return _row_owned_by(await table("sessions").aselect(
        "user_id", filters={"id": f"eq.{session_id}", **NOT_REVIEW}, limit=1
    ), user_id)


def require_session_owner(
    session_id: str | None, user_id: str | None, *, allow_pending: bool = True
) -> None:
    """404 unless ``session_id`` is ``user_id``'s tutor session.

    Missing and foreign sessions answer the same 404, never 403, so session
    ids can't be probed.
    """
    if not session_owned_by(session_id, user_id, allow_pending=allow_pending):
        raise HTTPException(status_code=404, detail=SESSION_NOT_FOUND)


async def arequire_session_owner(
    session_id: str | None, user_id: str | None, *, allow_pending: bool = True
) -> None:
    """:func:`require_session_owner` over the async seam (#117 wave 3)."""
    if not await asession_owned_by(session_id, user_id, allow_pending=allow_pending):
        raise HTTPException(status_code=404, detail=SESSION_NOT_FOUND)


def _parse_utc(iso: str) -> datetime:
    parsed = datetime.fromisoformat(iso)
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)


def elapsed_minutes(started_at_iso: str, *, until: str | None = None) -> int:
    """Whole minutes since ``started_at_iso``, robust to both timestamp shapes
    in the wild: tz-aware ISO (TIMESTAMPTZ reads via PostgREST, and every write
    after the #248 sweep) and legacy naive strings (pre-sweep ``utcnow()``
    writes), which are UTC by construction. The old inline
    ``utcnow() - fromisoformat(...)`` raised TypeError on the aware shape and
    silently reported 0. Returns 0 for anything unparseable. ``until`` (an
    ISO timestamp, e.g. the stored ended_at) replaces "now" as the end."""
    try:
        started = _parse_utc(started_at_iso)
        end = _parse_utc(until) if until else datetime.now(timezone.utc)
        return int((end - started).total_seconds() / 60)
    except Exception:
        return 0
