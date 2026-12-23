"""
Storage service for avatar and cosmetic asset uploads via Supabase Storage.
"""

import logging
import struct
import uuid

from fastapi import HTTPException
from config import SUPABASE_URL, SUPABASE_SERVICE_KEY, STORAGE_BUCKET, MAX_AVATAR_SIZE
import httpx

from services.image_safety import ImageTooLarge, open_image
from services.svg_safety import SvgRefused, inspect_svg
from services.upload_validation import IMAGE_EXTENSION, sniff_image

logger = logging.getLogger(__name__)

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}

_EXT_MAP = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}

_storage_base = f"{SUPABASE_URL}/storage/v1/object"
_headers = {
    "apikey": SUPABASE_SERVICE_KEY,
    "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
}


async def ensure_bucket_exists(
    bucket_id: str,
    *,
    public: bool,
    file_size_limit: int,
    allowed_mime_types: list[str],
) -> None:
    """Idempotently ensure a Supabase Storage bucket exists with the
    given settings. Called from FastAPI's `lifespan` on app startup
    so new environments self-bootstrap.

    The Supabase Storage API returns:
      • 200 — bucket created.
      • 409 — bucket already exists. Treated as success; we DO NOT
              overwrite settings, in case an admin has intentionally
              tuned them in the dashboard.
      • 4xx/5xx — logged as a warning and we move on. Startup is not
              gated on storage-bucket availability — a transient
              Supabase outage shouldn't block the deploy. If the
              bucket genuinely doesn't exist after this, the next
              upload returns 502 with the upstream error visible
              (per upload_avatar's diagnostic logging from PR #86).

    Service-role uploads bypass Storage RLS, so no policy needs to be
    attached after creation.

    Async because it runs inside FastAPI's async lifespan; using
    httpx.AsyncClient avoids blocking the event loop during startup.
    """
    if not SUPABASE_URL or not SUPABASE_SERVICE_KEY:
        logger.warning(
            "ensure_bucket_exists(%s): SUPABASE_URL or SUPABASE_SERVICE_KEY "
            "missing — skipping bucket bootstrap. Storage operations will "
            "fail at runtime if the bucket doesn't exist.",
            bucket_id,
        )
        return

    url = f"{SUPABASE_URL}/storage/v1/bucket"
    body = {
        "id": bucket_id,
        "name": bucket_id,
        "public": public,
        "file_size_limit": file_size_limit,
        "allowed_mime_types": allowed_mime_types,
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(url, json=body, headers=_headers)
    except Exception:
        logger.exception(
            "ensure_bucket_exists(%s): Supabase Storage API call raised — "
            "bucket existence is unknown.",
            bucket_id,
        )
        return

    if resp.status_code in (200, 201):
        logger.info("Storage bucket %s created.", bucket_id)
    elif _is_duplicate_bucket(resp):
        # "Bucket already exists" — expected on every restart after the
        # first. Supabase signals this as HTTP 400 with body
        # {"statusCode":"409","error":"Duplicate", ...}, not as a real 409.
        logger.debug("Storage bucket %s already exists.", bucket_id)
    else:
        logger.warning(
            "ensure_bucket_exists(%s): Supabase returned %d body=%s",
            bucket_id,
            resp.status_code,
            (resp.text or "").strip()[:300],
        )


def _is_duplicate_bucket(resp: httpx.Response) -> bool:
    if resp.status_code == 409:
        return True
    if resp.status_code != 400:
        return False
    try:
        body = resp.json()
    except ValueError:
        return False
    if not isinstance(body, dict):
        return False
    return str(body.get("statusCode")) == "409" or body.get("error") == "Duplicate"


_UNSUPPORTED_IMAGE = "Unsupported image type. Allowed: jpeg, png, webp, gif"


def _validate_upload(file_bytes: bytes, content_type: str) -> str:
    """415 / 413 on an upload the avatar and cosmetic buckets refuse; else the
    image type the bytes' signature names.

    The client's ``content_type`` must be an allowed image AND the bytes must
    be one: a declared type is free text, so an HTML or SVG file labelled
    image/png (served back from a public bucket under that label) is refused.
    The returned type, not the declared one, is what gets stored."""
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=415, detail=_UNSUPPORTED_IMAGE)
    if len(file_bytes) > MAX_AVATAR_SIZE:
        raise HTTPException(status_code=413, detail="File too large. Maximum size is 5 MB")
    sniffed = sniff_image(file_bytes)
    if sniffed not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=415, detail=_UNSUPPORTED_IMAGE)
    _refuse_oversized_dimensions(file_bytes)
    return sniffed


