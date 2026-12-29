"""Profile the chunks that have none (spec §16.1).

Every chunk indexed before quiz v2 shipped has no `chunk_profiles` row, so
the planner sees no affordances for any of it and routes every concept to
`general` — the whole library is there and none of it is usable.

This walks a course (or every course) and profiles what the job never got
to. Run by hand; nothing schedules it, exactly like
`scripts/backfill_check_items.py`.

    python scripts/backfill_chunk_profiles.py --course <id> --dry-run
    python scripts/backfill_chunk_profiles.py --course <id>
    python scripts/backfill_chunk_profiles.py --all --limit 500

Safe to stop and re-run: it asks for the UNPROFILED chunks each pass, so a
second run does the ones the first did not reach and re-does nothing. It
never deletes a profile and never overwrites a good one with a failure —
`profiles.save` is only called with an answer.
"""

from __future__ import annotations

import argparse
import logging
import sys

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent.parent))

from db.connection import table  # noqa: E402
from services.quiz_v2 import profiles  # noqa: E402
from services.quiz_v2_chunk_profiles import profile_chunk  # noqa: E402

logger = logging.getLogger("backfill_chunk_profiles")

#: One read's worth of chunks. Small enough that a stopped run loses little,
#: big enough that a 10,000-chunk course is not 10,000 round trips.
PAGE = 200


def _chunks_for(course_id: str | None, limit: int) -> list[dict]:
    filters = {"course_id": f"eq.{course_id}"} if course_id else None
    return table("course_chunks").select(
        "id,course_id,uploader_id", filters=filters, order="created_at", limit=limit
    ) or []


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    scope = parser.add_mutually_exclusive_group(required=True)
    scope.add_argument("--course", help="profile one course's chunks")
    scope.add_argument("--all", action="store_true", help="every course")
    parser.add_argument("--limit", type=int, default=PAGE,
                        help=f"how many chunks to consider (default {PAGE})")
    parser.add_argument("--dry-run", action="store_true",
                        help="say what would be profiled and write nothing")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

    rows = _chunks_for(None if args.all else args.course, args.limit)
    if not rows:
        print("no chunks in scope")
        return 0

    by_id = {str(r["id"]): r for r in rows if r.get("id")}
    todo = profiles.unprofiled(list(by_id))
    print(f"{len(by_id)} chunk(s) in scope, {len(todo)} unprofiled")

    if args.dry_run:
        for chunk_id in todo[:20]:
            print(f"  would profile {chunk_id}")
        if len(todo) > 20:
            print(f"  … and {len(todo) - 20} more")
        return 0

    written = failed = skipped = 0
    for chunk_id in todo:
        row = by_id[chunk_id]
        uploader = row.get("uploader_id")
        if not uploader:
            # The profile is attributed to whoever's library it is, because
            # its llm_usage row has to belong to someone. A chunk with no
            # uploader is a catalog row; those are the same for everyone and
            # are not what the fit rules are asking about.
            skipped += 1
            continue
        if profile_chunk(chunk_id, user_id=str(uploader),
                         course_id=row.get("course_id")):
            written += 1
        else:
            failed += 1

    print(f"profiled {written}, failed {failed}, skipped {skipped}")
    # A failure is a worse quiz, not a broken one, so a partial pass is a
    # success the operator can re-run rather than an error to escalate.
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
