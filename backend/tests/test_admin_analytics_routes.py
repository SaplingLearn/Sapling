"""Tests for routes/admin_analytics.py — the admin cost-rollup / analytics API
(issue #120).

A small but faithful fake of the PostgREST `table()` seam interprets the
`eq.`/`gte.`/`lte.`/`like.` filters, ordering, and limit/offset that the route
builds, so date-range filtering, aggregation, and pagination are exercised for
real (not mocked away).
"""
from __future__ import annotations

import fnmatch
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from main import app
import routes.admin_analytics as analytics
from tests.split_patches import ADMIN_ANALYTICS_MODULES, setattr_in

client = TestClient(app)

BASE = "/api/admin/analytics"

# In-range = July 2026; OUT = 2020. The default-range test freezes the module
# clock at 2026-07-21 so its 30-day window covers the July rows, not the 2020 one.
IN1 = "2026-07-10T09:00:00+00:00"
IN2 = "2026-07-12T09:00:00+00:00"
IN3 = "2026-07-15T09:00:00+00:00"
OUT = "2020-01-01T00:00:00+00:00"


def _seed():
    events = [
        {"event_type": "document.upload", "category": "usage", "user_id": "u1", "request_id": "r1", "payload": {}, "created_at": IN1},
        {"event_type": "quiz.completed", "category": "usage", "user_id": "u1", "request_id": "r2", "payload": {}, "created_at": IN2},
        {"event_type": "quiz.completed", "category": "usage", "user_id": "u2", "request_id": "r3", "payload": {}, "created_at": IN3},
        {"event_type": "error.5xx", "category": "error", "user_id": "u2", "request_id": "r4",
         "payload": {"path": "/api/quiz", "method": "POST", "status_code": 500, "duration_ms": 12.3}, "created_at": IN3},
        # A category="error" event whose NAME doesn't start with error.* —
        # the #529/B3 backend-failure class. The /errors feed keys on the
        # category, so this must appear there (the old like.error.* name
        # filter hid exactly these, recreating the invisibility it fixed).
        {"event_type": "quiz.context_write_failed", "category": "error", "user_id": "u1", "request_id": "r5",
         "payload": {"quiz_id": "q9", "concept_node_id": "n9"}, "created_at": IN2},
        {"event_type": "auth.login", "category": "audit", "user_id": "u1", "request_id": "r0", "payload": {}, "created_at": OUT},
    ]
    llm = [
        {"user_id": "u1", "feature": "quiz", "task": "quiz", "model": "gemini-2.5-flash", "provider": "gemini",
         "prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150, "cost_usd": 0.01, "created_at": IN1},
        {"user_id": "u1", "feature": "chat_tutor", "task": "chat_tutor", "model": "gemini-2.5-pro", "provider": "gemini",
         "prompt_tokens": 200, "completion_tokens": 100, "total_tokens": 300, "cost_usd": 0.05, "created_at": IN2},
        {"user_id": "u2", "feature": "quiz", "task": "quiz", "model": "gemini-2.5-flash", "provider": "gemini",
         "prompt_tokens": 80, "completion_tokens": 40, "total_tokens": 120, "cost_usd": 0.02, "created_at": IN3},
        {"user_id": "u1", "feature": "quiz", "task": "quiz", "model": "gemini-2.5-flash", "provider": "gemini",
         "prompt_tokens": 999, "completion_tokens": 999, "total_tokens": 1998, "cost_usd": 9.99, "created_at": OUT},
    ]
    return {"events": events, "llm_usage": llm}


class _FakeTable:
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
        if op == "neq":
            return value is not None and sval != target  # SQL: NULL <> x is not true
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
        """Order by every comma-separated `col.dir` key, like PostgREST.

        The scan orders by `created_at,id` (#599: offset paging over a sort
        that is not total can skip or duplicate rows across a page boundary),
        so the fake has to honour more than the first key or the regression
        tests below would be ordering by `created_at` alone.
        """
        if not order:
            return rows
        keys = [k for k in order.split(",") if k]
        for key in reversed(keys):  # last key first: stable sorts compose
            col, _, direction = key.partition(".")
            rows = sorted(
                rows,
                key=lambda r, c=col: (r.get(c) is None, r.get(c) or ""),
                reverse=direction == "desc",
            )
        return rows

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


@pytest.fixture
def seeded(monkeypatch):
    store = _seed()
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: _FakeTable(store.get(name, [])))
    return store


