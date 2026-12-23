"""The tutor transcript (#118, moved verbatim from routes/learn.py): load the
history as Pydantic AI messages, write rows (idempotent per client turn, #761),
and replay a turn that already persisted.
"""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

from pydantic_ai.messages import ModelRequest, ModelResponse, TextPart, UserPromptPart

from db.connection import table
from db.scope import service_scope
from services.agent_events import SaplingEvent, sapling_event_to_sse
from services.encryption import bind, decrypt_if_present, decrypt_json_column, encrypt_if_present, encrypt_json
from services.tutor_sessions import araise_if_discarded, raise_if_discarded


#: How many transcript rows the tutor is handed verbatim, newest-first
#: (#638). Twenty student/tutor exchanges: past that the model is paying for
#: text no turn has referred back to since, and the whole transcript was
#: being re-sent on EVERY turn (`/chat`, `/chat/stream` and `/action`), so the
#: per-turn input grew without bound as a session ran.
#:
#: Why 40 and not a summary: a rolling summary of the dropped turns is the
#: scope #638 sketches, and it needs a new encrypted `sessions` column (the
#: existing `summary_json` is the end-session structural summary flashcards
#: read). That is a migration plus an `encryption.ENCRYPTED_COLUMNS` entry;
#: this bound is the part that fixes the cost AND the correctness bug on its
#: own, and it is deliberately generous so dropping the summary costs
#: coherence only in sessions longer than any observed one.
HISTORY_MAX_MESSAGES = 40

#: Second cap, on characters rather than rows (#638). `models.CHAT_MESSAGE_MAX`
#: is 8000, so 40 rows is up to ~320 KB of text — ~80k tokens, most of
#: TUTOR_LIMITS' whole 100k ceiling — and a handful of pasted-essay turns
#: would reintroduce the unbounded cost the row cap exists to stop. 24k
#: characters is ~6k tokens of history, which an average (~400-character)
#: turn never reaches. Newest turns win: the budget is spent walking
#: backwards, and the newest row is always kept even if it alone exceeds it,
#: because a turn with no history at all answers worse than a truncated one.
HISTORY_MAX_CHARS = 24_000


async def _load_message_history(
    session_id: str,
    *,
    exclude_id: str | None = None,
    max_messages: int = HISTORY_MAX_MESSAGES,
    max_chars: int = HISTORY_MAX_CHARS,
) -> list:
    """Load the recent conversation as Pydantic AI `ModelMessage` objects.

    Reads the encrypted `messages` rows, decrypts at the boundary, and
    converts each turn into a `ModelRequest`/`ModelResponse` pair so
    chat_tutor_agent.run() can consume them via `message_history=` for
    multi-turn coherence.

    Roles are mapped:
      - user    -> ModelRequest(parts=[UserPromptPart(...)])
      - assistant / model -> ModelResponse(parts=[TextPart(...)])
      - anything else -> dropped (e.g. legacy 'system' rows).

    Empty/decrypt-failed content is skipped so we don't feed empty
    parts to the LLM.

    The history carries NO system/instructions text. The tutor's rules
    reach the model only because the chat tutor agents declare them as
    `instructions=` (re-sent on every request); a `system_prompt=` would
    be skipped whenever this history is non-empty, i.e. on every turn after
    the opener. Pinned by tests/test_chat_tutor_prompt_every_turn.py.

    ``exclude_id``: the current turn's own user row, left behind by an
    earlier attempt that persisted it and then failed (#761) — it is this
    turn's message, not prior history, so it must not be sent twice.

    BOUNDED (#638), by rows and by characters — see `HISTORY_MAX_MESSAGES`
    and `HISTORY_MAX_CHARS`. The read is ``created_at.desc`` so the bound
    keeps the NEWEST turns: ascending-with-no-limit also hit PostgREST's
    1000-row response cap (`db/connection.py`), which silently kept the
    OLDEST 1000 rows and dropped the turns the student had just had. The
    result is still returned oldest-first, which is the order pydantic-ai's
    ``message_history`` expects.

    The window may begin on an assistant row (its student turn fell outside
    the bound). That is a valid `ModelMessage` list and reads as a tutor
    remark the conversation then continues from, so it is not trimmed —
    trimming it would spend a slot to hide one.
    """
    # +1 row of headroom so excluding this turn's own user row (#761) cannot
    # shrink the window below the bound.
    rows = await table("messages").aselect(
        "id,role,content,image_ids",
        filters={"session_id": f"eq.{session_id}"},
        order="created_at.desc",
        limit=max_messages + 1,
    )
    return _history_from_rows(
        rows, session_id, exclude_id, max_messages=max_messages, max_chars=max_chars,
    )