_IMAGE_DIMENSIONS_TOO_LARGE = "Image dimensions too large. Please use a smaller picture."


def _refuse_oversized_dimensions(file_bytes: bytes) -> None:
    """413 when the image's header declares more pixels than
    ``image_safety.MAX_IMAGE_PIXELS``.

    A few KB of PNG can declare 60000 x 60000 pixels. This server never
    decodes an avatar, but every browser that shows it does, and the avatar
    and cosmetic buckets are public: one stored file would stall every page
    that renders it. Only the header is read here. A header PIL cannot parse
    is left to the signature check above, as before."""
    try:
        img = open_image(file_bytes)
    except ImageTooLarge as e:
        raise HTTPException(status_code=413, detail=_IMAGE_DIMENSIONS_TOO_LARGE) from e
    except (OSError, ValueError):
        return
    img.close()


# #231: issue-report screenshots. Private bucket, service-role write, and the
# caller stores the returned PATH (never a public URL).
ISSUE_BUCKET = "issues-media-files"
SCREENSHOT_UPLOAD_FAILED_DETAIL = "Couldn't upload the screenshot. Please try again."


async def upload_issue_screenshot(user_id: str, file_bytes: bytes, content_type: str) -> str:
    """Upload one issue-report screenshot and return its storage path.

    Async on purpose: the route is an ``async def`` handler, and the old inline
    ``httpx.put`` blocked the event loop (every other request on the worker) for
    the whole upload. The caller validates type and size first. The extension
    comes from the validated content type, never from the client's filename.
    """
    # Imported here, not at module top, so the db layer's env read stays where
    # it was for the existing sync helpers above.
    from db.connection import SUPABASE_KEY, SUPABASE_URL as DB_SUPABASE_URL

    path = f"{user_id}/{uuid.uuid4()}.{IMAGE_EXTENSION[content_type]}"
    url = f"{DB_SUPABASE_URL}/storage/v1/object/{ISSUE_BUCKET}/{path}"
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.put(
                url,
                content=file_bytes,
                headers={
                    "apikey": SUPABASE_KEY,
                    "Authorization": f"Bearer {SUPABASE_KEY}",
                    "Content-Type": content_type,
                },
            )
    except httpx.HTTPError as exc:
        # A timeout or connect failure is an upstream failure, not a bug in
        # the request: the same 502 as a rejected upload, never a raw 500.
        logger.warning(
            "upload_issue_screenshot: Supabase storage unreachable user=%s error=%s",
            user_id, type(exc).__name__,
        )
        raise HTTPException(status_code=502, detail=SCREENSHOT_UPLOAD_FAILED_DETAIL) from None
    if resp.status_code not in (200, 201):
        # The upstream status and body go to the log only; the client gets
        # generic text (never the URL, headers or Supabase's error body).
        body_text = (resp.text or "").strip()[:500]
        logger.warning(
            "upload_issue_screenshot: Supabase storage rejected upload "
            "user=%s status=%d body=%s",
            user_id, resp.status_code, body_text,
        )
        raise HTTPException(
            status_code=502,
            detail=SCREENSHOT_UPLOAD_FAILED_DETAIL,
        )
    return path


def upload_avatar(user_id: str, file_bytes: bytes, content_type: str) -> str:
    content_type = _validate_upload(file_bytes, content_type)
    ext = _EXT_MAP.get(content_type, "png")
    path = f"avatars/{user_id}/avatar.{ext}"
    url = f"{_storage_base}/{STORAGE_BUCKET}/{path}"
    resp = httpx.put(
        url,
        content=file_bytes,
        headers={**_headers, "Content-Type": content_type, "x-upsert": "true"},
    )
    if resp.status_code not in (200, 201):
        # Surface the real Supabase response so the failure is debuggable
        # without server access. Common shapes:
        #   {"statusCode":"404","error":"Bucket not found"}    — bucket missing
        #   {"statusCode":"403","error":"new row violates ..."} — RLS/policy denied
        #   {"statusCode":"413","error":"Payload too large"}   — bucket size limit
        body_text = (resp.text or "").strip()[:500]
        logger.warning(
            "upload_avatar: Supabase storage rejected upload "
            "user=%s status=%d body=%s",
            user_id, resp.status_code, body_text,
        )
        # Pass through the upstream message so the caller's toast is
        # actionable. We only show body_text — never the URL or headers
        # (the latter contains the service-role key).
        raise HTTPException(
            status_code=502,
            detail=f"Avatar upload failed (Supabase {resp.status_code}): {body_text or 'no body'}",
        )
    public_url = f"{SUPABASE_URL}/storage/v1/object/public/{STORAGE_BUCKET}/{path}"
    return public_url


