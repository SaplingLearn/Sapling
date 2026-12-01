"""The security range's access matrix (sec_range/, docs/security/sec-range.md).

Hermetic: the planner and judge run on a synthetic schema and on the app's
own OpenAPI schema; the runner runs against an httpx MockTransport.
"""
from __future__ import annotations

import json

import httpx
import pytest

from sec_range import matrix
from sec_range import personas as p
from sec_range.__main__ import InfraError, run

SCHEMA = {
    "paths": {
        "/api/notes/{note_id}": {"get": {}, "delete": {}},
        "/api/study/{user_id}/daily": {"get": {}},
        "/api/gradebook/{user_id}/courses/{course_id}": {"get": {}},
        "/api/courses/{course_id}/catalog": {"get": {}},
        "/api/widgets/{widget_id}": {"get": {}},
        "/api/admin/users/{user_id}": {"get": {}, "patch": {}},
        "/api/health": {"get": {}},
    }
}


def _by_check(probes):
    out: dict[str, list[matrix.Probe]] = {}
    for pr in probes:
        out.setdefault(pr.check, []).append(pr)
    return out


def test_plan_probes_owned_routes_and_reports_gaps():
    probes, gaps = matrix.plan(SCHEMA)
    checks = _by_check(probes)

    outsider = {(pr.method, pr.path) for pr in checks["outsider"]}
    assert outsider == {
        ("get", "/api/notes/rich-note-cs-week1"),
        ("delete", "/api/notes/rich-note-cs-week1"),
        ("get", f"/api/study/{p.VICTIM}/daily"),
        ("get", f"/api/gradebook/{p.VICTIM}/courses/rich-course-cs101"),
    }
    assert {pr.actor for pr in checks["outsider"]} == {p.OUTSIDER}
    assert {(pr.method, pr.path) for pr in checks["unauth"]} == outsider
    assert {pr.actor for pr in checks["unauth"]} == {None}
    # A catalog route names no one's object; /api/health names nothing.
    assert not any("/catalog" in pr.path or pr.path == "/api/health" for pr in probes)
    assert gaps == {"widget_id": ["/api/widgets/{widget_id}"]}


def test_plan_admin_routes_are_probed_as_a_student():
    probes, _ = matrix.plan(SCHEMA)
    admin = _by_check(probes)["admin"]
    assert {(pr.actor, pr.method, pr.path) for pr in admin} == {
        (p.OUTSIDER, "get", f"/api/admin/users/{p.VICTIM}"),
        (p.OUTSIDER, "patch", f"/api/admin/users/{p.VICTIM}"),
    }


def test_plan_inactive_accounts_probe_their_own_user_routes():
    probes, _ = matrix.plan(SCHEMA)
    inactive = {(pr.actor, pr.path) for pr in _by_check(probes)["inactive"]}
    assert inactive == {
        (p.DELETED, f"/api/study/{p.DELETED}/daily"),
        (p.PENDING, f"/api/study/{p.PENDING}/daily"),
        (p.DELETED, f"/api/gradebook/{p.DELETED}/courses/rich-course-cs101"),
        (p.PENDING, f"/api/gradebook/{p.PENDING}/courses/rich-course-cs101"),
    }


def test_plan_orders_reads_before_writes_and_deletes_last():
    probes, _ = matrix.plan(SCHEMA)
    methods = [pr.method for pr in probes]
    assert methods.index("delete") > max(i for i, m in enumerate(methods) if m == "get")
    assert methods[-1] == "delete"


def test_safe_only_plans_reads_only():
    probes, _ = matrix.plan(SCHEMA, safe_only=True)
    assert {pr.method for pr in probes} == {"get"}


@pytest.mark.parametrize("status,outcome", [
    (200, matrix.REACHED), (204, matrix.REACHED), (302, matrix.REACHED),
    (401, matrix.REFUSED), (403, matrix.REFUSED), (404, matrix.REFUSED),
    (500, matrix.SERVER_ERROR), (503, matrix.SERVER_ERROR),
    (400, matrix.INCONCLUSIVE), (405, matrix.INCONCLUSIVE),
    (422, matrix.INCONCLUSIVE), (429, matrix.INCONCLUSIVE),
])
def test_classify(status, outcome):
    assert matrix.classify(status) == outcome


def test_findings_skip_refusals_and_honour_the_allowlist(monkeypatch):
    pr = matrix.Probe("outsider", p.OUTSIDER, "get", "/api/x/{user_id}", "/api/x/v", ("user_id",))
    results = [
        matrix.Result(pr, 200, matrix.REACHED),
        matrix.Result(pr, 403, matrix.REFUSED),
        matrix.Result(pr, 500, matrix.SERVER_ERROR),
    ]
    found, suppressed = matrix.findings(results)
    assert [f["evidence"]["status"] for f in found] == [200, 500]
    assert suppressed == 0

    monkeypatch.setitem(matrix.ALLOWED, ("outsider", "GET", "/api/x/{user_id}"), "public profile")
    found, suppressed = matrix.findings(results)
    # The allowlist suppresses a reach, never a server error.
    assert [f["evidence"]["status"] for f in found] == [500]
    assert suppressed == 1


def test_plan_covers_the_real_app():
    """On the app's own schema: the walk finds a meaningful set of owned routes
    and admin routes, so a FastAPI change that hid them would fail here."""
    from main import app

    probes, gaps = matrix.plan(app.openapi())
    checks = _by_check(probes)
    assert len(checks["outsider"]) >= 50
    assert len(checks["admin"]) >= 30
    assert checks["inactive"]
    assert "/api/auth/test-login" not in {pr.template for pr in probes}
    # Every unmapped name is reported, never silently dropped.
    for name in gaps:
        assert name not in p.VICTIM_OBJECTS and name not in p.CONTEXT_PARAMS


# ── The runner, against a fake backend ──────────────────────────────────────


def _fake_backend(*, leak: str | None = None, victim_ok: bool = True):
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/openapi.json":
            return httpx.Response(200, json=SCHEMA)
        if path == "/api/auth/test-login":
            uid = json.loads(request.content)["user_id"]
            return httpx.Response(200, json={"cookie_name": "sapling_session", "token": f"tok-{uid}"})
        cookie = request.headers.get("cookie", "")
        who = cookie.removeprefix("sapling_session=tok-") if cookie else ""
        if path == leak and who == p.OUTSIDER:
            return httpx.Response(200, json={})
        if who == p.VICTIM and victim_ok and request.method == "GET":
            return httpx.Response(200, json={})
        return httpx.Response(403 if who else 401)
    return httpx.Client(base_url="http://range", transport=httpx.MockTransport(handler))


def test_run_clean_backend_has_no_findings():
    report = run(_fake_backend(), safe_only=False)
    assert report["count"] == 0
    assert report["control"] == {"routes": 2, "reached": 2}
    assert report["summary"]["outsider"]["refused"] == 4
    assert report["gaps"] == {"widget_id": ["/api/widgets/{widget_id}"]}


def test_run_reports_a_leak():
    report = run(_fake_backend(leak="/api/notes/rich-note-cs-week1"), safe_only=False)
    assert report["count"] == 2  # the GET and the DELETE
    assert {f["oracle"] for f in report["findings"]} == {"sec-outsider"}


def test_run_stops_when_the_positive_control_fails():
    with pytest.raises(InfraError, match="positive control"):
        run(_fake_backend(victim_ok=False), safe_only=False)