# Explicit window covering the July rows (and excluding the 2020 rows).
RANGE = {"from": "2026-07-01T00:00:00+00:00", "to": "2026-08-01T00:00:00+00:00"}


# ── /usage/summary ───────────────────────────────────────────────────────────


def test_usage_summary_counts(seeded):
    r = client.get(f"{BASE}/usage/summary", params=RANGE)
    assert r.status_code == 200
    body = r.json()
    assert body["total_events"] == 5  # the 2020 auth.login is excluded
    assert body["distinct_active_users"] == 2
    assert body["truncated"] is False  # nowhere near the scan cap
    by_type = {row["event_type"]: row["count"] for row in body["by_event_type"]}
    assert by_type["quiz.completed"] == 2
    assert by_type["document.upload"] == 1
    assert "auth.login" not in by_type


def test_usage_rollups_exclude_system_events(seeded):
    """#672 review: decision.made is server-emitted (category "system"), one
    per routed chat turn; counting it would double a student's activity."""
    seeded["events"].append({
        "event_type": "decision.made", "category": "system", "user_id": "u2",
        "request_id": "r9", "payload": {}, "created_at": "2026-07-15T12:00:00+00:00",
    })
    seeded["events"].append({
        "event_type": "decision.made", "category": "system", "user_id": "u-only-system",
        "request_id": "r10", "payload": {}, "created_at": "2026-07-15T12:00:00+00:00",
    })
    body = client.get(f"{BASE}/usage/summary", params=RANGE).json()
    assert body["total_events"] == 5 and body["distinct_active_users"] == 2
    assert "decision.made" not in {row["event_type"] for row in body["by_event_type"]}
    users = {u["user_id"]: u for u in client.get(f"{BASE}/usage/by-user", params=RANGE).json()["users"]}
    assert "u-only-system" not in users
    assert "system" not in users["u2"]["by_category"]


# ── /usage/by-user ───────────────────────────────────────────────────────────


def test_usage_by_user_totals(seeded):
    r = client.get(f"{BASE}/usage/by-user", params=RANGE)
    assert r.status_code == 200
    body = r.json()
    users = {u["user_id"]: u for u in body["users"]}
    assert body["total_users"] == 2
    assert users["u1"]["event_count"] == 3
    assert users["u1"]["llm_cost_usd"] == pytest.approx(0.06)
    assert users["u1"]["total_tokens"] == 450
    assert users["u2"]["llm_cost_usd"] == pytest.approx(0.02)


def test_usage_by_user_pagination(seeded):
    r = client.get(f"{BASE}/usage/by-user", params={**RANGE, "limit": 1, "offset": 0})
    body = r.json()
    assert body["total_users"] == 2
    assert len(body["users"]) == 1


# ── /llm/cost ────────────────────────────────────────────────────────────────


def test_llm_cost_group_by_feature(seeded):
    r = client.get(f"{BASE}/llm/cost", params={**RANGE, "group_by": "feature"})
    assert r.status_code == 200
    body = r.json()
    rows = {row["key"]: row for row in body["rows"]}
    assert rows["quiz"]["cost_usd"] == pytest.approx(0.03)
    assert rows["quiz"]["calls"] == 2
    assert rows["chat_tutor"]["cost_usd"] == pytest.approx(0.05)
    assert body["totals"]["cost_usd"] == pytest.approx(0.08)


def test_llm_cost_group_by_model(seeded):
    r = client.get(f"{BASE}/llm/cost", params={**RANGE, "group_by": "model"})
    rows = {row["key"]: row for row in r.json()["rows"]}
    assert rows["gemini-2.5-flash"]["cost_usd"] == pytest.approx(0.03)
    assert rows["gemini-2.5-pro"]["cost_usd"] == pytest.approx(0.05)


