"""Re-queue check-item drafting for students' own typed courses (spec §13 A172).

Before A172 a course a student typed (`courses.owner_user_id`,
services/custom_courses.py) could not be drafted from: its chunks are private,
and A23 drafted from shared chunks only. Its course-material uploads were
therefore marked `check_items_status = 'done'` with no items. This resets
exactly those documents — the owner's live course_material uploads in their
own typed course, marked `done`, that no item of that course cites — to
"never drafted" (`check_items_status` / `check_items_at` NULL), so draft on
enable (`check_item_service.claim_undrafted_documents`) drafts them under the
student's own attribution and generation budget the next time they open the
course. Nothing is drafted here and no model is called; no schema or other
data changes.

Dry run by default: it prints what it would reset. `--apply` writes.

Run from backend/:
    python scripts/backfill_owned_course_check_items.py --project <ref> [--apply]

Exit 2 when --project is not the project SUPABASE_URL points at. Loads
.env.staging without overriding what is already set, like the other
backfills, so run it under `dotenv -f .env.<env> run -- ...` for any other
environment and check the `Project:` line it prints first.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

BASE = Path(__file__).parent.parent
load_dotenv(BASE / ".env.staging")

sys.path.insert(0, str(BASE))

from db.connection import SUPABASE_URL, page_all, pg_quote_value, table  # noqa: E402
from scripts._project import project_ref  # noqa: E402
from services.check_item_service import DRAFTING_DONE  # noqa: E402
from services.chunk_visibility import COURSE_MATERIAL  # noqa: E402

#: Ids per `in.(…)` filter (quoted uuids).
_BATCH = 50


def _in(ids: list[str]) -> str:
    return f"in.({','.join(pg_quote_value(i) for i in ids)})"


def _owned_courses() -> dict[str, str]:
    """{course id: owner} for every typed course."""
    return {
        r["id"]: r["owner_user_id"]
        for r in page_all(table("courses"), "id,owner_user_id",
                          filters={"owner_user_id": "not.is.null"}, order="id")
        if r.get("id") and r.get("owner_user_id")
    }


def _offerings(course_ids: list[str]) -> dict[str, str]:
    """{offering id: course id} for those courses."""
    out: dict[str, str] = {}
    for start in range(0, len(course_ids), _BATCH):
        for r in table("course_offerings").select(
            "id,course_id", filters={"course_id": _in(course_ids[start:start + _BATCH])},
        ) or []:
            if r.get("id") and r.get("course_id"):
                out[r["id"]] = r["course_id"]
    return out


def _done_documents(offering_ids: list[str]) -> list[dict]:
    """Live course_material documents in those offerings marked `done`."""
    rows: list[dict] = []
    for start in range(0, len(offering_ids), _BATCH):
        rows.extend(page_all(
            table("documents"), "id,user_id,offering_id",
            filters={
                "offering_id": _in(offering_ids[start:start + _BATCH]),
                "shareability": f"eq.{COURSE_MATERIAL}",
                "check_items_status": f"eq.{DRAFTING_DONE}",
                "deleted_at": "is.null",
            },
            order="id",
        ))
    return rows


def _has_items(course_id: str, document_id: str) -> bool:
    return bool(table("check_items").select(
        "id",
        filters={"course_id": f"eq.{course_id}",
                 "source_document_ids": "ov.{" + pg_quote_value(document_id) + "}"},
        limit=1,
    ))


def plan() -> list[str]:
    """The document ids to reset (reads only)."""
    owners = _owned_courses()
    offerings = _offerings(sorted(owners))
    out: list[str] = []
    for doc in _done_documents(sorted(offerings)):
        course_id = offerings.get(doc.get("offering_id"))
        # The owner's own upload only: nobody else can be enrolled, but a
        # row filed there some other way is not this backfill's to touch.
        if not course_id or doc.get("user_id") != owners.get(course_id):
            continue
        if not _has_items(course_id, doc["id"]):
            out.append(doc["id"])
    return out


def apply(document_ids: list[str]) -> int:
    """Reset each still-`done` document to never drafted; how many moved."""
    moved = 0
    for start in range(0, len(document_ids), _BATCH):
        rows = table("documents").update(
            {"check_items_status": None, "check_items_at": None},
            filters={"id": _in(document_ids[start:start + _BATCH]),
                     "check_items_status": f"eq.{DRAFTING_DONE}"},
        )
        moved += len(rows or [])
    return moved


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", required=True,
                        help="The Supabase project ref this run must write to.")
    parser.add_argument("--apply", action="store_true", help="Write (default: dry run).")
    args = parser.parse_args(argv)

    connected = project_ref(SUPABASE_URL)
    print(f"Project: {connected}")
    if args.project != connected:
        print(f"Refusing: --project {args.project} is not the connected project {connected}.")
        sys.exit(2)

    ids = plan()
    print(f"{len(ids)} document(s) of typed courses marked done with no items")
    if not args.apply:
        print("dry run: nothing written (pass --apply)")
        return
    print(f"reset {apply(ids)} document(s) to never drafted")


if __name__ == "__main__":
    main()
