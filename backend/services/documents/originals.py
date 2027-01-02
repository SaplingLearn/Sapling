"""
backend/services/documents/originals.py

Uploaded originals (#1087): the file a student uploaded, kept encrypted in
the object store (services/blob_store.py, Cloudflare R2) once per school, and
the only reader and writer of ``document_blobs`` and ``document_blob_blocks``
(migration 20261214235250_document_originals.sql).

Public API (other modules code against exactly this; the sync twins are for
code already off the event loop, the queued worker and sweepers):

    sha256_hex(data) -> str
    OBJECT_KEY = "originals/{school_scope}/{sha256}";  object_key(school_id, sha256)
    THUMBNAIL_KEY = "thumbs/{school_scope}/{sha256}";  thumbnail_key(school_id, sha256)
    PAGES_KEY = "pages/{school_scope}/{sha256}";  pages_key(school_id, sha256)
    copy_keys(school_id, sha256) -> list[str];  keep_copy(key, school_id, sha256, data) -> bool
    school_scope(school_id) -> str                ("none" for a schoolless course)
    school_scope_for_offering(offering_id) -> str | None      (+ aschool_scope_for_offering)
    await store_original(*, user_id, school_id, data, mime_type) -> str | None
    await read_original(*, school_id, sha256) -> bytes | None
    await delete_original(*, school_id, sha256) -> bool
    await is_blocked(sha256) -> bool
    (store_original_sync, read_original_sync, delete_original_sync, is_blocked_sync)
    find_original_sync(sha256, *, prefer_scope) -> StoredOriginal | None
    blob_rows(sha256s) -> list[dict];  scopes_first(rows, prefer_scope) -> list[dict]

Rules
-----
* On wherever an object store is configured (:func:`enabled`; the
  ``document_originals`` rollout flag graduated, Trov ticket 199). With no
  store, ``store_original`` returns None before hashing or touching
  anything, so upload behaviour and stored data are exactly as before.
* Scope: a document's school is ``documents.offering_id`` ->
  ``course_offerings.course_id`` -> ``courses.school_id``. A course with no
  school gets the one scope ``"none"`` (``NO_SCHOOL_SCOPE``): schoolless
  courses already share one chunk pool, and their uploads share one blob
  scope the same way. Dedupe is by exact bytes (sha256) inside a scope and
  never crosses one.
* A ``document_blobs`` row is written only AFTER its object was put, so a row
  means the object exists. Two concurrent first uploads of the same bytes
  both put (the same key; the second write wins, both open the same
  plaintext) and one row is kept (insert, ignore duplicates).
* ``created_at`` is when an upload last CLAIMED the blob, not only when it
  was first written: a dedupe hit refreshes it (``_claim_existing``, one
  conditional UPDATE). The object is stored before the uploading document's
  row exists (OCR and the agents run in between), so the GC sweeper
  (``blob_gc.py``) leaves alone a blob younger than its grace period, and
  deletes a row only where ``created_at`` is still the value it read. A
  dedupe hit therefore either renews the grace before the GC decides, or
  finds the row gone and stores the object again.
* Reading for a document: the bytes are the same in every scope that holds
  the hash (that is what the hash says), so a document whose course moved to
  another school, or out of any course, still opens its original from any
  scope that holds it (``find_original_sync`` prefers its own scope).
* Encryption: the object is ``encryption.encrypt_bytes(data,
  bind=encryption.object_binding(storage_key), v2=True)``, ASCII-encoded.
  Bound to the full storage key, so an object copied to another school's or
  another hash's key does not open. Always v2: nothing older than this code
  reads originals, so there is no rollback reader to wait for (unlike a
  column, whose v2 switch ENCRYPTION_WRITE_V2 waits for every reader).
* A blob's page-one preview (thumbnails.py) and an Office file's pages
  (office_pages.py), "previews" below, live and die with it: every delete of an
  original takes :func:`copy_keys` too. A render in flight puts
  its preview and THEN looks for the row, so a delete removes the preview
  once more after the row is gone: whichever comes second cleans up.
* The blocklist is global (a takedown holds in every school). ``store_original``
  never stores blocked bytes; the upload refuses them (services/documents/
  intake.py raises OriginalBlocked, answered 451).
* ``store_original`` NEVER raises: store not configured, blocked, or any
  failure (database, R2, encryption) is None, logged.
  ``read_original`` / ``delete_original`` / ``is_blocked`` raise on a
  database or store failure so a caller (download route, sweeper, takedown)
  can tell "absent" from "could not tell".
* Service role: both tables are service-only, and the extracted-text reuse
  reads a classmate's document row by hash (intake.py), so every call here
  runs in ``service_scope()`` (one place: ``_svc``,
  tests/test_service_scope_allowlist.py).
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
import random
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Iterable, TypeVar

from db.connection import page_all, table
from db.scope import service_scope
from services import blob_store
from services.encryption import decrypt_bytes, encrypt_bytes, object_binding

logger = logging.getLogger(__name__)

T = TypeVar("T")

NO_SCHOOL_SCOPE = "none"
OBJECT_KEY = "originals/{school_scope}/{sha256}"
THUMBNAIL_KEY = "thumbs/{school_scope}/{sha256}"
PAGES_KEY = "pages/{school_scope}/{sha256}"

_SHA256_HEX = frozenset("0123456789abcdef")


def sha256_hex(data: bytes) -> str:
    """Lower-case hex sha256 of the exact bytes."""
    return hashlib.sha256(data).hexdigest()


def _check_sha(sha256: str) -> str:
    if not isinstance(sha256, str) or len(sha256) != 64 or not set(sha256) <= _SHA256_HEX:
        raise ValueError("not a lower-case hex sha256")
    return sha256


def school_scope(school_id: str | None) -> str:
    """The blob scope of a school: its id, or ``"none"`` for no school."""
    if school_id is None or school_id == "":
        return NO_SCHOOL_SCOPE
    if "/" in school_id:
        raise ValueError("a school id with '/' cannot name a storage scope")
    return school_id


def object_key(school_id: str | None, sha256: str) -> str:
    return OBJECT_KEY.format(school_scope=school_scope(school_id), sha256=_check_sha(sha256))


def thumbnail_key(school_id: str | None, sha256: str) -> str:
    return THUMBNAIL_KEY.format(school_scope=school_scope(school_id), sha256=_check_sha(sha256))


def pages_key(school_id: str | None, sha256: str) -> str:
    return PAGES_KEY.format(school_scope=school_scope(school_id), sha256=_check_sha(sha256))


def copy_keys(school_id: str | None, sha256: str) -> list[str]:
    """Everything made from an original: what every delete of it takes too."""
    return [thumbnail_key(school_id, sha256), pages_key(school_id, sha256)]


def _svc(call: Callable[[], T]) -> T:
    """Run one PostgREST call as the service role (see module docstring)."""
    with service_scope():
        return call()


def enabled() -> bool:
    """Whether originals are kept at all: an object store is configured
    (the four ORIGINALS_R2_* variables, services/blob_store.py). No I/O."""
    return blob_store.configured()


# ── School scope ────────────────────────────────────────────────────────────


def school_scope_for_offering(offering_id: str) -> str | None:
    """The school of an offering's course; None when the course has no school.

    Raises LookupError when the offering or its course is not in the catalog
    (and whatever the database raises): "no school" and "could not tell" are
    different answers, and only the first may share the schoolless scope."""
    from services.academics import offering_course_id

    course_id = offering_course_id(offering_id) if offering_id else None
    if not course_id:
        raise LookupError("offering not found")
    rows = _svc(lambda: table("courses").select(
        "id,school_id", filters={"id": f"eq.{course_id}"}, limit=1))
    if not isinstance(rows, list) or not rows:
        raise LookupError("course not found")
    return rows[0].get("school_id") or None


async def aschool_scope_for_offering(offering_id: str) -> str | None:
    return await asyncio.to_thread(school_scope_for_offering, offering_id)


# ── Blocklist ───────────────────────────────────────────────────────────────


def is_blocked_sync(sha256: str) -> bool:
    """Whether these bytes are blocklisted (a takedown). Raises on a database
    failure."""
    rows = _svc(lambda: table("document_blob_blocks").select(
        "sha256", filters={"sha256": f"eq.{_check_sha(sha256)}"}, limit=1))
    return bool(isinstance(rows, list) and rows)


async def is_blocked(sha256: str) -> bool:
    return await asyncio.to_thread(is_blocked_sync, sha256)


# ── Store ───────────────────────────────────────────────────────────────────


def _blob_row(scope: str, sha256: str) -> dict | None:
    rows = _svc(lambda: table("document_blobs").select(
        "school_scope,sha256,storage_key",
        filters={"school_scope": f"eq.{scope}", "sha256": f"eq.{sha256}"}, limit=1))
    return rows[0] if isinstance(rows, list) and rows else None


def _claim_existing(scope: str, sha256: str) -> bool:
    """Renew an existing blob's grace (``created_at`` = now) for an upload
    about to link it. False when the scope holds no such row (never stored,
    or the GC took it meanwhile): the caller stores the object again."""
    now = datetime.now(timezone.utc).isoformat()
    rows = _svc(lambda: table("document_blobs").update(
        {"created_at": now},
        filters={"school_scope": f"eq.{scope}", "sha256": f"eq.{sha256}"}))
    return bool(isinstance(rows, list) and rows)


def blob_exists(*, school_id: str | None, sha256: str) -> bool:
    """Whether the school's store holds these bytes (its row is there)."""
    return _blob_row(school_scope(school_id), _check_sha(sha256)) is not None


