"""Who third-party analytics may name: the one consent check the PostHog
worker (ADR 0028) runs before a user id reaches PostHog.

Called ONLY from the PostHog send worker thread (``posthog_client``), never on
a request path — so it may block on its read, and no event-loop thread ever
waits on it.

A user id may be sent only when ALL of these hold:

* it has the shape of an id this app issues (``users.id`` is TEXT —
  ``user_<google id>`` in production, ``seed-user-demo`` / ``rich-*`` in the
  seeded lanes, not a UUID) and is not a placeholder a caller passes when it
  has no actor (``anonymous``, ``backfill``, ...). Those are
  :data:`Consent.NO_USER` — "there is no actor here", not "this actor said no";
* a ``users`` row exists for it and is not soft-deleted (``deleted_at``) —
  PostHog creates a person for any unseen ``distinct_id``, so an event after
  account deletion would re-create the person the deletion just removed;
* the student has not opted out (``user_settings.analytics_opt_out``). A
  missing ``user_settings`` row is the column default: not opted out.

**Fail closed.** A lookup that errors, a row that does not answer the
question, or an answer invalidated while it was being read, is a "no".

**Batching.** The worker drains a batch of queued items before it delivers
them and hands every actor in it to :func:`warm_consent_cache`, which answers
all the uncached ones in ONE ``id=in.(...)`` read (#685). A batch of N
students that used to cost N serialized reads — each bounded by
:data:`_LOOKUP_TIMEOUT_S`, so under DB latency the worker fell behind and the
bounded queue dropped its oldest items — now costs one. The decision per
student is unchanged: an unknown, unreadable or opted-out student still drops,
and it still happens here, on the worker.

**Caching.** One read per user per :data:`_TTL_S` per process, not one per
event. Not ``functools.lru_cache``: an lru entry never expires, and a toggle
flipped through ANOTHER process (a second replica) must still take effect in
bounded time. The invalidation story (CLAUDE.md's rule) is two-part:

* :func:`clear_analytics_consent_cache` — every mutator in this process calls
  it: the settings PATCH (``analytics_opt_out``) and account deletion. Any
  clear bumps one counter, and a read that was in flight across a clear does
  not store its (possibly stale) answer; it is re-read;
* the TTL bounds how long any OTHER process can act on a stale "yes".

The autouse ``_clear_lru_caches`` fixture in ``tests/conftest.py`` clears it
between tests.
"""

from __future__ import annotations

import logging
import re
import threading
import time
from collections.abc import Iterable
from enum import Enum

logger = logging.getLogger("sapling.analytics_consent")


class Consent(Enum):
    ALLOWED = "allowed"   # a real, live user who has not opted out
    DENIED = "denied"     # opted out, deleted, unknown, or unreadable
    NO_USER = "no_user"   # no actor (None or a placeholder id)


#: Placeholder ids callers pass when there is no real actor. Compared
#: case-insensitively. Not exhaustive by design: anything else that is not a
#: live ``users`` row is DENIED by the lookup, which is the safe direction.
_PLACEHOLDER_IDS = frozenset({
    "anonymous", "anon", "backfill", "system", "unknown", "none", "null",
    "undefined", "guest",
})

#: The shape of a ``users.id`` this app issues. Deliberately loose (a
#: pre-filter that saves a lookup, not the gate — the lookup is the gate).
_ID_SHAPE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,127}$")

_TTL_S = 60.0
#: A failed lookup is retried sooner than a real answer expires, but not on
#: every event (a DB outage must not turn every event into a round trip).
_FAILURE_TTL_S = 10.0
_MAX_ENTRIES = 10_000
_LOOKUP_TIMEOUT_S = 3.0

# uid -> (expires_at, answer)
_cache: dict[str, tuple[float, Consent]] = {}
# Bumped by every clear; a read stores its answer only if unchanged.
_clears = 0
_lock = threading.Lock()


def is_placeholder(user_id: object) -> bool:
    """True for None and for ids that cannot be a real ``users.id``."""
    if not isinstance(user_id, str):
        return True
    uid = user_id.strip()
    return not uid or uid.lower() in _PLACEHOLDER_IDS or not _ID_SHAPE.match(uid)


def consent_for(user_id: object) -> Consent:
    """Whether ``user_id`` may be named to third-party analytics.

    May block on a DB read — call it only from the PostHog worker thread.
    Never raises.
    """
    if is_placeholder(user_id):
        return Consent.NO_USER
    uid = str(user_id).strip()
    with _lock:
        hit = _cache.get(uid)
    if hit is not None and hit[0] > time.monotonic():
        return hit[1]
    # A clear that lands mid-read means the answer may be stale: read again
    # (once); if it is still racing, fail closed.
    for _ in range(2):
        with _lock:
            started = _clears
        try:
            answer, ttl = _lookup(uid), _TTL_S
        except Exception as exc:
            logger.warning(
                "analytics consent lookup failed (%s); not sending", type(exc).__name__,
            )
            answer, ttl = Consent.DENIED, _FAILURE_TTL_S
        with _lock:
            if _clears != started:
                continue
            if len(_cache) >= _MAX_ENTRIES and uid not in _cache:
                _cache.pop(next(iter(_cache)))
            _cache[uid] = (time.monotonic() + ttl, answer)
        return answer
    return Consent.DENIED