def upload_cosmetic_asset(cosmetic_id: str, file_bytes: bytes, content_type: str) -> str:
    content_type = _validate_upload(file_bytes, content_type)
    ext = _EXT_MAP.get(content_type, "png")
    path = f"cosmetics/{cosmetic_id}.{ext}"
    url = f"{_storage_base}/{STORAGE_BUCKET}/{path}"
    resp = httpx.put(
        url,
        content=file_bytes,
        headers={**_headers, "Content-Type": content_type, "x-upsert": "true"},
    )
    if resp.status_code not in (200, 201):
        # Same shape as upload_avatar's error path — surface the real
        # Supabase response so admin-side cosmetic uploads aren't a
        # black box either. URL + headers stay out of the message
        # (the latter contains the service-role key).
        body_text = (resp.text or "").strip()[:500]
        logger.warning(
            "upload_cosmetic_asset: Supabase storage rejected upload "
            "cosmetic=%s status=%d body=%s",
            cosmetic_id, resp.status_code, body_text,
        )
        raise HTTPException(
            status_code=502,
            detail=f"Cosmetic asset upload failed (Supabase {resp.status_code}): {body_text or 'no body'}",
        )
    public_url = f"{SUPABASE_URL}/storage/v1/object/public/{STORAGE_BUCKET}/{path}"
    return public_url


def delete_asset(path: str) -> None:
    url = f"{_storage_base}/{STORAGE_BUCKET}/{path}"
    httpx.delete(url, headers=_headers)


def avatar_paths(user_id: str) -> list[str]:
    """Every path `upload_avatar` can have written for `user_id` (one per
    accepted image type; re-uploading in another type leaves the old one)."""
    return [f"avatars/{user_id}/avatar.{ext}" for ext in dict.fromkeys(_EXT_MAP.values())]


def delete_objects(bucket: str, paths: list[str]) -> None:
    """Delete `paths` from `bucket` in one call (Storage's bulk delete).

    A path that does not exist is not an error (the call is idempotent).
    Raises RuntimeError on any non-2xx answer, so a caller that must not
    forget an object (the account purge) can retry later. The message names
    the status only: never the URL or the headers (the service-role key)."""
    if not paths:
        return
    resp = httpx.request(
        "DELETE", f"{_storage_base}/{bucket}",
        json={"prefixes": list(paths)}, headers=_headers, timeout=30.0,
    )
    if resp.status_code not in (200, 204):
        raise RuntimeError(f"storage delete in {bucket} failed (status {resp.status_code})")


# ── Achievement icons ────────────────────────────────────────────────────────
#
# Admins upload a 512x512 PNG/WebP/SVG for `achievements.icon_url` (0043).
# Dimensions are parsed from the file header, never trusted from the client —
# this is the actual enforcement (the admin-UI dimension check in Task 15 is
# only a convenience). Malformed/truncated input must fail with a clean 400,
# never an unhandled struct.error/IndexError.

ICON_CONTENT_TYPES = {"image/png", "image/webp", "image/svg+xml"}
ICON_SIZE_PX = 512
MAX_ICON_BYTES = 512 * 1024

_ICON_EXT = {"image/png": "png", "image/webp": "webp", "image/svg+xml": "svg"}


