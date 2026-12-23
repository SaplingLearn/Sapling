"""
Unit tests for services/storage_service.py

Tests cover:
  - _validate_upload rejects unsupported content types
  - _validate_upload rejects files exceeding size limit
  - upload_avatar constructs correct path and returns public URL
  - upload_cosmetic_asset constructs correct path
  - delete_asset calls correct endpoint
"""
import asyncio

import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from fastapi import HTTPException

from tests.upload_fixtures import GIF_BYTES, JPEG_BYTES, PNG_BYTES, WEBP_BYTES


class TestValidateUpload:
    def test_rejects_unsupported_type(self):
        from services.storage_service import _validate_upload
        with pytest.raises(HTTPException) as exc:
            _validate_upload(b"data", "application/pdf")
        assert exc.value.status_code == 415

    def test_rejects_oversized_file(self):
        from services.storage_service import _validate_upload
        big = b"x" * (6 * 1024 * 1024)
        with pytest.raises(HTTPException) as exc:
            _validate_upload(big, "image/png")
        assert exc.value.status_code == 413

    def test_accepts_valid_upload(self):
        from services.storage_service import _validate_upload
        _validate_upload(PNG_BYTES, "image/png")

    def test_accepts_all_allowed_types(self):
        from services.storage_service import _validate_upload
        for ct, data in [("image/jpeg", JPEG_BYTES), ("image/png", PNG_BYTES),
                         ("image/webp", WEBP_BYTES), ("image/gif", GIF_BYTES)]:
            assert _validate_upload(data, ct) == ct

    def test_rejects_bytes_that_are_not_the_declared_image(self):
        """The declared Content-Type is free text: HTML labelled image/png
        is refused (415), not stored in a public bucket as a PNG."""
        from services.storage_service import _validate_upload
        for data in (b"<html><script>alert(1)</script></html>", b"<svg xmlns='x'/>", b"data"):
            with pytest.raises(HTTPException) as exc:
                _validate_upload(data, "image/png")
            assert exc.value.status_code == 415

    def test_stores_the_type_the_bytes_name(self):
        """A real JPEG declared as image/png is stored as what it is."""
        from services.storage_service import _validate_upload
        assert _validate_upload(JPEG_BYTES, "image/png") == "image/jpeg"

    @pytest.mark.parametrize("width,height", [(60000, 60000), (9000, 9000)])
    def test_refuses_a_pixel_bomb_header(self, width, height):
        """A tiny PNG whose header declares more than MAX_IMAGE_PIXELS is
        refused (413) before it reaches a public bucket every viewer's
        browser would decode it from. 60000^2 trips PIL's own bomb error,
        9000^2 (81 MP) only the 64 MP ceiling."""
        from services.storage_service import _validate_upload
        data = _png(width, height)
        assert len(data) < 100
        with pytest.raises(HTTPException) as exc:
            _validate_upload(data, "image/png")
        assert exc.value.status_code == 413

    def test_accepts_a_real_photo_sized_header(self):
        """A 48 MP phone photo (8000 x 6000) is under the ceiling."""
        from services.storage_service import _validate_upload
        assert _validate_upload(_png(8000, 6000), "image/png") == "image/png"