def test_llm_cost_group_by_user(seeded):
    r = client.get(f"{BASE}/llm/cost", params={**RANGE, "group_by": "user"})
    rows = {row["key"]: row for row in r.json()["rows"]}
    assert rows["u1"]["cost_usd"] == pytest.approx(0.06)
    assert rows["u2"]["total_tokens"] == 120


def test_llm_cost_keeps_sub_micro_dollar_jev_rows(seeded):
    """#672 review: decision-seam rows cost fractions of a micro-dollar. The
    rollups rounded to 6dp, so a Jev-only bucket displayed as $0 however many
    calls it held; they now round at the column's 10dp (COST_SCALE)."""
    jev = {"user_id": "u3", "feature": "tutor_router", "task": "decision",
           "model": "jev-1.13.0", "provider": "typesafe", "prompt_tokens": 11,
           "completion_tokens": 0, "total_tokens": 11, "cost_usd": 0.000000462,
           "created_at": IN2}
    seeded["llm_usage"].extend([dict(jev), dict(jev)])
    r = client.get(f"{BASE}/llm/cost", params={**RANGE, "group_by": "feature"})
    rows = {row["key"]: row for row in r.json()["rows"]}
    assert rows["tutor_router"]["calls"] == 2
    assert rows["tutor_router"]["cost_usd"] == pytest.approx(0.000000924, abs=1e-12)
    by_user = client.get(f"{BASE}/usage/by-user", params=RANGE).json()
    u3 = {u["user_id"]: u for u in by_user["users"]}["u3"]
    assert u3["llm_cost_usd"] == pytest.approx(0.000000924, abs=1e-12)
    series = client.get(f"{BASE}/llm/cost", params={**RANGE, "bucket": "day"}).json()["series"]
    jul12 = next(p for p in series if p["date"].startswith("2026-07-12"))
    assert jul12["cost_usd"] == pytest.approx(0.05 + 0.000000924, abs=1e-12)


def test_llm_cost_rejects_bad_group_by(seeded):
    r = client.get(f"{BASE}/llm/cost", params={**RANGE, "group_by": "banana"})
    assert r.status_code == 422


# ── /errors ──────────────────────────────────────────────────────────────────


def test_errors_returns_error_events_with_payload_fields(seeded):
    r = client.get(f"{BASE}/errors", params=RANGE)
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2
    by_type = {e["event_type"]: e for e in body["errors"]}
    err = by_type["error.5xx"]
    assert err["path"] == "/api/quiz"
    assert err["method"] == "POST"
    assert err["status_code"] == 500
    assert err["duration_ms"] == pytest.approx(12.3)


def test_errors_feed_includes_non_http_error_category_events(seeded):
    """quiz.context_write_failed (and the rag.* class from #482) carry
    category="error" but not the error.* name prefix — the feed must key
    on the category or backend failures stay invisible to admins, which
    is the exact #529 failure mode the event exists to end."""
    r = client.get(f"{BASE}/errors", params=RANGE)
    body = r.json()
    by_type = {e["event_type"]: e for e in body["errors"]}
    assert "quiz.context_write_failed" in by_type
    row = by_type["quiz.context_write_failed"]
    # No HTTP payload fields on a background-task event — they null out.
    assert row["path"] is None
    assert row["status_code"] is None
    assert row["request_id"] == "r5"


# ── date filtering + defaults ────────────────────────────────────────────────


def test_narrow_range_excludes_rows(seeded):
    # A window that only covers IN1 (2026-07-10).
    r = client.get(f"{BASE}/usage/summary", params={
        "from": "2026-07-09T00:00:00+00:00", "to": "2026-07-11T00:00:00+00:00",
    })
    assert r.json()["total_events"] == 1


def test_default_range_is_last_30_days(seeded, monkeypatch):
    # Freeze the module clock at 2026-07-21 so the default 30-day window covers
    # the July fixture rows but not the 2020 one — whatever today's date is.
    class _FrozenDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 7, 21, 12, 0, 0, tzinfo=tz)

    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "datetime", _FrozenDatetime)
    r = client.get(f"{BASE}/usage/summary")
    assert r.status_code == 200
    assert r.json()["total_events"] == 5


def test_rejects_malformed_from(seeded):
    r = client.get(f"{BASE}/usage/summary", params={"from": "not-a-date", "to": RANGE["to"]})
    assert r.status_code == 422
    assert "'from'" in r.json()["detail"]


