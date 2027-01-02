"""The notes table as rows in memory, for tests of what a reload finds."""
from __future__ import annotations

from tests.db_fakes import match_filters


class Rows:
    """One in-memory table: `updated_at` moves on every write, as the trigger
    does, and an update answers with the rows it matched."""

    def __init__(self, *rows):
        self.rows = [dict(r) for r in rows]
        self.clock = 0
        self.updates = 0
        self.before_update = None

    def _tick(self):
        self.clock += 1
        return f"2026-12-28T00:00:{self.clock:02d}+00:00"

    async def aselect(self, columns="*", filters=None, limit=None, **_):
        return [dict(r) for r in self.rows if match_filters(r, filters)][:limit]

    async def aupdate(self, data, filters):
        if self.before_update:
            hook, self.before_update = self.before_update, None
            hook()
        self.updates += 1
        hit = [r for r in self.rows if match_filters(r, filters)]
        for r in hit:
            r.update(data, updated_at=self._tick())
        return [dict(r) for r in hit]

    async def ainsert(self, row):
        self.rows.append(dict(row, updated_at=self._tick()))
        return [dict(self.rows[-1])]


class Notes(Rows):
    """Rows that can also be claimed: an insert that a second one loses."""

    async def aupdate(self, data, filters, prefer_return_minimal=False):
        return await super().aupdate(data, filters)

    async def aupsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
        assert ignore_duplicates and on_conflict == "document_id"
        if any(r["document_id"] == data["document_id"] for r in self.rows):
            return []
        return await self.ainsert({"content": None, "created_at": "2026-12-29", **data})