def _png_dimensions(data: bytes) -> tuple[int, int] | None:
    # 8-byte signature, 4-byte length, 4-byte "IHDR", then width/height.
    if len(data) < 24 or not data.startswith(b"\x89PNG\r\n\x1a\n"):
        return None
    if data[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", data[16:24])


def _webp_dimensions(data: bytes) -> tuple[int, int] | None:
    # 30 is the max of the three variants' offset requirements (VP8X/VP8
    # both need up to byte 30; a minimal VP8L only needs 25) — deliberately
    # shared rather than split per-variant so this stays one guard to read.
    # Harmless: it fails closed, and real WebP files always exceed it.
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    fourcc = data[12:16]
    if fourcc == b"VP8X":
        w = int.from_bytes(data[24:27], "little") + 1
        h = int.from_bytes(data[27:30], "little") + 1
        return w, h
    if fourcc == b"VP8 ":
        w = int.from_bytes(data[26:28], "little") & 0x3FFF
        h = int.from_bytes(data[28:30], "little") & 0x3FFF
        return w, h
    if fourcc == b"VP8L":
        bits = int.from_bytes(data[21:25], "little")
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    return None


def _svg_inspect(data: bytes):
    """``services.svg_safety.inspect_svg``: (info, None) or (None, refusal)."""
    try:
        return inspect_svg(data), None
    except SvgRefused as refused:
        return None, refused


def _svg_is_square(data: bytes) -> bool:
    """Whether the ROOT element is an SVG <svg> with a square viewBox. Only
    the parsed root's own attribute counts, so a decoy in a comment or on a
    nested <symbol>/<svg> is never mistaken for it; anything that does not
    parse is not square (fail closed, like the PNG/WebP header parsers)."""
    info, _ = _svg_inspect(data)
    if info is None or info.view_box is None:
        return False
    parts = info.view_box.replace(",", " ").split()
    if len(parts) != 4:
        return False
    try:
        width, height = float(parts[2]), float(parts[3])
    except ValueError:
        return False
    return width > 0 and abs(width - height) < 0.01


def _svg_has_active_content(data: bytes) -> bool:
    """Whether the SVG can run or fetch something when opened as a document,
    or cannot be read well enough to say it cannot (AUD-P5-01..03). Icons are
    stored in the PUBLIC avatars bucket as image/svg+xml: the app draws them
    through SVG <image href>, where nothing runs, but the object URL opened
    directly is a document. The rules are ``services/svg_safety.py``: decode
    (BOM, sniffing, declaration), parse with expat, allowlist."""
    _, refused = _svg_inspect(data)
    return refused is not None and refused.kind == "active"


def validate_icon(file_bytes: bytes, content_type: str) -> None:
    """Reject anything that would render badly in the badge grid.

    Dimensions come from the file header, not the client — an admin bypassing
    the upload form must not be able to plant a 4000px icon.
    """
    if content_type not in ICON_CONTENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Icon must be PNG, WebP or SVG (got {content_type})",
        )
    if len(file_bytes) > MAX_ICON_BYTES:
        raise HTTPException(status_code=400, detail="Icon must be 512 KB or smaller")

    if content_type == "image/svg+xml":
        info, refused = _svg_inspect(file_bytes)
        if refused is not None and refused.kind == "active":
            raise HTTPException(
                status_code=400,
                detail="SVG icons may not contain scripts, event handlers, embedded "
                       "HTML, entities, external CSS or links to other resources "
                       f"({refused.reason})",
            )
        if info is not None and info.encoding != "utf-8":
            raise HTTPException(status_code=400, detail="SVG icons must be saved as UTF-8")
        if not _svg_is_square(file_bytes):
            raise HTTPException(
                status_code=400,
                detail="SVG icons need a square viewBox (e.g. viewBox=\"0 0 64 64\")",
            )
        return

    dims = (_png_dimensions(file_bytes) if content_type == "image/png"
            else _webp_dimensions(file_bytes))
    if not dims:
        raise HTTPException(status_code=400, detail="Could not read the image header")
    width, height = dims
    if width != ICON_SIZE_PX or height != ICON_SIZE_PX:
        raise HTTPException(
            status_code=400,
            detail=f"Icon must be exactly {ICON_SIZE_PX}x{ICON_SIZE_PX} (got {width}x{height})",
        )


def upload_achievement_icon(achievement_id: str, file_bytes: bytes, content_type: str) -> str:
    validate_icon(file_bytes, content_type)
    ext = _ICON_EXT[content_type]
    path = f"achievement-icons/{achievement_id}.{ext}"
    url = f"{_storage_base}/{STORAGE_BUCKET}/{path}"
    resp = httpx.put(
        url,
        content=file_bytes,
        headers={**_headers, "Content-Type": content_type, "x-upsert": "true"},
    )
    if resp.status_code not in (200, 201):
        body_text = (resp.text or "").strip()[:500]
        logger.warning(
            "upload_achievement_icon: Supabase storage rejected upload "
            "achievement=%s status=%d body=%s",
            achievement_id, resp.status_code, body_text,
        )
        raise HTTPException(
            status_code=502,
            detail=f"Icon upload failed (Supabase {resp.status_code}): {body_text or 'no body'}",
        )
    return f"{SUPABASE_URL}/storage/v1/object/public/{STORAGE_BUCKET}/{path}"


