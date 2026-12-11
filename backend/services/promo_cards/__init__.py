"""
backend/services/promo_cards/ — launch QR cards (`/card`).

A card is one QR code pointing at ``/card?c=<code>``. Signing in with Google
from that page carries the code through the OAuth state cookie
(``routes/auth.py``), and the sign-in (``services/auth/signin.py``) then:

- lets a NEW account in without the waitlist (approved, like an admin's
  approval), and approves one that came in through the open gate; an
  account an admin removed stays removed;
- claims the card for the account (``claim``): the first ``premium_slots``
  claimants still on the default plan get the card's AI tier.

A student who is already signed in claims from the page
(``POST /api/card/claim``). Tables, the SQL claim and the slot rule:
``db/migrations/20261210224323_promo_cards.sql``. Cards are made with
Admin → Promos (routes/admin_promos.py, ``admin``) or
``scripts/create_promo_card.py``; only sha256(code) is stored.
"""
from __future__ import annotations

from services.promo_cards.cards import (  # noqa: F401
    card_cookie_fields,
    card_code_from,
    clean_code,
    code_hash,
    grants_access,
    LAUNCH_CARD_CODE,
    preview,
)
from services.promo_cards.claims import ClaimResult, claim, claim_after_sign_in  # noqa: F401
from services.promo_cards.errors import (  # noqa: F401
    DuplicateCode,
    InvalidCard,
    PromoCardError,
    UnknownCard,
)
from services.promo_cards.admin import (  # noqa: F401
    MAX_LABEL_CHARS,
    MAX_SLOTS,
    card_claims,
    create_card,
    list_cards,
    update_card,
)