def _seal(data: bytes, key: str) -> bytes:
    return encrypt_bytes(data, bind=object_binding(key), v2=True).encode("ascii")


def put_sealed(key: str, data: bytes) -> bool:
    """Encrypt ``data`` for ``key`` and store it. False when no store is
    configured. Raises on a store failure."""
    return blob_store.put(key, _seal(data, key)) is not None


def open_sealed(key: str) -> bytes | None:
    """The decrypted object at ``key``, None when it is absent (or no store is
    configured). Raises on a store failure and on an object that does not open
    under its key."""
    sealed = blob_store.get(key)
    if sealed is None:
        return None
    return decrypt_bytes(sealed.decode("ascii"), bind=object_binding(key))


def put_original(*, school_id: str | None, sha256: str, data: bytes, mime_type: str) -> str | None:
    """Store bytes already known to be allowed (no flag, no blocklist check):
    the object once per scope, then its row. Returns ``sha256`` once the
    school holds the bytes, None when no store is configured. Raises on any
    failure; :func:`store_original_sync` is the never-raising entry."""
    if not blob_store.configured():
        return None
    scope = school_scope(school_id)
    _check_sha(sha256)
    if _claim_existing(scope, sha256):
        return sha256  # the school already has these bytes: no second object
    key = object_key(school_id, sha256)
    if not put_sealed(key, data):
        return None  # the store went away between the two checks
    row: dict[str, Any] = {
        "school_scope": scope, "sha256": sha256, "byte_size": len(data),
        "mime_type": (mime_type or "application/octet-stream")[:255], "storage_key": key,
    }
    _svc(lambda: table("document_blobs").insert_ignore_duplicates(
        row, on_conflict="school_scope,sha256"))
    return sha256


