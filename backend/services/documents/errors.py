"""
backend/services/documents/errors.py

Domain errors the documents package raises instead of ``HTTPException`` (no
``fastapi`` in a domain package, #118). ``routes/documents.py`` maps each to
the status code and detail the route answered with before the split.
"""
from __future__ import annotations


class DocumentError(Exception):
    """Base class: ``detail`` is the client-facing message, unchanged."""

    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class ConceptScanFailed(DocumentError):
    """Writing the scanned concepts to the graph failed (500)."""


class OriginalBlocked(DocumentError):
    """The uploaded bytes are on the takedown blocklist (``document_blob_blocks``,
    #1087): nothing was stored or extracted. Answered 451 Unavailable For
    Legal Reasons (main.py), the status for content withheld after a legal
    demand such as a DMCA notice; the queued worker records ``blocked``."""

    DETAIL = (
        "This file can't be uploaded to Sapling. It was removed after a "
        "copyright or policy notice."
    )
    STATUS = 451
    CODE = "original_blocked"


class MoveUnavailable(DocumentError):
    """A course move could not take the document's chunks out of the course
    it is leaving; nothing was written, and trying again finishes it (503)."""


class OriginalNotFound(DocumentError):
    """No original to hand this user (#1087): the document is missing, not
    theirs, in the Trash, has no kept original, the store no longer holds it,
    or no object store is configured. Always 404, never 403,
    so the answer never says whether a document exists."""

    DETAIL = "Original not found."
    THUMBNAIL_DETAIL = "Preview not found."
    PAGES_DETAIL = "Pages not found."
    TEXT_DETAIL = "Document not found."


class OriginalConflict(DocumentError):
    """A file cannot be added to this document (409): it already has one, or
    it is not a document a file belongs to (no course, or made by Claude)."""


class WrongFileType(DocumentError):
    """The file added to a document is not the format its name says (400)."""


class RerunConflict(DocumentError):
    """The document cannot be read again now (409): it has no saved original
    or no course, or a run is in progress. ``detail`` says which."""


class OriginalUnavailable(DocumentError):
    """The original could not be read right now (database, object store or
    decryption failure). 503 with a fixed message; the cause is logged by
    type only."""

    DETAIL = "Couldn't open the original right now. Please try again in a moment."
    PAGES_DETAIL = "These pages are still being prepared. Please try again in a moment."
    THUMBNAIL_DETAIL = "Couldn't load the preview right now. Please try again in a moment."
