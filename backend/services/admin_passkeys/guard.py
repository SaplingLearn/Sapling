"""Admin passkey enforcement: what `auth_guard.require_admin` asks once the
`admin_passkeys` flag is on, and the rule for adding a passkey.

* `require_passkey`: the admin must hold a passkey (else 401
  `passkey_setup_required`) and the request must carry a proof
  (`proof.py`) of a passkey check within the window, for THIS admin, with a
  passkey still registered, made after their last sign-out (else 401
  `passkey_required`, with the window in `max_session_age_seconds`).
* `require_enrollment`: the first passkey needs a Google sign-in within
  config.ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS (401 `reauth_required`);
  every later one, and removing one, needs a passkey check that recent. A
  stolen Google account therefore cannot add its own passkey to an admin who
  already has one.

The flag resolves GLOBALLY and keeps its last good value through a flag-store
outage (`last_known_flag_on`): an outage must not quietly drop admins back to
the weaker Google-only step-up.
"""
from __future__ import annotations

import time

from fastapi import HTTPException, Request

import config
from services import auth_guard, feature_flags

from . import proof as proof_cookie
from . import store

FLAG = "admin_passkeys"
PASSKEY_REQUIRED = "passkey_required"
PASSKEY_SETUP_REQUIRED = "passkey_setup_required"


def enforced() -> bool:
    """Whether admin routes need a passkey check (the `admin_passkeys` flag)."""
    return feature_flags.last_known_flag_on(FLAG, None)


def setup_required() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail={
            "code": PASSKEY_SETUP_REQUIRED,
            "message": "Set up a passkey to use the admin console.",
        },
    )


def _passkey_required(window_seconds: int) -> HTTPException:
    return HTTPException(
        status_code=401,
        detail={
            "code": PASSKEY_REQUIRED,
            "message": "Verify with your passkey to continue.",
            "max_session_age_seconds": window_seconds,
        },
    )


def has_fresh_proof(request: Request, user_id: str, window_seconds: int, passkeys: set[str]) -> bool:
    """Whether the request proves a passkey check by `user_id` within
    `window_seconds`, with a passkey in `passkeys`, not revoked by sign-out."""
    found = proof_cookie.read_proof(request)
    if found is None or found.user_id != user_id or found.passkey_id not in passkeys:
        return False
    if (time.time() - found.issued_at) > window_seconds:
        return False
    valid_after = auth_guard.account_record(user_id).sessions_valid_after
    return valid_after is None or found.issued_at > valid_after


def require_passkey(request: Request, user_id: str, window_seconds: int) -> None:
    """401 unless `user_id` answered a passkey check within `window_seconds`."""
    passkeys = store.passkey_ids(user_id)
    if not passkeys:
        raise setup_required()
    if not has_fresh_proof(request, user_id, window_seconds, passkeys):
        raise _passkey_required(window_seconds)


def require_enrollment(request: Request, user_id: str) -> None:
    """The step-up for adding a passkey: a recent Google sign-in for the
    first one, a recent passkey check for every later one."""
    window = config.ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS
    passkeys = store.passkey_ids(user_id)
    if not passkeys:
        auth_guard.require_recent_sign_in(request, window)
        return
    if not has_fresh_proof(request, user_id, window, passkeys):
        raise _passkey_required(window)
