"""
backend/services/calendar_credentials.py

The Google Calendar connection's state machine (#765): what a failed token
refresh does, and what Disconnect does.

Two defects this module exists to answer:

* **Disconnect is sticky, and the grant is revoked.** Deleting our copy of the
  tokens left Sapling's access to the student's Google account live until they
  removed it themselves under myaccount.google.com, and Google kept including
  the calendar scopes in every later sign-in grant. ``prompt=consent`` means a
  reconnect still mints a fresh refresh token, so revoking costs the student
  nothing. #752 fixed the other half (sign-in UPDATEs the token row and never
  creates one, so a disconnected student is not reconnected unasked —
  ``services/auth/signin.py::_store_calendar_tokens``); the revoke is what was
  left. The revoke itself reuses the account-deletion helpers
  (``services/account_credentials.py``) — the same tokens, the same endpoint,
  the same "best effort, never raises, never under pytest" rule. Only the
  ``oauth_tokens`` row goes: a calendar disconnect must not take the student's
  Gradescope login with it, so ``remove_credentials`` (both tables) is NOT
  what this calls.

* **A dead grant is a typed error, not a 500.** A revoked, expired or
  unrefreshable token made ``creds.refresh()`` raise out of the route (a 500
  that tells the student nothing) while ``GET /status`` still read "connected"
  off the row. Google refusing the refresh token itself now marks the
  connection disconnected (the row goes, so /status is honest) and raises
  :class:`CalendarReconnectRequired`, which the route answers as a typed 409
  telling the student to reconnect. A Google that did not *answer* — a
  timeout, a transport failure, a refusal it marked retryable — is a different
  state with a different remedy: :class:`CalendarUnavailable` (503) and the
  row is KEPT, because wiping a working grant over a network blip would make
  the student reconnect for nothing.

Typed domain errors, no ``fastapi`` here (#118). ``routes/calendar.py``
::``_calendar_http_error`` is the ONE place they become an HTTP answer, in the
same coded-envelope shape as the Gradescope typed auth errors (#780,
``routes/gradescope.py::response_for_outcome``).
"""
from __future__ import annotations

import logging

from db.connection import table
from services import account_credentials

logger = logging.getLogger(__name__)

try:  # google-auth is absent in some deployments (routes/calendar.py guards too)
    from google.auth.exceptions import RefreshError as _RefreshError
except ImportError:  # pragma: no cover - exercised by the import-less deploy
    _RefreshError = None


#: Typed calendar error codes on the wire (``error.code``; the Gradescope
#: shape, #780). The frontend keys its copy on these, so they are stable.
CAL_NOT_CONFIGURED = "calendar_not_configured"
CAL_NOT_CONNECTED = "calendar_not_connected"
CAL_RECONNECT_REQUIRED = "calendar_reconnect_required"
CAL_UNAVAILABLE = "calendar_unavailable"

NOT_CONFIGURED_DETAIL = "Google Calendar not configured"
#: Unchanged from before the typed errors: clients read `detail` too.
NOT_CONNECTED_DETAIL = (
    "Not connected to Google Calendar. Visit /api/calendar/auth-url?user_id=<id> to connect."
)
RECONNECT_REQUIRED_DETAIL = (
    "Google Calendar access has expired or was revoked. Reconnect Google Calendar to keep syncing."
)
UNAVAILABLE_DETAIL = "Couldn't reach Google Calendar. Please retry shortly."

#: What Google says when the refresh token itself is dead (revoked by the
#: student, expired, or issued to another client): the grant cannot come back
#: without a new consent, so the stored row is removed. Anything else from
#: Google is NOT read as a dead grant — see the module docstring.
DEAD_GRANT_ERRORS = ("invalid_grant", "invalid_token", "unauthorized_client")


class CalendarAuthError(Exception):
    """The calendar connection cannot be used for this request. ``code`` is
    the typed wire code, ``detail`` the student-facing message, ``status`` the
    HTTP status the route answers with."""

    code = CAL_NOT_CONNECTED
    status = 401
    detail = NOT_CONNECTED_DETAIL

    def __init__(self, detail: str | None = None):
        self.detail = detail or type(self).detail
        super().__init__(self.detail)


class CalendarNotConfigured(CalendarAuthError):
    """This deployment has no Google client (400), as before."""

    code = CAL_NOT_CONFIGURED
    status = 400
    detail = NOT_CONFIGURED_DETAIL


class CalendarNotConnected(CalendarAuthError):
    """No stored grant: the student never connected, or disconnected (401,
    the status this answered with before the typed codes)."""

    code = CAL_NOT_CONNECTED
    status = 401
    detail = NOT_CONNECTED_DETAIL


class CalendarReconnectRequired(CalendarAuthError):
    """The stored grant is dead; the student must connect again (409, the
    status the Gradescope twin `gradescope_reauth_required` uses)."""

    code = CAL_RECONNECT_REQUIRED
    status = 409
    detail = RECONNECT_REQUIRED_DETAIL


