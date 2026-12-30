"""In-memory PostgREST fake for the document-originals tests (#1087 steps 5-8):
the download, the Library's has_original, the GC, the takedown and the
re-extract. Rows per table; filters through `tests.db_fakes.match_filters`.

A PostgREST ``or`` filter is the one thing `match_filters` does not read
(it raises on an unknown operator, rightly). The code under test uses one
``or`` here only: re-extract's "not on a live index lease" condition. This
fake records it on ``ors`` and, while ``busy`` is set, answers that write
with no rows (the lease held); otherwise it applies the other filters. The
tests assert the recorded condition itself.
"""
from __future__ import annotations

import asyncio
from collections import defaultdict

from db.scope import in_service_scope
from tests.db_fakes import match_filters


class OriginalsDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = defaultdict(list)
        self.calls: list[tuple[str, str, bool]] = []
        self.fail: set[tuple[str, str]] = set()
        self.ors: list[str] = []
        self.busy = False

    def __call__(self, name: str) -> "Handle":
        return Handle(self, name)

    def note(self, name: str, verb: str) -> None:
        self.calls.append((name, verb, in_service_scope()))
        if (name, verb) in self.fail:
            raise RuntimeError(f"{name}.{verb} failed (test)")

    def doc(self, doc_id: str, **row) -> dict:
        full = {"id": doc_id, "user_id": "u1", "file_name": "slides.pdf",
                "offering_id": "off-a", "deleted_at": None, **row}
        self.rows["documents"].append(full)
        return full


class Handle:
    def __init__(self, db: OriginalsDB, name: str):
        self.db, self.name = db, name

    def _match(self, filters):
        filters = dict(filters or {})
        cond = filters.pop("or", None)
        if cond is not None:
            self.db.ors.append(cond)
        return [r for r in self.db.rows[self.name] if match_filters(r, filters)], cond

    def select(self, columns="*", filters=None, order=None, limit=None, offset=None, **_):
        self.db.note(self.name, "select")
        hits, _cond = self._match(filters)
        hits = [dict(r) for r in hits]
        if order:
            for part in reversed(order.split(",")):
                col, _, direction = part.partition(".")
                hits.sort(key=lambda r: str(r.get(col) or ""), reverse=direction == "desc")
        hits = hits[offset or 0:]
        return hits[:limit] if limit else hits

    def select_with_count(self, columns="*", filters=None, order=None, limit=None,
                          offset=None, **_):
        rows = self.select(columns, filters=filters, order=order, limit=limit, offset=offset)
        return rows, 0

    def insert(self, row):
        self.db.note(self.name, "insert")
        self.db.rows[self.name].append(dict(row))
        return [dict(row)]

    def insert_ignore_duplicates(self, row, on_conflict="id"):
        self.db.note(self.name, "insert_ignore_duplicates")
        cols = on_conflict.split(",")
        if any(all(r.get(c) == row.get(c) for c in cols) for r in self.db.rows[self.name]):
            return []
        self.db.rows[self.name].append(dict(row))
        return [dict(row)]

    def update(self, data, filters=None, **_):
        self.db.note(self.name, "update")
        hits, cond = self._match(filters)
        if cond is not None and self.db.busy:
            return []
        for r in hits:
            r.update(data)
        return [dict(r) for r in hits]

    def delete(self, filters):
        self.db.note(self.name, "delete")
        gone, _cond = self._match(filters)
        self.db.rows[self.name] = [r for r in self.db.rows[self.name] if r not in gone]
        return [dict(r) for r in gone]

    async def aselect(self, *a, **k):
        return await asyncio.to_thread(self.select, *a, **k)

    async def aupdate(self, *a, **k):
        return await asyncio.to_thread(self.update, *a, **k)


#: offering -> course; course -> school (None = a schoolless course).
OFFERINGS = {"off-a": "course-1", "off-b": "course-2", "off-other": "course-9",
             "off-none": "course-x"}
SCHOOLS = {"course-1": "school-1", "course-2": "school-1", "course-9": "school-2",
           "course-x": None}


def install(monkeypatch, *modules) -> OriginalsDB:
    """A fresh fake as ``table`` in each module, the catalog seeded, and
    `offering_course_id` resolving OFFERINGS."""
    from unittest.mock import MagicMock

    db = OriginalsDB()
    for course, school in SCHOOLS.items():
        db.rows["courses"].append({"id": course, "school_id": school})
    db.rows["schools"] = [{"id": s} for s in sorted({s for s in SCHOOLS.values() if s})]
    for module in modules:
        monkeypatch.setattr(module, "table", db)
    course_of = MagicMock(side_effect=lambda o: OFFERINGS.get(o))  # .cache_clear for conftest
    monkeypatch.setattr("services.academics.offering_course_id", course_of)
    return db