def store_original_sync(*, user_id: str, school_id: str | None, data: bytes,
                        mime_type: str) -> str | None:
    """Keep this upload's original. The sha256 once the school holds it;
    None when no store is configured, the bytes are blocklisted, or anything
    fails. Never raises."""
    try:
        if not enabled():
            return None
        digest = sha256_hex(data)
        if is_blocked_sync(digest):
            logger.info("document originals: refusing to store a blocklisted file")
            return None
        return put_original(school_id=school_id, sha256=digest, data=data, mime_type=mime_type)
    except Exception:  # noqa: BLE001  (never fails the upload: logged, then the no-store answer)
        logger.warning("document originals: could not store an upload's original", exc_info=True)
        return None


async def store_original(*, user_id: str, school_id: str | None, data: bytes,
                         mime_type: str) -> str | None:
    """:func:`store_original_sync` off the event loop. Never raises."""
    try:
        return await asyncio.to_thread(
            store_original_sync, user_id=user_id, school_id=school_id,
            data=data, mime_type=mime_type)
    except Exception:  # noqa: BLE001  (the thread hop itself: an executor shut down)
        logger.warning("document originals: store_original did not run", exc_info=True)
        return None


# ── Read / delete ───────────────────────────────────────────────────────────


def read_original_sync(*, school_id: str | None, sha256: str) -> bytes | None:
    """The decrypted original, or None when the school holds no such blob
    (no row, no object, or no store configured). Raises on a database or
    store failure and on ciphertext that does not open under its key."""
    if _blob_row(school_scope(school_id), _check_sha(sha256)) is None:
        return None
    return open_sealed(object_key(school_id, sha256))


async def read_original(*, school_id: str | None, sha256: str) -> bytes | None:
    return await asyncio.to_thread(read_original_sync, school_id=school_id, sha256=sha256)


#: Previews whose delete failed every try, by key: retried by the next render
#: and the next GC pass of this process (:func:`retry_preview_deletes`).
_undeleted_previews: set[str] = set()
_PREVIEW_DELETE_WAITS = (0.0, 0.2, 1.0)
_PREVIEW_RETRIES = 10  # most remembered deletes one caller tries


def delete_preview(key: str) -> None:
    """Delete a preview whose original's row is gone. No row leads back to it,
    so a store failure is tried again here, then remembered, then raised. A
    takedown run again finds it without either (takedown._delete_previews)."""
    for wait in _PREVIEW_DELETE_WAITS:
        time.sleep(wait)
        try:
            blob_store.delete([key])
        except Exception:  # noqa: BLE001  (tried again, and raised after the last try)
            _undeleted_previews.add(key)
        else:
            _undeleted_previews.discard(key)
            return
    raise blob_store.BlobStoreError("a preview could not be deleted")


