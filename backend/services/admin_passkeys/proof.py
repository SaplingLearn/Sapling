"""The admin passkey proof: a signed cookie that says "this admin answered a
passkey check at `iat`, with passkey `pk`".

The verify endpoint (and a registration, which is itself a passkey check) sets
it; `guard.require_passkey` reads it on every admin request while the
`admin_passkeys` flag is on. It is signed with its own key derived from
SESSION_SECRET (`session_tokens.derived_key`), so it can never verify as a
session, nor a session as it. It carries no secret and grants nothing alone:
the request still needs a live admin session for the same `user_id`, the
passkey it names must still be registered, and a sign-out (which stamps
`users.sessions_valid_after`) revokes it like a session.

Cookie: `__Host-sapling_admin_passkey` over https, the plain name over http
(local dev, E2E), the same split as the session cookie. HttpOnly, SameSite=
Strict (only the app's own pages call the admin API), lifetime the longest
window it can satisfy (config.ADMIN_PASSKEY_WINDOW_SECONDS).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import time
from typing import NamedTuple

from fastapi import Request, Response

import config
from services.session_tokens import derived_key

PROOF_TYP = "admin_passkey"
HOST_COOKIE_NAME = "__Host-sapling_admin_passkey"
PLAIN_COOKIE_NAME = "sapling_admin_passkey"
COOKIE_NAMES = (HOST_COOKIE_NAME, PLAIN_COOKIE_NAME)

_KEY_LABEL = b"sapling-admin-passkey-proof-v1"
#: Tolerance for an `iat` slightly in the future (clock skew between replicas).
_CLOCK_SKEW_SECONDS = 300


class Proof(NamedTuple):
    user_id: str
    passkey_id: str
    #: Unix seconds (to the millisecond) of the passkey check.
    issued_at: float


def cookie_name(secure: bool | None = None) -> str:
    secure = config.SECURE_COOKIES if secure is None else secure
    return HOST_COOKIE_NAME if secure else PLAIN_COOKIE_NAME


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(payload_b64: str) -> str:
    key = derived_key(_KEY_LABEL)
    return _b64(hmac.new(key, payload_b64.encode(), hashlib.sha256).digest())


def mint_proof(user_id: str, passkey_id: str, *, now: float | None = None) -> str:
    """A proof for `user_id`'s passkey check with passkey `passkey_id`, now."""
    if not config.SESSION_SECRET:
        raise RuntimeError("SESSION_SECRET is not configured; refusing to sign a passkey proof.")
    issued = time.time_ns() // 1_000_000 / 1000 if now is None else now
    payload = {
        "typ": PROOF_TYP,
        "user_id": user_id,
        "pk": passkey_id,
        "iat": issued,
        "exp": math.floor(issued) + config.ADMIN_PASSKEY_WINDOW_SECONDS,
    }
    payload_b64 = _b64(json.dumps(payload, separators=(",", ":")).encode())
    return f"{payload_b64}.{_sign(payload_b64)}"


def _number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value) if math.isfinite(value) else None


def parse_proof(token: str, *, now: float | None = None) -> Proof | None:
    """The proof `token` carries, or None when it is not a valid, unexpired
    proof (bad signature, wrong `typ`, malformed, expired, or dated ahead)."""
    if not token or not config.SESSION_SECRET:
        return None
    payload_b64, _, sig = token.partition(".")
    if not payload_b64 or not sig or not hmac.compare_digest(sig, _sign(payload_b64)):
        return None
    try:
        payload = json.loads(_unb64(payload_b64))
    except ValueError:
        return None
    if not isinstance(payload, dict) or payload.get("typ") != PROOF_TYP:
        return None
    user_id, passkey_id = payload.get("user_id"), payload.get("pk")
    iat, exp = _number(payload.get("iat")), _number(payload.get("exp"))
    if not isinstance(user_id, str) or not isinstance(passkey_id, str) or iat is None or exp is None:
        return None
    current = time.time() if now is None else now
    if exp < current or iat > current + _CLOCK_SKEW_SECONDS:
        return None
    return Proof(user_id, passkey_id, iat)


def read_proof(request: Request) -> Proof | None:
    """The proof the request's cookie carries (the `__Host-` name wins; the
    plain name is honoured only on an http backend, where it is THE name)."""
    token = request.cookies.get(HOST_COOKIE_NAME)
    if not token and not config.SECURE_COOKIES:
        token = request.cookies.get(PLAIN_COOKIE_NAME)
    return parse_proof(token or "")


def set_proof_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=cookie_name(),
        value=token,
        max_age=config.ADMIN_PASSKEY_WINDOW_SECONDS,
        httponly=True,
        secure=config.SECURE_COOKIES,
        samesite="strict",
        path="/",
    )


def clear_proof_cookie(response: Response) -> None:
    response.delete_cookie(
        key=cookie_name(),
        httponly=True,
        secure=config.SECURE_COOKIES,
        samesite="strict",
        path="/",
    )
