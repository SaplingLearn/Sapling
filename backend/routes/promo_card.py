"""
backend/routes/promo_card.py

`/api/card`, the launch QR cards behind the frontend's `/card` page
(services/promo_cards). Mounted as the service role: both tables are
service-only, and the preview is public.

- POST /preview  {code} -> {valid, tier, tier_name, slots_left}. Public, so
  the page can say whether the card works before anyone signs in.
- POST /claim    {code} -> {status, premium, tier, slots_left}. Signed in
  (approved): claims the card for the caller. Idempotent; a signed-out
  scanner claims through the Google sign-in instead (routes/auth.py carries
  the code through the OAuth state).
"""
import logging

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from services import abuse_limits
from services.auth_guard import get_session_user_id
from services.promo_cards import claim, preview
from services.request_limits import enforce_abuse_limit, public_route_limit

logger = logging.getLogger(__name__)

router = APIRouter()


class CardBody(BaseModel):
    code: str = Field(min_length=1, max_length=128)


@router.post("/preview")
def preview_card(body: CardBody, request: Request):
    enforce_abuse_limit(*public_route_limit(
        request, abuse_limits.CARD_PREVIEW, abuse_limits.CARD_PREVIEW_SHARED,
    ))
    try:
        return preview(body.code)
    except Exception as exc:
        logger.exception("promo card preview failed")
        raise HTTPException(status_code=503, detail="Couldn't check this card. Try again.") from exc


@router.post("/claim")
def claim_card(body: CardBody, request: Request):
    user_id = get_session_user_id(request)
    enforce_abuse_limit(abuse_limits.CARD_CLAIM, user_id)
    try:
        result = claim(user_id, body.code)
    except Exception as exc:
        logger.exception("promo card claim failed for %r", user_id)
        raise HTTPException(status_code=503, detail="Couldn't claim this card. Try again.") from exc
    if result.status == "invalid":
        raise HTTPException(status_code=404, detail="This card isn't active.")
    return result.as_json()