def keep_copy(key: str, school_id: str | None, sha256: str, data: bytes) -> bool:
    """Store what was made from an original while the original is held; False
    (and nothing left behind) when it went away meanwhile (module docstring)."""
    held = False
    try:
        put_sealed(key, data)
        held = blob_exists(school_id=school_id, sha256=sha256)
    finally:
        if not held:
            delete_preview(key)
    return held


def retry_preview_deletes() -> None:
    """Try some of the remembered deletes once more, any of them, so one that
    keeps failing never holds up the others. Never raises. A preview drawn
    again meanwhile is only drawn once more."""
    keys = list(_undeleted_previews)
    for key in random.sample(keys, min(len(keys), _PREVIEW_RETRIES)):
        try:
            blob_store.delete([key])
        except Exception as exc:  # noqa: BLE001  (kept in the set for the next caller)
            logger.error("document originals: a preview is still not deleted (%s)",
                         type(exc).__name__)
            continue
        _undeleted_previews.discard(key)


def known_scopes() -> list[str]:
    """Every scope a blob can be held under: each school's, and no school's."""
    rows = _svc(lambda: list(page_all(table("schools"), "id", order="id")))
    return [NO_SCHOOL_SCOPE, *(school_scope(r["id"]) for r in rows if r.get("id"))]


def delete_original_sync(*, school_id: str | None, sha256: str) -> bool:
    """Delete the previews and the object (in that order: a failure on the first
    leaves the original whole under its row), then the row, then the previews
    once more (a render in flight may have put one back while the row was still
    there; see the module docstring). True when the store was asked to
    delete it (an object already gone counts), False when no store is
    configured (the row is kept: the object may still be there). Raises on a
    database or store failure, row untouched if the object delete failed.
    Whether any document still links the hash is the caller's to check."""
    scope = school_scope(school_id)
    previews = copy_keys(school_id, sha256)
    if blob_store.delete([*previews, object_key(school_id, sha256)]) is None:
        return False
    _svc(lambda: table("document_blobs").delete(
        {"school_scope": f"eq.{scope}", "sha256": f"eq.{sha256}"}))
    for preview in previews:
        delete_preview(preview)
    return True


async def delete_original(*, school_id: str | None, sha256: str) -> bool:
    return await asyncio.to_thread(delete_original_sync, school_id=school_id, sha256=sha256)


# ── Lookups by hash (the download, the Library, the GC, the takedown) ──────

#: Hashes per ``in.(...)`` filter: 64 hex characters each keeps a request
#: line well under PostgREST's URL limits.
HASH_BATCH = 50


@dataclass(frozen=True)
class StoredOriginal:
    data: bytes
    mime_type: str
    school_scope: str


def _batches(values: Iterable[str]) -> Iterable[list[str]]:
    unique = list(dict.fromkeys(_check_sha(v) for v in values))
    for i in range(0, len(unique), HASH_BATCH):
        yield unique[i:i + HASH_BATCH]


def blob_rows(sha256s: Iterable[str]) -> list[dict]:
    """Every ``document_blobs`` row (any scope) for these hashes. Raises on a
    database failure."""
    out: list[dict] = []
    for batch in _batches(sha256s):
        rows = _svc(lambda b=batch: table("document_blobs").select(
            "school_scope,sha256,byte_size,mime_type,storage_key,created_at",
            filters={"sha256": f"in.({','.join(b)})"}))
        out.extend(r for r in rows or [] if isinstance(r, dict))
    return out


def scopes_first(rows: Iterable[dict], prefer_scope: str | None) -> list[dict]:
    """One hash's blob rows, ``prefer_scope``'s first."""
    return sorted(rows, key=lambda r: (r.get("school_scope") != prefer_scope,
                                       r.get("school_scope") or ""))


def find_original_sync(sha256: str, *, prefer_scope: str | None) -> StoredOriginal | None:
    """The decrypted original of these bytes from any scope that holds it,
    ``prefer_scope`` first (see "Reading for a document" above). None when no
    scope holds a readable object. Raises on a database or store failure and
    on an object that does not open under its key."""
    for row in scopes_first(blob_rows([sha256]), prefer_scope):
        scope = row.get("school_scope") or NO_SCHOOL_SCOPE
        data = open_sealed(object_key(scope, sha256))
        if data is None:
            continue
        return StoredOriginal(data=data, mime_type=row.get("mime_type") or "application/octet-stream",
                              school_scope=scope)
    return None
