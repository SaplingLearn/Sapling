"""Shared by the learning-loop KPI report tests (#927)."""

from __future__ import annotations

import fnmatch

from tests.split_patches import ADMIN_ANALYTICS_MODULES, setattr_in


URL = "/api/admin/analytics/learning-loop"
RANGE = {"from": "2026-07-01T00:00:00+00:00", "to": "2026-08-01T00:00:00+00:00"}


class _FakeTable:
    """Copy of tests/test_admin_analytics_routes.py::_FakeTable (never imported
    across test modules), plus the `in.(…)` op the KPI scans use."""

    def __init__(self, rows):
        self.rows = rows

    @staticmethod
    def _match(value, cond: str) -> bool:
        op, _, target = cond.partition(".")
        sval = "" if value is None else str(value)
        if op == "eq":
            return sval == target
        if op == "gte":
            return sval >= target
        if op == "lte":
            return sval <= target
        if op == "like":
            return fnmatch.fnmatch(sval, target)
        if op == "in":  # values may be pg_quote_value-quoted
            return sval in [v.strip('"') for v in target.strip("()").split(",")]
        raise AssertionError(f"unsupported op in test fake: {op}")

    def _filtered(self, filters):
        rows = list(self.rows)
        for col, cond in (filters or {}).items():
            conds = cond if isinstance(cond, list) else [cond]
            for c in conds:
                rows = [r for r in rows if self._match(r.get(col), c)]
        return rows

    @staticmethod
    def _ordered(rows, order):
        if not order:
            return rows
        col, _, direction = order.partition(".")
        return sorted(
            rows, key=lambda r: (r.get(col) is None, r.get(col)), reverse=direction == "desc"
        )

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
        rows = self._ordered(self._filtered(filters), order)
        total = len(rows)
        if offset:
            rows = rows[offset:]
        if limit is not None:
            rows = rows[:limit]
        return rows, total

    def select(self, columns="*", filters=None, order=None, limit=None):
        rows, _ = self.select_with_count(columns, filters, order, limit, None)
        return rows


def _step(
    i,
    *,
    user="u1",
    concept="c1",
    phase="check",
    correct=True,
    assisted=False,
    max_rung=0,
    ceiling="H3",
    day=10,
    month=7,
):
    return {
        "event_type": "zpd.step",
        "category": "usage",
        "user_id": user,
        "request_id": f"r{i}",
        "payload": {
            "concept_id": concept,
            "phase": phase,
            "first_attempt_correct": correct,
            "assisted": assisted,
            "max_rung_used": max_rung,
            "ceiling": ceiling,
        },
        "created_at": f"2026-{month:02d}-{day:02d}T00:{i:02d}:00+00:00",
    }


def _serve(monkeypatch, store):
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: _FakeTable(store.get(name, [])))
