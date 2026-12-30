"""services/blob_store.py: the object store behind document originals (#1087).

The memory backend, the "not configured" no-ops, the R2 backend's requests
(through an httpx MockTransport, never the network) and its SigV4 signature,
pinned against the AWS reference example.
"""
from __future__ import annotations

import hashlib
import logging
from datetime import datetime, timezone

import httpx
import pytest

from services import blob_store
from services.blob_store import BlobStoreError, MemoryBlobStore, R2BlobStore


# ── The memory backend and the configured-backend switch ───────────────────


def test_memory_store_round_trips_and_deletes():
    store = MemoryBlobStore()
    blob_store.use(store)
    assert blob_store.configured()
    assert blob_store.put("originals/none/" + "a" * 64, b"sealed") is True
    assert blob_store.get("originals/none/" + "a" * 64) == b"sealed"
    assert blob_store.get("originals/none/" + "b" * 64) is None
    assert blob_store.delete(["originals/none/" + "a" * 64, "originals/none/" + "b" * 64]) == 2
    assert store.objects == {}
    assert store.puts == 1


def test_unconfigured_store_is_a_no_op_logged_once(caplog):
    caplog.set_level(logging.INFO, logger="services.blob_store")
    assert not blob_store.configured()
    assert blob_store.put("originals/none/x", b"data") is None
    assert blob_store.get("originals/none/x") is None
    assert blob_store.delete(["originals/none/x"]) is None
    said = [r for r in caplog.records if "not stored" in r.getMessage()]
    assert len(said) == 1


def test_a_partial_configuration_names_what_is_missing_and_no_value(monkeypatch, caplog):
    monkeypatch.setenv("ORIGINALS_R2_ACCOUNT_ID", "acct")
    monkeypatch.setenv("ORIGINALS_R2_SECRET_ACCESS_KEY", "s3cr3t-value")
    caplog.set_level(logging.INFO, logger="services.blob_store")
    assert not blob_store.configured()
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert "ORIGINALS_R2_ACCESS_KEY_ID" in text and "ORIGINALS_R2_BUCKET" in text
    assert "s3cr3t-value" not in text and "acct" not in text


def test_all_four_variables_build_the_r2_backend_without_showing_the_secret(monkeypatch):
    monkeypatch.setenv("ORIGINALS_R2_ACCOUNT_ID", "acct123")
    monkeypatch.setenv("ORIGINALS_R2_ACCESS_KEY_ID", "AKID")
    monkeypatch.setenv("ORIGINALS_R2_SECRET_ACCESS_KEY", "s3cr3t-value")
    monkeypatch.setenv("ORIGINALS_R2_BUCKET", "sapling-originals-staging")
    store = blob_store.backend()
    assert isinstance(store, R2BlobStore)
    assert store.host == "acct123.r2.cloudflarestorage.com"
    assert "s3cr3t-value" not in repr(store) and "AKID" not in repr(store)
    assert blob_store.backend() is store  # built once per configuration


@pytest.mark.parametrize("key", [
    "", "/originals/x", "originals/../secrets", "originals//x", "originals/x?y", "a b",
    "originals/%2e%2e/x",
])
def test_a_malformed_key_is_refused_before_any_request(key):
    blob_store.use(MemoryBlobStore())
    with pytest.raises(ValueError):
        blob_store.put(key, b"x")


# ── SigV4 ────────────────────────────────────────────────────────────────────


def test_sigv4_matches_the_aws_reference_example():
    """The GET Object example from the AWS SigV4 for S3 documentation
    ("Signature Calculations for the Authorization Header", example: GET
    Object), with its published signature."""
    empty = hashlib.sha256(b"").hexdigest()
    auth = blob_store.sigv4_authorization(
        method="GET", path="/test.txt", query="",
        headers={
            "Host": "examplebucket.s3.amazonaws.com",
            "Range": "bytes=0-9",
            "x-amz-content-sha256": empty,
            "x-amz-date": "20130524T000000Z",
        },
        payload_hash=empty,
        access_key_id="AKIAIOSFODNN7EXAMPLE",
        secret_access_key="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region="us-east-1",
        now=datetime(2013, 5, 24, tzinfo=timezone.utc),
    )
    assert auth == (
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, "
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, "
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    )


# ── The R2 backend's requests ────────────────────────────────────────────────


class _R2:
    """A bucket behind an httpx MockTransport: records every request."""

    def __init__(self, status: dict[str, int] | None = None):
        self.objects: dict[str, bytes] = {}
        self.requests: list[httpx.Request] = []
        self.status = status or {}

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if request.method in self.status:
            return httpx.Response(self.status[request.method])
        path = request.url.path
        if request.method == "PUT":
            self.objects[path] = request.content
            return httpx.Response(200)
        if request.method == "GET":
            if path not in self.objects:
                return httpx.Response(404)
            return httpx.Response(200, content=self.objects[path])
        if request.method == "DELETE":
            self.objects.pop(path, None)
            return httpx.Response(204)
        return httpx.Response(405)

    def store(self) -> R2BlobStore:
        return R2BlobStore(account_id="acct", access_key_id="AKID", secret_access_key="secret",
                           bucket="sapling-originals-staging",
                           transport=httpx.MockTransport(self.handler))


