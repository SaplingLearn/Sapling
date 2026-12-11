"""Claiming a promo card: one claim per (card, account), premium for the
first ``premium_slots`` claimants still on the default plan.

The whole decision is the SQL function ``promo_card_claim`` (it locks the
card row, so the slot count is exact under concurrent scans); this module
calls it and drops the AI-budget cache so the new tier applies at once.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass

from db.connection import rpc, table
from services import events_service, llm_budget
from services.auth_guard import clear_account_state_cache
from services.promo_cards.cards import _unwrap, clean_code, code_hash

logger = logging.getLogger(__name__)

STATUSES = ("invalid", "claimed", "already")


@dataclass(frozen=True)
class ClaimResult:
    """``status``: ``invalid`` (no live card for that code), ``claimed``
    (this call claimed it) or ``already`` (claimed before; same answer)."""

    status: str
    premium: bool = False
    tier: str | None = None
    slots_left: int = 0

    def as_json(self) -> dict:
        return {"status": self.status, "premium": self.premium,
                "tier": self.tier, "slots_left": self.slots_left}


def claim(user_id: str, raw_code: str | None) -> ClaimResult:
    """Claim the card ``raw_code`` names for ``user_id``. Idempotent. A live
    card (claimed now or before) also approves an open-gate account."""
    code = clean_code(raw_code)
    if not code or not user_id:
        return ClaimResult("invalid")
    body = _unwrap(
        rpc("promo_card_claim", {"p_code_hash": code_hash(code), "p_user_id": user_id}),
        "promo_card_claim",
    )
    status = body.get("status")
    if status not in STATUSES:
        raise ValueError(f"unexpected promo_card_claim status: {status!r}")
    result = ClaimResult(
        status=status,
        premium=bool(body.get("premium")),
        tier=body.get("tier") or None,
        slots_left=int(body.get("slots_left") or 0),
    )
    _approve_open_gate(user_id)
    if result.status == "claimed":
        if result.premium:
            llm_budget.clear_llm_budget_cache(user_id)
        events_service.log_event(
            "promo_card.claimed", category="audit", user_id=user_id,
            payload={"premium": result.premium, "tier": result.tier},
        )
    return result


def _approve_open_gate(user_id: str) -> None:
    """A live card is an approval: an account that came in through the open
    gate (``open_access_at`` set, not approved) is approved, so closing the
    gate later keeps it in. An account an admin removed has no
    ``open_access_at`` and is left alone (as at sign-in, auth/signin.py)."""
    changed = table("users").update(
        {"is_approved": True},
        filters={"id": f"eq.{user_id}", "is_approved": "is.false", "open_access_at": "not.is.null"},
    )
    if changed:
        clear_account_state_cache(user_id)


def claim_after_sign_in(user_id: str, raw_code: str | None) -> None:
    """The sign-in's claim: best effort. A failure is logged and the sign-in
    goes on (the /card page claims again, idempotently, once signed in)."""
    if not clean_code(raw_code):
        return
    try:
        claim(user_id, raw_code)
    except Exception:  # noqa: BLE001 - the claim must never fail the sign-in it rides
        logger.warning("promo card claim at sign-in failed for %r", user_id, exc_info=True)
