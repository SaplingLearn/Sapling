#!/usr/bin/env python3
"""
Re-classify every document stored as `course_material` under the stricter
authorship rule (Trov #172/#173), and take the ones that no longer qualify out
of the class pool.

The rule the owner adopted: only material the course itself produced (slides,
handouts, readings, syllabus, past exams, instructor notes) is
`course_material`. A student's own lecture notes, recaps, study sheets and
AI-written summaries are `personal_notes`. The classifier prompt said
"lecture notes are course_material" until this change, so documents uploaded
before it may be a student's notes stored as course material: shared with the
class, a check-item source, and (once PR B lands) a key source for evidence.

For each live document whose stored `shareability` is `course_material`:

1. Screen its text with the share screen as it is now
   (`services/share_screen.py`). A STUDENT_AUTHORED rule that fires and no
   reason stored yet: the reason is stored on `documents.share_block_reason`,
   so the decision is reproduced by every later re-index and read by every
   course-material check.
2. Run the classifier (the new prompt) over its extracted text, through the
   sanctioned agent seam, exactly as `backfill_document_shareability.py` does.
   An answer other than `course_material` is stored with its confidence.
3. When either step changed the document, re-index it through the one owner,
   `services/document_indexing.py::index_document(doc_id, force=True)`. The
   indexer reproduces the decision from the stored row, finds the document now
   decides PRIVATE, and WITHDRAWS its shared copies first
   (`chunk_visibility.withdraw_document_chunks`: this uploader's contributions
   leave the pool, a row nobody else holds is deleted, a row a classmate also
   uploaded stays theirs), then writes the private copy back. That is the
   whole visibility change; nothing here writes `course_chunks`.

   Why not `chunk_visibility.resync_user_chunk_visibility`: it recomputes
   visibility from contributor CONSENT only, so it would keep a shared row
   shared while any contributor is opted in, whatever the document now is.
   The indexer is the owner that reads shareability.

4. With `--retire-items` (and `--reviewed-by <admin user id>`, who the
   decision is recorded as), every check item drafted from those documents
   is retired the way staff retire one (Trov #182 item 4, spec §13 A123):
   per course question, the 'retired' decision is recorded first
   (`learning/item_reports.py::decide`: from then on no grade of it commits
   and nothing serves it), then `check_item_service.retire_course_item`
   VOIDS every student's evidence graded against it through
   `apply_graph_update`'s `void_evidence` (append-only void rows, the
   journal is never edited) and deletes its rows. A staff retire is
   course-wide: a row of the same question drafted from another document
   goes too. Each one is written to Admin → Audit log. A void that fails
   leaves that question retire-pending in the admin review queue (retire it
   there to finish); the run goes on and exits 1. Without `--retire-items`
   the items are only counted, and the item reads keep serving them.

   The dry run reports what a retire would void: the course questions, and
   the students and evidence rows still unvoided on them
   (`learning.evidence_transaction.void_pending`, read-only).

Documents with no readable text (under MIN_CHARS) are reported and left alone:
nothing can be re-judged.

Dry run by default: it classifies (a live model call per document) and prints
what it WOULD change, and writes nothing. Run from backend/:

    python scripts/reclassify_shared_documents.py                       # preview
    python scripts/reclassify_shared_documents.py --apply               # write + re-index
    python scripts/reclassify_shared_documents.py --apply --retire-items --reviewed-by <admin id>
    python scripts/reclassify_shared_documents.py --doc <id> [--apply]  # one document
    python scripts/reclassify_shared_documents.py --limit 20            # first 20

Reads `.env`; for staging/prod an operator runs it under
`dotenv -f .env.staging run -- ...` after a backup (`make backup-db`). Needs
SAPLING_MODEL_MODE unset/real and a real ANTHROPIC_API_KEY (the classifier is
a live call), and a real GEMINI_API_KEY for the re-index's embeddings. If the
embeddings are unavailable, the withdrawal still happens (it runs before the
embed step) and the private copy is left for the sweeper.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

BASE = Path(__file__).parent.parent
load_dotenv(BASE / ".env")
sys.path.insert(0, str(BASE))

from agents import WORKER_LIMITS  # noqa: E402
from agents._providers import model_mode  # noqa: E402
from agents._run import run_agent_sync  # noqa: E402
from agents.classifier import classifier_agent  # noqa: E402
from agents.deps import SaplingDeps  # noqa: E402
from db.connection import page_all, pg_quote_value, table  # noqa: E402
from services.chunk_visibility import COURSE_MATERIAL, PERSONAL_NOTES  # noqa: E402
from services.encryption import bind, decrypt_if_present  # noqa: E402
from services.encryption_canary import abort_unless_key_verified  # noqa: E402
from services.prompt_safety import wrap_document_input  # noqa: E402
from services.share_screen import student_authorship  # noqa: E402

#: Enough text to judge (the same floor as backfill_document_shareability.py).
MIN_CHARS = 50
#: What the classifier reads of a document (the same cut as that backfill).
CLASSIFY_CHARS = 20_000
#: Ids per `ov.{…}` filter (chunk_visibility._ID_BATCH's reasoning).
_ID_BATCH = 50

COLUMNS = (
    "id,file_name,user_id,extracted_text,shareability,"
    "shareability_confidence,share_block_reason"
)


def _classify(text: str) -> tuple[str, float | None]:
    """The classifier's shareability under the current prompt, and its
    confidence. A missing answer is the private one."""
    deps = SaplingDeps(
        user_id="backfill", course_id=None, supabase=None, request_id="reclassify",
    )
    result = run_agent_sync(
        classifier_agent.run(
            wrap_document_input(text[:CLASSIFY_CHARS]), deps=deps,
            usage_limits=WORKER_LIMITS,
        )
    )
    return result.output.shareability or PERSONAL_NOTES, result.output.confidence


def plan_for(doc: dict, text: str, classify=None) -> dict:
    """What this document needs: {} when nothing changes, else the column
    updates (any of `shareability`, `shareability_confidence`,
    `share_block_reason`). Pure apart from `classify`."""
    update: dict = {}
    stored_reason = doc.get("share_block_reason")
    if not (isinstance(stored_reason, str) and stored_reason.strip()):
        fresh = student_authorship(text)
        if fresh:
            # A stored reason always wins over a later, looser screen
            # (share_screen.screen_from_stored), so it is only ever ADDED.
            update["share_block_reason"] = fresh
    answer, confidence = (classify or _classify)(text)
    if answer != COURSE_MATERIAL:
        update["shareability"] = answer
        update["shareability_confidence"] = confidence
    return update


def _documents(doc_id: str | None):
    filters = {"shareability": f"eq.{COURSE_MATERIAL}", "deleted_at": "is.null"}
    if doc_id:
        filters["id"] = f"eq.{doc_id}"
    # PAGED: an unbounded read stops at PostgREST's max_rows with a 2xx, and
    # the run would report a clean summary having skipped everything after it.
    return page_all(table("documents"), COLUMNS, filters=filters, order="id")


def _items_citing(doc_ids: list[str]) -> tuple[dict[tuple[str, str], list[str]], list[str]]:
    """The check items naming any of these documents as a source:
    ({(course_id, question_hash): [item ids]}, [ids of rows with no hash])."""
    questions: dict[tuple[str, str], list[str]] = {}
    unhashed: list[str] = []
    seen: set[str] = set()
    for start in range(0, len(doc_ids), _ID_BATCH):
        batch = doc_ids[start : start + _ID_BATCH]
        rows = table("check_items").select(
            "id,course_id,question_hash", filters={
                "source_document_ids": "ov.{" + ",".join(pg_quote_value(d) for d in batch) + "}",
            },
        )
        for row in rows or []:
            item_id = row.get("id")
            if not item_id or item_id in seen:
                continue
            seen.add(item_id)
            course_id, question_hash = row.get("course_id"), row.get("question_hash")
            if course_id and question_hash:
                questions.setdefault((course_id, question_hash), []).append(item_id)
            else:
                unhashed.append(item_id)
    return questions, unhashed


def _void_preview(questions) -> tuple[int, int] | None:
    """(students, evidence rows) a retire of these course questions would
    void, or None when the pending read failed. Read-only."""
    from learning.evidence_transaction import void_pending

    students: set[str] = set()
    rows = 0
    try:
        for course_id, question_hash in questions:
            pending = void_pending(course_id, question_hash)
            students |= set(pending)
            rows += sum(pending.values())
    except Exception as exc:  # noqa: BLE001 - a preview: report it, never guess zero
        print(f"  could not read the evidence a retire would void ({type(exc).__name__})")
        return None
    return len(students), rows


def _retire_questions(questions, unhashed: list[str], reviewed_by: str) -> bool:
    """Retire each course question as staff do (decision, then void, then
    delete; module docstring step 4). True when every one finished."""
    from learning import item_reports
    from services.admin_audit import log_admin_action
    from services.check_item_service import retire_course_item, retire_items_by_id

    finished = True
    totals = {"questions": 0, "items": 0, "students": 0, "voided": 0}
    for (course_id, question_hash), item_ids in sorted(questions.items()):
        audit = {"course_id": course_id, "question_hash": question_hash,
                 "via": "reclassify_shared_documents"}
        try:
            item_reports.decide(course_id, question_hash, item_reports.RETIRED,
                                reviewed_by=reviewed_by)
            outcome = retire_course_item(course_id, question_hash)
        except Exception as exc:  # noqa: BLE001 - one question's failure must not stop the rest
            finished = False
            print(f"  retire FAILED for {course_id}/{question_hash[:12]} ({type(exc).__name__}); "
                  "it stays retire-pending in the admin review queue")
            log_admin_action(actor_id=reviewed_by, action="check_item.retire",
                             target_type="check_item", target_id=item_ids[0],
                             payload={**audit, "finished": False})
            continue
        log_admin_action(actor_id=reviewed_by, action="check_item.retire",
                         target_type="check_item", target_id=item_ids[0],
                         payload={**audit, "finished": True, "items": outcome.items,
                                  "students": outcome.students, "voided": outcome.voided})
        totals["questions"] += 1
        totals["items"] += outcome.items
        totals["students"] += outcome.students
        totals["voided"] += outcome.voided
    if unhashed:
        # No course question to void by: nothing graded against it can be named.
        totals["items"] += retire_items_by_id(unhashed)
    print("check items retired: " + ", ".join(f"{k}={v}" for k, v in totals.items()))
    return finished


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Re-classify course_material documents under the authorship rule "
                    "and withdraw the ones that no longer qualify (Trov #173)."
    )
    parser.add_argument("--dry-run", action="store_true", default=True)
    parser.add_argument("--apply", dest="dry_run", action="store_false")
    parser.add_argument("--retire-items", action="store_true",
                        help="also retire check items drafted from changed documents, voiding "
                             "the evidence graded against them (a staff retire, A123)")
    parser.add_argument("--reviewed-by",
                        help="the admin's users.id the retire decisions are recorded as "
                             "(required with --apply --retire-items)")
    parser.add_argument("--doc", help="only this document id")
    parser.add_argument("--limit", type=int, default=None, help="stop after N documents")
    args = parser.parse_args(argv)

    if model_mode() != "real":
        # A function-mode classifier answers a scripted label: re-judging every
        # shared document by it would be noise, and --apply would write it.
        print(f"ABORT: SAPLING_MODEL_MODE is {model_mode()!r}; the classifier must be real.",
              file=sys.stderr)
        return 2
    if not args.dry_run and args.retire_items and not args.reviewed_by:
        print("ABORT: --retire-items with --apply needs --reviewed-by <admin user id>.",
              file=sys.stderr)
        return 2
    if not args.dry_run:
        # It classifies DECRYPTED text and writes decisions from it; under the
        # wrong key it would judge ciphertext. services/encryption_canary.py.
        abort_unless_key_verified("scripts.reclassify_shared_documents")

    changed: list[str] = []
    counts = {"seen": 0, "unchanged": 0, "unreadable": 0, "screened": 0, "reclassified": 0}
    for doc in _documents(args.doc):
        if args.limit is not None and counts["seen"] >= args.limit:
            break
        counts["seen"] += 1
        doc_id = doc["id"]
        text = decrypt_if_present(
            doc.get("extracted_text"), bind=bind("documents", "extracted_text", doc)) or ""
        if len(text.strip()) < MIN_CHARS:
            counts["unreadable"] += 1
            print(f"  {doc_id[:8]} {doc.get('file_name', '')!r:40} no readable text, left alone")
            continue
        update = plan_for(doc, text)
        if not update:
            counts["unchanged"] += 1
            continue
        counts["screened"] += "share_block_reason" in update
        counts["reclassified"] += "shareability" in update
        what = ", ".join(f"{k}={v}" for k, v in update.items())
        print(f"  {doc_id[:8]} {doc.get('file_name', '')!r:40} -> {what}")
        changed.append(doc_id)
        if args.dry_run:
            continue
        table("documents").update(update, filters={"id": f"eq.{doc_id}"})
        # The one owner of chunk visibility for a document: it withdraws the
        # shared copies and writes the private one (see the module docstring).
        from services.document_indexing import index_document

        outcome = index_document(doc_id, force=True)
        print(f"      re-indexed: {outcome.status} ({outcome.chunk_count} chunk(s))"
              + (f", error={outcome.error}" if outcome.error else ""))

    questions, unhashed = _items_citing(changed) if changed else ({}, [])
    items = sum(len(ids) for ids in questions.values()) + len(unhashed)
    print("\nSummary:", ", ".join(f"{k}={v}" for k, v in counts.items()))
    print(f"check items drafted from changed documents: {items} "
          f"({len(questions)} course question(s))")
    if args.dry_run:
        if questions:
            preview = _void_preview(questions)
            if preview is not None:
                print(f"a retire (--retire-items) would void: {preview[1]} evidence row(s) "
                      f"of {preview[0]} student(s), on {len(questions)} course question(s)")
        print("(dry run: nothing written; pass --apply)")
        return 0
    if args.retire_items and items:
        # --reviewed-by was checked before anything was written
        return 0 if _retire_questions(questions, unhashed, args.reviewed_by) else 1
    if items:
        print("(those items were left in place; pass --retire-items to retire them)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