# ── Tutor screenshots ───────────────────────────────────────────────────────
# A screenshot a student attaches to a tutor message. Private bucket,
# service-role write and read-back, and the caller stores the returned PATH:
# these are the student's own coursework, so nothing here is ever a public URL
# or a signed one. The bytes are read back twice — once to build the owning
# turn's image block, once to serve the student their own thumbnail — and both
# reads go through the backend, which checks the row's user_id first
# (services/tutor_screenshots.py).

TUTOR_SCREENSHOT_BUCKET = "tutor-screenshots"
SCREENSHOT_STORE_FAILED_DETAIL = "Couldn't save the screenshot. Please try again."


def _screenshot_bucket_url() -> str:
    # db.connection's URL, not config's: the same one the issue-report
    # screenshots upload against, so one env var moves every private bucket.
    from db.connection import SUPABASE_URL as DB_SUPABASE_URL

    return f"{DB_SUPABASE_URL}/storage/v1/object/{TUTOR_SCREENSHOT_BUCKET}"


def _screenshot_url(path: str) -> str:
    return f"{_screenshot_bucket_url()}/{path}"


def _screenshot_headers() -> dict[str, str]:
    from db.connection import SUPABASE_KEY

    return {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {SUPABASE_KEY}"}


async def upload_tutor_screenshot(user_id: str, file_bytes: bytes, content_type: str) -> str:
    """Store one normalised screenshot and return its storage path.

    The caller (`services/tutor_screenshots.py`) has already sniffed, bounded
    and re-encoded the bytes, so the content type here is the one the stored
    object really is; the extension comes from it, never from a filename.
    """
    path = f"{user_id}/{uuid.uuid4()}.{IMAGE_EXTENSION[content_type]}"
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.put(
                _screenshot_url(path),
                content=file_bytes,
                headers={**_screenshot_headers(), "Content-Type": content_type},
            )
    except httpx.HTTPError as exc:
        logger.warning(
            "upload_tutor_screenshot: Supabase storage unreachable user=%s error=%s",
            user_id, type(exc).__name__,
        )
        raise HTTPException(status_code=502, detail=SCREENSHOT_STORE_FAILED_DETAIL) from None
    if resp.status_code not in (200, 201):
        # The upstream status and body go to the log only (the generic text
        # keeps the bucket, the URL and the service key out of the response).
        logger.warning(
            "upload_tutor_screenshot: Supabase storage rejected upload "
            "user=%s status=%d body=%s",
            user_id, resp.status_code, (resp.text or "").strip()[:500],
        )
        raise HTTPException(status_code=502, detail=SCREENSHOT_STORE_FAILED_DETAIL)
    return path


def _screenshot_bytes(resp) -> bytes | None:
    if resp.status_code != 200:
        logger.warning(
            "read_tutor_screenshot: Supabase storage refused read status=%d", resp.status_code,
        )
        return None
    return resp.content


async def read_tutor_screenshot(path: str) -> bytes | None:
    """The stored screenshot's bytes, or None when it cannot be read.

    None rather than a raise: a turn whose image is unreadable still runs on
    the screenshot's text record (the whole point of keeping one), and a
    thumbnail that cannot be fetched is a missing picture, not a failed page.
    """
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.get(_screenshot_url(path), headers=_screenshot_headers())
    except httpx.HTTPError as exc:
        logger.warning(
            "read_tutor_screenshot: Supabase storage unreachable error=%s", type(exc).__name__,
        )
        return None
    return _screenshot_bytes(resp)


def read_tutor_screenshot_sync(path: str) -> bytes | None:
    """:func:`read_tutor_screenshot` for a sync caller. The loop assembles a
    turn in sync code that FastAPI already runs in the threadpool
    (`services/loop/turn.py::plan`), so the blocking read there is on a worker
    thread, not the event loop."""
    try:
        resp = httpx.get(_screenshot_url(path), headers=_screenshot_headers(), timeout=30.0)
    except httpx.HTTPError as exc:
        logger.warning(
            "read_tutor_screenshot: Supabase storage unreachable error=%s", type(exc).__name__,
        )
        return None
    return _screenshot_bytes(resp)
