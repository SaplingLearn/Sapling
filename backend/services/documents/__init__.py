"""
backend/services/documents/ — the documents domain (#118).

- ``upload``: the usable-text floor, the unreadable / failed wording and the
  LLM-budget terminal SSE pair.
- ``persistence``: idempotent replay, the documents insert, and the syllabus /
  graph post-steps.
- ``post_roll``: an upload's best-effort side effects and the SSE route's
  post-roll tasks (``drain_post_roll`` runs at shutdown); with the learning
  loop on, the ordered index-then-draft check-item chain
  (``_index_then_check_items``; ``_index_then_draft`` is also draft on
  enable's body, services/check_item_drafting.py).
- ``library``: list / soft-delete / update an owned document (async, ``a*``).
- ``scan``: the concept scan (concept_scan_agent -> apply_graph_update).
- ``stream``: the streaming upload's SSE event stream.
- ``errors``: domain errors ``routes/documents.py`` maps to HTTP statuses.
- ``originals``: uploaded originals kept encrypted in R2 once per school
  (#1087): the only toucher of ``document_blobs``
  / ``document_blob_blocks``.
- ``intake``: an upload's original before extraction (blocklist, store,
  reuse of the same bytes' extracted text in the same school).
- ``original_access``: a student's own original (the download and thumbnail
  bodies and the Library's ``has_original`` / ``original_state``).
- ``thumbnails``: an original's page one as WebP, rendered once and kept
  sealed beside it.
- ``office_pages``: an Office original as a PDF, made once and kept sealed
  beside it.
- ``attach``: adding a file to a live document that has none.
- ``blob_gc``: the daily GC of originals no document links any more.
- ``takedown``: admin takedown of an original by hash (blocklist, objects,
  derived content).
- ``rerun``: a student's re-run of extraction on the original (SSE).
- ``reextract``: the admin re-index's re-extraction from the original.

The upload pipeline itself is ``agents/document.py::run_document_agents``;
indexing (``services/document_indexing.py``), the row read-back
(``services/documents_read.py``) and the progress vocabulary
(``services/document_pipeline.py``) stay flat. Names keep their leading
underscores from the route they came out of, so open PRs against
``routes/documents.py`` re-apply onto the moved bodies; the route re-exports
every one of them.
"""
from __future__ import annotations

from services.documents import blob_gc, originals, reextract, takedown
from services.documents.doc_notes import MAX_SOURCE_CHARS, get_notes
from services.documents.errors import (
    ConceptScanFailed,
    DocumentError,
    MoveUnavailable,
    OriginalBlocked,
    OriginalNotFound,
    OriginalUnavailable,
)
from services.documents.intake import NOTHING, OriginalIntake, take_original, take_original_sync
from services.documents.library import (
    list_user_documents,
    soft_delete_document,
    update_document_row,
)
from services.documents.notes_api import load_document, run_agent
from services.documents.persistence import _existing_doc_by_request_id, _persist_document
from services.documents.post_roll import (
    _index_then_check_items,
    _index_then_draft,
    drain_post_roll,
)
from services.documents.scan import _scan_concepts_for_course
from services.documents.stream import upload_event_stream
from services.documents.upload import (
    MIN_EXTRACTED_CHARS,
    UNREADABLE_DOCUMENT_DETAIL,
    UPLOAD_FAILED_DETAIL,
)

from services.documents.originals import (
    OBJECT_KEY,
    delete_original,
    is_blocked,
    read_original,
    school_scope_for_offering,
    sha256_hex,
    store_original,
)

__all__ = [
    "ConceptScanFailed",
    "DocumentError",
    "MoveUnavailable",
    "NOTHING",
    "OBJECT_KEY",
    "OriginalBlocked",
    "OriginalNotFound",
    "OriginalUnavailable",
    "blob_gc",
    "reextract",
    "takedown",
    "OriginalIntake",
    "delete_original",
    "is_blocked",
    "originals",
    "read_original",
    "school_scope_for_offering",
    "sha256_hex",
    "store_original",
    "take_original",
    "take_original_sync",
    "MIN_EXTRACTED_CHARS",
    "UNREADABLE_DOCUMENT_DETAIL",
    "UPLOAD_FAILED_DETAIL",
    "_existing_doc_by_request_id",
    "_index_then_check_items",
    "_index_then_draft",
    "_persist_document",
    "_scan_concepts_for_course",
    "MAX_SOURCE_CHARS",
    "drain_post_roll",
    "get_notes",
    "list_user_documents",
    "load_document",
    "run_agent",
    "soft_delete_document",
    "update_document_row",
    "upload_event_stream",
]
