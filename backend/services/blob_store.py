"""
backend/services/blob_store.py

The object store behind document originals (#1087): ``put(key, data)``,
``get(key) -> bytes | None``, ``delete(keys)``. Callers hand it bytes that
are ALREADY encrypted (services/documents/originals.py seals them with
services/encryption.py first); this module never sees plaintext and holds no
key but the bucket credentials.

Backends
--------
* ``R2BlobStore``: Cloudflare R2 over its S3 API, path-style
  ``https://{account}.r2.cloudflarestorage.com/{bucket}/{key}``, region
  ``auto``. Configured by four env vars, read when a call first needs a
  backend (originals.py asks on every upload: no store = no originals kept):

      ORIGINALS_R2_ACCOUNT_ID, ORIGINALS_R2_ACCESS_KEY_ID,
      ORIGINALS_R2_SECRET_ACCESS_KEY, ORIGINALS_R2_BUCKET

  ``ORIGINALS_R2_ENDPOINT`` (optional) replaces the account's address with
  another S3 server's: the E2E stack's file store (scripts/lib/
  e2e_object_store.py). Plain http is accepted for this machine only.

  Any of the four unset = not configured: ``put``/``get``/``delete`` do nothing
  and return None, logged once per process (a partial set names the missing
  variables, never a value).
* ``LocalBlobStore``: a folder on this computer, for development and the E2E
  stack. Used when the four are unset, ``ORIGINALS_LOCAL_DIR`` names a folder
  and APP_ENV is a local one; a deployed server ignores it, since its disk
  does not outlive a deploy.
* ``MemoryBlobStore``: a dict, for tests (``use(MemoryBlobStore())``).

Why plain httpx with a hand-written SigV4 signature and not boto3. The house
rule (CLAUDE.md, Conventions) is that a third-party REST call stays small,
obvious and on ``httpx``; this needs three verbs on single objects (PUT, GET,
DELETE) against one bucket, which is one signing function (~30 lines, pinned
against the AWS reference vector in tests/test_blob_store.py). boto3 would add
botocore/s3transfer/jmespath to both images (API and worker) and its own
retry, threading and credential-chain behaviour, none of which is wanted
here: a failure is the caller's to handle (originals.py never lets one reach
an upload). Payloads are signed (``x-amz-content-sha256`` is the body's
hash), and the client honours the process's proxy settings like every other
httpx client. Multi-object delete is a loop of single DELETEs: the callers
(GC, takedown) delete a handful of keys at a time.

Errors: a backend raises :class:`BlobStoreError` on any transport or HTTP
failure (a missing object on GET is None, on DELETE is success). Nothing here
retries; the caller decides.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import os
import re
import tempfile
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Protocol
from urllib.parse import quote, urlsplit

import httpx

logger = logging.getLogger(__name__)

ENV_ACCOUNT_ID = "ORIGINALS_R2_ACCOUNT_ID"
ENV_ACCESS_KEY_ID = "ORIGINALS_R2_ACCESS_KEY_ID"
ENV_SECRET_ACCESS_KEY = "ORIGINALS_R2_SECRET_ACCESS_KEY"
ENV_BUCKET = "ORIGINALS_R2_BUCKET"
ENV_ENDPOINT = "ORIGINALS_R2_ENDPOINT"
_ENV_NAMES = (ENV_ACCOUNT_ID, ENV_ACCESS_KEY_ID, ENV_SECRET_ACCESS_KEY, ENV_BUCKET)
ENV_LOCAL_DIR = "ORIGINALS_LOCAL_DIR"

#: R2's S3 region is always "auto".
R2_REGION = "auto"
#: Bounds per request. A put of the largest upload (100 MB, ~133 MB sealed)
#: needs the long write bound; nothing waits on a dead connection for long.
_TIMEOUT = httpx.Timeout(connect=10.0, read=60.0, write=300.0, pool=10.0)

#: Keys are ours (originals/{scope}/{sha256}); anything else is refused
#: before it reaches a URL.
_KEY_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9/_.\-]{0,1023}$")

_EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


class BlobStoreError(RuntimeError):
    """The object store refused or did not answer. Never carries a secret."""


class BlobStore(Protocol):
    def put(self, key: str, data: bytes) -> None: ...
    def get(self, key: str) -> bytes | None: ...
    def delete(self, keys: Iterable[str]) -> None: ...


def check_key(key: str) -> str:
    """``key`` if it is a well-formed object key, else ValueError."""
    if not isinstance(key, str) or not _KEY_RE.match(key) or ".." in key or "//" in key:
        raise ValueError(f"invalid object key {key!r}")
    return key


# ── The in-memory backend (tests) ───────────────────────────────────────────


class MemoryBlobStore:
    """Objects in a dict. ``puts`` counts writes, so a test can say "the
    second upload wrote nothing"."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.puts = 0
        self.fail_puts = False

    def put(self, key: str, data: bytes) -> None:
        if self.fail_puts:
            raise BlobStoreError("memory store: put refused (test)")
        self.puts += 1
        self.objects[check_key(key)] = bytes(data)

    def get(self, key: str) -> bytes | None:
        return self.objects.get(check_key(key))

    def delete(self, keys: Iterable[str]) -> None:
        for key in keys:
            self.objects.pop(check_key(key), None)


