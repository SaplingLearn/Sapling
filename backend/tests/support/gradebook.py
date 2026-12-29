"""Shared by the gradebook route tests (#927)."""

import contextlib
import copy
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app


client = TestClient(app)


class _FakeTable:
    """A `table(name)` stand-in that filters canned rows by the PostgREST
    `eq.`/`in.()` filters the resolver + routes pass, so the same table can be
    queried with different filters within one request and return the right rows.
    Records insert/update/delete for assertions; echoes payloads back like the
    real REST representation.
    """

    def __init__(self, name, rows, recorder):
        self.name = name
        self.rows = rows
        self.recorder = recorder

    def _match(self, row, filters):
        for col, expr in (filters or {}).items():
            if col in ("or",):  # unsupported here; treat as no-op pass
                continue
            if expr.startswith("eq."):
                if str(row.get(col)) != expr[3:]:
                    return False
            elif expr.startswith("in."):
                inner = expr[len("in.("):-1]
                wanted = set(inner.split(",")) if inner else set()
                if str(row.get(col)) not in wanted:
                    return False
        return True

    def select(self, _cols="*", filters=None, order=None, limit=None):
        out = [dict(r) for r in self.rows if self._match(r, filters)]
        if limit is not None:
            out = out[:limit]
        return out

    def insert(self, data):
        # Snapshot the payload at write time — the route may mutate the returned
        # row in place (e.g. decrypt points back for the client response), and we
        # want the recorder to reflect what was actually stored (ciphertext).
        self.recorder.append((self.name, "insert", copy.deepcopy(data)))
        return [data] if isinstance(data, dict) else data

    def update(self, data, filters=None):
        self.recorder.append((self.name, "update", data))
        return [data]

    def delete(self, filters=None):
        self.recorder.append((self.name, "delete", filters))
        return []


def _factory(rows_by_table, recorder):
    def make(name):
        return _FakeTable(name, rows_by_table.get(name, []), recorder)
    return make


@contextlib.contextmanager
def _patch_gradebook_tables(f):
    """The gradebook's table() lookups: the route plus the services/gradebook
    modules its loaders and syllabus apply moved to (#118)."""
    with patch("routes.gradebook.table", side_effect=f), \
         patch("services.gradebook.enrollments.table", side_effect=f), \
         patch("services.gradebook.syllabus.table", side_effect=f):
        yield


def _patched(rows_by_table, recorder=None):
    """Patch the table() boundary in both the route and the resolver."""
    recorder = recorder if recorder is not None else []
    f = _factory(rows_by_table, recorder)
    return (
        patch("routes.gradebook.require_self", return_value=None),
        _patch_gradebook_tables(f),
        patch("services.academics.table", side_effect=f),
        recorder,
    )


# A canonical current-term dataset: user u1 enrolled in CS161 (offering off1,
# term spring-2026 which contains today's seed date). Today (2026-06-24) sits in
# summer-2026, but the resolver falls back to the single offering when no
# semester is given, so off1 still resolves.
def _base_rows():
    return {
        "terms": [
            {"id": "spring-2026", "label": "Spring 2026", "start_date": "2026-01-05",
             "end_date": "2026-05-17", "sort_key": 20261},
            {"id": "fall-2026", "label": "Fall 2026", "start_date": "2026-08-24",
             "end_date": "2027-01-03", "sort_key": 20263},
        ],
        "courses": [
            {"id": "cs161", "course_code": "CS 161", "course_name": "Intro CS", "credits": 3},
        ],
        "course_offerings": [
            {"id": "off1", "course_id": "cs161", "term_id": "spring-2026"},
        ],
        "enrollments": [
            {"id": "enr1", "user_id": "u1", "offering_id": "off1", "letter_scale": None,
             "curve_mode": "raw", "curve_avg_target": None, "curve_sd_delta": None,
             "syllabus_doc_id": None},
        ],
    }
