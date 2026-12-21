"""
backend/routes/calendar_connect.py

The Google Calendar consent flow: GET /api/calendar/auth-url and
GET /api/calendar/callback. Split out of routes/calendar.py (the route-length
ratchet, #118); calendar.py includes this router, so it keeps the
/api/calendar mount and the hide_calendar gate (main.py).
"""

import hmac as _hmac
import html
import re
import secrets

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi import Request as FastAPIRequest
from fastapi.responses import HTMLResponse, RedirectResponse

from config import (
    GOOGLE_CALENDAR_REDIRECT_URI,
    GOOGLE_CLIENT_ID,
    GOOGLE_SCOPES,
    FRONTEND_URL,
    SECURE_COOKIES,
)
from db.connection import table
from db.scope import service_route
from services.auth_guard import require_self
from services.encryption import bind, encrypt
# Reuse the sign-in flow's OAuth primitives (PKCE + HMAC-signed state cookie) as
# the single source of truth for CSRF handling — see services/auth/oauth_state.py.
# These are pure helpers with no request state, so importing them keeps the
# calendar connect flow DRY without duplicating the security-critical bits.
from services.auth.oauth_state import (
    CALENDAR_OAUTH_STATE_KEY_LABEL,
    _consume_oauth_nonce,
    _google_client_config,
    _encode_state,
    _decode_state,
    _generate_pkce_pair,
    _encode_oauth_cookie,
    _decode_oauth_cookie,
    covers_calendar,
    granted_scopes,
)

try:
    from google_auth_oauthlib.flow import Flow
    GOOGLE_AVAILABLE = True
except ImportError:
    GOOGLE_AVAILABLE = False

router = APIRouter()


# ── Google Calendar OAuth connect ─────────────────────────────────────────────
# The dedicated calendar consent flow (auth-url → Google → callback), and since
# sign-in asks for identity only, the ONLY way calendar access is first granted
# (onboarding's Connect step, the Calendar page). It asks for GOOGLE_SCOPES and
# lands the tokens in `oauth_tokens` only when the grant covers all of them. It
# was dropped in the SQLite→Supabase migration (#61) even though
# config.GOOGLE_SCOPES and the frontend "Connect Google"
# button still target it.
#
# `oauth_tokens` therefore holds a row only for a grant that reaches the
# calendar: only this callback creates one, and both it and sign-in
# (services/auth/signin.py, which only refreshes an existing row) refuse to
# store anything less. A row written before that rule came from a flow that
# asked for the calendar scopes, and oauthlib's scope check (on until this
# change) failed that flow's exchange unless Google granted exactly the scopes
# it asked for. That is what lets GET /status read "connected" off the row.

CALENDAR_OAUTH_STATE_COOKIE = "sapling_calendar_oauth_state"
_CALENDAR_OAUTH_COOKIE_MAX_AGE = 600

#: Where a connect, successful or not, may send the student (`next` on
#: /auth-url): an internal path, exactly one of these. Anything else is ignored.
CALENDAR_NEXT_PATHS = frozenset({"/dashboard", "/gradebook", "/calendar", "/settings/connections"})
_CALENDAR_DEFAULT_NEXT = "/calendar"


def _clean_calendar_next(value) -> str | None:
    return value if isinstance(value, str) and value in CALENDAR_NEXT_PATHS else None


def _has_stored_refresh_token(user_id: str) -> bool:
    rows = table("oauth_tokens").select("refresh_token", filters={"user_id": f"eq.{user_id}"})
    return bool(rows and rows[0].get("refresh_token"))


_GOOGLE_SUB_RE = re.compile(r"[0-9]{1,64}")


def _login_hint(user_id: str) -> str | None:
    """The Google account to preselect on the consent screen. A Sapling user id
    is ``user_<google sub>`` (services/auth/signin.py) and Google takes a sub as
    ``login_hint``, so the student skips the account picker and lands on the
    account they signed in with. Any other id shape gets no hint (Google then
    shows its picker, as before); never a DB read."""
    sub = user_id[len("user_"):] if user_id.startswith("user_") else ""
    return sub if _GOOGLE_SUB_RE.fullmatch(sub) else None


def _calendar_client_config() -> dict:
    """Sign-in client config, re-pointed at the calendar redirect URI. The
    consent flow and the token exchange must use the SAME redirect_uri or Google
    rejects the code, so both routes go through this."""
    cfg = _google_client_config()
    cfg["web"]["redirect_uris"] = [GOOGLE_CALENDAR_REDIRECT_URI]
    return cfg