def test_rejects_malformed_to(seeded):
    r = client.get(f"{BASE}/usage/summary", params={"from": RANGE["from"], "to": "2026-13-45"})
    assert r.status_code == 422
    assert "'to'" in r.json()["detail"]


def test_rejects_from_after_to(seeded):
    r = client.get(f"{BASE}/usage/summary", params={"from": RANGE["to"], "to": RANGE["from"]})
    assert r.status_code == 422


# ── scan-cap truncation + response headers ───────────────────────────────────


def test_scan_cap_truncation_is_surfaced(seeded, monkeypatch):
    # Shrink the paging + cap so the 4 in-range event rows overflow the scan.
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_PAGE", 1)
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_SCAN_CAP", 2)
    r = client.get(f"{BASE}/usage/summary", params=RANGE)
    assert r.status_code == 200
    body = r.json()
    assert body["truncated"] is True
    assert body["total_events"] == 2  # capped, and the response says so


def test_responses_are_cache_control_private(seeded):
    for path, params in [
        ("/usage/summary", RANGE),
        ("/usage/by-user", RANGE),
        ("/llm/cost", {**RANGE, "group_by": "feature"}),
        ("/errors", RANGE),
    ]:
        r = client.get(f"{BASE}{path}", params=params)
        assert r.status_code == 200
        assert r.headers.get("Cache-Control") == "private", path


# ── range serialization + day bucketing (#121 backend) ───────────────────────


def test_range_serializes_as_from(seeded):
    # The wire key must be "from" (matching the query param), not the Python
    # field name "from_" — the TS client types freeze on this shape.
    r = client.get(f"{BASE}/usage/summary", params=RANGE)
    assert r.json()["range"] == {"from": RANGE["from"], "to": RANGE["to"]}


def test_usage_summary_bucket_day_series(seeded):
    r = client.get(f"{BASE}/usage/summary", params={**RANGE, "bucket": "day"})
    assert r.status_code == 200
    body = r.json()
    assert [p["date"] for p in body["series"]] == ["2026-07-10", "2026-07-12", "2026-07-15"]
    assert [p["count"] for p in body["series"]] == [1, 2, 2]
    # Bucketing adds the series; it must not change the aggregate fields.
    assert body["total_events"] == 5
    assert body["distinct_active_users"] == 2


def test_usage_summary_without_bucket_has_no_series(seeded):
    r = client.get(f"{BASE}/usage/summary", params=RANGE)
    assert r.json()["series"] is None


def test_llm_cost_bucket_day_series(seeded):
    r = client.get(f"{BASE}/llm/cost", params={**RANGE, "bucket": "day"})
    assert r.status_code == 200
    series = r.json()["series"]
    assert [p["date"] for p in series] == ["2026-07-10", "2026-07-12", "2026-07-15"]
    assert [p["calls"] for p in series] == [1, 1, 1]
    assert [p["total_tokens"] for p in series] == [150, 300, 120]
    assert series[0]["cost_usd"] == pytest.approx(0.01)
    assert series[1]["cost_usd"] == pytest.approx(0.05)
    assert series[2]["cost_usd"] == pytest.approx(0.02)


def test_errors_bucket_day_series(seeded):
    r = client.get(f"{BASE}/errors", params={**RANGE, "bucket": "day"})
    assert r.status_code == 200
    body = r.json()
    assert body["series"] == [
        {"date": "2026-07-12", "count": 1},   # quiz.context_write_failed
        {"date": "2026-07-15", "count": 1},   # error.5xx
    ]
    assert body["total"] == 2
    assert body["truncated"] is False


def test_bucket_rejects_invalid_value(seeded):
    r = client.get(f"{BASE}/usage/summary", params={**RANGE, "bucket": "hour"})
    assert r.status_code == 422


