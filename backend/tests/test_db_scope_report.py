"""The RLS refusal report (#115, docs/security/db-user-scope-rollout.md):
db/scope_report.py, its feeds in db/scope.py + db/connection.py, and the admin
``GET /api/admin/analytics/db-scope`` view.

Hermetic: the wire is test_db_user_scope's recording fake for the shared httpx
client, and requests run through a small app carrying the real
RequestIDMiddleware (route template, method, request id, session subject).

What is pinned (one mode since Trov #199; the shadow report and its
divergence kinds are gone with the `db_user_scope` flag):

* every refusal (a query with no session subject, a PostgREST 403 on a
  user-scoped call) is ONE structured line carrying the route TEMPLATE, HTTP
  method, table/rpc, operation, kind, status/code and the request id, and is
  counted; never row contents or the raw path;
* the tally is bounded and its lines cannot be broken by a field;
* the admin report merges the process tally with the ``events`` table, through
  the ``db_scope_divergences()`` aggregate or the capped scan, with one key.
"""
from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient

import db.connection as dbconn
from db import scope as db_scope
from db import scope_report
from db import user_jwt
from db.connection import table
from services import auth_guard
from tests.split_patches import ADMIN_ANALYTICS_MODULES, setattr_in
from tests.test_db_user_scope import ANON, OCT_JWK, Wire, _app, _cookie

pytestmark = pytest.mark.real_db_scope

SECRET_MARKER = "row-content-that-must-never-be-logged"


@pytest.fixture
def wire(monkeypatch):
    w = Wire()
    monkeypatch.setattr(dbconn, "_client", w.client)
    return w


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    user_jwt.clear_token_cache()
    scope_report.reset()
    monkeypatch.setenv(user_jwt.SIGNING_KEY_ENV, OCT_JWK)
    monkeypatch.setenv(user_jwt.ANON_KEY_ENV, ANON)
    # The real session decoder (the conftest stubs it), so the subject is
    # whatever the cookie says.
    monkeypatch.setattr(auth_guard, "_decode_session", auth_guard._real_decode_session)
    monkeypatch.setattr(auth_guard, "get_session_user_id", auth_guard._real_get_session_user_id)
    yield
    scope_report.reset()
    user_jwt.clear_token_cache()


@pytest.fixture
def events(monkeypatch):
    seen: list[tuple[str, dict, str | None, str | None]] = []
    monkeypatch.setattr(
        db_scope, "_emit",
        lambda event, *, user_id, payload, request_id=None: seen.append(
            (event, payload, user_id, request_id)),
    )
    return seen


def _scoped(headers) -> bool:
    return bool(headers) and "Bearer ey" in str(headers)


def _lines(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records
            if r.getMessage().startswith(scope_report.LOG_TOKEN)]


def _note_app(handler, method="get"):
    """A route with a path parameter, so the template differs from the path."""
    return _app(handler, path="/notes/{note_id}", method=method)


# ── The two refusals feed one tally ─────────────────────────────────────────


def test_unscoped_query_under_enforce_logs_every_refusal(wire, monkeypatch, events, caplog):

    def handler():
        for _ in range(2):
            try:
                table("notes").select("id")
            except db_scope.UnscopedQueryError:
                pass
        return {}

    with caplog.at_level(logging.WARNING, logger="sapling.db_scope"):
        _app(handler).get("/probe")
    lines = _lines(caplog)
    assert len(lines) == 2
    assert all("event=db.unscoped_query kind=no_subject mode=enforce method=GET "
               "route=/probe target=notes" in ln for ln in lines)
    assert all(r.levelno == logging.ERROR for r in caplog.records
               if r.getMessage().startswith(scope_report.LOG_TOKEN))
    (row,) = scope_report.snapshot()["divergences"]
    assert row["count"] == 2 and row["target"] == "notes"
    assert [e[0] for e in events] == ["db.unscoped_query"] * 2
    assert events[0][1]["mode"] == "enforce"