def _load_message_history_sync(
    session_id: str,
    *,
    exclude_id: str | None = None,
    max_messages: int = HISTORY_MAX_MESSAGES,
    max_chars: int = HISTORY_MAX_CHARS,
) -> list:
    """`_load_message_history` for sync callers: the learning loop's turn
    assembly (routes/learn_loop.py), which builds its history in sync code.
    The same bounded read and the same conversion (`_history_from_rows`)."""
    rows = table("messages").select(
        "id,role,content,image_ids",
        filters={"session_id": f"eq.{session_id}"},
        order="created_at.desc",
        limit=max_messages + 1,
    )
    return _history_from_rows(
        rows, session_id, exclude_id, max_messages=max_messages, max_chars=max_chars,
    )


def _screenshot_notes(rows: list | None) -> dict[str, str]:
    """`{screenshot id: its history block}` for every screenshot the history's
    rows carried — one read for the whole window. Empty when none did, so a
    session without screenshots makes no extra query."""
    ids = [i for r in rows or [] for i in (r.get("image_ids") or []) if i]
    if not ids:
        return {}
    from services.tutor_screenshots import remembered_notes  # lazy: only sessions with images

    return remembered_notes(ids)


def _screenshot_records(row: dict, records: dict[str, str]) -> str:
    """What one stored user row contributes to the history for the
    screenshots it carried: their records, under the framing that says the
    image itself is no longer attached. "" when it carried none."""
    carried = [records[i] for i in (row.get("image_ids") or []) if i in records]
    if not carried:
        return ""
    from services.tutor_screenshots import history_block  # lazy, as above

    return "\n\n" + history_block(carried)


def _history_from_rows(
    rows: list | None,
    session_id: str,
    exclude_id: str | None,
    *,
    max_messages: int = HISTORY_MAX_MESSAGES,
    max_chars: int = HISTORY_MAX_CHARS,
) -> list:
    """The `messages` rows of `_load_message_history` as Pydantic AI messages
    (its docstring has the mapping and the #638 bounds).

    `rows` arrive NEWEST-FIRST (both readers order ``created_at.desc``); both
    budgets are spent walking backwards from the newest turn and the result is
    reversed, so what is returned is the oldest-first window pydantic-ai's
    ``message_history`` expects.
    """
    records = _screenshot_notes(rows)
    # Newest-first, spending both budgets; reversed at the end.
    newest_first: list = []
    chars = 0
    for r in rows or []:
        if len(newest_first) >= max_messages:
            break
        if exclude_id and r.get("id") == exclude_id:
            continue
        raw_role = (r.get("role") or "").lower()
        content = decrypt_if_present(
            r.get("content"), bind=bind("messages", "content", session_id),
        )
        if not content:
            continue
        # A user row's screenshot records are part of what this turn costs,
        # so they are measured with its text, not added behind the budget.
        remembered = _screenshot_records(r, records) if raw_role == "user" else ""
        text = str(content)
        # The newest kept row is never dropped for the character budget: a
        # turn with no history answers worse than one with a short history.
        if newest_first and chars + len(text) + len(remembered) > max_chars:
            break
        if raw_role == "user":
            # The screenshots this message carried are gone from the context
            # by now — only this turn held the pixels. Their records stand in
            # for them, which is what makes a session with a screenshot in it
            # still coherent five turns later (services/tutor_screenshots.py).
            newest_first.append(ModelRequest(parts=[UserPromptPart(content=text + remembered)]))
        elif raw_role in ("assistant", "model"):
            newest_first.append(ModelResponse(parts=[TextPart(content=text)]))
        else:
            # Drop (legacy 'system' rows have no equivalent in Pydantic AI's
            # role taxonomy) — and do not charge the budget for them.
            continue
        chars += len(text) + len(remembered)
    newest_first.reverse()
    return newest_first


