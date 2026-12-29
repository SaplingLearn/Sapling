"""Opening a tutor turn's session (#118, moved verbatim from routes/learn.py):
materialise a lazily started session on its first turn (`_consume_pending`)
and the entry checks every turn route runs (`_open_turn_session`).

The pending store itself lives in services/tutor_sessions.py.
"""
from __future__ import annotations

from services import tutor_sessions as _store
from services.tutor_sessions import (
    aowned_live_row,
    araise_if_discarded,
    arequire_session_owner,
)


def _consume_pending(session_id: str, user_id: str) -> bool:
    """If the session was started lazily, persist its row + first assistant
    message before the user's message/chat.

    Callers run require_session_owner first; the store checks the user again
    before anything is written, so a mismatched caller can never destroy or
    claim the owner's pending session.

    One atomic call (#117, ``materialize_tutor_session``): the pending row
    becomes the ``sessions`` row (with the loop document) and its greeting in
    one transaction, so two of the owner's turns racing the first one cannot
    both write it. A discarded session answers its tombstone (409 ended /
    404 deleted), another student's pending session 404s, and a live session
    (or an unknown id) answers False. Every replica sees the same store, so a
    session started on another replica materialises here too.

    Returns True only when THIS call materialised the session (so the row
    was just written with ``ended_at`` NULL and the caller can skip the
    ended-session read).
    """
    return _store.materialize_stored(session_id, user_id)


async def _consume_pending_off_loop(session_id: str, user_id: str) -> bool:
    """`_consume_pending` for the async routes (/chat, /chat/stream, /action),
    over the async seam."""
    return await _store.amaterialize_stored(session_id, user_id)


async def _require_turn_session(session_id: str, user_id: str) -> None:
    """The first half of `_open_turn_session`, for the learning-loop path of
    the turn routes (/chat, /chat/stream, /action; spec §7;
    `turns._loop_turn_entry`): not discarded, owned by the caller — before the
    replay, the rate-limit read and the loop hand-off (A93 review). The loop
    handler materialises the session itself; the legacy path never comes here
    (it opens through `_open_turn_session`). The ownership check reads a
    pending session from the store (#117)."""
    if await aowned_live_row(session_id, user_id):
        # #117: a live session answers from its sessions row, with no store read
        return
    await araise_if_discarded(session_id, user_id)
    await arequire_session_owner(session_id, user_id)