def test_enforce_denial_is_counted_with_code_and_op(wire, monkeypatch, events, caplog):
    wire.status = lambda verb, url, headers: 403 if _scoped(headers) else 200
    wire.rows = lambda verb, url, headers: {"code": "42501"} if _scoped(headers) else []

    def handler():
        table("notes").insert({"a": 1})
        return {}

    with caplog.at_level(logging.WARNING, logger="sapling.db_scope"):
        r = _app(handler, method="post").post("/probe", cookies=_cookie("u1"))
    assert r.status_code == 404
    (line,) = _lines(caplog)
    assert ("event=db.rls_denied kind=denied mode=enforce method=POST route=/probe "
            "target=notes op=insert status=403 code=42501") in line
    (_, payload, user_id, _), = events
    assert payload["code"] == "42501" and payload["op"] == "insert" and user_id == "u1"
    assert SECRET_MARKER not in line


def test_a_refusal_line_never_carries_row_content_or_the_raw_path(wire, monkeypatch, events, caplog):
    wire.status = lambda verb, url, headers: 403 if _scoped(headers) else 200
    wire.rows = lambda verb, url, headers: {"code": "42501", "message": SECRET_MARKER}

    def handler(note_id: str):
        table("notes").update({"body": SECRET_MARKER}, {"id": f"eq.{note_id}"})
        return {}

    with caplog.at_level(logging.DEBUG, logger="sapling.db_scope"):
        r = _note_app(handler, method="patch").patch("/notes/n-raw-123", cookies=_cookie("u1"))
    assert r.status_code == 404
    (line,) = _lines(caplog)
    assert "route=/notes/{note_id}" in line and "op=update" in line
    assert SECRET_MARKER not in caplog.text and "n-raw-123" not in line
    assert SECRET_MARKER not in repr(events)


def test_denial_reports_the_call_sites_op_not_the_http_verb(wire, monkeypatch, events, caplog):
    """An upsert is a POST like an insert; the report must say upsert."""
    wire.status = lambda verb, url, headers: 403 if _scoped(headers) else 200
    wire.rows = lambda verb, url, headers: {"code": "42501"} if _scoped(headers) else []

    def handler():
        table("notes").upsert({"id": "n1", "user_id": "u1"})
        return {}

    with caplog.at_level(logging.WARNING, logger="sapling.db_scope"):
        r = _app(handler, method="post").post("/probe", cookies=_cookie("u1"))
    assert r.status_code == 404
    (line,) = _lines(caplog)
    assert "op=upsert" in line
    (_, payload, _, _), = events
    assert payload["op"] == "upsert"


# ── Tally bounds ────────────────────────────────────────────────────────────


def test_tally_is_bounded(monkeypatch):
    monkeypatch.setattr(scope_report, "MAX_KEYS", 2)
    for i in range(4):
        scope_report.record(event="e", kind="k", method="GET",
                            route=f"/r{i}", target="t", op="select")
    snap = scope_report.snapshot()
    assert snap["divergence_keys"] == 2 and snap["dropped_keys"] == 2


def test_log_fields_cannot_break_the_line():
    line = scope_report.format_line({"event": "e", "kind": "k", "route": "/a b\nc", "target": None})
    assert "\n" not in line and "route=/a_b_c" in line and "target=-" in line


# ── The admin report ────────────────────────────────────────────────────────


class _Events:
    def __init__(self, rows):
        self.rows = rows
        self.filters = None
        self.orders: list = []

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None):
        self.filters = filters
        if order not in self.orders:
            self.orders.append(order)
        rows = self.rows[offset or 0:][: limit or None]
        return rows, len(self.rows)


def _no_rpc(monkeypatch, analytics):
    """`db_scope_divergences()` not migrated yet: PostgREST's 404 PGRST202."""
    def rpc(name, params):
        raise RuntimeError("PGRST202")
    monkeypatch.setattr(analytics, "rpc", rpc)


def _ev(event_type, payload, user="u1", rid="r1", at="2026-11-08T10:00:00+00:00"):
    return {"event_type": event_type, "user_id": user, "request_id": rid,
            "payload": payload, "created_at": at}