def test_errors_bucket_series_truncation_is_surfaced(monkeypatch):
    # The errors series needs its own range scan (the feed itself is paginated
    # server-side); that scan can hit the cap and must say so, never silently.
    store = {
        "events": [
            {"event_type": "error.5xx", "category": "error", "user_id": "u1", "request_id": f"r{i}",
             "payload": {"path": "/api/x", "method": "GET", "status_code": 500, "duration_ms": 1.0},
             "created_at": ts}
            for i, ts in enumerate([IN1, IN2, IN3])
        ],
        "llm_usage": [],
    }
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: _FakeTable(store.get(name, [])))
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_PAGE", 1)
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_SCAN_CAP", 2)
    r = client.get(f"{BASE}/errors", params={**RANGE, "bucket": "day"})
    assert r.status_code == 200
    body = r.json()
    assert body["truncated"] is True
    assert [p["count"] for p in body["series"]] == [1, 1]  # capped at 2 scanned rows


# ── #599: the paging terminator, and `truncated` telling the truth ───────────


class _NoCountTable(_FakeTable):
    """`_FakeTable` with the Content-Range count missing.

    `select_with_count` reports `total = 0` whenever the header is absent or
    unparseable — a PostgREST version bump, a proxy that strips it, a dropped
    `Prefer: count=exact`. This is the shape that made the old
    `len(out) >= total` terminator fire on lap one with a FULL page in hand.
    """

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
        rows, _total = super().select_with_count(columns, filters, order, limit, offset)
        return rows, 0


def _ids(prefix, rows):
    """Give seeded rows the `id` the scan's tiebreaker orders by."""
    for i, row in enumerate(rows):
        row.setdefault("id", f"{prefix}{i:03d}")
    return rows


def test_a_full_page_keeps_paging_when_the_count_header_is_missing(seeded, monkeypatch):
    """THE #599 regression, on the live request path.

    With `total = 0` the old loop broke on its first lap holding a complete
    page, so every rollup was computed over an arbitrary page one. A full page
    is never evidence of the end; only a short page is.
    """
    _ids("e", seeded["events"])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table",
               lambda name: _NoCountTable(seeded.get(name, [])))
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_PAGE", 2)

    r = client.get(f"{BASE}/usage/summary", params=RANGE)
    assert r.status_code == 200
    body = r.json()
    assert body["total_events"] == 5, (
        "an unreadable Content-Range truncated the scan to one page — the "
        "silent truncation this loop exists to prevent"
    )
    assert body["distinct_active_users"] == 2
    assert body["truncated"] is False  # nothing was dropped, and nothing claims it was


def test_a_truncating_scan_never_reports_truncated_false(seeded, monkeypatch):
    """The worse half of #599: `truncated` was set only on the cap path, which
    sat BELOW the break — so a scan that dropped everything past page one
    answered `truncated=False`, an affirmative claim of completeness. A partial
    number that announces itself is a caveat; one that announces completeness
    is a wrong number."""
    _ids("e", seeded["events"])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table",
               lambda name: _NoCountTable(seeded.get(name, [])))
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_PAGE", 2)
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_SCAN_CAP", 3)

    body = client.get(f"{BASE}/usage/summary", params=RANGE).json()
    assert body["total_events"] == 3  # the cap really did cut it short
    assert body["truncated"] is True


def test_truncated_is_false_when_the_range_holds_exactly_the_cap(seeded, monkeypatch):
    """`truncated` means "rows were left unread", so the cap is tested before
    the row that would overflow it is kept: a range of exactly `cap` rows is
    complete, and over-claiming truncation would put a false caveat on a
    number that is in fact right."""
    _ids("e", seeded["events"])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_PAGE", 2)
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_SCAN_CAP", 5)  # == the in-range rows

    body = client.get(f"{BASE}/usage/summary", params=RANGE).json()
    assert body["total_events"] == 5
    assert body["truncated"] is False


def test_the_scan_orders_by_a_total_order(seeded, monkeypatch):
    """Offset paging over `created_at` alone lets Postgres answer page N and
    N+1 in different orders, skipping or duplicating rows across the boundary
    (#599's second defect). Every scan appends the unique id."""
    _ids("e", seeded["events"])
    _ids("l", seeded["llm_usage"])
    orders: list[str] = []

    class _Recording(_FakeTable):
        def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
            orders.append(order)
            return super().select_with_count(columns, filters, order, limit, offset)

    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table",
               lambda name: _Recording(seeded.get(name, [])))

    assert client.get(f"{BASE}/usage/by-user", params=RANGE).status_code == 200
    assert orders and all(o == "created_at.asc,id.asc" for o in orders), orders

    orders.clear()
    # The db-scope fallback scan pages newest-first, so its tiebreaker is too.
    analytics._scan_range("events", "created_at", RANGE["from"], RANGE["to"], newest_first=True)
    assert orders and all(o == "created_at.desc,id.desc" for o in orders), orders


