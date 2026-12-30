"""The passages reader: retrieval over ``course_chunks`` for one named
reader, through `services/rag_service.py`.

``scope="course"`` runs `retrieve_chunks_detailed` over the course's
partition (its BU code, read off ``courses``), with the reader's own rows
only when ``include_shared`` is off. ``scope="documents"`` runs
`retrieve_document_chunks` over documents first checked to be the reader's
own live ones: the chunks a student's own document produced are that
document's text whether the stored row is shared or private.

Never raises: a failed lookup or retrieval comes back as an empty
`Passages` with ``failed`` (an outage), ``skipped`` (embedding off by design:
function mode, no key) or ``resolution_failed`` (the course row could not be
read) set, so a caller degrades to what it did without passages and can still
report the difference (quiz E8). Sync, like rag_service; async callers use
`aread_passages`, which runs it in the threadpool.
"""
from __future__ import annotations

import logging
from collections.abc import Sequence

from starlette.concurrency import run_in_threadpool

from db.connection import pg_quote_value, table
from db.scope import runs_as_service
from services import rag_service
from services.custom_courses import PARTITION_COLUMNS, chunk_partition, is_custom_partition
from services.grounding import provenance
from services.grounding.bundle import Passage, Passages
from services.grounding.documents import MAX_ID_CHARS, live
from services.grounding.spec import PassageRead

logger = logging.getLogger(__name__)

def _course_code(course_id: str | None) -> tuple[str | None, bool]:
    """(partition, failed): the course's index partition
    (`custom_courses.chunk_partition`: its BU code, or ``custom:<id>`` for a
    course a student typed). Never raises."""
    if not course_id:
        return None, False
    try:
        rows = table("courses").select(PARTITION_COLUMNS, filters={"id": f"eq.{course_id}"}, limit=1)
    except Exception:  # noqa: BLE001 — "we could not look", reported, never raised
        logger.warning("grounding: course lookup failed for course=%s", course_id, exc_info=True)
        return None, True
    return chunk_partition((rows or [None])[0]), False


def _catalog(bu_code: str) -> str:
    """The course's BU catalog entry (``services.tutor._get_catalog_chunk``,
    the one catalog read), or "" when there is none or it cannot be read. A
    student's own course has none."""
    if is_custom_partition(bu_code):
        return ""
    # Lazily: the tutor package is a heavy import, and a later move of the
    # tutor onto this base must not make the two import each other.
    from services.tutor import _get_catalog_chunk

    try:
        return (_get_catalog_chunk(bu_code) or "").strip()
    except Exception:  # noqa: BLE001 — no catalog text is not a failure
        return ""


@runs_as_service  # a COUNT filtered on uploader_id, which a student's token cannot read (audit L2); never text
def course_chunk_coverage(
    bu_code: str, user_id: str | None, *, include_catalog: bool = True
) -> int | None:
    """How many chunks THIS reader could retrieve for the course, or None if
    unknown: the quiz's E8 counter (``coverage=True``), the difference
    between "this course has no material at all" and "it has material, none
    of it matched".

    Runs as the service role: the filter names ``uploader_id``, and a
    student's token holds no SELECT on that column (PostgREST needs it for a
    filter as much as for a select). The reader is spelled out in the filter
    instead, and only a number leaves this function. Cheap: an exact count
    over a one-row window, asked only when retrieval came back empty.

    Scoped to what the reader could retrieve (#629): shared rows plus their
    own uploads. An unscoped count would call a course covered on the
    strength of rows the reader may not see. ``uploader_id`` rather than the
    contributor ledger: undercounting a diagnostic is the acceptable
    direction; a join per quiz is not. ``include_catalog=False`` leaves the
    course's BU catalog rows out (the tutor's #636 event): they describe the
    course and nearly every BU course has one, so with them counted "no
    material at all" could not be told from "none of it matched".

    A count of 0 is reported only when it is trustworthy: `select_with_count`
    returns 0 both for an empty result and for a missing or unparseable
    ``Content-Range`` header, so a zero count with rows returned is unknown,
    never "nothing indexed".
    """
    filters: dict = {"course_id": f"eq.{bu_code}"}
    if user_id:
        # Quoted: inside a logic tree a bare operand ends at the first comma
        # or paren, so an id carrying either would reshape the filter.
        filters["or"] = f"(visibility.eq.shared,uploader_id.eq.{pg_quote_value(user_id)})"
    else:
        filters["visibility"] = "eq.shared"
    if not include_catalog:
        # `category` is nullable, and a bare neq drops the NULL rows
        filters["and"] = "(or(category.is.null,category.neq.catalog))"
    try:
        rows, total = table("course_chunks").select_with_count("id", filters=filters, limit=1)
    except Exception:  # noqa: BLE001 — a diagnostic: unknown, never a failure
        logger.warning("grounding: course-chunk coverage read failed for course_code=%s", bu_code)
        return None
    if total == 0 and rows:
        logger.warning(
            "grounding: course-chunk count came back 0 while rows exist for "
            "course_code=%s; treating coverage as unknown", bu_code,
        )
        return None
    return total


def _passage(row: dict, *, max_chars: int | None, kind: str | None = None) -> Passage:
    """One retrieved row. ``kind`` is the source kind the caller already knows
    (a scope="documents" read: the reader's own document); else it is read off
    the row's provenance columns (`match_course_chunks`)."""
    similarity = row.get("similarity")
    text = str(row.get("chunk_text") or "").strip()
    return Passage(
        id=str(row["id"]) if row.get("id") else None,
        text=text if max_chars is None else text[:max_chars].rstrip(),
        doc_id=str(row["doc_id"]) if row.get("doc_id") else None,
        similarity=float(similarity) if isinstance(similarity, (int, float)) else None,
        category=row.get("category"),
        source_kind=kind or provenance.source_kind(row),
    )