def test_admin_db_scope_report_groups_events_and_includes_the_process_tally(monkeypatch):
    import main
    import routes.admin_analytics as analytics

    denied = {"table": "notes", "route": "/api/notes/{note_id}", "kind": "denied",
              "method": "PATCH", "op": "update", "status": 403, "code": "42501"}
    store = _Events([
        _ev("db.rls_denied", denied, user="u1", rid="r1"),
        _ev("db.rls_denied", denied, user="u2", rid="r2"),
        _ev("db.rls_denied", denied, user="u2", rid="r3", at="2026-11-08T11:00:00+00:00"),
        # A pre-report row (no kind/method/op, `error` for `status`): still
        # grouped, kind derived from the event.
        _ev("db.rls_denied", {"table": "notes", "route": "/x", "error": 403}),
        _ev("db.unscoped_query", {"table": "courses", "route": "/api/x", "mode": "enforce"}, user=None),
    ])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: store)
    _no_rpc(monkeypatch, analytics)
    scope_report.record(event="db.rls_denied", kind="denied", method="PATCH",
                        route="/api/notes/{note_id}", target="notes", op="update",
                        status=403, code="42501")

    r = TestClient(main.app).get("/api/admin/analytics/db-scope", params={"hours": 6, "limit": 10})
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "private"
    body = r.json()
    assert body["window"]["hours"] == 6 and body["total"] == 5 and body["truncated"] is False
    top = body["top"][0]
    assert (top["event"], top["kind"], top["mode"], top["route"], top["target"], top["method"],
            top["op"], top["status"], top["code"]) == (
        "db.rls_denied", "denied", "enforce", "/api/notes/{note_id}", "notes", "PATCH",
        "update", "403", "42501")
    assert top["count"] == 3 and top["users"] == 2
    assert top["last_seen"] == "2026-11-08T11:00:00+00:00"
    assert sorted(top["sample_request_ids"]) == ["r1", "r2", "r3"]
    legacy = next(t for t in body["top"] if t["route"] == "/x")
    assert legacy["kind"] == "denied" and legacy["status"] == "403"
    proc = body["process"]["divergences"][0]
    assert proc["count"] == 1
    assert {k: proc[k] for k in scope_report.KEY_FIELDS} == {k: top[k] for k in scope_report.KEY_FIELDS}
    assert "shadow_reads" not in body["process"] and "unverified_writes" not in body["process"]
    # Only the two refusal events are scanned, newest first, bounded.
    assert "db.rls_denied" in store.filters["event_type"]
    assert "db.unscoped_query" in store.filters["event_type"]
    assert "shadow" not in store.filters["event_type"]
    # #599: the tiebreaker makes the paging order total (offset paging over
    # `created_at` alone can skip or duplicate rows across a page boundary).
    assert store.orders == ["created_at.desc,id.desc"]
    assert body["scan_cap"] == analytics._DB_SCOPE_SCAN_CAP


def test_admin_report_and_process_tally_use_the_same_key(monkeypatch):
    """One refusal must group under the SAME key in `top` (events) and in
    `process` (the tally) — including absent status/code (None in both)."""
    import main
    import routes.admin_analytics as analytics

    fields = dict(event="db.unscoped_query", kind="no_subject",
                  method="GET", route="/api/x", target="courses", op=None)
    scope_report.record(**fields)
    store = _Events([_ev("db.unscoped_query", {"table": "courses", "route": "/api/x",
                                               "mode": "enforce", "kind": "no_subject",
                                               "method": "GET"}, user=None)])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: store)
    _no_rpc(monkeypatch, analytics)
    body = TestClient(main.app).get("/api/admin/analytics/db-scope").json()
    keys = scope_report.KEY_FIELDS
    top = {k: body["top"][0][k] for k in keys}
    proc = {k: body["process"]["divergences"][0][k] for k in keys}
    assert top == proc
    assert top["status"] is None and top["code"] is None and top["op"] == "?"


