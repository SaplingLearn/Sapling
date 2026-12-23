"""Admin → Promos: list, create and change promo cards, and see who claimed.

Backs routes/admin_promos.py. A card's code is never stored (only its
sha256), so a created card's code comes back ONCE, from ``create_card``;
the launch card (``LAUNCH_CARD_CODE``, a bare /card) is the one card whose
link can always be shown. Every write is an admin audit entry.
"""
from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any

from db.connection import is_unique_violation, page_all, table
from services.admin_audit import log_admin_action
from services.ai_plans import TIER_SLUGS, identities, tier_names
from services.promo_cards.cards import LAUNCH_CARD_CODE, clean_code, code_hash
from services.promo_cards.errors import DuplicateCode, InvalidCard, UnknownCard

MAX_SLOTS = 100_000
MAX_LABEL_CHARS = 80
CLAIMS_PAGE = 500
_CARD_COLS = "id,code_hash,label,tier,premium_slots,premium_claimed,active,expires_at,created_at"
_LAUNCH_HASH = code_hash(LAUNCH_CARD_CODE)


def _new_code() -> str:
    while True:
        code = secrets.token_urlsafe(12)
        if clean_code(code) == code:
            return code


def _check(*, label: str | None = None, tier: str | None = None, premium_slots: int | None = None) -> None:
    if label is not None and not (1 <= len(label.strip()) <= MAX_LABEL_CHARS):
        raise InvalidCard(f"Name the card in 1 to {MAX_LABEL_CHARS} characters.")
    if tier is not None and tier not in TIER_SLUGS:
        raise InvalidCard("Unknown tier.")
    if premium_slots is not None and not (0 <= premium_slots <= MAX_SLOTS):
        raise InvalidCard(f"Premium spots must be between 0 and {MAX_SLOTS}.")


def _claim_counts() -> dict[str, dict[str, int]]:
    counts: dict[str, dict[str, int]] = {}
    # user_id is UNIQUE on claims: a total order for the pages.
    for row in page_all(table("promo_card_claims"), "card_id,premium", order="user_id"):
        c = counts.setdefault(row["card_id"], {"claims": 0, "premium": 0})
        c["claims"] += 1
        c["premium"] += 1 if row.get("premium") else 0
    return counts


def _expired(expires_at: str | None) -> bool:
    if not expires_at:
        return False
    try:
        return datetime.fromisoformat(expires_at.replace("Z", "+00:00")) <= datetime.now().astimezone()
    except ValueError:
        return False


def _view(row: dict, counts: dict[str, int] | None, names: dict[str, str]) -> dict[str, Any]:
    slots, used = int(row.get("premium_slots") or 0), int(row.get("premium_claimed") or 0)
    expired = _expired(row.get("expires_at"))
    return {
        "id": row["id"],
        "label": row.get("label") or "",
        "tier": row.get("tier"),
        "tier_name": names.get(row.get("tier") or "", row.get("tier")),
        "premium_slots": slots,
        "premium_claimed": used,
        "premium_left": max(slots - used, 0),
        "claims": (counts or {}).get("claims", 0),
        "active": bool(row.get("active")),
        "expired": expired,
        "live": bool(row.get("active")) and not expired,
        "expires_at": row.get("expires_at"),
        "created_at": row.get("created_at"),
        # The launch card is a bare /card link; any other card's code was
        # shown once, when it was made.
        "is_launch": row.get("code_hash") == _LAUNCH_HASH,
    }


def _read(card_id: str) -> dict:
    rows = table("promo_cards").select(_CARD_COLS, filters={"id": f"eq.{card_id}"}) or []
    if not rows:
        raise UnknownCard("No such card.")
    return rows[0]


def list_cards() -> dict:
    rows = list(page_all(table("promo_cards"), _CARD_COLS, order="created_at.desc,id"))
    counts = _claim_counts()
    names = tier_names()
    return {
        "cards": [_view(r, counts.get(r["id"]), names) for r in rows],
        "tiers": [{"slug": s, "name": names.get(s, s)} for s in TIER_SLUGS],
        "launch_code": LAUNCH_CARD_CODE,
    }


def _one(card_id: str) -> dict:
    counts = _claim_counts().get(card_id)
    return _view(_read(card_id), counts, tier_names())