#: Columns one consent read needs, single or batched — the users row with its
#: settings embedded (``user_settings.user_id`` is a FK to ``users.id``).
_SELECT = "id,deleted_at,user_settings(analytics_opt_out)"


def _lookup(user_id: str) -> Consent:
    """One PostgREST round trip for one id."""
    from db.connection import table

    rows = table("users").select(
        _SELECT,
        filters={"id": f"eq.{user_id}"},
        limit=1,
        # Fail fast: the worker serves every queued item. A timeout is a
        # DENIED like any other failure, cached for _FAILURE_TTL_S — that
        # user's events in the window are DROPPED (fail closed, by design).
        timeout=_LOOKUP_TIMEOUT_S,
    )
    if not rows:
        return Consent.DENIED  # not a user this app knows
    return _consent_of(rows[0])


def _lookup_many(user_ids: list[str]) -> dict[str, Consent]:
    """One PostgREST round trip for SEVERAL ids (#685), same answer per id as
    :func:`_lookup`: an id the read returns no row for is DENIED (not a user
    this app knows), and an id whose row answers "no" is DENIED.

    Raises like ``_lookup`` does — the caller fails the whole batch closed
    rather than guessing which ids the read reached."""
    from db.connection import pg_quote_value
    from db.connection import table

    ids = ",".join(pg_quote_value(uid) for uid in user_ids)
    rows = table("users").select(
        _SELECT,
        filters={"id": f"in.({ids})"},
        # One row per id at most (`users.id` is the PK), so the read can never
        # exceed the batch and PostgREST's 1000-row cap is never in play.
        limit=len(user_ids),
        timeout=_LOOKUP_TIMEOUT_S,
    ) or []
    answers = {uid: Consent.DENIED for uid in user_ids}
    for row in rows:
        if not isinstance(row, dict):
            continue
        uid = str(row.get("id") or "").strip()
        if uid in answers:  # never answer for an id nobody asked about
            answers[uid] = _consent_of(row)
    return answers


def _consent_of(row: dict) -> Consent:
    """One ``users`` row's answer. Fails closed on anything unexpected."""
    if row.get("deleted_at"):
        return Consent.DENIED
    settings = row.get("user_settings")
    if isinstance(settings, list):  # PostgREST may embed 1:1 as a list
        settings = settings[0] if settings else None
    if settings is None:
        return Consent.ALLOWED  # no settings row = the column default (false)
    # NOT NULL in the schema; anything but an explicit False fails closed.
    return Consent.ALLOWED if settings.get("analytics_opt_out") is False else Consent.DENIED


def warm_consent_cache(user_ids: Iterable[object]) -> None:
    """Resolve the consent of several students in ONE read, into the cache
    :func:`consent_for` then answers from (#685).

    The PostHog worker calls this with the actors of a drained batch before it
    delivers them, so N uncached students cost one round trip instead of N.
    Placeholders and ids whose answer is still fresh are skipped; a batch with
    fewer than two ids left to resolve does nothing (``consent_for``'s own
    single read is the same one round trip).

    Same decision and the same fail-closed rules as the single path: an
    unknown id is DENIED, and a read that fails caches DENIED for
    ``_FAILURE_TTL_S`` for EVERY id in the batch, so those students' events in
    the window are dropped, not delayed. A clear that lands mid-read stores
    nothing (``consent_for`` re-reads).

    May block on the read — call it only from the PostHog worker thread.
    Never raises.
    """
    wanted = _unanswered(user_ids)
    if len(wanted) < 2:
        return
    with _lock:
        started = _clears
    try:
        answers, ttl = _lookup_many(wanted), _TTL_S
    except Exception as exc:  # noqa: BLE001 — fail closed, as consent_for's own read does
        # The read reached an unknown number of ids, so the whole batch is a
        # "no" for _FAILURE_TTL_S: an outage costs one bounded read per
        # window, not one per queued item.
        logger.warning(
            "analytics consent batch lookup failed (%s); not sending",
            type(exc).__name__,
        )
        answers, ttl = dict.fromkeys(wanted, Consent.DENIED), _FAILURE_TTL_S
    with _lock:
        if _clears != started:
            return  # a mutator landed mid-read: consent_for reads again
        expires = time.monotonic() + ttl
        for uid, answer in answers.items():
            if len(_cache) >= _MAX_ENTRIES and uid not in _cache:
                _cache.pop(next(iter(_cache)))
            _cache[uid] = (expires, answer)


def _unanswered(user_ids: Iterable[object]) -> list[str]:
    """The distinct real ids among ``user_ids`` with no fresh cached answer."""
    wanted: list[str] = []
    seen: set[str] = set()
    now = time.monotonic()
    with _lock:
        for raw in user_ids:
            if is_placeholder(raw):
                continue  # NO_USER needs no read, here or in consent_for
            uid = str(raw).strip()
            if uid in seen:
                continue
            seen.add(uid)
            hit = _cache.get(uid)
            if hit is None or hit[0] <= now:
                wanted.append(uid)
    return wanted


def clear_analytics_consent_cache(user_id: str | None = None) -> None:
    """Drop one user's cached answer (or all), and invalidate any read in
    flight. Called by every mutator."""
    global _clears
    with _lock:
        _clears += 1
        if user_id is None:
            _cache.clear()
        else:
            _cache.pop(str(user_id).strip(), None)
