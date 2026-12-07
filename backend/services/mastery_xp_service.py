"""The only writer of ``mastery_xp_events`` (quiz v2 §3.6b, §9.4).

:func:`sync` computes what the student's mastery XP is NOW — 1,000 x the sum
of the mastery their knowledge graph shows — compares it with the last
recorded total, and appends one row for the difference. No difference, no
row.

Three things it deliberately is not:

* **Not a second writer of belief.** It READS ``learner_state`` through the
  loop's own decayed reader and writes only its own ledger and the
  ``users.mastery_xp`` cache. Nothing here touches ``node_mastery_events``,
  ``learner_state`` or the ``graph_nodes`` mirror (learning-loop invariant 1).
* **Not retractable.** The ledger is append-only — service_role holds SELECT
  and INSERT and nothing else. An XP change is never taken back; a later row
  corrects it, exactly as the mastery journal is voided rather than deleted.
* **Not a timer.** Decay is computed at READ, so XP falls the next time
  someone asks, not on a schedule. The hourly sync on ``/me`` is what turns
  that into a number the student sees.

Called from four places (spec §9.4):

1. after each graded answer's evidence transaction commits — ``quiz_answer``,
   keyed by the response id, so a retried POST writes nothing new;
2. at quiz session start — ``sync``, so decay and other surfaces' changes
   since the last sync are not credited to the first answer;
3. on ``GET /api/gamification/me``, at most once an hour per student;
4. once per student by ``scripts/backfill_mastery_xp.py`` — ``baseline`` —
   when the flag is first turned on.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from db.connection import page_all, table
from db.scope import runs_as_service
from learning.learner_state import read_states
from learning.mastery_xp import mastery_xp
from services.xp_source import mastery_xp_on

logger = logging.getLogger(__name__)

#: ``mastery_xp_events.cause``.
QUIZ_ANSWER = "quiz_answer"
SYNC = "sync"
BASELINE = "baseline"
CAUSES = (QUIZ_ANSWER, SYNC, BASELINE)

#: Spec §9.4: /me syncs at most once an hour per student, so a student
#: refreshing a page does not re-read their whole graph each time.
SYNC_PERIOD = "hour"


@dataclass(frozen=True)
class XpChange:
    """What a sync did. ``delta`` is 0 when nothing changed and no row was
    written — which is the common case and is not a failure."""

    delta: int
    total: int
    written: bool


def idempotency_key(cause: str, user_id: str, source_id: str | None, now: datetime) -> str:
    """The key the UNIQUE (user_id, idempotency_key) is built on.

    ``quiz_answer`` keys on the RESPONSE id, so a client that retries a lost
    answer POST re-reads the same row instead of writing a second one.
    ``sync`` keys on the UTC hour, which is what bounds /me to one sync an
    hour. ``baseline`` keys on the student, so the backfill is re-runnable.
    """
    if cause == QUIZ_ANSWER:
        if not source_id:
            raise ValueError("a quiz_answer sync needs the response id")
        return f"{QUIZ_ANSWER}:{source_id}"
    if cause == BASELINE:
        return f"{BASELINE}:{user_id}"
    return f"{SYNC}:{user_id}:{now.strftime('%Y-%m-%dT%H')}"


@runs_as_service  # the ledger and the users cache are service-only (bucket E)
def current_total(user_id: str) -> int:
    """What the student's mastery XP is right now, from the learner model.

    Read-only, and recomputed rather than accumulated: decay happens at read,
    so the only honest total is the one derived from today's state.
    """
    # `is_subject_root` is a flag the graph read adds in Python; the stored
    # mark of a subject root is its tier. Selecting the flag as a column made
    # every read of the total a 400 (found by the schema-drift check against
    # a migrated database; a mocked table accepts any column name).
    nodes = list(page_all(
        table("graph_nodes"), "id,mastery_tier",
        filters={"user_id": f"eq.{user_id}"}, order="id.asc",
    ))
    concepts = [n for n in nodes
                if n.get("mastery_tier") != "subject_root" and n.get("id")]
    if not concepts:
        return 0
    node_ids = [n["id"] for n in concepts]
    return mastery_xp(concepts, read_states(user_id, node_ids))


@runs_as_service
def latest_total(user_id: str) -> int:
    """The last recorded total, from the cache rather than the ledger.

    ``users.mastery_xp`` is written in the same call that appends the row, so
    it is the ledger's head; reading it saves an ordered scan of the ledger on
    every answer.
    """
    rows = table("users").select("mastery_xp", filters={"id": f"eq.{user_id}"}) or []
    return max(0, int((rows[0] if rows else {}).get("mastery_xp") or 0))


@runs_as_service
def _already_written(user_id: str, key: str) -> dict | None:
    rows = table("mastery_xp_events").select(
        "amount,total_after",
        filters={"user_id": f"eq.{user_id}", "idempotency_key": f"eq.{key}"},
        limit=1,
    ) or []
    return rows[0] if rows else None


@runs_as_service
def sync(
    user_id: str,
    cause: str = SYNC,
    source_id: str | None = None,
    *,
    now: datetime | None = None,
) -> XpChange:
    """Record the student's mastery XP as it is now. Returns the change.

    Never raises for an ordinary failure: XP is a display, and a student
    should not lose a graded answer because their XP row could not be
    written. A failure is logged and reported as "no change", and the next
    sync picks it up — the total is recomputed from the learner model every
    time, so nothing is lost by missing one.
    """
    if cause not in CAUSES:
        raise ValueError(f"unknown mastery XP cause {cause!r}")
    if not mastery_xp_on(user_id):
        # Flag off: the activity ledger is the live one and nothing here runs.
        # Checked at the top so an answer path costs nothing while it is off.
        return XpChange(0, 0, False)

    moment = now or datetime.now(timezone.utc)
    key = idempotency_key(cause, user_id, source_id, moment)

    existing = _already_written(user_id, key)
    if existing is not None:
        # A retried answer POST, or a second /me inside the hour.
        return XpChange(int(existing["amount"]), int(existing["total_after"]), False)

    try:
        total = current_total(user_id)
        previous = latest_total(user_id)
    except Exception:  # noqa: BLE001 - a display must not fail an answer
        logger.exception("mastery_xp: could not compute the total for %s", user_id)
        return XpChange(0, 0, False)

    delta = total - previous
    if delta == 0:
        # Nothing to say. The common case — a correct answer on an already
        # mastered concept, or a second sync in a quiet hour.
        return XpChange(0, total, False)

    try:
        table("mastery_xp_events").insert({
            "id": f"mxp_{uuid.uuid4()}",
            "user_id": user_id,
            "amount": delta,
            "total_after": total,
            "cause": cause,
            "source_id": source_id,
            "idempotency_key": key,
        })
    except Exception:  # noqa: BLE001 - see above
        # A UNIQUE violation here is two writers racing on the same key, and
        # the row the other one wrote is the right answer.
        raced = _already_written(user_id, key)
        if raced is not None:
            return XpChange(int(raced["amount"]), int(raced["total_after"]), False)
        logger.exception("mastery_xp: could not append a row for %s", user_id)
        return XpChange(0, previous, False)

    try:
        table("users").update({"mastery_xp": total}, filters={"id": f"eq.{user_id}"})
    except Exception:  # noqa: BLE001 - the ledger is the record; the cache catches up
        logger.exception("mastery_xp: could not refresh the cache for %s", user_id)

    return XpChange(delta, total, True)


def sync_for_answer(user_id: str, response_id: str) -> XpChange:
    """After one graded answer's evidence has committed (spec §9.4).

    Keyed by the response id, so the answer endpoint can be retried as often
    as the client likes and the student's XP moves once.
    """
    return sync(user_id, QUIZ_ANSWER, response_id)


def sync_periodic(user_id: str, *, now: datetime | None = None) -> XpChange:
    """The hourly catch-up on ``/me`` — what makes decay visible.

    Belief decays at read, so without this a student who has not quizzed for
    a month would see their XP fall only when they next answered something.
    """
    return sync(user_id, SYNC, None, now=now)


__all__ = [
    "BASELINE",
    "CAUSES",
    "QUIZ_ANSWER",
    "SYNC",
    "XpChange",
    "current_total",
    "idempotency_key",
    "latest_total",
    "sync",
    "sync_for_answer",
    "sync_periodic",
]
