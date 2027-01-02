"""
backend/services/documents/library.py

The document library's reads and writes behind GET /user/{id}, DELETE and
PATCH /doc/{id} (#118, moved from routes/documents.py). Async over the ``a*``
seam (#117); the route keeps the session / ownership guards.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

import httpx
from starlette.concurrency import run_in_threadpool

from db.connection import is_unique_violation, table
from db.scope import runs_as_service
from services.academics import offering_course_id
from services.check_item_service import (
    forget_drafting,
    report_withdrawal_failure,
    retire_items_for_documents,
)
from services.chunk_visibility import withdraw_moved_document_chunks
from services.document_indexing import (
    NO_COURSE, REQUEUE_COLUMNS, partition_for_offering, requeue_document, schedule_document_index,
)
from services.documents.errors import MoveUnavailable
from services.encryption import bind, decrypt_if_present, decrypt_json

logger = logging.getLogger(__name__)


#: Columns the Library reads. check_items_status (A128 / W8.1): student-readable
#: drafting bookkeeping, so the Library can show "Checks drafting" / offer Quiz
#: when items are ready.
_LIBRARY_COLS = (
    "id,user_id,offering_id,folder_id,file_name,category,summary,"
    "concept_notes,page_count,created_at,processed_at,check_items_status"
)

#: The two of them that 20261125062932_library_folders.sql adds. That
#: migration is newer than the last production promotion (2026-11-17), so
#: this code can run against a `documents` table without them. Both are
#: display-only (a document with no `folder_id` is loose in its course, one
#: with no `page_count` shows an em dash), so the read drops them rather than
#: failing: a thinner page, where a 400 would be no page at all.
#:
#: The upload's insert tolerates the same migration
#: (`persistence._DROPPABLE_COLUMNS`). The two go together: delete this, the
#: fallback in `_read_documents` and that one once 20261125062932 is on
#: production. No other column is read around; one that is absent is schema
#: drift and fails the read.
_UNPROMOTED_COLS = ("folder_id", "page_count")

#: `_LIBRARY_COLS` without them (a literal, so the schema-drift check can
#: read it; a test holds the two lists together).
_LIBRARY_COLS_LEGACY = (
    "id,user_id,offering_id,file_name,category,summary,"
    "concept_notes,created_at,processed_at,check_items_status"
)

#: The PostgREST wording for "that column does not exist" (the same markers
#: `services/documents/persistence.py` reads on the insert side).
_MISSING_COLUMN_MARKERS = ("PGRST204", "does not exist", "Could not find the")


def _is_missing_unpromoted_column(exc: Exception) -> bool:
    """Does this error say one of `_UNPROMOTED_COLS` is absent, rather than
    another column being absent or the read failing?

    Reads the RESPONSE BODY, not `str(exc)`: `db/connection.py` raises through
    httpx's `raise_for_status()`, whose message never carries the payload that
    names the column. A guard written against the exception string would never
    fire, which is exactly how the insert side's first escape hatch shipped
    dead.
    """
    body = ""
    response = getattr(exc, "response", None)
    if response is not None:
        try:
            body = response.text or ""
        except httpx.StreamError:
            # A streamed body that was never read (or was closed unread) has
            # no text to give; the exception string is still checked below.
            body = ""
    text = body or str(exc)
    return (any(marker in text for marker in _MISSING_COLUMN_MARKERS)
            and any(col in text for col in _UNPROMOTED_COLS))


async def _read_documents(
    filters: dict, order: str, extra: str = "",
) -> list[dict[str, Any]]:
    """Read the Library's columns, without `_UNPROMOTED_COLS` where their
    migration has not run.

    Only that is caught. Any other failure, another absent column included,
    is the caller's to surface, so a real outage or real drift still reads as
    one.
    """
    try:
        return await table("documents").aselect(
            _LIBRARY_COLS + extra, filters=filters, order=order) or []
    except Exception as exc:
        if not _is_missing_unpromoted_column(exc):
            raise
        logger.warning(
            "documents is missing the Library's new columns; reading without them "
            "until the migration runs", exc_info=True,
        )
        return await table("documents").aselect(
            _LIBRARY_COLS_LEGACY + extra, filters=filters, order=order) or []


async def _hydrate(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Decrypt the encrypted columns and resolve each row's abstract course.

    The row keys on the OFFERING (0025); the HTTP boundary keeps the abstract
    course_id (#435). Each unique offering_id resolves once, in one threadpool
    hop (offering_course_id is a cached sync read, #117).
    """
    offering_ids: list[str] = list(dict.fromkeys(
        oid for d in docs if isinstance(oid := d.get("offering_id"), str) and oid
    ))
    offering_to_course = (
        await run_in_threadpool(_courses_for_offerings, offering_ids) if offering_ids else {}
    )
    for d in docs:
        d["summary"] = decrypt_if_present(d.get("summary"), bind=bind("documents", "summary", d))
        notes_raw = d.get("concept_notes")
        if isinstance(notes_raw, str):
            try:
                d["concept_notes"] = decrypt_json(
                    notes_raw, bind=bind("documents", "concept_notes", d))
            except Exception:  # noqa: BLE001 - one corrupted row degrades to its plaintext shape, not a 500 for the list
                # decrypt_json re-raises when both decrypt AND plaintext
                # parse fail (a genuinely corrupted row) — degrade that one
                # row instead of 500ing the whole list (matches
                # _existing_doc_by_request_id and scan_document_concepts).
                logger.warning(
                    "concept_notes decrypt failed for document %s; degrading to []",
                    d.get("id"),
                )
                d["concept_notes"] = []
        offering_id = d.get("offering_id")
        d["course_id"] = (
            offering_to_course.get(offering_id) if isinstance(offering_id, str) else None
        )
    return docs