KEY = "originals/school-1/" + "c" * 64


def test_r2_put_get_delete_are_signed_path_style_requests():
    r2 = _R2()
    store = r2.store()
    store.put(KEY, b"sealed-bytes")
    assert store.get(KEY) == b"sealed-bytes"
    store.delete([KEY])
    assert store.get(KEY) is None
    put = r2.requests[0]
    assert put.method == "PUT"
    assert str(put.url) == f"https://acct.r2.cloudflarestorage.com/sapling-originals-staging/{KEY}"
    assert put.headers["x-amz-content-sha256"] == hashlib.sha256(b"sealed-bytes").hexdigest()
    assert put.headers["authorization"].startswith(
        "AWS4-HMAC-SHA256 Credential=AKID/")
    assert "/auto/s3/aws4_request" in put.headers["authorization"]
    assert "secret" not in put.headers["authorization"]
    get = r2.requests[1]
    assert get.headers["x-amz-content-sha256"] == hashlib.sha256(b"").hexdigest()


@pytest.mark.parametrize("method", ["PUT", "GET", "DELETE"])
def test_an_r2_error_raises_without_leaking_anything(method):
    r2 = _R2(status={method: 403})
    store = r2.store()
    with pytest.raises(BlobStoreError) as exc:
        {"PUT": lambda: store.put(KEY, b"x"), "GET": lambda: store.get(KEY),
         "DELETE": lambda: store.delete([KEY])}[method]()
    assert "403" in str(exc.value) and "secret" not in str(exc.value)


def test_a_transport_failure_is_a_blob_store_error():
    def boom(request):
        raise httpx.ConnectError("down", request=request)

    store = R2BlobStore(account_id="acct", access_key_id="AKID", secret_access_key="secret",
                        bucket="b", transport=httpx.MockTransport(boom))
    with pytest.raises(BlobStoreError):
        store.put(KEY, b"x")


# ── The local folder (development, E2E) ─────────────────────────────────────


@pytest.fixture
def local_dir(monkeypatch, tmp_path):
    monkeypatch.setenv("ORIGINALS_LOCAL_DIR", str(tmp_path / "kept"))
    monkeypatch.setattr("config.IS_LOCAL", True)
    return tmp_path / "kept"


def test_the_local_folder_keeps_and_deletes_objects(local_dir):
    assert blob_store.put(KEY, b"sealed") is True
    assert (local_dir / KEY).read_bytes() == b"sealed"
    assert blob_store.get(KEY) == b"sealed"
    assert [p.name for p in (local_dir / KEY).parent.iterdir()] == ["c" * 64], "no part file left"
    assert blob_store.delete([KEY, KEY]) == 2
    assert blob_store.get(KEY) is None


def test_the_local_folder_is_ignored_by_a_deployed_server(local_dir, monkeypatch):
    monkeypatch.setattr("config.IS_LOCAL", False)
    assert not blob_store.configured()


def test_r2_wins_over_the_local_folder_even_when_it_is_only_partly_set(local_dir, monkeypatch):
    monkeypatch.setenv("ORIGINALS_R2_ACCOUNT_ID", "acct")
    assert not blob_store.configured()
    for name in ("ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "BUCKET"):
        monkeypatch.setenv(f"ORIGINALS_R2_{name}", "x")
    assert isinstance(blob_store.backend(), R2BlobStore)


def test_a_key_cannot_leave_the_local_folder(local_dir):
    for key in ("../x", "originals/../../x", "/etc/x", "C:/x"):
        with pytest.raises(ValueError):
            blob_store.put(key, b"x")
def _configure(monkeypatch, endpoint):
    for name in blob_store._ENV_NAMES:
        monkeypatch.setenv(name, "x")
    monkeypatch.setenv(blob_store.ENV_ENDPOINT, endpoint)
    blob_store.reset_for_tests()


def test_an_endpoint_replaces_the_accounts_address(monkeypatch):
    _configure(monkeypatch, "http://127.0.0.1:5301")
    store = blob_store.backend()
    assert isinstance(store, blob_store.R2BlobStore)
    assert store.host == "127.0.0.1:5301"


@pytest.mark.parametrize("endpoint", [
    "http://files.example.com", "ftp://127.0.0.1", "files.example.com", "https://files.example.com/path"])
def test_an_unsafe_endpoint_is_refused(monkeypatch, endpoint):
    _configure(monkeypatch, endpoint)
    with pytest.raises(ValueError, match="ORIGINALS_R2_ENDPOINT"):
        blob_store.backend()
