"""A student's own quiz settings (design handoff §6.5, §8).

One today: **Hints and skip**. "Hints before skip" (the default) keeps Skip
locked until all three hints on a question are spent; "Skip anytime" removes
the lock.

It is a preference, not a feature flag: every student has the control, and
what it stores is how *they* want to be quizzed. So it lives on
``user_settings.quiz_skip_anytime`` beside their other settings, and not in
the session — it is read when Skip is pressed, which means changing it in
Settings changes the quiz that is already open.

The skip endpoint reads it through here, so the lock is the server's. A
button that was merely disabled in the client would be a lock a student
could open with the browser's own tools.
"""
from __future__ import annotations

import logging

import httpx

from db.connection import table

logger = logging.getLogger(__name__)

DEFAULT_SKIP_ANYTIME = False


def read(user_id: str) -> dict:
    """The student's quiz settings, or the defaults.

    A student who has never opened Settings has no ``user_settings`` row,
    and that is the default, not an error. A PostgREST failure also reads
    as the default, with a warning: the stricter of the two options is the
    safe one to fall back to, and a failed settings read must not cost a
    student the question in front of them.
    """
    try:
        rows = table("user_settings").select(
            "quiz_skip_anytime", filters={"user_id": f"eq.{user_id}"}, limit=1,
        ) or []
    except httpx.HTTPError:
        logger.warning("quiz_v2: prefs read failed user=%s", user_id, exc_info=True)
        return {"skip_anytime": DEFAULT_SKIP_ANYTIME}
    stored = rows[0].get("quiz_skip_anytime") if rows else None
    return {"skip_anytime": stored if isinstance(stored, bool) else DEFAULT_SKIP_ANYTIME}


def skip_anytime(user_id: str) -> bool:
    return bool(read(user_id)["skip_anytime"])


def save(user_id: str, *, skip_anytime: bool) -> dict:
    """Store the setting and answer it back.

    One upsert on the ``user_id`` key, naming only this column: a student
    with no row yet gets one with every other setting at its default, and
    one who has a row keeps everything else as it was.
    """
    table("user_settings").upsert(
        {"user_id": user_id, "quiz_skip_anytime": bool(skip_anytime)},
        on_conflict="user_id",
        columns="user_id,quiz_skip_anytime",
    )
    return {"skip_anytime": bool(skip_anytime)}
