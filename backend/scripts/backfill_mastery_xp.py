"""Give every student their starting mastery XP (quiz v2 §9.4, §14 step 3).

Run ONCE, before the ``mastery_xp`` flag is turned on. Until it runs, every
student's ``users.mastery_xp`` is 0, so flipping the flag first would show
everyone an XP of zero and then hand them their real total an hour later when
``/me`` synced — a number that leapt from nothing looks like a bug whichever
way it moves.

What it does, per student: compute 1,000 x the sum of the mastery their
knowledge graph shows, and append one ``baseline`` row for it. Idempotent —
the row's key is ``baseline:<user id>``, so a second run finds it and writes
nothing. Safe to re-run after an interruption.

It does not need the flag to be on (it writes the ledger the flag SELECTS),
and it writes no belief: it reads ``learner_state`` through the loop's own
decayed reader and touches nothing else.

    cd backend
    python scripts/backfill_mastery_xp.py --dry-run     # count and total only
    python scripts/backfill_mastery_xp.py               # write
    python scripts/backfill_mastery_xp.py --user u_123  # one student
"""

from __future__ import annotations

import argparse
import logging
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db.connection import page_all, table  # noqa: E402
from services import mastery_xp_service  # noqa: E402

logger = logging.getLogger("backfill_mastery_xp")


def live_user_ids() -> list[str]:
    """Every student who can still sign in.

    A soft-deleted account is skipped: it keeps its rows until the purge, and
    giving it a baseline would put a number on a card nobody will ever see.
    """
    rows = page_all(
        table("users"), "id,deleted_at", filters={"deleted_at": "is.null"}, order="id.asc"
    )
    return [r["id"] for r in rows if r.get("id")]


def run(user_ids: list[str], *, dry_run: bool) -> tuple[int, int]:
    """Returns (students given a baseline, total XP written)."""
    written = total = 0
    for index, user_id in enumerate(user_ids, start=1):
        if dry_run:
            amount = mastery_xp_service.current_total(user_id)
            if amount:
                written += 1
                total += amount
            logger.info("[%d/%d] %s would start at %d XP", index, len(user_ids),
                        user_id, amount)
            continue

        change = mastery_xp_service.sync(user_id, mastery_xp_service.BASELINE)
        if change.written:
            written += 1
            total += change.delta
        logger.info("[%d/%d] %s -> %d XP%s", index, len(user_ids), user_id,
                    change.total, "" if change.written else " (already had a baseline)")
    return written, total


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true",
                        help="report what would be written and write nothing")
    parser.add_argument("--user", help="one student, rather than everyone")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    # The sync is a no-op while the flag is off, which is exactly when this
    # script is meant to run (spec §14: backfill, THEN turn it on). Force it
    # through for the baseline write.
    if not args.dry_run:
        os.environ["SAPLING_FLAG_MASTERY_XP"] = "on"

    user_ids = [args.user] if args.user else live_user_ids()
    logger.info("%s %d student(s)", "checking" if args.dry_run else "backfilling",
                len(user_ids))
    written, total = run(user_ids, dry_run=args.dry_run)
    logger.info("%s %d student(s), %d XP in total",
                "would write" if args.dry_run else "wrote", written, total)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