def test_admin_db_scope_report_caps_scan_and_window(monkeypatch):
    import main
    import routes.admin_analytics as analytics

    store = _Events([_ev("db.unscoped_query", {"table": "t", "route": f"/r{i}"})
                     for i in range(5)])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: store)
    _no_rpc(monkeypatch, analytics)
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "_PAGE", 2)
    monkeypatch.setattr(analytics, "_DB_SCOPE_SCAN_CAP", 3)
    client = TestClient(main.app)
    body = client.get("/api/admin/analytics/db-scope").json()
    assert body["truncated"] is True and body["scan_cap"] == 3
    # #599: the cap is tested before the row that would overflow it is kept,
    # so the scan holds exactly `cap` rows and `truncated` means rows went unread.
    assert body["total"] == 3
    over = client.get("/api/admin/analytics/db-scope",
                      params={"hours": analytics._DB_SCOPE_MAX_HOURS + 1})
    assert over.status_code == 422


def test_admin_db_scope_report_is_admin_only(monkeypatch):
    import main
    from fastapi import HTTPException

    def _deny(request):
        raise HTTPException(status_code=403, detail="Admin only")
    monkeypatch.setattr(auth_guard, "require_admin", _deny)
    import routes.admin_analytics as analytics
    monkeypatch.setattr(analytics, "require_admin", _deny)
    r = TestClient(main.app).get("/api/admin/analytics/db-scope")
    assert r.status_code == 403


# ── db_scope_divergences(): the GROUP BY in SQL (migration 20261109023455) ──

_EMPTY_KIND = (None, "", False, 0, [], {})


def _sql_groups(events):
    """A model of db_scope_divergences(): group by the RAW key array the SQL
    builds (status-or-error, counts only for kind-less rows), with distinct
    users and the 3 most recent distinct request ids. Its real SQL is pinned
    in tests/integration/test_admin_aggregates_db.py."""
    groups: dict = {}
    for e in events:
        p = e["payload"] if isinstance(e["payload"], dict) else {}
        kindless = p.get("kind") in _EMPTY_KIND
        k = [e["event_type"], p.get("kind"), p.get("mode"), p.get("method"), p.get("route"),
             p.get("table"), p.get("op"), p["status"] if "status" in p else p.get("error"),
             p.get("code"), p.get("service_count") if kindless else None,
             p.get("scoped_count") if kindless else None]
        g = groups.setdefault(repr(k), {"k": k, "n": 0, "users": set(), "at": [], "rids": {}})
        g["n"] += 1
        if e["user_id"]:
            g["users"].add(e["user_id"])
        g["at"].append(e["created_at"])
        if e["request_id"]:
            g["rids"][e["request_id"]] = max(g["rids"].get(e["request_id"], ""), e["created_at"])
    return [
        {"k": g["k"], "n": g["n"], "users": sorted(g["users"]),
         "first_seen": min(g["at"]), "last_seen": max(g["at"]),
         "request_ids": [{"id": r, "at": a} for r, a in
                         sorted(g["rids"].items(), key=lambda kv: kv[1], reverse=True)[:3]]}
        for g in sorted(groups.values(), key=lambda g: -g["n"])
    ]


_MIXED = [
    _ev("db.rls_denied", {"table": "notes", "route": "/api/notes/{id}", "kind": "denied",
                          "method": "PATCH", "op": "update", "status": 403, "code": "42501"},
        user="u1", rid="r1"),
    _ev("db.rls_denied", {"table": "notes", "route": "/api/notes/{id}", "kind": "denied",
                          "method": "PATCH", "op": "update", "status": 403, "code": "42501"},
        user="u2", rid="r2", at="2026-11-08T12:00:00+00:00"),
    # Legacy rows: kind derived from the event, `error` read as the status.
    _ev("db.rls_denied", {"table": "notes", "route": "/x", "error": "403"}, user="u3", rid="r3"),
    _ev("db.rls_denied", {"table": "notes", "route": "/x", "error": "403"}, user="u1", rid="r3",
        at="2026-11-08T09:00:00+00:00"),
    _ev("db.unscoped_query", {"table": "notes", "route": "/x"}, rid="r4"),
    # Two raw values that normalise to ONE key (a space becomes "_").
    _ev("db.unscoped_query", {"table": "courses", "route": "/api/a b"}, user=None, rid="r5"),
    _ev("db.unscoped_query", {"table": "courses", "route": "/api/a_b", "kind": ""},
        user="u9", rid="r6", at="2026-11-08T13:00:00+00:00"),
    _ev("db.rls_denied", {"table": "t", "route": "/d", "status": None, "error": "x"}, rid=None),
]