def _message_row(
    session_id: str, role: str, content: str, graph_update, message_id, activity: list | None = None,
    document_ids: list[str] | None = None, image_ids: list[str] | None = None,
) -> dict:
    row = {
        "id": message_id or str(uuid.uuid4()),
        "session_id": session_id,
        "role": role,
        "content": encrypt_if_present(content, bind=bind("messages", "content", session_id)),
        "graph_update_json": graph_update if graph_update else None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    if activity:
        # the tutor's activity trail of this reply (services/tutor_activity.py), 🔒 bound to the row
        row["activity_json"] = encrypt_json(activity, bind=bind("messages", "activity_json", row))
    if document_ids:
        # the Library files a student's message carried (services/tutor_attachments.py): ids only
        row["document_ids"] = list(document_ids)
    if image_ids:
        # the screenshots it carried (services/tutor_screenshots.py): ids only.
        # The pixels are not stored on the message and are never replayed into
        # a later turn; the history reads each one's text record instead.
        row["image_ids"] = list(image_ids)
    return row


def message_activity(row: dict) -> dict:
    """`{"activity": [...]}` for a read `messages` row that kept a trail, else {}."""
    sealed = row.get("activity_json")
    if not sealed:
        return {}
    rows = decrypt_json_column(sealed, bind=bind("messages", "activity_json", row))
    return {"activity": rows} if isinstance(rows, list) and rows else {}


async def save_message(
    session_id: str, role: str, content: str, graph_update: dict = None,
    *, message_id: str | None = None,
):
    """Write one transcript row.

    Refuses (404/409) a session discarded since the turn started (#761), so a
    turn racing end/delete gets a clean answer instead of an FK failure.

    ``message_id`` (#761): a turn-derived id (``_turn_message_id``) makes the
    write idempotent — a retried turn re-writes the same id and the duplicate
    is ignored, so a retry after a partial persist never duplicates the row.
    """
    await araise_if_discarded(session_id)
    row = _message_row(session_id, role, content, graph_update, message_id)
    if message_id:
        await table("messages").aupsert(row, on_conflict="id", ignore_duplicates=True)
    else:
        await table("messages").ainsert(row)


def save_message_sync(
    session_id: str, role: str, content: str, graph_update: dict = None,
    *, message_id: str | None = None, activity: list | None = None,
    document_ids: list[str] | None = None, image_ids: list[str] | None = None,
) -> None:
    """`save_message` for sync callers (`_consume_pending`, which runs in the
    threadpool, and the learning loop's turn). ``message_id``: as
    `save_message`'s — a turn-derived id makes the write idempotent (#866 B4).
    ``activity``: the reply's activity trail (services/tutor_activity.py).
    ``document_ids``: the Library files a student's message carried.
    ``image_ids``: the screenshots it carried."""
    raise_if_discarded(session_id)
    row = _message_row(
        session_id, role, content, graph_update, message_id, activity, document_ids, image_ids,
    )
    if "activity_json" in row or "image_ids" in row:
        # Both columns are server-only (20261206190000 unit; 20261214164254), and a row
        # with either is the loop turn's, on the session its handler checked is the
        # caller's. The history reads the records image_ids names with no owner filter
        # (`remembered_notes`), so a student's token must never write that column.
        with service_scope():
            _write_message(row, message_id)
    else:
        _write_message(row, message_id)


def _write_message(row: dict, message_id: str | None) -> None:
    if message_id:
        table("messages").upsert(row, on_conflict="id", ignore_duplicates=True)
    else:
        table("messages").insert(row)


#: Namespace for turn-derived message ids (#761). Any fixed UUID works; it
#: only has to never change, or a retry stops matching its first attempt.
_TURN_MESSAGE_NS = uuid.UUID("5f0c1d6e-7a3b-4c2e-9d41-0b6e2a7c9f13")


def _turn_message_id(session_id: str, turn_id: str, role: str) -> str:
    """The deterministic ``messages.id`` of ``role``'s row for one client turn.

    Session-scoped (the session id is hashed in), so a client-chosen turn id
    can never address another session's rows.
    """
    return str(uuid.uuid5(_TURN_MESSAGE_NS, f"{session_id}:{turn_id}:{role}"))


async def _persisted_turn(session_id: str, turn_id: str | None) -> dict | None:
    """The stored result of a turn that already persisted, or None (#761).

    A client that lost a turn's `done` (cancel, idle timeout, dropped
    connection) after the server had persisted it re-sends the SAME
    ``turn_id`` on its fallback/retry. Re-running would answer the same
    message twice and re-apply the turn's tool writes; replaying the stored
    assistant row does neither. ``mastery_changes`` is not stored per
    message, so a replay reports none (the writes themselves did land).
    """
    if not turn_id:
        return None
    rows = await table("messages").aselect(
        "id,content,graph_update_json,activity_json",
        filters={"id": f"eq.{_turn_message_id(session_id, turn_id, 'assistant')}"},
        limit=1,
    )
    if not rows:
        return None
    graph_update = rows[0].get("graph_update_json") or {}
    if isinstance(graph_update, str):
        try:
            graph_update = json.loads(graph_update)
        except ValueError:
            graph_update = {}
    return {
        "reply": decrypt_if_present(
            rows[0].get("content"), bind=bind("messages", "content", session_id),
        ) or "",
        "graph_update": graph_update,
        "mastery_changes": [],
        **message_activity(rows[0]),
        "replayed": True,
    }


async def _replay_events(replay: dict):
    """A persisted turn re-sent on /chat/stream, in the ordinary event
    vocabulary — status:start, ONE token with the whole reply, done — the
    same shape the Rung-1 fallback already produces."""
    for ev in (
        SaplingEvent(type="status", step="start", message="Starting."),
        SaplingEvent(type="token", step="reply", message="",
                     data={"delta": replay["reply"]}),
        SaplingEvent(type="done", step="reply", message="Complete.", data=replay),
    ):
        yield sapling_event_to_sse(ev)
