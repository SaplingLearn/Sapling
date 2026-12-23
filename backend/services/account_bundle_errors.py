"""What an account export or import can refuse (services/account_bundle.py)."""
from __future__ import annotations

import config


class BundleError(ValueError):
    """The bundle cannot be produced or applied as asked (routes → 400).

    Messages name tables, columns, row ids and catalog codes — never a value
    from an encrypted column."""


class AccountNotFound(LookupError):
    """No live `users` row for this id in THIS environment (routes → 404)."""

    def __init__(self, user_id: str):
        super().__init__(f"account {user_id} does not exist in {config.APP_ENV}")
        self.user_id = user_id