@router.get("/auth-url")
def calendar_auth_url(
    request: FastAPIRequest,
    user_id: str = Query(...),
    next_path: str | None = Query(None, alias="next"),
):
    """Begin the Google Calendar consent flow for the authenticated user.

    ``require_self`` ties the initiating request to the caller's session, and the
    user_id is then sealed into the HMAC-signed state cookie — so the callback
    binds the resulting tokens to *this* user and never to an attacker-supplied
    parameter (the holistic auth-scoping concern on #61, sibling of #123).

    ``next`` (optional) is where the connect lands, whether it works or not: one of
    ``CALENDAR_NEXT_PATHS``, anything else ignored. It is sealed in the same
    signed cookie and re-checked at the callback, so the redirect target is
    only ever one this route allowed.
    """
    require_self(user_id, request)
    if not GOOGLE_AVAILABLE or not GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=400, detail="Google Calendar not configured")

    code_verifier, code_challenge = _generate_pkce_pair()
    nonce = secrets.token_urlsafe(32)

    flow = Flow.from_client_config(_calendar_client_config(), scopes=GOOGLE_SCOPES)
    flow.redirect_uri = GOOGLE_CALENDAR_REDIRECT_URI
    extra = {}
    hint = _login_hint(user_id)
    if hint:
        extra["login_hint"] = hint  # skip the account picker: the signed-in account
    auth_url, _ = flow.authorization_url(
        prompt="consent",             # force a refresh_token even on re-consent
        access_type="offline",        # so long-lived sync survives token expiry
        include_granted_scopes="true",  # add calendar to the sign-in grant
        state=_encode_state({"action": "calendar", "n": nonce}),
        code_challenge=code_challenge,
        code_challenge_method="S256",
        **extra,
    )

    cookie = {"n": nonce, "cv": code_verifier, "uid": user_id}
    clean_next = _clean_calendar_next(next_path)
    if clean_next:
        cookie["next"] = clean_next

    resp = RedirectResponse(auth_url)
    resp.set_cookie(
        key=CALENDAR_OAUTH_STATE_COOKIE,
        # Its own derived key (P1-10): a sign-in state cookie is not a calendar one.
        value=_encode_oauth_cookie(cookie, key_label=CALENDAR_OAUTH_STATE_KEY_LABEL),
        max_age=_CALENDAR_OAUTH_COOKIE_MAX_AGE,
        httponly=True,
        secure=SECURE_COOKIES,
        samesite="lax",
        path="/",
    )
    return resp


#: Headers on every callback answer. The callback is an OAuth endpoint, not a
#: page: keep it out of search results and caches, and never send its ?code=
#: on as a Referer.
_CALLBACK_HEADERS = {
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}

_NO_CONNECT_PAGE = (
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
    "<meta name=\"robots\" content=\"noindex, nofollow\">"
    "<title>Sapling</title></head><body>"
    "<p>This address finishes connecting Google Calendar to Sapling. It only works "
    "right after you choose Connect Google Calendar in Sapling.</p>"
    "<p><a href=\"{home}\">Go to Sapling</a></p>"
    "</body></html>"
)


def _quiet(resp):
    resp.headers.update(_CALLBACK_HEADERS)
    return resp


def _no_connect_in_progress() -> HTMLResponse:
    """The callback hit with no connect in progress in this browser.

    Google Safe Browsing flagged this URL as deceptive (2026-12-12): its
    crawler arrives with no state cookie, and the old answer redirected it to
    /calendar, which for a signed-out visitor is the Google sign-in screen. An
    OAuth callback that lands a stranger on a Google sign-in is the shape of a
    credential-phishing page. So a callback with no cookie now gets a plain
    page with no form and no automatic redirect; a real connect always carries
    the cookie set by /auth-url, so nothing changes for a student."""
    home = FRONTEND_URL.strip().rstrip("/") or "/"
    return _quiet(HTMLResponse(_NO_CONNECT_PAGE.format(home=html.escape(home, quote=True)),
                               status_code=400))


