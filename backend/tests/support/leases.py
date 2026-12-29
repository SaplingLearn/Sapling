"""Shared by the lease tests (#927)."""

from __future__ import annotations

import time

from db import scope as db_scope


class FakeLeases:
    """claim_lease / renew_lease / release_lease over a dict, recording each call."""

    def __init__(self):
        self.rows: dict[str, tuple[str, float]] = {}
        self.calls: list[tuple[str, dict, bool, float | None]] = []
        self.error: Exception | None = None
        self.answer_override = None
        self.on_renew = None  # called inside renew_lease (tests hold it open)

    def rpc(self, name, params, *, timeout=None):
        self.calls.append((name, dict(params), db_scope.in_service_scope(), timeout))
        if self.error:
            raise self.error
        if self.answer_override is not None:
            return self.answer_override
        now = time.monotonic()
        key = params["p_key"]
        if name == "claim_lease":
            cur = self.rows.get(key)
            if cur is None or cur[0] == params["p_holder"] or cur[1] <= now:
                self.rows[key] = (params["p_holder"], now + params["p_ttl_sec"])
                return True
            return False
        if name == "renew_lease":
            if self.on_renew:
                self.on_renew()
            cur = self.rows.get(key)
            if cur and cur[0] == params["p_holder"]:  # UPDATE only: never inserts
                self.rows[key] = (cur[0], time.monotonic() + params["p_ttl_sec"])
                self.calls.append(("renew_done", {}, True, None))
                return True
            self.calls.append(("renew_done", {}, True, None))
            return False
        if name == "release_lease":
            cur = self.rows.get(key)
            if cur and cur[0] == params["p_holder"]:
                del self.rows[key]
                return True
            return False
        raise AssertionError(name)

    def names(self):
        return [c[0] for c in self.calls]
