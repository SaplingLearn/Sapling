"""Make, list and turn off launch promo cards (/card, services/promo_cards).

A card is one QR code: ``<site>/card?c=<code>``. Scanning it and signing in
skips the waitlist, and the first ``--slots`` claimants on the default plan
get ``--tier``. Only sha256(code) is stored, so the code and URL are printed
ONCE, here: put the URL in the QR code and keep it somewhere safe.

Run from ``backend/`` against the environment's .env (the service key):

    python scripts/create_promo_card.py create --label "Launch Dec 11" --tier pro --slots 100
    python scripts/create_promo_card.py create --label "Launch" --expires 2027-01-31
    python scripts/create_promo_card.py create --label "Printed launch cards" --code launch-card
    python scripts/create_promo_card.py list
    python scripts/create_promo_card.py off <card id>      # stops access AND premium at once

    dotenv -f .env.production run -- python scripts/create_promo_card.py create --label Launch

``--code`` sets the code instead of a random one. ``launch-card`` is the
card a bare ``/card`` link stands for (frontend LAUNCH_CARD_CODE): the printed
launch cards point there, so that code is public, and the slot count, an
``--expires`` and ``off`` are what bound it.

``--site`` defaults to https://saplinglearn.com (use the staging origin to
test there). ``create --dry-run`` prints a code and URL without storing them.
"""
from __future__ import annotations

import argparse
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from dotenv import load_dotenv

BASE = Path(__file__).parent.parent
load_dotenv(BASE / ".env")
sys.path.insert(0, str(BASE))

from db.connection import page_all, table  # noqa: E402
from services.promo_cards import LAUNCH_CARD_CODE, clean_code, code_hash  # noqa: E402

TIERS = ("free", "plus", "pro")
DEFAULT_SITE = "https://saplinglearn.com"


def new_code() -> str:
    """96 random bits, URL-safe (16 characters): short enough for a small QR
    code, far too many to guess."""
    while True:
        code = secrets.token_urlsafe(12)
        if clean_code(code) == code:
            return code


def card_url(site: str, code: str) -> str:
    return f"{site.rstrip('/')}/card?{urlencode({'c': code})}"


def _expiry(raw: str | None) -> str | None:
    if not raw:
        return None
    value = datetime.fromisoformat(raw)
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.isoformat()


def create(args) -> int:
    code = args.code or new_code()
    row = {
        "code_hash": code_hash(code),
        "label": args.label.strip(),
        "tier": args.tier,
        "premium_slots": args.slots,
        "expires_at": _expiry(args.expires),
    }
    if not args.dry_run:
        stored = table("promo_cards").insert(row)
        card_id = (stored[0] or {}).get("id") if isinstance(stored, list) and stored else "?"
        print(f"card id:  {card_id}")
    else:
        print("dry run: nothing stored")
    print(f"label:    {row['label']}")
    print(f"premium:  first {args.slots} claimants on the default plan get '{args.tier}'")
    print(f"expires:  {row['expires_at'] or 'never'}")
    print(f"code:     {code}")
    url = f"{args.site.rstrip('/')}/card" if code == LAUNCH_CARD_CODE else card_url(args.site, code)
    print(f"URL:      {url}")
    print("\nThe code is not stored anywhere (only its hash). Put the URL in the QR code.")
    return 0


def list_cards(_args) -> int:
    rows = list(page_all(
        table("promo_cards"),
        "id,label,tier,premium_slots,premium_claimed,active,expires_at,created_at",
        order="created_at.desc,id",
    ))
    if not rows:
        print("no cards")
    for r in rows:
        state = "on" if r.get("active") else "OFF"
        print(f"{r['id']}  [{state}]  {r['label']!r}  {r['tier']}  "
              f"premium {r['premium_claimed']}/{r['premium_slots']}  "
              f"expires {r.get('expires_at') or 'never'}")
    return 0


def turn_off(args) -> int:
    done = table("promo_cards").update({"active": False}, filters={"id": f"eq.{args.card_id}"})
    print("turned off" if done else "no such card")
    return 0 if done else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create", help="make a card and print its URL once")
    c.add_argument("--label", required=True, help="what the card is for, e.g. 'Launch Dec 11'")
    c.add_argument("--tier", default="pro", choices=TIERS, help="the tier the premium slots give")
    c.add_argument("--slots", type=int, default=100, help="how many claimants get the tier")
    c.add_argument("--expires", help="ISO date/time the card stops working (UTC if no zone)")
    c.add_argument("--site", default=DEFAULT_SITE, help="the frontend origin in the URL")
    c.add_argument("--code", help="use this code instead of a random one (e.g. launch-card)")
    c.add_argument("--dry-run", action="store_true")
    c.set_defaults(fn=create)
    sub.add_parser("list", help="every card with its premium count").set_defaults(fn=list_cards)
    o = sub.add_parser("off", help="turn a card off (no more access or premium from it)")
    o.add_argument("card_id")
    o.set_defaults(fn=turn_off)
    args = parser.parse_args(argv)
    if args.cmd == "create" and (args.slots < 0 or not args.label.strip()):
        parser.error("--slots must be >= 0 and --label non-empty")
    if args.cmd == "create" and args.code is not None and clean_code(args.code) != args.code:
        parser.error("--code must be 8-64 letters, digits, '-' or '_'")
    return args.fn(args)


if __name__ == "__main__":
    raise SystemExit(main())