# ── A folder on this computer (development, E2E) ────────────────────────────


class LocalBlobStore:
    """One file per object under ``root``. The keys are the same as R2's, and
    the bytes are as encrypted, so a developer's disk holds no plain upload."""

    def __init__(self, root: str | Path) -> None:
        self.root = Path(root).expanduser().resolve()

    def __repr__(self) -> str:
        return f"LocalBlobStore({str(self.root)!r})"

    def put(self, key: str, data: bytes) -> None:
        path = self.root / check_key(key)
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            # Written beside it and renamed, so a read never finds half a file.
            fd, part = tempfile.mkstemp(dir=path.parent, prefix=".part-")
            try:
                with os.fdopen(fd, "wb") as f:
                    f.write(data)
                os.replace(part, path)
            except BaseException:
                Path(part).unlink(missing_ok=True)
                raise
        except OSError as exc:
            raise BlobStoreError(f"local store: put failed ({type(exc).__name__})") from None

    def get(self, key: str) -> bytes | None:
        try:
            return (self.root / check_key(key)).read_bytes()
        except FileNotFoundError:
            return None
        except OSError as exc:
            raise BlobStoreError(f"local store: get failed ({type(exc).__name__})") from None

    def delete(self, keys: Iterable[str]) -> None:
        for key in keys:
            try:
                (self.root / check_key(key)).unlink(missing_ok=True)
            except OSError as exc:
                raise BlobStoreError(f"local store: delete failed ({type(exc).__name__})") from None


# ── Cloudflare R2 (S3 API) ──────────────────────────────────────────────────


