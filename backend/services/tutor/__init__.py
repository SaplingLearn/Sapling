"""
backend/services/tutor/ — the AI tutor domain (#118).

What used to be ``routes/learn.py`` (2,010 lines). The route is now the HTTP
surface only; each handler's body lives here under the handler's own name,
and every helper and constant moved under its old name (re-exported by
``routes/learn.py``, so ``from routes.learn import _foo`` keeps working).

- ``run``: the #646 continuation's constants and the #640 router hook.
- ``course``: topic/session -> course and offering, course info, the BU
  catalog chunk (``_get_catalog_chunk``, also the quiz's catalog read).
- ``messages``: transcript load/write, turn-derived ids and replay (#761).
- ``pending``: lazy-session materialisation and the turn entry checks.
- ``turns``: ``start_session``, ``chat``, ``action`` (each hands the turn to the
  learning loop) and the guardrail mapping.
- ``streams``: ``chat_stream`` and ``start_session_stream`` (likewise).
- ``note_topic``: whether a start's topic is Send to tutor's note title
  (``note_title_version``, the crisis screen's stored-material case).
- ``sessions``: ``end_session`` (the end body the loop's /close runs),
  ``list_sessions``, ``rename_session``, ``delete_session``, ``resume_session``.
- ``errors``: the package's one ``fastapi`` import (``HTTPException``).

The flat modules the tutor builds on stay where they are, beside this
package: ``services/chat_stream.py`` (``stream_structured_turn``),
``services/tutor_router.py`` and ``services/tutor_sessions.py``.

The names below resolve lazily, so importing this package (the quiz does, for
``_get_catalog_chunk``) does not pull in the agents the turn modules import.
The learning loop (``services/loop/``) reaches the helpers it reuses through
this map too (the ``domains`` import contract).
"""
from __future__ import annotations

import importlib

_PUBLIC = {
    "_get_catalog_chunk": "course",
    # the learning loop's reuse of the tutor's helpers (services/loop/, #118)
    "_CONTINUATION_NUDGE": "run",
    "_CONTINUATION_RUN_KEYS": "run",
    "_agent_turn_or_http_error": "turns",
    "_consume_pending": "pending",
    "_consume_pending_off_loop": "pending",
    "_get_course_id_for_topic_sync": "course",
    "_get_course_info": "course",
    "_load_message_history_sync": "messages",
    "_observe_persisted_turn": "run",
    "_turn_message_id": "messages",
    "SESSION_LIST_MAX": "sessions",
    "chat": "turns",
    "chat_stream": "streams",
    "delete_session": "sessions",
    "end_session": "sessions",  # the loop's /close ends the session through it
    "list_sessions": "sessions",
    "rename_session": "sessions",
    "resume_session": "sessions",
    "save_message": "messages",
    "save_message_sync": "messages",
    "start_session": "turns",
    "start_session_stream": "streams",
    "note_title_version": "note_topic",
    # Graph Mode (Clov): what a turn asked from the map is told (services/loop/teach.py)
    "map_block": "map_context",
}

__all__ = sorted(_PUBLIC)


def __getattr__(name: str):
    module = _PUBLIC.get(name)
    if module is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    return getattr(importlib.import_module(f"{__name__}.{module}"), name)