async def read_owned_document(document_id: str, user_id: str, columns: str = "id") -> dict | None:
    """The document's ``columns`` when it is this user's and not in the
    Trash, else None. The one ownership read behind the routes' 404
    (`routes/documents.py::_require_owned_document`) and the original's
    download (`original_access.py`)."""
    docs = await table("documents").aselect(
        columns,
        filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}", "deleted_at": "is.null"},
        limit=1,
    )
    return docs[0] if docs else None


async def list_user_documents(user_id: str) -> list[dict]:
    """The user's live documents, newest first, decrypted, each with the
    abstract ``course_id`` its offering belongs to and what is known of its
    original (`original_access.attach_original_fields`, #1087)."""
    docs = await _read_documents(
        {"user_id": f"eq.{user_id}", "deleted_at": "is.null"}, "created_at.desc")
    docs = await _hydrate(docs)
    from services.documents.note_progress import attach_has_notes
    from services.documents.original_access import attach_original_fields

    await asyncio.gather(
        attach_original_fields(user_id, docs), attach_has_notes(user_id, docs))
    # W8.1c: stamp concept_notes with graph node ids when names match, so
    # Library can pass conceptIds into libraryNext. One graph_nodes read for
    # the whole list; not persisted on the documents row. Live rows only: the
    # Trash offers no quiz.
    await _attach_concept_node_ids(user_id, docs)
    return docs


async def list_trashed_documents(user_id: str) -> list[dict]:
    """The user's soft-deleted documents, most recently deleted first.

    The Trash is a read of the same table: `soft_delete_document` has always
    stamped ``deleted_at`` rather than removing the row, so nothing new is
    stored to make Trash work — only this read, `restore_document` and
    `hard_delete_document` below.
    """
    docs = await _read_documents(
        {"user_id": f"eq.{user_id}", "deleted_at": "not.is.null"},
        "deleted_at.desc", extra=",deleted_at")
    return await _hydrate(docs)


def _courses_for_offerings(offering_ids: list[str]) -> dict[str, str | None]:
    """offering id -> abstract course id, one resolve per offering."""
    return {off_id: offering_course_id(off_id) for off_id in offering_ids}