def _hmac(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def sigv4_authorization(
    *, method: str, path: str, query: str, headers: dict[str, str], payload_hash: str,
    access_key_id: str, secret_access_key: str, region: str, now: datetime,
    service: str = "s3",
) -> str:
    """The AWS Signature Version 4 ``Authorization`` value for one request.

    ``path`` is already URI-encoded; ``headers`` are the headers to sign
    (names any case, values as sent), which must include ``host``,
    ``x-amz-date`` and ``x-amz-content-sha256``. Pure: no clock, no I/O."""
    signed = {k.lower(): " ".join(str(v).split()) for k, v in headers.items()}
    names = sorted(signed)
    canonical_headers = "".join(f"{k}:{signed[k]}\n" for k in names)
    signed_headers = ";".join(names)
    canonical_request = "\n".join(
        (method, path, query, canonical_headers, signed_headers, payload_hash))
    datestamp = now.strftime("%Y%m%d")
    scope = f"{datestamp}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join((
        "AWS4-HMAC-SHA256", now.strftime("%Y%m%dT%H%M%SZ"), scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ))
    k = _hmac(("AWS4" + secret_access_key).encode("utf-8"), datestamp)
    for part in (region, service, "aws4_request"):
        k = _hmac(k, part)
    signature = hmac.new(k, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    return (f"AWS4-HMAC-SHA256 Credential={access_key_id}/{scope}, "
            f"SignedHeaders={signed_headers}, Signature={signature}")


def _endpoint(account_id: str, override: str) -> str:
    """The store's origin. A ValueError for an override that is not an https
    origin, or an http one on this machine."""
    if not override:
        return f"https://{account_id}.r2.cloudflarestorage.com"
    url = urlsplit(override)
    local = url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost")
    if not url.netloc or url.path.strip("/") or not (url.scheme == "https" or local):
        raise ValueError(f"{ENV_ENDPOINT} must be an https origin")
    return f"{url.scheme}://{url.netloc}"


class R2BlobStore:
    """One bucket on Cloudflare R2, or on the S3 server at ``endpoint``.
    ``transport`` is for tests."""

    def __init__(self, *, account_id: str, access_key_id: str, secret_access_key: str,
                 bucket: str, endpoint: str = "", transport: httpx.BaseTransport | None = None) -> None:
        self._origin = _endpoint(account_id, endpoint)
        self.host = urlsplit(self._origin).netloc
        self.bucket = bucket
        self._access_key_id = access_key_id
        self._secret = secret_access_key
        self._client = httpx.Client(timeout=_TIMEOUT, transport=transport)

    def __repr__(self) -> str:  # never the credentials
        return f"R2BlobStore(host={self.host!r}, bucket={self.bucket!r})"

    def _request(self, method: str, key: str, body: bytes = b"") -> httpx.Response:
        path = "/" + quote(f"{self.bucket}/{check_key(key)}", safe="/-_.~")
        payload_hash = hashlib.sha256(body).hexdigest() if body else _EMPTY_SHA256
        now = datetime.now(timezone.utc)
        headers = {
            "host": self.host,
            "x-amz-content-sha256": payload_hash,
            "x-amz-date": now.strftime("%Y%m%dT%H%M%SZ"),
        }
        if method == "PUT":
            headers["content-type"] = "application/octet-stream"
        headers["authorization"] = sigv4_authorization(
            method=method, path=path, query="", headers=headers, payload_hash=payload_hash,
            access_key_id=self._access_key_id, secret_access_key=self._secret,
            region=R2_REGION, now=now,
        )
        try:
            return self._client.request(method, f"{self._origin}{path}",
                                        headers=headers, content=body or None)
        except httpx.HTTPError as exc:
            raise BlobStoreError(f"R2 {method} failed: {type(exc).__name__}") from None

    @staticmethod
    def _fail(method: str, response: httpx.Response) -> BlobStoreError:
        return BlobStoreError(f"R2 {method} answered {response.status_code}")

    def put(self, key: str, data: bytes) -> None:
        r = self._request("PUT", key, bytes(data))
        if r.status_code != 200:
            raise self._fail("PUT", r)

    def get(self, key: str) -> bytes | None:
        r = self._request("GET", key)
        if r.status_code == 404:
            return None
        if r.status_code != 200:
            raise self._fail("GET", r)
        return r.content

    def delete(self, keys: Iterable[str]) -> None:
        for key in keys:
            r = self._request("DELETE", key)
            if r.status_code not in (200, 204, 404):
                raise self._fail("DELETE", r)


# ── The configured backend ──────────────────────────────────────────────────

_lock = threading.Lock()
_override: BlobStore | None = None
_built: tuple[tuple[str, ...], BlobStore | None] | None = None
_warned: set[tuple[str, ...]] = set()


def use(store: BlobStore | None) -> BlobStore | None:
    """Install ``store`` in place of the env-configured backend (tests), or
    ``None`` to go back to the env. Returns the previous override."""
    global _override
    with _lock:
        previous, _override = _override, store
    return previous


def _env() -> tuple[str, ...]:
    return tuple((os.getenv(name) or "").strip() for name in _ENV_NAMES)


def _local_dir() -> str:
    from config import IS_LOCAL

    return (os.getenv(ENV_LOCAL_DIR) or "").strip() if IS_LOCAL else ""


def backend() -> BlobStore | None:
    """The store calls go to: the override, else R2 when all four env vars
    are set, else the local folder in development (rebuilt if they change),
    else None."""
    global _built
    with _lock:
        if _override is not None:
            return _override
        env, local = _env(), _local_dir()
        endpoint = (os.getenv(ENV_ENDPOINT) or "").strip()
        if _built is not None and _built[0] == (*env, endpoint, local):
            return _built[1]
        store: BlobStore | None = None
        if all(env):
            account_id, access_key_id, secret, bucket = env
            store = R2BlobStore(account_id=account_id, access_key_id=access_key_id,
                                secret_access_key=secret, bucket=bucket,
                                endpoint=endpoint)
        elif local and not any(env):
            store = LocalBlobStore(local)
        elif env not in _warned:
            _warned.add(env)
            missing = [n for n, v in zip(_ENV_NAMES, env, strict=True) if not v]
            if len(missing) == len(_ENV_NAMES):
                logger.info("blob_store: ORIGINALS_R2_* not set; document originals are not stored")
            else:
                logger.warning("blob_store: R2 partly configured (missing %s); "
                               "document originals are not stored", ", ".join(missing))
        _built = ((*env, endpoint, local), store)
        return store


def configured() -> bool:
    return backend() is not None


def put(key: str, data: bytes) -> bool | None:
    """Store ``data`` under ``key``. True once written, None when no store is
    configured. Raises BlobStoreError (or ValueError for a bad key)."""
    store = backend()
    if store is None:
        return None
    store.put(check_key(key), data)
    return True


def get(key: str) -> bytes | None:
    """The object's bytes; None when it is absent or no store is configured."""
    store = backend()
    if store is None:
        return None
    return store.get(check_key(key))


def delete(keys: Iterable[str]) -> int | None:
    """Delete every key (an absent one is not an error). The number of keys
    asked for, or None when no store is configured."""
    store = backend()
    if store is None:
        return None
    wanted = [check_key(k) for k in keys]
    if wanted:
        store.delete(wanted)
    return len(wanted)


def reset_for_tests() -> None:
    global _override, _built
    with _lock:
        _override, _built = None, None
        _warned.clear()
