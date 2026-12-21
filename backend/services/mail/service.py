"""Transactional + broadcast email over Resend: the ONLY module that talks to it.

Every send goes through `send_email`, which:

1. drops a NOTIFICATION-category kind (`EMAIL_CATEGORIES`: broadcasts, and any
   future digest) for an account whose `user_settings.notification_email` is
   false — returned as `opted_out`, no row written. Transactional kinds (the
   waitlist/welcome lifecycle mail) ignore that setting;
2. refuses a recipient on the suppression list for the kind's SCOPE
   (`suppression_scope`): `all` (`email_suppressions`) for every kind but the
   operational ones, `ops_alert` (`email_alert_suppressions`) for those
   (staff alerts, which a broadcast unsubscribe must not stop, but which carry
   an unsubscribe link of their own that stops only them). An operational
   send is also refused by an `email_suppressions` row for a bounce or a
   complaint (`DELIVERABILITY_REASONS`): those are about the address, not a
   choice of what to receive. Recorded as
   `suppressed` (an earlier `skipped`/`failed` row for the key is flipped to
   `suppressed` too, so the ledger says why);
3. claims the send's `dedupe_key` in `email_sends` with INSERT … ON CONFLICT DO
   NOTHING before anything leaves the process. A key that is `sent`, or
   `queued` under a live lease, is never sent again: that is the "never twice"
   guarantee (revoke + re-approve does not re-send "you're in"). A key whose
   last attempt was `skipped` (no API key yet), `failed`, `suppressed` (since
   un-suppressed by an admin), or `queued` past `STALE_QUEUED_AFTER` (the
   process died mid-send, or its status write failed) can be re-claimed;
4. with no `RESEND_API_KEY` (the kill switch: tests, E2E, local dev) marks the
   row `skipped`; otherwise POSTs to Resend under the key's current
   Idempotency-Key (`_idempotency_key`), and marks it `sent` or `failed`.

The Idempotency-Key is reused only while the last attempt's outcome is
UNKNOWN: a re-claimed send whose earlier attempt may have reached Resend (a
transport error or timeout, a crash before the status write) sends the same
key, so Resend replays its stored result instead of delivering twice. After a
DEFINITIVE provider failure (a non-2xx response), `email_sends.idempotency_gen`
is bumped and the next attempt sends a new key, so a retry is a real retry and
not a replay of the cached failure. Resend keeps keys for 24 hours: a re-claim
after that window can still double-send an attempt whose outcome we never
learned. That is the residual risk (docs/email.md).

It never raises: an email is a side effect, and a failure must never fail the
request that triggered it. Routes enqueue through `send_in_background` (FastAPI
`BackgroundTasks`) so the response never waits on Resend either.

Recipient ADDRESSES are never written to the database. Rows key on
`recipient_hash` (keyed HMAC of the normalized address), and the error text
stored for a failure is scrubbed of anything address-shaped.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx

import config
from db.connection import page_all, pg_quote_value, table
from db.scope import runs_as_service
from services.session_tokens import derived_key

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"

#: One pooled client for every Resend call. Third-party HTTP, not Supabase, so
#: it is sanctioned outside db/connection.py (CLAUDE.md conventions).
_client = httpx.Client(timeout=10.0)

#: Resend's default limit is 2 requests/second per team. One process-wide gap
#: between requests keeps a broadcast under it; a 429 still gets one retry.
MIN_REQUEST_INTERVAL_S = 0.5
#: Ceiling on how long a 429's Retry-After may hold the sending thread.
MAX_RETRY_AFTER_S = 10.0
_sleep = time.sleep  # patched in tests
_throttle_lock = threading.Lock()
_next_slot = 0.0

_HASH_LABEL = b"sapling-email-v1"
_UNSUB_LABEL = b"sapling-email-unsubscribe-v1"
_HEX64 = re.compile(r"^[0-9a-f]{64}$")
# The lookbehind starts a match only at the beginning of a run of address
# characters: without it, `sub` re-scans a long @-less run from every offset
# (quadratic). Same matches either way.
_EMAILISH = re.compile(r"(?<![^\s@<>\"'(),;:])[^\s@<>\"'(),;:]+@[^\s@<>\"'(),;:]+")
_MAX_ERROR_LEN = 300

#: How long a `queued` claim is trusted before it is presumed dead. One live
#: send holds its row for at most ~35 s (two 10 s HTTP timeouts plus a capped
#: Retry-After), so this is far past any real attempt.
STALE_QUEUED_AFTER = timedelta(minutes=15)

#: The ONE kind → category map. "transactional" mail is about the person's own
#: account or signup and always sends (the suppression list aside);
#: "notification" mail (broadcasts, digests, marketing) also honours
#: `user_settings.notification_email`; "operational" mail is a staff-only
#: alert that a broadcast/newsletter unsubscribe must not stop, so it skips the
#: opt-out and checks its OWN suppression scope (`ops_alert`), which its own
#: unsubscribe link and List-Unsubscribe header set, plus a bounce or
#: complaint in `email_suppressions` (the dedupe claim still applies). A kind
#: missing here is treated as "notification", so a new
#: kind respects the opt-out until classified.
EMAIL_CATEGORIES: dict[str, str] = {
    "waitlist_confirmation": "transactional",
    "waitlist_approved": "transactional",
    "welcome": "transactional",
    "broadcast_test": "transactional",  # the admin mailing themself
    "broadcast": "notification",
    # Staff-only alerts (services/spend_alerts.py): they must reach an admin
    # whatever their notification preference or unsubscribe history.
    "ops_alert": "operational",
}


def email_category(kind: str) -> str:
    return EMAIL_CATEGORIES.get(kind, "notification")


#: What a suppression stops. `all`: every kind but the operational ones (an
#: unsubscribe from any ordinary email, a bounce, a complaint), and the
#: operational ones too when its reason is a `DELIVERABILITY_REASONS` one.
#: `ops_alert`: the operational alerts only (their own unsubscribe link). An
#: address can hold both.
SUPPRESSION_SCOPE_ALL = "all"
SUPPRESSION_SCOPE_OPS = "ops_alert"

#: `email_suppressions` reasons that say the ADDRESS should not be mailed (a
#: hard bounce, a spam complaint), as opposed to `unsubscribe`, its owner's
#: choice of what to receive. Mailing such an address again hurts the sending
#: domain whatever the kind, so these stop an operational send as well.
#: (The reason CHECK in 20261022063145_email.sql.)
DELIVERABILITY_REASONS = ("bounce", "complaint")
#: The owner's own choice: the weakest reason, which never replaces another.
SUPPRESSION_REASON_UNSUBSCRIBE = "unsubscribe"

#: Where each scope's suppressions live. One table per scope, same columns,
#: keyed on recipient_hash alone: `email_suppressions` is left exactly as it
#: was before scopes, so a backend from before them (still serving while a
#: deploy migrates) keeps writing it unchanged.
SUPPRESSION_TABLES: dict[str, str] = {
    SUPPRESSION_SCOPE_ALL: "email_suppressions",
    SUPPRESSION_SCOPE_OPS: "email_alert_suppressions",
}
SUPPRESSION_SCOPES = frozenset(SUPPRESSION_TABLES)


def suppression_scope(kind: str) -> str:
    """The suppression scope that stops `kind`, and that its unsubscribe link sets."""
    return SUPPRESSION_SCOPE_OPS if email_category(kind) == "operational" else SUPPRESSION_SCOPE_ALL


def _suppression_table(scope: str):
    try:
        return table(SUPPRESSION_TABLES[scope])
    except KeyError:
        raise ValueError(f"unknown suppression scope {scope!r}") from None


# ── Identity ────────────────────────────────────────────────────────────────


def _derived_key(label: bytes) -> bytes:
    # Read at call time (not import time) so a rotation or a test patch is seen.
    return derived_key(label, secret=getattr(config, "SESSION_SECRET", "") or "")


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def recipient_hash(email: str) -> str:
    """Stable, keyed identity of an address: what the email tables store
    instead of the address itself. Case- and whitespace-insensitive."""
    return hmac.new(
        _derived_key(_HASH_LABEL), normalize_email(email).encode("utf-8"), hashlib.sha256
    ).hexdigest()


def _token_sig(rhash: str, scope: str = SUPPRESSION_SCOPE_ALL) -> str:
    # The `all` signature is the original one (links already sent must keep
    # working); any other scope is signed in, so a link cannot be re-scoped.
    message = rhash if scope == SUPPRESSION_SCOPE_ALL else f"{rhash}:{scope}"
    return hmac.new(_derived_key(_UNSUB_LABEL), message.encode("ascii"), hashlib.sha256).hexdigest()


def unsubscribe_token(email: str, scope: str = SUPPRESSION_SCOPE_ALL) -> str:
    """`<recipient_hash>.<sig>` — URL-safe (hex + '.'), no expiry: an
    unsubscribe link in a years-old email must still work. The signature
    binds `scope`."""
    rhash = recipient_hash(email)
    return f"{rhash}.{_token_sig(rhash, scope)}"


def verify_unsubscribe_token(token: str | None, scope: str = SUPPRESSION_SCOPE_ALL) -> Optional[str]:
    """The recipient_hash a token names for `scope`, or None when it is
    malformed, forged, or signed for another scope."""
    if not token or not isinstance(token, str) or scope not in SUPPRESSION_SCOPES:
        return None
    rhash, sep, sig = token.strip().partition(".")
    if not sep or not _HEX64.match(rhash) or not _HEX64.match(sig):
        return None
    if not hmac.compare_digest(sig, _token_sig(rhash, scope)):
        return None
    return rhash


def unsubscribe_url(email: str, scope: str = SUPPRESSION_SCOPE_ALL) -> str:
    """Public one-click link that suppresses `email` for `scope`. Built on
    FRONTEND_URL because the frontend proxies /api/* to this backend
    (frontend/next.config.ts rewrites)."""
    base = (getattr(config, "FRONTEND_URL", "") or "").rstrip("/")
    url = f"{base}/api/email/unsubscribe?t={unsubscribe_token(email, scope)}"
    return url if scope == SUPPRESSION_SCOPE_ALL else f"{url}&scope={scope}"


def is_configured() -> bool:
    return bool((getattr(config, "RESEND_API_KEY", "") or "").strip())


# ── Suppressions ────────────────────────────────────────────────────────────


@runs_as_service  # #115: the suppression tables are service-only
def is_suppressed(
    rhash: str, scope: str = SUPPRESSION_SCOPE_ALL, *, reasons: Optional[tuple[str, ...]] = None,
) -> bool:
    """Whether `rhash` holds a `scope` suppression (with one of `reasons`,
    when given)."""
    filters = {"recipient_hash": f"eq.{rhash}"}
    if reasons is not None:
        filters["reason"] = f"in.({','.join(reasons)})"
    rows = _suppression_table(scope).select("recipient_hash", filters=filters, limit=1)
    return bool(rows)


@dataclass(frozen=True)
class Suppressions:
    """Every recipient_hash a `scope` send must skip, read once for a batch
    (`suppressions_for`) and handed to `send_email`, which then reads nothing
    per recipient. Same rule as `_stops_send`. A send of another scope
    ignores it and reads its own."""

    scope: str
    hashes: frozenset[str]


def _hashes_in(scope: str, *, reasons: Optional[tuple[str, ...]] = None) -> set[str]:
    filters = {"reason": f"in.({','.join(reasons)})"} if reasons is not None else None
    return {
        r["recipient_hash"]
        for r in page_all(_suppression_table(scope), "recipient_hash,reason",
                          filters=filters, order="recipient_hash.asc")
        if r.get("recipient_hash")
    }


@runs_as_service  # #115: the suppression tables are service-only
def suppressions_for(scope: str) -> Suppressions:
    """The `Suppressions` of `scope`: its own table, and for an operational
    scope also the bounces and complaints in the `all` table (as
    `_stops_send`). One paged read per table. Raises on a DB error (the
    caller then lets each send read its own)."""
    hashes = _hashes_in(scope)
    if scope == SUPPRESSION_SCOPE_OPS:
        hashes |= _hashes_in(SUPPRESSION_SCOPE_ALL, reasons=DELIVERABILITY_REASONS)
    return Suppressions(scope, frozenset(hashes))


def _stops_send(rhash: str, scope: str) -> bool:
    """Whether a suppression stops a send of `scope`: any row of its own
    scope, and for an operational send also a bounce or complaint in the
    `all` table (an unsubscribe there does not stop it). Raises on a DB error."""
    if is_suppressed(rhash, scope):
        return True
    return scope == SUPPRESSION_SCOPE_OPS and is_suppressed(
        rhash, SUPPRESSION_SCOPE_ALL, reasons=DELIVERABILITY_REASONS,
    )


@runs_as_service  # #115: the suppression tables are service-only
def suppress(rhash: str, reason: str = "unsubscribe", scope: str = SUPPRESSION_SCOPE_ALL) -> None:
    """Add a hash to `scope`'s suppression table. Idempotent, and a stronger
    reason wins: a bounce or complaint (`DELIVERABILITY_REASONS`) replaces
    whatever reason the row had (an earlier unsubscribe would otherwise hide
    it from the ops-alert check, which filters on those reasons), while an
    unsubscribe only makes sure a row exists and never downgrades one. Both
    are the same upsert on `recipient_hash` a backend from before scopes
    makes; the row keeps its original timestamp. Raises on a DB error (the
    unsubscribe page must not claim success it did not get)."""
    if reason not in (SUPPRESSION_REASON_UNSUBSCRIBE, *DELIVERABILITY_REASONS):
        raise ValueError(f"unknown suppression reason {reason!r}")
    _suppression_table(scope).upsert(
        {"recipient_hash": rhash, "reason": reason},
        on_conflict="recipient_hash",
        ignore_duplicates=reason not in DELIVERABILITY_REASONS,
    )


@runs_as_service  # #115: the suppression tables are service-only
def unsuppress(rhash: str, scope: str = SUPPRESSION_SCOPE_ALL) -> bool:
    """Remove a hash's `scope` suppression. True when a row was removed.
    Raises on a DB error, like `suppress`."""
    return bool(_suppression_table(scope).delete(
        filters={"recipient_hash": f"eq.{rhash}"},
    ))


def unsuppress_all_scopes(rhash: str) -> list[str]:
    """The admin undo: lift `rhash` from EVERY scope's suppression table (an
    accidental ops-alert unsubscribe, or a mail client's one-click POST on an
    alert, is as much a mistake to undo as a broadcast one). Returns the
    scopes a row was removed from, sorted. Raises on a DB error."""
    return sorted(scope for scope in SUPPRESSION_TABLES if unsuppress(rhash, scope))


# ── Notification opt-out (user_settings.notification_email) ──────────────────

#: The opt-out set is read at most this often per process, so a broadcast
#: does not re-read it per recipient. Also the bound on how long a Settings
#: toggle can take to reach a running send.
OPT_OUT_TTL_S = 60.0
_opt_out_lock = threading.Lock()
_opt_out_cache: Optional[tuple[float, frozenset]] = None


def clear_opt_out_cache() -> None:
    global _opt_out_cache
    with _opt_out_lock:
        _opt_out_cache = None


@runs_as_service  # #115: reads every user's opt-out
def notification_opt_out_hashes(*, fresh: bool = False) -> frozenset:
    """recipient_hash of every account with `notification_email = false`.

    `users.email` is encrypted with a random nonce, so the match is by hash
    after decrypting. Raises on a DB error: the caller decides whether that
    means "don't send" (send_email) or "can't answer" (an audience count)."""
    global _opt_out_cache
    now = time.monotonic()
    with _opt_out_lock:
        cached = _opt_out_cache
    if not fresh and cached is not None and now - cached[0] < OPT_OUT_TTL_S:
        return cached[1]

    from services.encryption import bind, decrypt_if_present

    ids = [
        r["user_id"]
        for r in page_all(
            table("user_settings"), "user_id",
            filters={"notification_email": "eq.false"}, order="user_id.asc",
        )
        if r.get("user_id")
    ]
    hashes: set[str] = set()
    for i in range(0, len(ids), 100):
        chunk = ",".join(pg_quote_value(u) for u in ids[i:i + 100])
        for r in table("users").select("id,email", filters={"id": f"in.({chunk})"}) or []:
            address = (decrypt_if_present(
                r.get("email"), bind=bind("users", "email", r)) or "").strip()
            if "@" in address:  # undecryptable ciphertext has no "@"
                hashes.add(recipient_hash(address))
    result = frozenset(hashes)
    with _opt_out_lock:
        _opt_out_cache = (now, result)
    return result


# ── Sending ─────────────────────────────────────────────────────────────────


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _stale_queued_cutoff() -> str:
    """ISO instant before which a `queued` claim is presumed dead. 'Z', not
    '+00:00', so the value needs no URL-escaping inside a logic tree."""
    return (datetime.now(timezone.utc) - STALE_QUEUED_AFTER).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


def _reclaimable_filter(statuses: str) -> str:
    """PostgREST `or=` tree: a row in one of `statuses`, or a dead `queued` one."""
    cutoff = pg_quote_value(_stale_queued_cutoff())
    return (
        f"(status.in.({statuses}),"
        f"and(status.eq.queued,claimed_at.lt.{cutoff}),"
        "and(status.eq.queued,claimed_at.is.null))"
    )


def _scrub(message: str, to: str) -> str:
    """Short, address-free error text for `email_sends.error`."""
    text = str(message or "")
    for needle in {to, (to or "").strip(), normalize_email(to)}:
        if needle:
            text = re.sub(re.escape(needle), "<recipient>", text, flags=re.IGNORECASE)
    text = _EMAILISH.sub("<address>", text)
    text = " ".join(text.split())
    return text[:_MAX_ERROR_LEN]


def _throttle() -> None:
    global _next_slot
    with _throttle_lock:
        now = time.monotonic()
        wait = _next_slot - now
        if wait > 0:
            _sleep(wait)
            now = time.monotonic()
        _next_slot = now + MIN_REQUEST_INTERVAL_S


def _retry_after(resp: httpx.Response) -> float:
    try:
        value = float(resp.headers.get("retry-after", "1"))
    except (TypeError, ValueError):
        value = 1.0
    return max(MIN_REQUEST_INTERVAL_S, min(value, MAX_RETRY_AFTER_S))


def _idempotency_key(dedupe_key: str, gen: int) -> str:
    """The Resend Idempotency-Key for generation `gen` of a dedupe key: the key
    itself first, then `<key>#<gen>` after each definitive failure. Kept within
    Resend's 256-character limit without cutting off the generation."""
    if not gen:
        return dedupe_key[:256]
    suffix = f"#{gen}"
    return dedupe_key[: 256 - len(suffix)] + suffix


def _error_name(resp: httpx.Response) -> str:
    try:
        body = resp.json()
    except ValueError:
        return ""
    return str(body.get("name") or "") if isinstance(body, dict) else ""


def _post_to_resend(payload: dict, idempotency_key: str) -> httpx.Response:
    headers = {
        "Authorization": f"Bearer {config.RESEND_API_KEY.strip()}",
        "Idempotency-Key": idempotency_key[:256],
    }
    _throttle()
    resp = _client.post(RESEND_URL, json=payload, headers=headers)
    if resp.status_code == 429:
        _sleep(_retry_after(resp))
        _throttle()
        resp = _client.post(RESEND_URL, json=payload, headers=headers)
    return resp


def _error_from_response(resp: httpx.Response) -> str:
    detail = ""
    try:
        body = resp.json()
        if isinstance(body, dict):
            detail = str(body.get("message") or body.get("name") or "")
    except ValueError:
        detail = ""
    return f"HTTP {resp.status_code}" + (f": {detail}" if detail else "")


def _mark(row_id: str, fields: dict, *, dedupe_key: str = "") -> bool:
    """Write a send's outcome. One retry; never raises. A write that still
    fails is logged at ERROR, not swallowed: the row stays `queued` until
    STALE_QUEUED_AFTER, then the next send of the key re-claims it (and the
    stable Idempotency-Key makes Resend replay, not re-deliver, within 24 h)."""
    for attempt in (1, 2):
        try:
            table("email_sends").update(fields, filters={"id": f"eq.{row_id}"})
            return True
        except Exception:  # noqa: BLE001 — the send already happened (or not); never raise
            if attempt == 2:
                logger.error(
                    "email_sends status write failed id=%s key=%s status=%s; the row stays "
                    "queued until its lease expires", row_id, dedupe_key, fields.get("status"),
                    exc_info=True,
                )
    return False


def _reclaim(dedupe_key: str) -> list:
    """Re-claim a key whose last attempt was `skipped`, `failed` or
    `suppressed` (the recipient has since been un-suppressed), or whose
    `queued` lease has expired.

    Conditional on that state, so of two concurrent re-claims only one gets
    the row back. Never raises.
    """
    try:
        return table("email_sends").update(
            {"status": "queued", "error": None, "claimed_at": _now_iso()},
            filters={
                "dedupe_key": f"eq.{dedupe_key}",
                "or": _reclaimable_filter("skipped,failed,suppressed"),
            },
        ) or []
    except Exception:  # noqa: BLE001
        logger.warning("email re-claim failed key=%s", dedupe_key, exc_info=True)
        return []


def _record_suppressed(dedupe_key: str) -> None:
    """A suppressed recipient whose key already has a row: flip a
    `skipped`/`failed`/dead-`queued` row to `suppressed`, so the ledger says
    why it will never go out. A `sent` row is history and stays. Never raises."""
    try:
        table("email_sends").update(
            {"status": "suppressed", "error": None},
            filters={"dedupe_key": f"eq.{dedupe_key}", "or": _reclaimable_filter("skipped,failed")},
        )
    except Exception:  # noqa: BLE001
        logger.warning("email suppressed-status write failed key=%s", dedupe_key, exc_info=True)


@runs_as_service  # #115: email_sends and the suppression tables are service-only
def send_email(
    *,
    kind: str,
    to: str,
    subject: str,
    html: str,
    text: str,
    dedupe_key: str,
    broadcast_id: Optional[str] = None,
    suppressions: Optional[Suppressions] = None,
) -> str:
    """Send one email at most once per `dedupe_key`.

    `suppressions`: a batch's suppression set for this kind's scope, read
    once (`suppressions_for`); without it (or for another scope) the send
    reads its own.

    Returns the final status: "sent" | "skipped" | "failed" | "suppressed",
    "opted_out" (a notification-category kind to an account that turned email
    notifications off; nothing recorded), or "duplicate" when the key is
    already sent or held by a live attempt (nothing is sent). Never raises.
    """
    try:
        if not normalize_email(to):
            logger.warning("email send with no recipient kind=%s key=%s", kind, dedupe_key)
            return "failed"
        rhash = recipient_hash(to)
    except Exception:  # noqa: BLE001
        logger.warning("email recipient hashing failed kind=%s key=%s", kind, dedupe_key, exc_info=True)
        return "failed"

    category = email_category(kind)
    scope = suppression_scope(kind)
    if category == "notification":
        try:
            opted_out = rhash in notification_opt_out_hashes()
        except Exception:  # noqa: BLE001
            # Can't tell whether they opted out, so don't send. No row is
            # written, so a later run (a broadcast resume) tries again.
            logger.warning("email opt-out read failed kind=%s key=%s", kind, dedupe_key, exc_info=True)
            return "failed"
        if opted_out:
            logger.info("email notifications off; not sent kind=%s key=%s", kind, dedupe_key)
            return "opted_out"

    try:
        if suppressions is not None and suppressions.scope == scope:
            suppressed = rhash in suppressions.hashes
        else:
            suppressed = _stops_send(rhash, scope)
        row = {
            "kind": kind,
            "dedupe_key": dedupe_key,
            "recipient_hash": rhash,
            "status": "suppressed" if suppressed else "queued",
            "claimed_at": _now_iso(),
        }
        if broadcast_id:
            row["broadcast_id"] = broadcast_id
        claimed = table("email_sends").upsert(
            row, on_conflict="dedupe_key", ignore_duplicates=True,
        )
    except Exception:  # noqa: BLE001
        # Without a claim there is no "never twice" guarantee, so do not send.
        logger.warning("email claim failed kind=%s key=%s", kind, dedupe_key, exc_info=True)
        return "failed"

    if suppressed:
        if not claimed:
            _record_suppressed(dedupe_key)
        logger.info("email suppressed kind=%s key=%s", kind, dedupe_key)
        return "suppressed"
    if not claimed:
        claimed = _reclaim(dedupe_key)
    if not claimed:
        logger.info("email already claimed kind=%s key=%s", kind, dedupe_key)
        return "duplicate"

    row_id = claimed[0].get("id")
    try:
        gen = int(claimed[0].get("idempotency_gen") or 0)
    except (TypeError, ValueError):
        gen = 0

    if not is_configured():
        logger.info("RESEND_API_KEY unset; email skipped kind=%s key=%s", kind, dedupe_key)
        _mark(row_id, {"status": "skipped"}, dedupe_key=dedupe_key)
        return "skipped"

    payload: dict = {
        "from": config.EMAIL_FROM,
        "to": [to.strip()],
        "subject": subject,
        "html": html,
        "text": text,
    }
    payload["headers"] = {
        # Suppresses this kind's scope only: an ops alert's stops ops alerts.
        "List-Unsubscribe": f"<{unsubscribe_url(to, scope)}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
    reply_to = (getattr(config, "EMAIL_REPLY_TO", "") or "").strip()
    if reply_to:
        payload["reply_to"] = reply_to

    # Same key while the last outcome is unknown (Resend replays instead of
    # mailing again); a new generation after a definitive failure (a replay of
    # the cached failure would make every retry a no-op for 24 h). Resend
    # holds keys for 24 h; a re-claim after that can double-send an attempt
    # whose outcome we never learned (the documented residual risk).
    try:
        resp = _post_to_resend(payload, _idempotency_key(dedupe_key, gen))
    except Exception as exc:  # noqa: BLE001 — network/transport failure: outcome UNKNOWN
        error = type(exc).__name__
        logger.warning("email send failed kind=%s key=%s error=%s", kind, dedupe_key, error)
        _mark(row_id, {"status": "failed", "error": error}, dedupe_key=dedupe_key)
        return "failed"

    if resp.status_code == 409 and _error_name(resp) == "concurrent_idempotent_requests":
        # Another attempt with this key is in flight at Resend (a stale-queued
        # re-claim racing a live send): it owns the outcome and writes it to
        # this same row. Leave the row alone; if that attempt is dead too, the
        # row goes stale again and the next send re-claims it.
        logger.info("email already in flight at Resend kind=%s key=%s", kind, dedupe_key)
        return "duplicate"

    if 200 <= resp.status_code < 300:
        provider_id = None
        try:
            body = resp.json()
            if isinstance(body, dict):
                provider_id = body.get("id")
        except ValueError:
            provider_id = None
        _mark(row_id, {
            "status": "sent",
            "provider_message_id": provider_id,
            "sent_at": _now_iso(),
        }, dedupe_key=dedupe_key)
        return "sent"

    error = _scrub(_error_from_response(resp), to)
    logger.warning("email send failed kind=%s key=%s error=%s", kind, dedupe_key, error)
    fields: dict = {"status": "failed", "error": error}
    if not (resp.status_code == 409 and _error_name(resp) == "invalid_idempotent_request"):
        # Definitive: Resend answered and did not send. The next attempt gets a
        # fresh key. (A 409 for a changed payload means an earlier request with
        # this key reached Resend and its outcome is still unknown: keep it.)
        fields["idempotency_gen"] = gen + 1
    _mark(row_id, fields, dedupe_key=dedupe_key)
    return "failed"


def send_in_background(background_tasks, **kwargs) -> None:
    """Enqueue `send_email(**kwargs)` to run after the response is sent."""
    background_tasks.add_task(send_email, **kwargs)


# ── Trigger helpers (render + enqueue) ──────────────────────────────────────
#
# Each one is best-effort: a template or hashing error is logged and swallowed,
# because the request that triggered the email must still succeed.


def queue_waitlist_confirmation(background_tasks, email: str) -> None:
    from services.mail import templates as email_templates

    try:
        subject, html, text = email_templates.waitlist_confirmation(
            unsubscribe_url=unsubscribe_url(email),
        )
        send_in_background(
            background_tasks,
            kind="waitlist_confirmation",
            to=email,
            subject=subject,
            html=html,
            text=text,
            dedupe_key=f"waitlist_confirmation:{recipient_hash(email)}",
        )
    except Exception:  # noqa: BLE001
        logger.warning("could not queue waitlist confirmation", exc_info=True)


def queue_waitlist_approved(background_tasks, email: str, first_name: Optional[str] = None) -> None:
    from services.mail import templates as email_templates

    try:
        subject, html, text = email_templates.waitlist_approved(
            first_name,
            signin_url=signin_url(),
            unsubscribe_url=unsubscribe_url(email),
        )
        send_in_background(
            background_tasks,
            kind="waitlist_approved",
            to=email,
            subject=subject,
            html=html,
            text=text,
            dedupe_key=waitlist_approved_key(email),
        )
    except Exception:  # noqa: BLE001
        logger.warning("could not queue waitlist approval email", exc_info=True)


def _already_sent(dedupe_key: str) -> bool:
    """Whether the ledger records this key as `sent`. False on any error."""
    try:
        rows = table("email_sends").select(
            "status", filters={"dedupe_key": f"eq.{dedupe_key}"}, limit=1,
        )
    except Exception:  # noqa: BLE001
        logger.warning("email_sends status read failed key=%s", dedupe_key, exc_info=True)
        return False
    return bool(rows) and rows[0].get("status") == "sent"


def _send_then(on_sent, **kwargs) -> str:
    """`send_email`, then `on_sent()` once the mail has actually gone out:
    on `sent`, and on a `duplicate` whose ledger row is `sent` (an earlier
    delivery whose hook failed; without this the caller would re-run on every
    trigger forever). Never raises."""
    status = send_email(**kwargs)
    if on_sent is None:
        return status
    went_out = status == "sent" or (
        status == "duplicate" and _already_sent(kwargs.get("dedupe_key") or "")
    )
    if went_out:
        try:
            on_sent()
        except Exception:  # noqa: BLE001
            logger.warning("post-send hook failed key=%s", kwargs.get("dedupe_key"), exc_info=True)
    return status


def queue_welcome(
    background_tasks, *, email: str, user_id: str, first_name: Optional[str], on_sent=None,
) -> None:
    """Enqueue the welcome. `on_sent` runs only after a `sent` outcome (auth
    stamps `users.welcomed_at` there), so a `skipped`/`failed` welcome is
    retried on a later sign-in, and the `welcome:<user_id>` dedupe key keeps
    it to one delivery."""
    from services.mail import templates as email_templates

    try:
        subject, html, text = email_templates.welcome(
            first_name or None,
            app_url=app_url(),
            unsubscribe_url=unsubscribe_url(email),
        )
        background_tasks.add_task(
            _send_then,
            on_sent,
            kind="welcome",
            to=email,
            subject=subject,
            html=html,
            text=text,
            dedupe_key=f"welcome:{user_id}",
        )
    except Exception:  # noqa: BLE001
        logger.warning("could not queue welcome email", exc_info=True)


def waitlist_approved_key(email: str) -> str:
    return f"waitlist_approved:{recipient_hash(email)}"


def signin_url() -> str:
    """The landing page: its "Sign in" button starts Google OAuth."""
    return (getattr(config, "FRONTEND_URL", "") or "").rstrip("/") or "https://saplinglearn.com"


def app_url() -> str:
    return f"{signin_url()}/dashboard"
