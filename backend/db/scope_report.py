"""The RLS refusal report: one log line + an in-process tally per refused
query (#115, RLS step 2; docs/security/db-user-scope-rollout.md).

``db/scope.py`` decides who a PostgREST call runs as; this module only keeps
score. :func:`record` is fed by ``db/scope.py`` for the two refusals a
user-scoped request can meet: a query with no session subject from a path not
marked service (``db.unscoped_query``, 500) and a user-scoped call PostgREST
refused (``db.rls_denied``, 403 -> 404). It writes ONE structured line (the
:data:`LOG_TOKEN` prefix, ``key=value`` fields: a stdlib log line, so it
lands in the Railway service logs (stdout) — grep there; it is not shipped to
Logfire) and bumps a per-key counter.

What is recorded: event, kind, mode, HTTP method, route TEMPLATE (never the
raw path), table/rpc name, operation, HTTP status, PostgREST error code, the
request id and the opaque user id. Never row contents, never a raw path,
never an error message.

The tally is per process (each uvicorn worker has its own) and resets on
deploy; ``GET /api/admin/analytics/db-scope`` returns it next to the
cross-worker view built from the ``events`` table. Nothing here does I/O.
"""
from __future__ import annotations

import logging
import os
import threading
import time
from datetime import datetime, timezone
from typing import Optional

logger = logging.getLogger("sapling.db_scope")

#: Every line this module logs starts with this token: grep for it.
LOG_TOKEN = "db_scope.refusal"

#: The ``mode`` field of every key. There is one mode since the flag was
#: removed (Trov #199); the field stays because the report's key layout (and
#: the ``db_scope_divergences()`` SQL function's) carries it.
MODE = "enforce"

#: The fields that group a refusal in the tally (and in the admin report).
KEY_FIELDS = ("event", "kind", "mode", "method", "route", "target", "op", "status", "code")

#: Distinct keys kept per tally. Route templates x tables x ops is naturally
#: bounded; the cap only stops a pathological source from growing memory.
MAX_KEYS = 2_000

_lock = threading.Lock()
_started = time.time()
#: key tuple -> [count, first_seen, last_seen, last_request_id]
_divergences: dict[tuple, list] = {}
_dropped = 0


def _clean(value) -> str:
    """One log/report token: no spaces, never empty, bounded."""
    if value is None or value == "":
        return "-"
    text = str(value)
    return "".join(c if c.isprintable() and not c.isspace() else "_" for c in text)[:200]


def _bump(store: dict, key: tuple, request_id: Optional[str]) -> None:
    global _dropped
    now = time.time()
    with _lock:
        hit = store.get(key)
        if hit is None:
            if len(store) >= MAX_KEYS:
                _dropped += 1
                return
            store[key] = [1, now, now, request_id]
            return
        hit[0] += 1
        hit[2] = now
        if request_id:
            hit[3] = request_id


def key_of(fields: dict) -> tuple:
    """The grouping key (:data:`KEY_FIELDS`) for one refusal. The ONE
    normalisation both views use — this process's tally and the admin
    report's grouping of ``events`` rows — so the same divergence has the
    same key in both: values pass through :func:`_clean`, and a missing
    value (None or "") is None."""
    return tuple(None if fields.get(k) in (None, "") else _clean(fields.get(k))
                 for k in KEY_FIELDS)


def format_line(fields: dict) -> str:
    """The one log line for a refusal (also what tests and the runbook
    grep for). Field order is fixed so a line reads the same every time."""
    order = KEY_FIELDS + ("request_id", "user")
    return LOG_TOKEN + " " + " ".join(f"{k}={_clean(fields.get(k))}" for k in order)


def record(*, event: str, kind: str, method: Optional[str], route: Optional[str],
           target: Optional[str], op: Optional[str], status: Optional[int] = None,
           code: Optional[str] = None, request_id: Optional[str] = None,
           user: Optional[str] = None, level: int = logging.WARNING) -> None:
    """Log one structured line and count it. Never raises."""
    fields = {
        "event": event, "kind": kind, "mode": MODE, "method": method or "?",
        "route": route or "?", "target": target or "?", "op": op or "?",
        "status": status, "code": code, "request_id": request_id, "user": user,
    }
    try:
        logger.log(level, "%s", format_line(fields))
        _bump(_divergences, key_of(fields), request_id)
    except Exception:  # pragma: no cover - observability never breaks a request
        logger.debug("db scope refusal not recorded", exc_info=True)


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat()


def snapshot(limit: int = 100) -> dict:
    """This process's tally, highest counts first."""
    with _lock:
        div = sorted(_divergences.items(), key=lambda kv: -kv[1][0])[:limit]
        dropped = _dropped
        div_keys = len(_divergences)
    return {
        "pid": os.getpid(),
        "since": _iso(_started),
        "divergences": [
            {**dict(zip(KEY_FIELDS, key, strict=True)), "count": v[0], "first_seen": _iso(v[1]),
             "last_seen": _iso(v[2]), "last_request_id": v[3]}
            for key, v in div
        ],
        "divergence_keys": div_keys,
        "dropped_keys": dropped,
    }


def reset() -> None:
    """Forget the tally (tests)."""
    global _dropped, _started
    with _lock:
        _divergences.clear()
        _dropped = 0
        _started = time.time()
