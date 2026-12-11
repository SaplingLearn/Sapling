"""The admin passkey endpoint bodies (#118 layout: the routes in
`routes/auth_passkeys.py` and `routes/admin_passkeys.py` are thin wrappers).

Each body takes the already-authorised admin's id and raises HTTPException
with a coded detail (`{"code", "message"}`) the frontend reads.
"""
from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException, Request

from db.connection import is_unique_violation
from services.admin_audit import log_admin_action
from services.request_limits import check_rate_limit

from . import ceremony, guard, store
from . import proof as proof_cookie

logger = logging.getLogger(__name__)

#: Ceremonies one admin may start or finish per window (register + verify).
RATE_LIMIT = 30
RATE_WINDOW_SECONDS = 600

REGISTER = "register"
VERIFY = "verify"


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _rate_limited(user_id: str) -> None:
    retry_after = check_rate_limit(
        f"admin_passkey:{user_id}", limit=RATE_LIMIT, window_sec=RATE_WINDOW_SECONDS,
    )
    if retry_after is not None:
        raise HTTPException(
            status_code=429,
            detail={"code": "passkey_rate_limited", "message": "Too many passkey attempts. Wait a few minutes."},
            headers={"Retry-After": str(retry_after)},
        )


def _challenge(user_id: str, purpose: str, challenge_id: str) -> bytes:
    stored = store.consume_challenge(user_id, purpose, challenge_id) if challenge_id else None
    if stored is None:
        raise _error(400, "passkey_challenge_expired", "That passkey prompt expired. Try again.")
    return ceremony.unb64url(stored)


# ── The admin's own passkeys (/api/auth/passkeys) ────────────────────────────


def list_mine(user_id: str) -> dict[str, Any]:
    return {"passkeys": store.list_passkeys(user_id), "enforced": guard.enforced()}


def start_registration(request: Request, user_id: str) -> dict[str, Any]:
    guard.require_enrollment(request, user_id)
    _rate_limited(user_id)
    existing = store.ceremony_rows(user_id)
    if len(existing) >= store.MAX_PASSKEYS_PER_ADMIN:
        raise _error(409, "passkey_limit", f"You can register up to {store.MAX_PASSKEYS_PER_ADMIN} passkeys.")
    challenge = ceremony.new_challenge()
    challenge_id = store.open_challenge(
        user_id, REGISTER, ceremony.b64url(challenge), ceremony.CHALLENGE_TTL_SECONDS,
    )
    options = ceremony.registration_options(
        user_id=user_id,
        user_name=store.account_email(user_id) or "Sapling admin",
        existing=existing,
        challenge=challenge,
    )
    return {"challenge_id": challenge_id, "options": options}


def finish_registration(
    request: Request, user_id: str, *, challenge_id: str, credential: dict[str, Any], name: str,
) -> tuple[dict[str, Any], str]:
    """Store the new passkey; returns its public row and a proof token (a
    registration with user verification is itself a passkey check)."""
    guard.require_enrollment(request, user_id)
    _rate_limited(user_id)
    challenge = _challenge(user_id, REGISTER, challenge_id)
    try:
        verified = ceremony.verify_registration(credential, challenge)
    except ceremony.PasskeyInvalid as exc:
        logger.info("admin passkey: registration did not verify for %s: %s", user_id, exc)
        raise _error(400, "passkey_invalid", "That passkey couldn't be registered. Try again.") from None
    row = {
        "user_id": user_id,
        "credential_id": ceremony.b64url(verified.credential_id),
        "public_key": ceremony.b64url(verified.credential_public_key),
        "sign_count": verified.sign_count,
        "transports": ceremony.transports_of(credential),
        "name": name.strip()[:64] or "Passkey",
        "aaguid": verified.aaguid or None,
        "backed_up": bool(verified.credential_backed_up),
    }
    try:
        saved = store.insert_passkey(row)
    except Exception as exc:
        if is_unique_violation(exc):
            raise _error(409, "passkey_exists", "That passkey is already registered.") from None
        raise
    log_admin_action(user_id, "passkey.register", "user", user_id, {"passkey_id": saved.get("id")})
    public = {k: saved.get(k) for k in ("id", "name", "created_at", "last_used_at", "backed_up")}
    return public, proof_cookie.mint_proof(user_id, str(saved["id"]))


def start_verification(user_id: str) -> dict[str, Any]:
    _rate_limited(user_id)
    credentials = store.ceremony_rows(user_id)
    if not credentials:
        raise guard.setup_required()
    challenge = ceremony.new_challenge()
    challenge_id = store.open_challenge(
        user_id, VERIFY, ceremony.b64url(challenge), ceremony.CHALLENGE_TTL_SECONDS,
    )
    options = ceremony.authentication_options(credentials=credentials, challenge=challenge)
    return {"challenge_id": challenge_id, "options": options}


def finish_verification(user_id: str, *, challenge_id: str, credential: dict[str, Any]) -> str:
    """Check the passkey's answer; returns a proof token."""
    _rate_limited(user_id)
    challenge = _challenge(user_id, VERIFY, challenge_id)
    credential_id = credential.get("id") if isinstance(credential, dict) else None
    row = store.find_by_credential(user_id, credential_id) if isinstance(credential_id, str) else None
    if row is None:
        raise _error(400, "passkey_unknown", "That passkey isn't registered to your account.")
    try:
        verified = ceremony.verify_authentication(
            credential, challenge, public_key=row["public_key"], sign_count=int(row.get("sign_count") or 0),
        )
    except ceremony.PasskeyInvalid as exc:
        logger.info("admin passkey: verification failed for %s: %s", user_id, exc)
        raise _error(400, "passkey_invalid", "That passkey didn't verify. Try again.") from None
    store.record_use(str(row["id"]), verified.new_sign_count)
    return proof_cookie.mint_proof(user_id, str(row["id"]))


def remove_mine(request: Request, user_id: str, passkey_id: str) -> dict[str, Any]:
    """Removing a passkey asks the same as adding a later one: a passkey check
    within the destructive window."""
    guard.require_enrollment(request, user_id)
    if not store.delete_passkey(user_id, passkey_id):
        raise _error(404, "passkey_not_found", "That passkey isn't registered to your account.")
    log_admin_action(user_id, "passkey.remove", "user", user_id, {"passkey_id": passkey_id})
    return {"ok": True}


# ── Every admin's passkeys (/api/admin/passkeys) ─────────────────────────────


def admins_overview() -> dict[str, Any]:
    return {"admins": store.admins_overview(), "enforced": guard.enforced()}


def reset_admin(actor_id: str, target_user_id: str) -> dict[str, Any]:
    """Remove every passkey `target_user_id` holds (a lost device). They add
    a new one after a fresh Google sign-in."""
    removed = store.delete_all_passkeys(target_user_id)
    log_admin_action(actor_id, "passkey.reset", "user", target_user_id, {"removed": removed})
    return {"removed": removed}
