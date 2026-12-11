"""The WebAuthn ceremonies, over Duo Labs' py_webauthn: building the options a
browser passes to `navigator.credentials.create()` / `.get()`, and verifying
what it answers. No I/O: the caller stores challenges and credentials
(`store.py`).

Both ceremonies REQUIRE user verification (a fingerprint, face or device PIN),
so a passkey check is "something you have" plus "something you are or know",
never a bare touch. Attestation is not requested: which authenticator an admin
uses is their choice, and none of the decisions here depend on its make.

The relying party is config.WEBAUTHN_RP_ID (the frontend's host by default).
An answer is accepted only from an origin on that domain that this backend
already trusts (services/cors_origins.py's list, plus FRONTEND_URL).
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
from typing import Any
from urllib.parse import urlparse

from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.authentication.verify_authentication_response import VerifiedAuthentication
from webauthn.helpers.exceptions import InvalidAuthenticationResponse, InvalidRegistrationResponse
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)
from webauthn.registration.verify_registration_response import VerifiedRegistration

import config
from services.cors_origins import allowed_origins

#: How long the browser shows its passkey prompt (ms), and how long the
#: challenge stays answerable (s; a little longer, for the round trip).
CEREMONY_TIMEOUT_MS = 120_000
CHALLENGE_TTL_SECONDS = 180

_TRANSPORTS = {t.value for t in AuthenticatorTransport}


class PasskeyInvalid(ValueError):
    """The browser's answer did not verify (wrong challenge, origin, signature,
    no user verification, malformed)."""


def b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def unb64url(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def new_challenge() -> bytes:
    return os.urandom(32)


def _host_on_rp(origin: str) -> bool:
    host = (urlparse(origin).hostname or "").lower()
    rp = config.WEBAUTHN_RP_ID
    return host == rp or host.endswith("." + rp)


def expected_origins() -> list[str]:
    """The origins an answer may come from: every origin this backend already
    trusts (FRONTEND_URL, the public site, CORS_ORIGINS, localhost on a local
    backend) that sits on the relying party's domain."""
    extra = [o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()]
    trusted = allowed_origins(config.FRONTEND_URL, config.APP_ENV, extra)
    return sorted(o for o in trusted if _host_on_rp(o))


def user_handle(user_id: str) -> bytes:
    """The WebAuthn user handle: stable per account, and not the account id
    itself (the spec asks for no personal data in it)."""
    return hashlib.sha256(f"sapling-admin:{user_id}".encode()).digest()


def _descriptor(credential_id: str, transports: list[str] | None) -> PublicKeyCredentialDescriptor:
    return PublicKeyCredentialDescriptor(
        id=unb64url(credential_id),
        transports=[AuthenticatorTransport(t) for t in (transports or []) if t in _TRANSPORTS],
    )


def registration_options(
    *, user_id: str, user_name: str, existing: list[dict[str, Any]], challenge: bytes,
) -> dict[str, Any]:
    """`PublicKeyCredentialCreationOptions` as JSON. `existing` (rows with
    `credential_id`, `transports`) are excluded, so one authenticator is not
    registered twice."""
    options = generate_registration_options(
        rp_id=config.WEBAUTHN_RP_ID,
        rp_name=config.WEBAUTHN_RP_NAME,
        user_id=user_handle(user_id),
        user_name=user_name,
        user_display_name=user_name,
        challenge=challenge,
        timeout=CEREMONY_TIMEOUT_MS,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=[_descriptor(r["credential_id"], r.get("transports")) for r in existing],
    )
    return json.loads(options_to_json(options))


def authentication_options(*, credentials: list[dict[str, Any]], challenge: bytes) -> dict[str, Any]:
    """`PublicKeyCredentialRequestOptions` as JSON, allowing only the admin's
    own passkeys."""
    options = generate_authentication_options(
        rp_id=config.WEBAUTHN_RP_ID,
        challenge=challenge,
        timeout=CEREMONY_TIMEOUT_MS,
        allow_credentials=[_descriptor(r["credential_id"], r.get("transports")) for r in credentials],
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return json.loads(options_to_json(options))


def verify_registration(credential: dict[str, Any], challenge: bytes) -> VerifiedRegistration:
    try:
        return verify_registration_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=config.WEBAUTHN_RP_ID,
            expected_origin=expected_origins(),
            require_user_verification=True,
        )
    except (InvalidRegistrationResponse, ValueError, KeyError, TypeError) as exc:
        raise PasskeyInvalid(str(exc)) from exc


def verify_authentication(
    credential: dict[str, Any], challenge: bytes, *, public_key: str, sign_count: int,
) -> VerifiedAuthentication:
    try:
        return verify_authentication_response(
            credential=credential,
            expected_challenge=challenge,
            expected_rp_id=config.WEBAUTHN_RP_ID,
            expected_origin=expected_origins(),
            credential_public_key=unb64url(public_key),
            credential_current_sign_count=sign_count,
            require_user_verification=True,
        )
    except (InvalidAuthenticationResponse, ValueError, KeyError, TypeError) as exc:
        raise PasskeyInvalid(str(exc)) from exc


def transports_of(credential: dict[str, Any]) -> list[str]:
    """The transports the browser reported for a new credential (hints for a
    later `.get()`), keeping only values WebAuthn defines."""
    response = credential.get("response")
    raw = response.get("transports") if isinstance(response, dict) else None
    if not isinstance(raw, list):
        return []
    return [t for t in raw if isinstance(t, str) and t in _TRANSPORTS][:8]
