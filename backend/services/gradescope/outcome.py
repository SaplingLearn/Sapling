"""What one Gradescope sync came to (#116, #118): the counts, or a fixed code.

`services/gradescope/sync.py::_run_linked_sync` returns a `SyncOutcome`,
classified where it happens; `routes/gradescope.py::response_for_outcome` is
the ONE mapping from an outcome to the HTTP answer. A code never comes from
parsing an HTTP status or detail.
"""
from __future__ import annotations

from dataclasses import dataclass

#: error_code values (fixed codes; never an exception message).
ERR_NOT_CONNECTED = "not_connected"
ERR_AUTH = "auth_failed"
ERR_FETCH = "fetch_failed"
ERR_WRITE = "write_failed"
ERR_CREDS = "creds_unreadable"
ERR_CREDS_INCOMPLETE = "creds_incomplete"

COUNT_KEYS = ("inserted", "updated", "skipped", "failed")

REAUTH_MESSAGE = "Gradescope rejected the saved credentials. Reconnect Gradescope."
FETCH_MESSAGE = "Couldn't reach Gradescope. Please retry shortly."
CREDS_MESSAGE = "Stored credentials could not be read."
CREDS_INCOMPLETE_MESSAGE = "Password-mode creds missing email/password"
FAILED_MESSAGE = "Gradescope sync failed. Please retry."


@dataclass(frozen=True)
class SyncOutcome:
    """What one run of the sync body came to: the counts, or a fixed code.

    `message` is the answer's wording when it carries Gradescope's own text (a
    rejected login, a failed fetch); without one the code's fixed message is
    used."""

    error_code: str | None = None
    counts: dict | None = None
    message: str | None = None

    @classmethod
    def done(cls, *, inserted: int, updated: int, skipped: int, failed: int) -> "SyncOutcome":
        return cls(counts={"inserted": inserted, "updated": updated,
                           "skipped": skipped, "failed": failed})

    @classmethod
    def failed(cls, code: str, message: str | None = None) -> "SyncOutcome":
        return cls(error_code=code, message=message)
