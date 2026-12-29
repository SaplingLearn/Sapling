"""Shared by the issue screenshot tests (#927)."""

from contextlib import contextmanager
from unittest.mock import AsyncMock, MagicMock, patch


def _png(nbytes: int = 16, filename: str = "shot.png"):
    return {"file": (filename, b"\x89PNG\r\n\x1a\n" + b"0" * nbytes, "image/png")}


@contextmanager
def _storage(status: int = 200, text: str = ""):
    """Stub the async storage client; yields the AsyncMock behind ``put``.

    The sync ``httpx`` module is patched too, so a regression back to a
    blocking ``httpx.put`` on the event loop fails these tests.
    """
    put = AsyncMock(return_value=MagicMock(status_code=status, text=text))
    client = MagicMock(put=put)
    ctx = MagicMock()
    ctx.__aenter__ = AsyncMock(return_value=client)
    ctx.__aexit__ = AsyncMock(return_value=False)
    with patch("services.storage_service.httpx.AsyncClient", return_value=ctx), \
         patch("services.storage_service.httpx.put") as sync_put:
        yield put
    sync_put.assert_not_called()