def create_card(*, label: str, tier: str, premium_slots: int, expires_at: datetime | None,
                code: str | None, actor: str) -> dict:
    """Store a new card and return it WITH its code (the only time it exists
    outside the printed QR). ``code`` None = a random one."""
    _check(label=label, tier=tier, premium_slots=premium_slots)
    if code is not None and clean_code(code) != code:
        raise InvalidCard("A code is 8 to 64 letters, digits, '-' or '_'.")
    code = code or _new_code()
    names = tier_names()  # read BEFORE the insert: nothing may fail after it
    row = {
        "code_hash": code_hash(code),
        "label": label.strip(),
        "tier": tier,
        "premium_slots": premium_slots,
        "expires_at": expires_at.isoformat() if expires_at else None,
    }
    try:
        stored = table("promo_cards").insert(row)
    except Exception as exc:
        if is_unique_violation(exc):
            raise DuplicateCode("A card with that code already exists.") from exc
        raise
    card_id = stored[0]["id"]
    # The answer is built from the stored row alone: a read failing now would
    # lose the code, which exists nowhere else.
    card = _view(stored[0], None, names)
    log_admin_action(
        actor_id=actor, action="promo_card.create", target_type="promo_card", target_id=card_id,
        payload={"label": row["label"], "tier": tier, "premium_slots": premium_slots,
                 "expires_at": row["expires_at"], "launch": code == LAUNCH_CARD_CODE},
    )
    return {"card": card, "code": code}


def update_card(card_id: str, changes: dict[str, Any], *, actor: str) -> dict:
    """Change a card's name, tier, spots, expiry or on/off. Only the keys in
    ``changes`` move; ``expires_at: None`` clears the expiry."""
    before = _read(card_id)
    patch: dict[str, Any] = {}
    if "label" in changes:
        _check(label=changes["label"])
        patch["label"] = changes["label"].strip()
    if "tier" in changes:
        _check(tier=changes["tier"])
        patch["tier"] = changes["tier"]
    if "premium_slots" in changes:
        _check(premium_slots=changes["premium_slots"])
        if changes["premium_slots"] < int(before.get("premium_claimed") or 0):
            raise _below_claimed(int(before.get("premium_claimed") or 0))
        patch["premium_slots"] = changes["premium_slots"]
    if "active" in changes:
        patch["active"] = bool(changes["active"])
    if "expires_at" in changes:
        exp = changes["expires_at"]
        patch["expires_at"] = exp.isoformat() if exp else None
    if patch:
        filters = {"id": f"eq.{card_id}"}
        if "premium_slots" in patch:
            # The bound is part of the UPDATE: a claim landing between the read
            # above and this write can't leave more claimed than the total.
            filters["premium_claimed"] = f"lte.{patch['premium_slots']}"
        if not table("promo_cards").update(patch, filters=filters):
            raise _below_claimed(int(_read(card_id).get("premium_claimed") or 0))
        log_admin_action(
            actor_id=actor, action="promo_card.update", target_type="promo_card", target_id=card_id,
            payload={"before": {k: before.get(k) for k in patch}, "after": patch},
        )
    return _one(card_id)


def _below_claimed(claimed: int) -> InvalidCard:
    return InvalidCard(f"{claimed} premium spots are already claimed; the total can't go below that.")


def card_claims(card_id: str) -> dict:
    """Who claimed the card, newest first (at most ``CLAIMS_PAGE``)."""
    card = _one(card_id)
    rows = table("promo_card_claims").select(
        "user_id,premium,tier,claimed_at", filters={"card_id": f"eq.{card_id}"},
        order="claimed_at.desc,user_id", limit=CLAIMS_PAGE,
    ) or []
    who = identities([r["user_id"] for r in rows])
    names = tier_names()
    return {
        "card": card,
        "claims": [
            {"user_id": r["user_id"], "name": who.get(r["user_id"], {}).get("name"),
             "email": who.get(r["user_id"], {}).get("email"),
             "premium": bool(r.get("premium")),
             # The tier the claim gave when it was made (the card's can change).
             "tier": r.get("tier"), "tier_name": names.get(r.get("tier") or "") if r.get("tier") else None,
             "claimed_at": r.get("claimed_at")}
            for r in rows
        ],
        "truncated": len(rows) >= CLAIMS_PAGE,
    }