class CalendarUnavailable(CalendarAuthError):
    """Google did not answer (timeout, 5xx, retryable refusal). The stored
    grant is untouched and a retry may work (503)."""

    code = CAL_UNAVAILABLE
    status = 503
    detail = UNAVAILABLE_DETAIL


# ── Stored state ──────────────────────────────────────────────────────────────


def mark_disconnected(user_id: str) -> None:
    """Record that `user_id` has no working calendar grant: the row goes, so
    ``GET /api/calendar/status`` stops reporting "connected" (it reads the
    row) and the Calendar page offers Connect again. Never raises — it runs
    while answering a failure, and a database hiccup here must not turn the
    typed error back into a 500."""
    try:
        table("oauth_tokens").delete(filters={"user_id": f"eq.{user_id}"})
    except Exception as exc:  # noqa: BLE001 — best effort beside a typed error
        logger.warning(
            "[calendar] could not clear the dead grant of %s: %s", user_id, type(exc).__name__)


def disconnect(user_id: str) -> list[str]:
    """Disconnect `user_id`'s Google Calendar and return the tokens to revoke.

    Reads the tokens FIRST (once the row is gone nothing can revoke the
    grant), then deletes the ``oauth_tokens`` row — and only that row: the
    student's Gradescope login is a different connection. Raises on a database
    failure, so a disconnect that did not happen is not reported as one."""
    tokens = account_credentials.google_tokens(user_id)
    table("oauth_tokens").delete(filters={"user_id": f"eq.{user_id}"})
    return tokens


async def revoke_after_response(user_id: str, tokens: list[str]) -> None:
    """Revoke the disconnected grant at Google, after the response.

    The account delete's after-response half with its credential-delete retry
    turned off (the row is already gone, and a disconnect never touches
    Gradescope): best effort, never raises, and a no-op under pytest or
    outside real model mode (``account_credentials.revoke_google_tokens``)."""
    await account_credentials.finish_removal(user_id, tokens, retry_delete=False)


# ── Refresh failures ──────────────────────────────────────────────────────────


def _refusal_text(exc: BaseException) -> str:
    """Everything Google said about the refusal, lowercased: ``RefreshError``
    carries the parsed token-endpoint payload in ``args`` (a dict with
    ``error``/``error_description``, plus the message)."""
    parts: list[str] = []
    for arg in getattr(exc, "args", ()) or ():
        if isinstance(arg, dict):
            parts += [str(v) for v in arg.values() if isinstance(v, (str, int))]
        else:
            parts.append(str(arg))
    return " ".join(parts).lower()


def is_dead_grant(exc: BaseException) -> bool:
    """True when Google refused the refresh TOKEN (so only a new consent can
    fix it), rather than failing to answer. A refusal google-auth itself
    marked ``retryable`` is never a dead grant."""
    if _RefreshError is None or not isinstance(exc, _RefreshError):
        return False
    if getattr(exc, "retryable", False):
        return False
    return any(marker in _refusal_text(exc) for marker in DEAD_GRANT_ERRORS)


def refresh_failure(user_id: str, exc: BaseException) -> CalendarAuthError:
    """The typed error for a ``creds.refresh()`` that raised — marking the
    connection disconnected first when the grant is dead. Returned, not
    raised, so the caller keeps the ``raise ... from exc`` chain (the shape
    ``routes/gradescope.py::_upstream_error`` uses).

    Nothing about a token is logged, only the exception type."""
    if is_dead_grant(exc):
        logger.info(
            "[calendar] Google refused the stored refresh token of %s (%s); disconnected",
            user_id, type(exc).__name__)
        mark_disconnected(user_id)
        return CalendarReconnectRequired()
    if (
        _RefreshError is not None and isinstance(exc, _RefreshError)
        and not getattr(exc, "retryable", False)
    ):
        # Refused, but not over the token itself (a payload we do not
        # recognise): tell the student to reconnect, but KEEP the grant — it
        # may well still be good, and a reconnect overwrites the row anyway.
        logger.warning(
            "[calendar] token refresh for %s was refused (%s)", user_id, type(exc).__name__)
        return CalendarReconnectRequired()
    # Google did not answer, or said "try again" (a retryable refusal, a
    # timeout, a transport failure): nothing about the grant is known to be
    # wrong, so it stays and the student is asked to retry.
    logger.warning(
        "[calendar] token refresh for %s failed (%s)", user_id, type(exc).__name__)
    return CalendarUnavailable()


def unrefreshable(user_id: str) -> CalendarAuthError:
    """The typed error for a stored grant with an expired access token and no
    refresh token: nothing can refresh it, so every calendar call would fail
    inside Google's client (another 500) while /status read "connected".
    The connect flow refuses to store such a row (``calendar_error=
    no_refresh_token``); one written before that rule is cleared here."""
    logger.info("[calendar] the stored grant of %s has no refresh token; disconnected", user_id)
    mark_disconnected(user_id)
    return CalendarReconnectRequired()