#: The `documents` columns `provenance.document_source_kind` reads.
_PROVENANCE_COLUMNS = "id,shareability,shareability_confidence,share_block_reason,deleted_at,source"


def _document_kinds(user_id: str, document_ids: Sequence[str]) -> dict[str, str]:
    """{document id: source kind} for the reader's own live documents. A
    document it cannot read has no kind (not course material). Never raises."""
    ids = [i for i in dict.fromkeys(document_ids) if i and len(i) <= MAX_ID_CHARS]
    if not ids:
        return {}
    try:
        rows = table("documents").select(
            _PROVENANCE_COLUMNS,
            filters=live(user_id, id=f"in.({','.join(pg_quote_value(i) for i in ids)})"),
        ) or []
    except Exception:  # noqa: BLE001 — an unknown kind is "not course material", never an error
        logger.warning("grounding: document provenance read failed", exc_info=True)
        return {}
    return {r["id"]: provenance.document_source_kind(r) for r in rows if r.get("id")}


def own_document_ids(user_id: str, document_ids: Sequence[str]) -> list[str]:
    """The ids that name the reader's own live documents, in the order given."""
    ids = [i for i in dict.fromkeys(document_ids) if i and len(i) <= MAX_ID_CHARS]
    if not ids:
        return []
    rows = table("documents").select(
        "id", filters=live(user_id, id=f"in.({','.join(pg_quote_value(i) for i in ids)})"),
    ) or []
    mine = {r.get("id") for r in rows}
    return [i for i in ids if i in mine]


def _from_course(
    user_id: str | None, read: PassageRead, course_id: str | None, feature: str, course_code: str | None,
) -> Passages:
    bu_code, failed = (course_code, False) if course_code else _course_code(course_id)
    if not bu_code:
        return Passages(resolution_failed=failed)
    catalog = _catalog(bu_code) if read.include_catalog else ""
    got = rag_service.retrieve_chunks_detailed(
        read.query, course_id=bu_code, k=read.k, user_id=user_id,
        feature=feature, own_only=not read.include_shared,
    )
    # A retrieved row that only repeats the catalog block is dropped: catalog
    # rows share the store and can rank into the results, which would send
    # the course description to the model twice.
    rows = [
        r for r in got.chunks
        if isinstance(r, dict) and not (catalog and str(r.get("chunk_text") or "").strip() == catalog)
    ]
    passages = tuple(p for p in (_passage(r, max_chars=read.max_chars) for r in rows) if p.text)
    coverage = None
    if read.coverage and not passages:
        coverage = course_chunk_coverage(bu_code, user_id)
    return Passages(
        passages=passages, catalog=catalog, failed=got.failed, skipped=got.skipped,
        bu_code=bu_code, course_chunks=coverage,
    )


def _from_documents(user_id: str | None, read: PassageRead, document_ids: Sequence[str]) -> Passages:
    if not user_id or not read.query.strip() or not any(document_ids):
        return Passages()
    if not rag_service.query_embedding_enabled():
        # The #439 mode: retrieval would skip anyway, so make no read for it.
        return Passages(skipped=True)
    ids = own_document_ids(user_id, document_ids)
    if not ids:
        return Passages()
    got = rag_service.retrieve_document_chunks(
        read.query, ids, user_id=user_id, k_per_document=read.k_per_document,
        own_only=not read.include_shared,
    )
    kinds = _document_kinds(user_id, ids)
    ranked = sorted(
        (p for p in (
            _passage(r, max_chars=read.max_chars, kind=kinds.get(str(r.get("doc_id") or "")))
            for r in got.chunks if isinstance(r, dict)
        ) if p.text),
        key=lambda p: -(p.similarity or 0.0),
    )
    return Passages(passages=tuple(ranked[: read.k]), failed=got.failed, skipped=got.skipped)


def read_passages(
    user_id: str | None,
    read: PassageRead,
    *,
    course_id: str | None = None,
    document_ids: Sequence[str] = (),
    feature: str,
    course_code: str | None = None,
) -> Passages:
    """What the read retrieves for ``user_id``: None names no reader, which
    reads shared rows only (scope="course", fail-closed) and nothing at all
    for scope="documents". ``document_ids`` stands in
    for ``read.document_ids`` when that is None (scope="documents").
    ``course_code`` is a BU code the caller already resolved (the quiz reads
    the ``courses`` row once for several uses): scope="course" then makes no
    ``courses`` read of its own."""
    try:
        if read.scope == "documents":
            ids = read.document_ids if read.document_ids is not None else document_ids
            return _from_documents(user_id, read, ids)
        return _from_course(user_id, read, course_id, feature, course_code)
    except Exception:  # noqa: BLE001 — grounding is best-effort: degrade, report
        logger.warning("grounding (%s): passage read failed", feature, exc_info=True)
        return Passages(failed=True)


async def aread_passages(
    user_id: str | None,
    read: PassageRead,
    *,
    course_id: str | None = None,
    document_ids: Sequence[str] = (),
    feature: str,
    course_code: str | None = None,
) -> Passages:
    """`read_passages` off the event loop (rag_service and its reads are sync)."""
    return await run_in_threadpool(
        read_passages, user_id, read, course_id=course_id, document_ids=document_ids,
        feature=feature, course_code=course_code,
    )
