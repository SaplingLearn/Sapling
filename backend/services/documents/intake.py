"""
backend/services/documents/intake.py

An upload's original (#1087), before its text is extracted: refuse
blocklisted bytes, keep the original (services/documents/originals.py) and
find text already extracted from the same bytes in the same school, so the
upload can skip OCR.

Both upload routes call :func:`take_original` once per new upload (never on
an idempotent replay), right after the enrollment gate and before
extraction (:func:`take_original_sync` is its threaded body). The answer is an
:class:`OriginalIntake`:

* ``sha256``: the original is stored for this school; the caller saves it on
  the new ``documents`` row (``blob_sha256``, written as the service role
  with the rest of the insert).
* ``text``: the extracted text of another live document in the same school
  linked to the same bytes, decrypted under ITS row and handed back as
  plaintext. The new row seals it under its own id like any extracted text
  (``_persist_document``): ciphertext is never copied between rows.

No object store configured (`originals.enabled`): :data:`NOTHING` at once, no
hashing, no reads, so the upload is exactly what it was. Any failure on the
way (database, R2) is also NOTHING, logged: the upload carries on as if no
store were configured. The one answer that stops an upload is
:class:`OriginalBlocked` (a takedown of these exact bytes), which the API
answers 451 Unavailable For Legal Reasons (main.py). A blocklist that cannot be read does
not refuse the upload, but nothing is stored for it either.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass

from db.connection import table
from services.documents import originals
from services.documents.errors import OriginalBlocked
from services.documents.upload import _has_usable_text
from services.encryption import bind, decrypt_if_present

logger = logging.getLogger(__name__)

#: Documents read per lookup of reusable text: newest first, the first one in
#: the uploader's school with usable text wins.
_REUSE_CANDIDATES = 25


@dataclass(frozen=True)
class OriginalIntake:
    sha256: str | None = None
    text: str | None = None


NOTHING = OriginalIntake()


def _reusable_text(school_id: str | None, sha256: str) -> str | None:
    """Plaintext of the newest live document in this school linked to these
    bytes, or None. Reads classmates' rows, so as the service role."""
    rows = originals._svc(lambda: table("documents").select(
        "id,offering_id,extracted_text",
        filters={"blob_sha256": f"eq.{sha256}", "deleted_at": "is.null",
                 "extracted_text": "not.is.null"},
        order="created_at.desc", limit=_REUSE_CANDIDATES))
    scope = originals.school_scope(school_id)
    schools: dict[str, str] = {}
    for row in rows if isinstance(rows, list) else []:
        offering = row.get("offering_id")
        if not offering or not row.get("id"):
            continue
        if offering not in schools:
            try:
                schools[offering] = originals.school_scope(
                    originals.school_scope_for_offering(offering))
            except LookupError:
                schools[offering] = ""
        if schools[offering] != scope:
            continue
        text = decrypt_if_present(
            row.get("extracted_text"), bind=bind("documents", "extracted_text", row))
        if _has_usable_text(text):
            return text
    return None


def keep_original_sync(*, offering_id: str | None, data: bytes,
                       mime_type: str) -> tuple[str | None, str] | None:
    """Blocklist check, then store: (school id, sha256) once the document's
    school holds the bytes, None when they were not kept (logged). Raises only
    OriginalBlocked. Also how a file is added to an older document
    (attach.py)."""
    if not offering_id or not originals.enabled():
        return None
    digest = originals.sha256_hex(data)
    try:
        blocked = originals.is_blocked_sync(digest)
    except Exception:  # noqa: BLE001  (never fails the upload: logged, then the no-store answer)
        logger.warning("document originals: blocklist unreadable; not keeping this original",
                       exc_info=True)
        return None
    if blocked:
        logger.info("document originals: refused a blocklisted upload")
        raise OriginalBlocked(OriginalBlocked.DETAIL)
    try:
        school_id = originals.school_scope_for_offering(offering_id)
        sha256 = originals.put_original(
            school_id=school_id, sha256=digest, data=data, mime_type=mime_type)
    except Exception:  # noqa: BLE001  (never fails the upload: logged, then the no-store answer)
        logger.warning("document originals: could not keep an upload's original", exc_info=True)
        return None
    return None if sha256 is None else (school_id, sha256)


def take_original_sync(*, user_id: str, offering_id: str | None, data: bytes,
                       mime_type: str) -> OriginalIntake:
    """The upload's original: see the module docstring. Raises only
    OriginalBlocked."""
    kept = keep_original_sync(offering_id=offering_id, data=data, mime_type=mime_type)
    if kept is None:
        return NOTHING
    school_id, sha256 = kept
    try:
        text = _reusable_text(school_id, sha256)
    except Exception:  # noqa: BLE001  (never fails the upload: logged, then the no-store answer)
        logger.warning("document originals: reusable text unreadable; extracting", exc_info=True)
        text = None
    return OriginalIntake(sha256=sha256, text=text)


async def take_original(user_id: str, offering_id: str | None, data: bytes, mime_type: str,
                        *, skip: bool = False) -> OriginalIntake:
    """:func:`take_original_sync` off the event loop. ``skip``: an idempotent
    replay, which keeps nothing and extracts nothing."""
    if skip:
        return NOTHING
    return await asyncio.to_thread(
        take_original_sync, user_id=user_id, offering_id=offering_id,
        data=data, mime_type=mime_type)