def _notes_need_node_ids(docs: list[dict]) -> bool:
    """True when any decrypted note has a name but no node_id yet."""
    for d in docs:
        if not d.get("course_id"):
            continue
        notes = d.get("concept_notes")
        if not isinstance(notes, list):
            continue
        for note in notes:
            if (
                isinstance(note, dict)
                and (note.get("name") or "").strip()
                and not (note.get("node_id") or "").strip()
            ):
                return True
    return False


async def _attach_concept_node_ids(user_id: str, docs: list[dict]) -> None:
    """Mutate each note with ``node_id`` when (course_id, name) hits the graph.

    Dedup matches ``graph_service._normalize_concept`` (case / whitespace).
    Skips the read when nothing needs an id.
    """
    if not _notes_need_node_ids(docs):
        return
    # Imported here so list tests that never need ids stay free of a
    # graph_service import cycle through the module top.
    from services.graph_service import _normalize_concept

    rows = await table("graph_nodes").aselect(
        "id,concept_name,course_id",
        filters={"user_id": f"eq.{user_id}"},
    ) or []
    by_key: dict[tuple[str, str], str] = {}
    for row in rows:
        course_id = row.get("course_id")
        name = row.get("concept_name")
        node_id = row.get("id")
        if course_id and name and node_id:
            by_key[(course_id, _normalize_concept(name))] = node_id
    if not by_key:
        return
    for d in docs:
        course_id = d.get("course_id")
        notes = d.get("concept_notes")
        if not course_id or not isinstance(notes, list):
            continue
        for note in notes:
            if not isinstance(note, dict):
                continue
            name = note.get("name")
            if not name or note.get("node_id"):
                continue
            node_id = by_key.get((course_id, _normalize_concept(name)))
            if node_id:
                note["node_id"] = node_id


async def soft_delete_document(document_id: str, user_id: str) -> None:
    """Soft-delete an owned document and withdraw its chunks (#758)."""
    # Soft delete (0025): stamp deleted_at; reads filter it out. The
    # enrollments.syllabus_doc_id FK (ON DELETE SET NULL) stays intact.
    await table("documents").aupdate(
        {"deleted_at": datetime.now(timezone.utc).isoformat()},
        filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"},
    )
    # #758: the stamp alone left every chunk the document produced — private
    # ones included — in retrieval. Withdraw them now, after the stamp, so an
    # index finishing concurrently sees the deletion (document_indexing
    # re-checks). Never raises; retrieval refuses a chunk whose every source
    # document is deleted, which covers a withdrawal that fails part-way.
    from services.chunk_visibility import withdraw_document_chunks

    await run_in_threadpool(withdraw_document_chunks, document_id, user_id)
    await _withdraw_check_items(document_id, user_id)


async def _withdraw_check_items(document_id: str, user_id: str) -> None:
    """Learning loop PKG-04 (A23): check items drafted from this document's
    text leave the class pool with it. Never fails the delete — but a failure is reported (Z34),
    never only logged: an operator re-runs the idempotent withdrawal."""
    try:
        await run_in_threadpool(retire_items_for_documents, [document_id])
    except Exception:  # noqa: BLE001 - withdrawal failure is reported on the document, not raised at the deleter
        logger.warning("Retiring check items for doc %s failed", document_id, exc_info=True)
        await run_in_threadpool(report_withdrawal_failure, user_id, document_id)


#: A document's drafting mark back to "never drafted" (A128 / A172).
_UNDRAFTED = {"check_items_status": None, "check_items_at": None}


