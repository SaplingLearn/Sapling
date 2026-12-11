"""Admin → Promos: the launch promo cards (/card, services/promo_cards).

Mounted at `/api/admin/promos` (admin_service_route: `promo_cards` and
`promo_card_claims` are service-only). Every endpoint calls `require_admin`;
the writes need the step-up (`require_admin_recent`), since a card hands out
access and a paid tier. Every write is an admin audit entry.

* ``GET   /``                  every card: tier, premium spots used/total,
                               claims, on/off, expiry; plus the tiers
* ``POST  /``                  make a card; the answer carries its code ONCE
                               (only sha256(code) is stored)
* ``PATCH /{card_id}``         rename, change tier/spots/expiry, turn on/off
* ``GET   /{card_id}/claims``  who claimed it and whether they got premium
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from services import promo_cards
from services.auth_guard import get_session_user_id, require_admin, require_admin_recent

router = APIRouter()

Tier = Literal["free", "plus", "pro"]


def _http(exc: promo_cards.PromoCardError) -> HTTPException:
    return HTTPException(status_code=exc.status, detail=exc.detail)


class CreateBody(BaseModel):
    label: str = Field(min_length=1, max_length=promo_cards.admin.MAX_LABEL_CHARS)
    tier: Tier = "pro"
    premium_slots: int = Field(default=100, ge=0, le=promo_cards.admin.MAX_SLOTS)
    expires_at: Optional[datetime] = None
    #: None = a random code; LAUNCH_CARD_CODE = the bare /card link.
    code: Optional[str] = Field(default=None, max_length=64)


class UpdateBody(BaseModel):
    label: Optional[str] = Field(default=None, min_length=1, max_length=promo_cards.admin.MAX_LABEL_CHARS)
    tier: Optional[Tier] = None
    premium_slots: Optional[int] = Field(default=None, ge=0, le=promo_cards.admin.MAX_SLOTS)
    active: Optional[bool] = None
    #: Sent as null to clear the expiry; left out to keep it.
    expires_at: Optional[datetime] = None


@router.get("")
def list_cards(request: Request, response: Response):
    require_admin(request)
    response.headers["Cache-Control"] = "private, no-store"
    return promo_cards.list_cards()


@router.post("")
def create_card(body: CreateBody, request: Request, response: Response):
    require_admin_recent(request)
    response.headers["Cache-Control"] = "no-store"  # the code is in the answer
    try:
        return promo_cards.create_card(
            label=body.label, tier=body.tier, premium_slots=body.premium_slots,
            expires_at=body.expires_at, code=body.code, actor=get_session_user_id(request),
        )
    except promo_cards.PromoCardError as exc:
        raise _http(exc) from exc


@router.patch("/{card_id}")
def update_card(card_id: UUID, body: UpdateBody, request: Request):
    require_admin_recent(request)
    changes = {k: getattr(body, k) for k in body.model_fields_set}
    for key in ("label", "tier", "premium_slots", "active"):
        if key in changes and changes[key] is None:
            raise HTTPException(status_code=422, detail=f"{key} can't be empty.")
    try:
        return {"card": promo_cards.update_card(str(card_id), changes, actor=get_session_user_id(request))}
    except promo_cards.PromoCardError as exc:
        raise _http(exc) from exc


@router.get("/{card_id}/claims")
def card_claims(card_id: UUID, request: Request, response: Response):
    require_admin(request)
    response.headers["Cache-Control"] = "private, no-store"
    try:
        return promo_cards.card_claims(str(card_id))
    except promo_cards.PromoCardError as exc:
        raise _http(exc) from exc
