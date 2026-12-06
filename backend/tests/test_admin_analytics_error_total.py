"""#599 follow-up: the `/errors` feed must not report a count it cannot vouch for.

`db/connection.py::select_with_count` reads the exact count out of a
Content-Range header and returns `total = 0` when the header is missing or
unparseable — the same degraded input that made the admin scan terminator fire
on lap one. The feed handed that 0 straight to the admin UI, so `total: 0`
could sit beside a non-empty `errors` list.

Lives in its own file rather than in `test_admin_analytics_routes.py`: the
fake there is being reworked by the #599 scan fix, and these tests need a
Content-Range-less table of their own anyway.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from main import app
from services.admin.analytics.counts import credible_total
from tests.split_patches import ADMIN_ANALYTICS_MODULES, setattr_in

client = TestClient(app)

BASE = "/api/admin/analytics"
RANGE = {"from": "2026-07-01T00:00:00+00:00", "to": "2026-08-01T00:00:00+00:00"}


def _error_events(n: int) -> list[dict]:
    return [
        {
            "id": f"e{i:03d}",
            "event_type": "error.5xx",
            "category": "error",
            "user_id": "u1",
            "request_id": f"r{i}",
            "payload": {"path": "/api/quiz", "method": "POST", "status_code": 500,
                        "duration_ms": 1.0},
            "created_at": f"2026-07-1{i % 10}T09:00:00+00:00",
        }
        for i in range(n)
    ]


class _Table:
    """Minimal `table()` stand-in: honours filters by category, order, limit/offset.

    `count` is what the Content-Range header yields — `None` means "report the
    real count", any int means "report this", which is how a missing or
    unparseable header (0) is simulated.
    """

    def __init__(self, rows, count=None):
        self.rows = rows
        self.count = count

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
        rows = [r for r in self.rows if (filters or {}).get("category") in (None, "eq.error")]
        keys = [k for k in (order or "").split(",") if k]
        for key in reversed(keys):  # last key first: stable sorts compose
            col, _, direction = key.partition(".")
            rows = sorted(rows, key=lambda r, c=col: (r.get(c) is None, r.get(c) or ""),
                          reverse=direction == "desc")
        total = len(rows) if self.count is None else self.count
        if offset:
            rows = rows[offset:]
        if limit is not None:
            rows = rows[:limit]
        return rows, total

    def select(self, columns="*", filters=None, order=None, limit=None):
        return self.select_with_count(columns, filters, order, limit, None)[0]


def _serve(monkeypatch, rows, count=None):
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table",
               lambda name: _Table(rows if name == "events" else [], count))


# ── the route ────────────────────────────────────────────────────────────────


def test_missing_count_header_reports_total_as_unknown_not_zero(monkeypatch):
    """THE regression: a non-empty page can never co-exist with `total: 0`.

    Before the fix the body read `{"total": 0, "errors": [ ...3 rows... ]}` —
    a number an admin reads as "no errors in this range" printed next to the
    errors. Unknown is reported as null; 0 now always means a measured 0.
    """
    _serve(monkeypatch, _error_events(3), count=0)
    body = client.get(f"{BASE}/errors", params=RANGE).json()
    assert len(body["errors"]) == 3
    assert body["total"] is None


def test_a_genuinely_empty_range_still_reports_zero(monkeypatch):
    """The honest 0 survives: an empty first page proves the count."""
    _serve(monkeypatch, [], count=0)
    body = client.get(f"{BASE}/errors", params=RANGE).json()
    assert body["errors"] == []
    assert body["total"] == 0


def test_a_credible_count_is_reported_unchanged(monkeypatch):
    _serve(monkeypatch, _error_events(120))
    body = client.get(f"{BASE}/errors", params={**RANGE, "limit": 50})
    assert body.status_code == 200
    assert body.json()["total"] == 120
    assert len(body.json()["errors"]) == 50


def test_count_smaller_than_the_page_served_is_unknown(monkeypatch):
    """Not just 0: any count the page contradicts is unreportable.

    Holding 10 rows at offset 50 proves at least 60 rows match, so a `total`
    of 7 is not a count — reporting it would understate the feed by an order
    of magnitude in the one place admins look for how bad an outage was.
    """
    _serve(monkeypatch, _error_events(60), count=7)
    body = client.get(f"{BASE}/errors", params={**RANGE, "limit": 50, "offset": 50}).json()
    assert len(body["errors"]) == 10
    assert body["total"] is None


def test_paging_past_the_end_keeps_the_count(monkeypatch):
    """An empty page at a high offset is consistent with a real count."""
    _serve(monkeypatch, _error_events(10))
    body = client.get(f"{BASE}/errors", params={**RANGE, "limit": 50, "offset": 500}).json()
    assert body["errors"] == []
    assert body["total"] == 10


def test_errors_feed_orders_by_a_total_order(monkeypatch):
    """`created_at` alone is not a total order, so offset paging over it can
    repeat or drop rows at a page boundary; `id` breaks every tie."""
    seen = {}
    real = _Table(_error_events(3))

    class _Spy(_Table):
        def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
            seen["order"] = order
            return real.select_with_count(columns, filters, order, limit, offset)

    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table",
               lambda name: _Spy(_error_events(3) if name == "events" else []))
    assert client.get(f"{BASE}/errors", params=RANGE).status_code == 200
    assert seen["order"] == "created_at.desc,id.desc"


# ── credible_total ───────────────────────────────────────────────────────────


@pytest.mark.parametrize("total,offset,got,limit,expected", [
    # A non-empty page is a floor: total >= offset + got, or it is not a count.
    (0, 0, 3, 50, None),       # the missing-header case
    (3, 0, 3, 50, 3),          # short page, count agrees exactly
    (9, 0, 3, 50, None),       # short page but the count claims more rows
    (120, 0, 50, 50, 120),     # full page, more to come
    (50, 0, 50, 50, 50),       # full page that happens to be the whole range
    (49, 0, 50, 50, None),     # fewer rows claimed than served
    (60, 50, 10, 50, 60),      # deep page, consistent
    (7, 50, 10, 50, None),     # deep page, count below the floor
    # An empty page proves the range ends at or before `offset`.
    (0, 0, 0, 50, 0),          # honest empty range
    (10, 500, 0, 50, 10),      # paged past the end
    (10, 0, 0, 50, None),      # 10 rows claimed, page one empty: impossible
    (10, 5, 0, 50, None),      # rows claimed past the offset, none served
])
def test_credible_total_matrix(total, offset, got, limit, expected):
    assert credible_total(
        total, offset=offset, got=got, limit=limit, where="/errors") == expected


def test_credible_total_passes_none_through():
    assert credible_total(None, offset=0, got=3, limit=50, where="/errors") is None


def test_credible_total_warns_when_it_withholds(caplog):
    with caplog.at_level("WARNING", logger="sapling.admin_analytics"):
        assert credible_total(0, offset=0, got=3, limit=50, where="/errors") is None
    assert "unknown" in caplog.text
    # The warning names the feed and the numbers, so the cause is diagnosable
    # from logs alone — the header is not visible anywhere else.
    assert "/errors" in caplog.text