def _png(width: int, height: int) -> bytes:
    """A PNG signature, IHDR declaring ``width`` x ``height``, and an empty
    IDAT: enough for PIL to read the size, nothing for it to decode."""
    import struct
    import zlib

    def chunk(kind: bytes, body: bytes) -> bytes:
        return (struct.pack(">I", len(body)) + kind + body
                + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", b"")


class TestUploadAvatar:
    def test_returns_public_url(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 200

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_avatar
            url = upload_avatar("u1", PNG_BYTES, "image/png")

        assert "avatars/u1/avatar.png" in url
        assert "/public/" in url

    def test_raises_on_failure(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 500
        mock_resp.text = ""

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_avatar
            with pytest.raises(HTTPException) as exc:
                upload_avatar("u1", PNG_BYTES, "image/png")
            assert exc.value.status_code == 502

    def test_surfaces_supabase_body_on_failure(self):
        """The HTTPException detail must include the upstream Supabase
        status + body so frontend toasts and Logfire spans become
        actionable instead of black-box. PR #86 contract."""
        mock_resp = MagicMock()
        mock_resp.status_code = 404
        mock_resp.text = '{"statusCode":"404","error":"Bucket not found"}'

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_avatar
            with pytest.raises(HTTPException) as exc:
                upload_avatar("u1", PNG_BYTES, "image/png")

        detail = exc.value.detail
        assert "Supabase 404" in detail
        assert "Bucket not found" in detail
        # Service-role key must NEVER leak into the response body.
        assert "Bearer" not in detail
        assert "apikey" not in detail

    def test_failure_with_empty_body_falls_back_gracefully(self):
        """When Supabase returns no body (rare but possible on 5xx), the
        detail must still be a complete sentence — not 'Supabase 502: '."""
        mock_resp = MagicMock()
        mock_resp.status_code = 502
        mock_resp.text = ""

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_avatar
            with pytest.raises(HTTPException) as exc:
                upload_avatar("u1", PNG_BYTES, "image/png")

        assert "no body" in exc.value.detail

    def test_jpeg_extension(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 200

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_avatar
            url = upload_avatar("u1", JPEG_BYTES, "image/jpeg")

        assert "avatar.jpg" in url


class TestUploadCosmeticAsset:
    def test_returns_public_url(self):
        mock_resp = MagicMock()
        mock_resp.status_code = 201

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_cosmetic_asset
            url = upload_cosmetic_asset("cos_1", WEBP_BYTES, "image/webp")

        assert "cosmetics/cos_1.webp" in url

    def test_surfaces_supabase_body_on_failure(self):
        """Parity with upload_avatar — admin-side cosmetic uploads must
        also surface the upstream Supabase error so failures aren't a
        black box. PR #86 contract."""
        mock_resp = MagicMock()
        mock_resp.status_code = 403
        mock_resp.text = '{"statusCode":"403","error":"new row violates row-level security"}'

        with patch("services.storage_service.httpx.put", return_value=mock_resp):
            from services.storage_service import upload_cosmetic_asset
            with pytest.raises(HTTPException) as exc:
                upload_cosmetic_asset("cos_1", PNG_BYTES, "image/png")

        detail = exc.value.detail
        assert "Supabase 403" in detail
        assert "row-level security" in detail
        # Service-role key must NEVER leak into the response body.
        assert "Bearer" not in detail
        assert "apikey" not in detail


def _patch_async_client(*, status_code=200, body_text="", raises=None):
    """Patch `httpx.AsyncClient` to return a stubbed response (or
    raise) without doing a real network call. Returns the patcher so
    tests can inspect the recorded `post(...)` call args.

    `httpx.AsyncClient` is used inside an `async with` block, so the
    mock has to behave as an async context manager. The `post` method
    is itself awaitable. AsyncMock handles both shapes when set on
    the right attributes.
    """
    resp = MagicMock()
    resp.status_code = status_code
    resp.text = body_text

    client_instance = MagicMock()
    client_instance.__aenter__ = AsyncMock(return_value=client_instance)
    client_instance.__aexit__ = AsyncMock(return_value=None)
    if raises is not None:
        client_instance.post = AsyncMock(side_effect=raises)
    else:
        client_instance.post = AsyncMock(return_value=resp)

    # AsyncClient(timeout=...) -> client_instance. The constructor is
    # called synchronously, so a MagicMock side effect is correct.
    cls_mock = MagicMock(return_value=client_instance)
    return patch("services.storage_service.httpx.AsyncClient", cls_mock), client_instance


class TestEnsureBucketExists:
    """Pin the startup bootstrap behavior. Backend lifespan calls this
    on app boot so new Supabase environments self-create the avatars
    bucket — fixes the underlying cause of issue #75 (bucket missing,
    every avatar upload returned 502 'Bucket not found')."""

    KW = dict(public=True, file_size_limit=5_242_880, allowed_mime_types=["image/png"])

    def test_creates_bucket_when_missing(self):
        patcher, client = _patch_async_client(status_code=200)
        with patcher:
            from services.storage_service import ensure_bucket_exists
            asyncio.run(ensure_bucket_exists("avatars", **self.KW))

        # Verify the API contract: POST to .../storage/v1/bucket with
        # the expected body shape.
        assert client.post.called
        call_args = client.post.call_args
        assert call_args.args[0].endswith("/storage/v1/bucket")
        body = call_args.kwargs["json"]
        assert body["id"] == "avatars"
        assert body["name"] == "avatars"
        assert body["public"] is True
        assert body["file_size_limit"] == 5_242_880
        assert body["allowed_mime_types"] == ["image/png"]

    def test_idempotent_on_409_already_exists(self):
        """Re-running on an already-created bucket must not raise."""
        patcher, _ = _patch_async_client(
            status_code=409, body_text='{"statusCode":"409","error":"Duplicate"}',
        )
        with patcher:
            from services.storage_service import ensure_bucket_exists
            asyncio.run(ensure_bucket_exists("avatars", **self.KW))

    def test_logs_warning_on_unexpected_status(self):
        """Other 4xx/5xx are non-fatal — startup should not block on
        Supabase availability."""
        patcher, _ = _patch_async_client(status_code=500, body_text="Internal Server Error")
        with patcher:
            from services.storage_service import ensure_bucket_exists
            asyncio.run(ensure_bucket_exists("avatars", **self.KW))

    def test_swallows_network_exception(self):
        """A transient network error (DNS, connection refused) must
        not crash startup."""
        patcher, _ = _patch_async_client(raises=Exception("connection refused"))
        with patcher:
            from services.storage_service import ensure_bucket_exists
            asyncio.run(ensure_bucket_exists("avatars", **self.KW))

    def test_skips_when_credentials_missing(self):
        """If SUPABASE_URL or service key is unset, log + skip without
        crashing or making a network call. Lets the backend still
        start in tests / partial-config environments."""
        with patch("services.storage_service.SUPABASE_URL", ""), \
             patch("services.storage_service.httpx.AsyncClient") as ac:
            from services.storage_service import ensure_bucket_exists
            asyncio.run(ensure_bucket_exists("avatars", **self.KW))
        ac.assert_not_called()


class TestLifespanWiresEnsureBucketExists:
    """Pin that the FastAPI lifespan actually calls
    ensure_bucket_exists on app boot. Without this, a future refactor
    that drops the call from `_lifespan` wouldn't fail any test —
    we'd silently regress to the original "bucket-doesn't-exist"
    bug from issue #75."""

    def test_lifespan_invokes_ensure_bucket_exists_with_avatars_settings(self):
        from unittest.mock import AsyncMock

        # Patch in main.py's namespace because the import is hoisted
        # to module-level there. AsyncMock so `await` inside the
        # lifespan resolves cleanly.
        with patch("main.ensure_bucket_exists", new=AsyncMock()) as m:
            from fastapi.testclient import TestClient
            from main import app
            with TestClient(app):
                # Entering the context triggers the lifespan startup.
                pass

        # The lifespan bootstraps more than one bucket now (the private
        # tutor-screenshots one too), so find THIS bucket's call rather than
        # assuming it is the only one — what this pins is the avatars
        # bucket's settings, not how many buckets exist.
        from config import STORAGE_BUCKET as _AVATARS
        avatars = [c for c in m.call_args_list if c.args[0] == _AVATARS]
        assert len(avatars) == 1, m.call_args_list
        # Verify the lifespan passes the settings the bucket actually needs:
        # public for unauthenticated <img src> reads, MAX_AVATAR_SIZE for the
        # size cap, and the MIME types of EVERYTHING stored in it. The bucket
        # holds achievement icons as well as avatars/cosmetics, and Supabase
        # enforces the list even for service-role writes — asserting only
        # ALLOWED_CONTENT_TYPES here is what let image/svg+xml go missing and
        # every SVG icon upload 400 at runtime.
        from config import MAX_AVATAR_SIZE, STORAGE_BUCKET
        from services.storage_service import (
            ALLOWED_CONTENT_TYPES, ICON_CONTENT_TYPES,
        )
        args = avatars[0]
        assert args.args[0] == STORAGE_BUCKET
        assert args.kwargs["public"] is True
        assert args.kwargs["file_size_limit"] == MAX_AVATAR_SIZE
        assert set(args.kwargs["allowed_mime_types"]) == \
            ALLOWED_CONTENT_TYPES | ICON_CONTENT_TYPES
        assert "image/svg+xml" in args.kwargs["allowed_mime_types"]


class TestDeleteAsset:
    def test_calls_httpx_delete(self):
        with patch("services.storage_service.httpx.delete") as mock_del:
            from services.storage_service import delete_asset
            delete_asset("avatars/u1/avatar.png")

        mock_del.assert_called_once()
        call_url = mock_del.call_args[0][0]
        assert "avatars/u1/avatar.png" in call_url


class TestBucketBootstrapCoversIcons:
    """The bucket holds both avatars/cosmetics and admin-uploaded achievement
    icons. Supabase Storage enforces the bucket's allowed_mime_types even for
    service-role writes, so bootstrapping it from ALLOWED_CONTENT_TYPES alone
    left image/svg+xml off the list: validate_icon accepted the SVG and the
    PUT then 400d, surfacing to the admin as "502 Icon upload failed
    (Supabase 400)". The bootstrap list has to be the union."""

    def test_every_icon_content_type_reaches_the_bucket_bootstrap(self):
        """Every MIME type validate_icon will ACCEPT must be one the bucket
        was created willing to STORE.

        Asserted against the list the lifespan actually hands
        ensure_bucket_exists. Rebuilding the union from the same two constants
        here instead — `ICON <= (ALLOWED | ICON)`, or comparing
        `main.ALLOWED | main.ICON` against `ALLOWED | ICON` when main.py
        imports those very objects — is true by construction: it holds no
        matter what main.py passes, so it would still pass if the bootstrap
        dropped icons entirely, which is the exact regression this class
        exists to catch.
        """
        from unittest.mock import AsyncMock
        from services.storage_service import ICON_CONTENT_TYPES

        # Patched in main.py's namespace: the import is hoisted to module
        # level there. AsyncMock so the `await` inside the lifespan resolves.
        with patch("main.ensure_bucket_exists", new=AsyncMock()) as m:
            from fastapi.testclient import TestClient
            from main import app
            with TestClient(app):
                pass

        # The avatars bucket's list specifically: the icons live there, and
        # the lifespan also bootstraps the tutor-screenshots bucket, whose
        # list is deliberately the four an image block may be.
        from config import STORAGE_BUCKET as _AVATARS
        [avatars] = [c for c in m.call_args_list if c.args[0] == _AVATARS]
        bootstrap = set(avatars.kwargs["allowed_mime_types"])
        missing = ICON_CONTENT_TYPES - bootstrap
        assert not missing, (
            f"validate_icon accepts {sorted(missing)} but the bucket bootstrap "
            "does not allow them — every such upload 400s at runtime"
        )
