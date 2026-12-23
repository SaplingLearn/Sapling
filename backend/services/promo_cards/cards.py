"""Promo card codes: shape, hashing, and the public preview.

A code is what the QR code's URL carries (``/card?c=<code>``). Only its
sha256 is stored (``promo_cards.code_hash``), so a code is checked by hashing
it and asking the database.
"""
from __future__ import annotations

import hashlib
import logging
import re
from typing import Any

from db.connection import rpc

logger = logging.getLogger(__name__)

#: What a card code may look like: URL-safe base64 from
#: ``scripts/create_promo_card.py`` (``secrets.token_urlsafe``). Anything else
#: is dropped before it reaches the database or the OAuth cookie.
CODE_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

#: Key in the signed OAuth state cookie (services/auth/oauth_state.py).
COOKIE_KEY = "card"

#: The code a bare ``/card`` link stands for (frontend LAUNCH_CARD_CODE in
#: src/lib/signinStart.ts): the printed launch cards point at /card with no
#: ``?c=``, so this code is public; slots, expiry and ``active`` bound it.
LAUNCH_CARD_CODE = "launch-card"


def clean_code(raw: Any) -> str | None:
    """``raw`` stripped, if it has a card code's shape; else None."""
    if not isinstance(raw, str):
        return None
    code = raw.strip()
    return code if CODE_RE.match(code) else None


def code_hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def card_cookie_fields(raw: Any) -> dict[str, str]:
    """The OAuth state cookie's card field for ``/api/auth/google?card=``:
    ``{"card": code}`` for a well-formed code, else nothing. Sealed in the
    signed cookie, so the callback trusts only what /google accepted."""
    code = clean_code(raw)
    return {COOKIE_KEY: code} if code else {}


def card_code_from(cookie_payload: dict | None) -> str | None:
    """The card code the sign-in started with (the decoded OAuth cookie)."""
    if not isinstance(cookie_payload, dict):
        return None
    return clean_code(cookie_payload.get(COOKIE_KEY))


def _unwrap(payload: Any, fn: str) -> dict:
    """PostgREST returns a scalar function's value bare; tolerate a list or a
    ``{fn: value}`` wrapper too (as services/llm_budget.py does)."""
    if isinstance(payload, list):
        payload = payload[0] if payload else {}
    if isinstance(payload, dict) and fn in payload:
        payload = payload[fn]
    return payload if isinstance(payload, dict) else {}


def preview(raw: Any) -> dict:
    """``{valid, tier, tier_name, slots_left}`` for the /card page. A
    malformed code is ``{valid: false}`` without a database read."""
    code = clean_code(raw)
    if not code:
        return {"valid": False}
    body = _unwrap(rpc("promo_card_preview", {"p_code_hash": code_hash(code)}),
                   "promo_card_preview")
    if not body.get("valid"):
        return {"valid": False}
    return {
        "valid": True,
        "tier": str(body.get("tier") or ""),
        "tier_name": str(body.get("tier_name") or ""),
        "slots_left": int(body.get("slots_left") or 0),
    }


def grants_access(code: str | None) -> bool:
    """Whether ``code`` names a live card (active, not expired), so a sign-in
    carrying it skips the waitlist. Fails closed: an unreadable card store
    is no card, and the sign-in falls back to the waitlist rules."""
    if not code:
        return False
    try:
        return bool(preview(code).get("valid"))
    except Exception:  # noqa: BLE001 - a broken card store must never fail a sign-in
        logger.warning("promo card lookup failed; treating as no card", exc_info=True)
        return False