async def update_document_row(document_id: str, user_id: str, updates: dict) -> dict:
    """Write validated field updates to an owned document; the updated row.

    A move to another course re-files it. Its drafting mark goes back to
    "never drafted", so draft on enable drafts it for the new course (spec
    §13 A172: a typed course's items come from its owner's material); items
    drafted from it in the old course follow A23's withdrawal rules. Its
    chunks live in the OLD course's partition (a course code, or a typed
    course's ``custom:<id>``) with that course's visibility, so when the
    partition or the course's private status differs — or the document was
    never indexed for want of a course (`no_course`) — its chunks leave the
    old partition first (`chunk_visibility.withdraw_moved_document_chunks`:
    exactly what a deletion takes; a shared chunk a classmate also
    contributed stays theirs) and the move is written together with the
    index reset (``pending``, which also makes a `no_course` row claimable
    again), then the index is scheduled.

    The withdrawal comes BEFORE the move is written (after the row is put
    back in the indexing queue): if it fails, the move is not written and
    the PATCH answers 503 (`MoveUnavailable`), so a retry does it all again,
    and the sweeper re-indexes whatever a partial withdrawal took. Only the
    partition being left is withdrawn, once more after the move is written
    (`_after_refile`). A failed scheduling is only logged: the row is
    ``pending``, which the sweeper drains."""
    before = None
    if "offering_id" in updates:
        rows = await table("documents").aselect(
            "offering_id,index_error",
            filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"}, limit=1,
        )
        before = rows[0] if rows else None
    if before is None or before.get("offering_id") == updates["offering_id"]:
        updated = await table("documents").aupdate(
            updates, filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"})
        return updated[0] if updated else {"id": document_id, **updates}

    try:
        old_partition, refile = await run_in_threadpool(_refile_plan, before, updates["offering_id"])
        if refile:
            # Recoverable first: back in the indexing queue BEFORE anything is
            # withdrawn, so a failure from here on (a withdrawal part-way, the
            # move write) leaves the sweeper to re-index the document where it
            # then is, never an `indexed` row with its chunks gone.
            await requeue_document(document_id, user_id)
            if old_partition:
                await run_in_threadpool(
                    withdraw_moved_document_chunks, document_id, user_id, old_partition)
    except Exception as exc:
        logger.warning("moving document %s: the old course's chunks were not withdrawn",
                       document_id, exc_info=True)
        raise MoveUnavailable(
            "Couldn't move this document right now. Please try again in a moment.") from exc
    updated = await _write_move(
        document_id, user_id, {**updates, **_UNDRAFTED, **(REQUEUE_COLUMNS if refile else {})})
    if refile:
        await _after_refile(document_id, user_id, old_partition)
    return updated[0] if updated else {"id": document_id, **updates}


async def _after_refile(document_id: str, user_id: str, old_partition: str | None) -> None:
    """After a move is written: withdraw the old partition once more (an
    index attempt that read the old course and wrote between the first
    withdrawal and the move — the indexer fences its own writes too,
    `document_indexing._moved_since_load`), then schedule the new index.
    Both best-effort: the row is ``pending``, which the sweeper drains."""
    if old_partition:
        try:
            await run_in_threadpool(_late_withdraw, document_id, user_id, old_partition)
        except Exception:
            logger.exception("re-withdrawing moved document %s failed; the indexer's fence covers it",
                             document_id)
    try:
        await run_in_threadpool(schedule_document_index, document_id, user_id)
    except Exception:
        logger.exception("scheduling the index of moved document %s failed; the sweeper retries",
                         document_id)


def _late_withdraw(document_id: str, user_id: str, old_partition: str) -> None:
    """`_after_refile`'s second withdrawal of the partition left — unless the
    document is back in it (a quick A→B→A move: the later move's index may
    already have written there). Raises on a failed read or withdrawal."""
    rows = table("documents").select(
        "offering_id", filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"}, limit=1,
    ) or []
    current = rows[0].get("offering_id") if rows else None
    if partition_for_offering(current)[0] == old_partition:
        return
    withdraw_moved_document_chunks(document_id, user_id, old_partition)


def _refile_plan(before: dict, offering_id: str | None) -> tuple[str | None, bool]:
    """(the partition the document is leaving, whether its chunks move)."""
    old = partition_for_offering(before.get("offering_id"))
    new = partition_for_offering(offering_id)
    return old[0], old != new or before.get("index_error") == NO_COURSE


@runs_as_service  # #115: the drafting mark and index_* are the backend's columns, not granted to `authenticated`
async def _write_move(document_id: str, user_id: str, data: dict) -> list:
    """The move and its bookkeeping in ONE write, as the service role. The
    student-editable part (``offering_id``, ``folder_id``) was validated
    against the student by the route (`library_api.resolve_filing`); the
    ``user_id`` filter keeps this to their row."""
    return await table("documents").aupdate(
        data, filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"})


@runs_as_service  # #115: documents.request_id is not in authenticated's column UPDATE grant
async def _restore_without_request_id(document_id: str, user_id: str) -> None:
    """Clear ``deleted_at`` and ``request_id`` together on one of
    ``user_id``'s documents. Only for the collision ``restore_document``
    describes; the caller has checked that the student owns the row, and the
    ``user_id`` filter keeps this to that row anyway."""
    await table("documents").aupdate(
        {"deleted_at": None, "request_id": None},
        filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"},
    )


async def restore_document(document_id: str, user_id: str) -> None:
    """Undo a soft delete: clear ``deleted_at`` and re-index.

    The delete WITHDREW the document's chunks (#758) rather than hiding them,
    so clearing the stamp alone would leave a live document that retrieval
    cannot see. The row is therefore put back in the indexing queue — reset to
    ``pending`` with a fresh attempt budget, because its status is still
    whatever the original index left — and the usual entry point runs the
    work.

    The delete also DELETED the check items drafted from the document (A23),
    so its drafting mark goes back to "never drafted": draft on enable claims
    it when the student next opens the course with the loop on. Nothing is
    drafted here, and a document the loop never drafted is untouched.

    Never raises on the indexing half: the restore itself has happened by
    then, and the lifespan sweeper drains any row left pending.

    One live document holds a (user_id, request_id) key
    (``documents_user_request_key``), and a document in the Trash does not
    hold its own. If the upload that made this document was retried while it
    sat there, the retry saved a new document under the same X-Request-ID and
    the key refuses this one coming back with it. The id is only that
    upload's idempotency key, and the newer document is what a replay answers
    with now, so the restored one gives it up.
    """
    try:
        await table("documents").aupdate(
            {"deleted_at": None},
            filters={"id": f"eq.{document_id}", "user_id": f"eq.{user_id}"},
        )
    except httpx.HTTPStatusError as exc:
        if not is_unique_violation(exc):
            raise
        logger.info(
            "restoring document %s without its request id: a newer upload holds the key",
            document_id,
        )
        await _restore_without_request_id(document_id, user_id)
    await run_in_threadpool(forget_drafting, document_id)
    try:
        # The index_* columns belong to document_indexing and are not granted
        # to `authenticated`, so the reset runs there, as the service role.
        # Written here as the student, it was refused under RLS and the
        # restored document was never indexed again.
        await requeue_document(document_id, user_id)
        await run_in_threadpool(schedule_document_index, document_id, user_id)
    except Exception:
        logger.exception(
            "re-indexing document %s after restore failed; the sweeper will retry",
            document_id,
        )


async def hard_delete_document(document_id: str, user_id: str) -> None:
    """Remove a soft-deleted document for good ("Delete Forever" / Empty
    Trash). Only ever called on a row that is already in the Trash — the route
    refuses otherwise, so a mis-click in the Library can never skip the
    30-day grace the Trash gives.

    ``enrollments.syllabus_doc_id`` is ``ON DELETE SET NULL`` and
    ``document_notes`` / ``course_chunks`` cascade, so the row can go. Its
    check items went with the soft delete (A23); withdrawing again is
    idempotent and covers one that failed then. Only for a row this call
    removed: one restored meanwhile is live, and keeps its items.
    """
    purged = await table("documents").adelete(
        filters={
            "id": f"eq.{document_id}",
            "user_id": f"eq.{user_id}",
            "deleted_at": "not.is.null",
        }
    )
    if purged:
        await _withdraw_check_items(document_id, user_id)