# ── admin gating ─────────────────────────────────────────────────────────────


def test_endpoints_reject_non_admin(seeded, monkeypatch):
    from fastapi import HTTPException

    def _deny(request):
        raise HTTPException(status_code=403, detail="Admin access required")

    monkeypatch.setattr(analytics, "require_admin", _deny)
    for path, params in [
        ("/usage/summary", RANGE),
        ("/usage/by-user", RANGE),
        ("/llm/cost", {**RANGE, "group_by": "feature"}),
        ("/errors", RANGE),
        ("/llm/cost-per-active-user", {}),
    ]:
        resp = client.get(f"{BASE}{path}", params=params)
        assert resp.status_code == 403, f"{path} should be admin-only"


# ── /llm/cost-per-active-user (#119) ─────────────────────────────────────────

_SIGNAL = {
    "as_of": "2026-11-08T21:00:00+00:00", "threshold": 2.0,
    "usd_per_active_user_7d": 3.0, "baseline_usd_per_active_user": 1.0,
    "baseline_weeks": 4, "ratio": 3.0, "jump": True,
    "weeks": [{"week": w, "from": f"2026-10-{25 - 7 * w:02d}T21:00:00+00:00",
               "to": f"2026-11-0{1 if w else 8}T21:00:00+00:00", "usd": 2.0 if w else 3.0,
               "active_users": 2 if w else 1, "usd_per_active_user": 1.0 if w else 3.0}
              for w in range(5)],
}


def test_cost_per_active_user_serves_the_sql_signal(monkeypatch):
    calls = []
    monkeypatch.setattr(analytics, "rpc", lambda name, params: calls.append((name, params)) or _SIGNAL)
    r = client.get(f"{BASE}/llm/cost-per-active-user")
    assert r.status_code == 200
    body = r.json()
    assert calls == [("llm_cost_per_active_user_weekly", {})]
    assert body["jump"] is True and body["ratio"] == 3.0
    assert body["weeks"][0]["from"].startswith("2026-")  # wire key is "from"
    assert r.headers["cache-control"] == "private"


def test_cost_per_active_user_without_data_says_so(monkeypatch):
    empty = {**_SIGNAL, "usd_per_active_user_7d": None, "baseline_usd_per_active_user": None,
             "baseline_weeks": 0, "ratio": None, "jump": None}
    monkeypatch.setattr(analytics, "rpc", lambda name, params: empty)
    body = client.get(f"{BASE}/llm/cost-per-active-user").json()
    assert body["jump"] is None and body["ratio"] is None


def test_a_week_with_no_priced_usage_is_null_not_zero(monkeypatch):
    """The metrics contract's "absent, not zero": a window with active users
    but no priced llm_usage rows reports NULL cost, not $0."""
    unpriced = [{**w, "usd": None, "usd_per_active_user": None} for w in _SIGNAL["weeks"]]
    payload = {**_SIGNAL, "weeks": unpriced, "usd_per_active_user_7d": None,
               "baseline_usd_per_active_user": None, "ratio": None, "jump": None}
    monkeypatch.setattr(analytics, "rpc", lambda name, params: payload)
    r = client.get(f"{BASE}/llm/cost-per-active-user")
    assert r.status_code == 200
    assert r.json()["weeks"][0]["usd"] is None
    props = analytics.CostPerActiveUser.model_json_schema()["properties"]
    assert "no priced usage" in props["usd_per_active_user_7d"]["description"]


def test_cost_per_active_user_is_a_503_never_a_zero_when_the_db_cannot_answer(monkeypatch):
    def down(name, params):
        raise RuntimeError("function missing")

    monkeypatch.setattr(analytics, "rpc", down)
    assert client.get(f"{BASE}/llm/cost-per-active-user").status_code == 503
