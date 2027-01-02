"""
backend/services/clov/chats.py

A student's chats with Clov: one ``clov_chats`` row each
(``*_clov_chats.sql``), its title and turns encrypted here and nowhere else.

A turn that drew a crisis card or a notice about an open learning check is
never handed to this module (``asking.answer``): what a student writes in that
moment is not kept (docs/safety/crisis-support.md).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import HTTPException

from db.connection import table
from services.encryption import (
    bind,
    decrypt_if_present,
    decrypt_json,
    encrypt_if_present,
    encrypt_json,
)

TABLE = "clov_chats"
MAX_TITLE = 120
#: How much of a chat is kept, and how many chats the list shows.
MAX_TURNS = 200
MAX_LISTED = 100

#: Two windows may add to one chat at once. The later one reads it again.
_TRIES = 4


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _title(chat_id: str, text: str) -> str | None:
    return encrypt_if_present(" ".join(text.split())[:MAX_TITLE], bind=bind(TABLE, "title", chat_id))


def _turns(chat_id: str, turns: list[dict]) -> str:
    return encrypt_json(turns[-MAX_TURNS:], bind=bind(TABLE, "turns", chat_id))


def _listed(row: dict) -> dict:
    title = decrypt_if_present(row.get("title"), bind=bind(TABLE, "title", row["id"]))
    return {"id": row["id"], "title": title or "Untitled Chat", "updated_at": row["updated_at"]}


def _own(chat_id: str, user_id: str) -> dict[str, str]:
    return {"id": f"eq.{chat_id}", "user_id": f"eq.{user_id}"}


def _missing() -> HTTPException:
    return HTTPException(status_code=404, detail="Chat not found.")


async def _row(chat_id: str, user_id: str) -> dict | None:
    rows = await table(TABLE).aselect(
        "id,title,turns,updated_at", filters=_own(chat_id, user_id), limit=1,
    )
    return rows[0] if rows else None


async def list_chats(user_id: str) -> list[dict]:
    rows = await table(TABLE).aselect(
        "id,title,updated_at", filters={"user_id": f"eq.{user_id}"},
        order="updated_at.desc", limit=MAX_LISTED,
    )
    return [_listed(row) for row in rows or []]


async def read_chat(chat_id: str, user_id: str) -> dict:
    row = await _row(chat_id, user_id)
    if row is None:
        raise _missing()
    return {**_listed(row), "turns": decrypt_json(row["turns"], bind=bind(TABLE, "turns", chat_id))}


async def rename_chat(chat_id: str, user_id: str, title: str) -> dict:
    if not title.strip():
        raise HTTPException(status_code=400, detail="Give the chat a name.")
    rows = await table(TABLE).aupdate({"title": _title(chat_id, title)}, filters=_own(chat_id, user_id))
    if not rows:
        raise _missing()
    return _listed(rows[0])


async def delete_chat(chat_id: str, user_id: str) -> None:
    if not await table(TABLE).adelete(_own(chat_id, user_id)):
        raise _missing()


async def check(chat_id: str | None, user_id: str) -> None:
    """404 when a question names a chat that is not the student's, or that they
    deleted in another window."""
    if chat_id and not await table(TABLE).aselect("id", filters=_own(chat_id, user_id), limit=1):
        raise _missing()


async def _start(user_id: str, turns: list[dict]) -> str:
    chat_id = str(uuid.uuid4())
    await table(TABLE).ainsert({
        "id": chat_id, "user_id": user_id,
        "title": _title(chat_id, turns[0]["text"]), "turns": _turns(chat_id, turns),
    })
    return chat_id


async def add(chat_id: str | None, user_id: str, turns: list[dict]) -> str:
    """Keep ``turns`` at the end of a chat, or as the start of a new one when
    there is none, or it was deleted while Clov was answering. Returns its id."""
    if chat_id is None:
        return await _start(user_id, turns)
    for _ in range(_TRIES):
        row = await _row(chat_id, user_id)
        if row is None:
            return await _start(user_id, turns)
        held = decrypt_json(row["turns"], bind=bind(TABLE, "turns", chat_id))
        written = await table(TABLE).aupdate(
            {"turns": _turns(chat_id, [*held, *turns]), "updated_at": _now()},
            filters={**_own(chat_id, user_id), "updated_at": f"eq.{row['updated_at']}"},
        )
        if written:
            return chat_id
    raise RuntimeError("clov_chats: the chat kept changing")