def _report(monkeypatch, *, via_rpc: bool, events=_MIXED):
    import main
    import routes.admin_analytics as analytics

    calls = []
    if via_rpc:
        def rpc(name, params):
            calls.append((name, params))
            return _sql_groups(events)
        monkeypatch.setattr(analytics, "rpc", rpc)
        monkeypatch.setattr(analytics, "table",
                            lambda name: pytest.fail("the aggregate path must not scan"))
    else:
        store = _Events(sorted(events, key=lambda e: e["created_at"], reverse=True))
        setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: store)
        _no_rpc(monkeypatch, analytics)
    body = TestClient(main.app).get("/api/admin/analytics/db-scope",
                                    params={"hours": 24, "limit": 50}).json()
    return body, calls


def test_the_sql_aggregate_and_the_scan_report_the_same_groups(monkeypatch):
    via_sql, calls = _report(monkeypatch, via_rpc=True)
    scope_report.reset()
    via_scan, _ = _report(monkeypatch, via_rpc=False)
    ((name, params),) = calls
    assert name == "db_scope_divergences"
    assert params["p_events"] == ["db.unscoped_query", "db.rls_denied"]
    assert params["p_from"] < params["p_to"]

    def norm(body):
        return sorted(({**g, "sample_request_ids": sorted(g["sample_request_ids"])}
                       for g in body["top"]), key=lambda g: (g["route"], g["kind"]))
    assert norm(via_sql) == norm(via_scan)
    assert via_sql["total"] == via_scan["total"] == len(_MIXED)
    assert via_sql["groups"] == via_scan["groups"]
    assert via_sql["truncated"] is False
    merged = next(g for g in via_sql["top"] if g["route"] == "/api/a_b")
    assert merged["count"] == 2 and merged["users"] == 1
    assert merged["last_seen"] == "2026-11-08T13:00:00+00:00"
    legacy = {g["kind"]: g["count"] for g in via_sql["top"] if g["route"] == "/x"}
    assert legacy == {"denied": 2, "no_subject": 1}


def test_the_aggregate_keeps_the_newest_three_request_ids(monkeypatch):
    events = [_ev("db.unscoped_query", {"table": "t", "route": "/r"}, rid=f"r{i}",
                  at=f"2026-11-08T1{i}:00:00+00:00") for i in range(5)]
    body, _ = _report(monkeypatch, via_rpc=True, events=events)
    (top,) = body["top"]
    assert top["sample_request_ids"] == ["r4", "r3", "r2"]
    assert top["first_seen"] == "2026-11-08T10:00:00+00:00"


@pytest.mark.parametrize("answer", [{"k": 1}, [{"k": "not-a-list", "n": 1}], [{"n": 1}]])
def test_a_malformed_aggregate_falls_back_to_the_scan(monkeypatch, answer):
    import main
    import routes.admin_analytics as analytics

    store = _Events([_ev("db.unscoped_query", {"table": "t", "route": "/r"})])
    setattr_in(monkeypatch, ADMIN_ANALYTICS_MODULES, "table", lambda name: store)
    monkeypatch.setattr(analytics, "rpc", lambda name, params: answer)
    body = TestClient(main.app).get("/api/admin/analytics/db-scope").json()
    assert body["total"] == 1 and body["top"][0]["route"] == "/r"