# #115: Google's redirect carries no session; the user comes from the signed
# state cookie -> service role under db_user_scope.
@router.get("/callback", dependencies=[Depends(service_route)])
def calendar_callback(
    request: FastAPIRequest,
    code: str = Query(None),
    state: str = Query(None),
    error: str = Query(None),
):
    """Handle Google's redirect: validate CSRF state, exchange the code, and
    store the tokens scoped to the user sealed in the signed state cookie.

    Success AND failure land on the cookie's ``next`` (re-checked against
    ``CALENDAR_NEXT_PATHS``; default /calendar), with ``connected=true`` or
    ``calendar_error=<code>``: a failed connect keeps onboarding's hand-off
    (``next=/settings/connections`` for Gradescope), and /calendar may be hidden
    (``hide_calendar``). With no state cookie at all there is no connect to
    finish, and the answer is a plain 400 page (``_no_connect_in_progress``)."""
    cookie_payload = _decode_oauth_cookie(
        request.cookies.get(CALENDAR_OAUTH_STATE_COOKIE), key_label=CALENDAR_OAUTH_STATE_KEY_LABEL,
    )
    if not cookie_payload:
        # No connect in progress in this browser: a crawler, a shared or
        # bookmarked link, or a cookie past its 10 minutes. Answer here with a
        # plain page instead of redirecting into the app's sign-in (see
        # _no_connect_in_progress).
        return _no_connect_in_progress()
    landing = _clean_calendar_next(cookie_payload.get("next")) or _CALENDAR_DEFAULT_NEXT

    def _finish(query: str) -> RedirectResponse:
        resp = _quiet(RedirectResponse(f"{FRONTEND_URL}{landing}?{query}"))
        resp.set_cookie(
            key=CALENDAR_OAUTH_STATE_COOKIE,
            value="",
            max_age=0,
            httponly=True,
            secure=SECURE_COOKIES,
            samesite="lax",
            path="/",
        )
        return resp

    if error:
        # User denied consent (or Google returned an error) — bounce cleanly.
        return _finish("calendar_error=access_denied")
    if not GOOGLE_AVAILABLE:
        return _finish("calendar_error=google_not_configured")
    if not code:
        return _finish("calendar_error=missing_code")

    # CSRF: the state nonce must match the one sealed in the signed cookie, and
    # the user_id is read from that cookie (not a request param) so tokens can
    # only ever bind to the session that initiated the connect.
    state_nonce = (_decode_state(state) or {}).get("n") if state else None
    cookie_nonce = cookie_payload.get("n")
    user_id = cookie_payload.get("uid")
    if (
        not cookie_nonce
        or not state_nonce
        or not user_id
        or not _hmac.compare_digest(str(state_nonce), str(cookie_nonce))
    ):
        return _finish("calendar_error=invalid_state")
    # #756, as at sign-in: one callback per state. Consumed before the code
    # exchange, so a replay within the cookie's 10 minutes (another code, the
    # same state) can never overwrite the student's stored tokens.
    if not _consume_oauth_nonce(str(cookie_nonce)):
        return _finish("calendar_error=invalid_state")

    # No scopes on the exchange Flow. include_granted_scopes makes Google
    # answer with every scope granted (sign-in's identity scopes too), and a
    # student can untick a calendar box on Google's screen; oauthlib raises
    # "Scope has changed" on either, which failed every connect as
    # oauth_exchange_failed. The granted set is checked below instead.
    flow = Flow.from_client_config(_calendar_client_config(), scopes=None)
    flow.redirect_uri = GOOGLE_CALENDAR_REDIRECT_URI
    try:
        flow.fetch_token(code=code, code_verifier=cookie_payload.get("cv"))
    except Exception:  # noqa: BLE001 — any token-exchange failure (oauthlib raises many types) is reported as oauth_exchange_failed
        return _finish("calendar_error=oauth_exchange_failed")
    creds = flow.credentials
    if not creds.token:
        # A successful exchange always carries an access token; treat one
        # without as a failed exchange rather than encrypting None.
        return _finish("calendar_error=oauth_exchange_failed")

    # Connected means calendar access: a grant missing a calendar scope is
    # not stored, so a stored token is always one that reaches the calendar.
    if not covers_calendar(granted_scopes(creds, GOOGLE_SCOPES)):
        return _finish("calendar_error=scope_denied")

    row = {
        "user_id": user_id,
        "access_token": encrypt(creds.token, bind=bind("oauth_tokens", "access_token", user_id)),
        # expires_at is TIMESTAMPTZ (0024): None, not "", when absent.
        "expires_at": creds.expiry.isoformat() if creds.expiry else None,
    }
    # prompt=consent normally returns one; without it, keep the stored one.
    # With none stored either, the access token stops working within the hour
    # while /status would say "connected": store nothing and report a failure.
    if creds.refresh_token:
        row["refresh_token"] = encrypt(
            creds.refresh_token, bind=bind("oauth_tokens", "refresh_token", user_id))
    elif not _has_stored_refresh_token(user_id):
        return _finish("calendar_error=no_refresh_token")
    table("oauth_tokens").upsert(row, on_conflict="user_id")
    return _finish("connected=true")
