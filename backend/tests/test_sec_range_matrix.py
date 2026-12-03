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


def _fake_backend(*, leak: str | None = None, victim_ok: bool = True,
                  victim_missing: tuple[str, ...] = (), seen: list | None = None,
                  schema: dict = SCHEMA, silent_delete: bool = False):
    """A backend whose test-login SETS the session cookie, as the real one
    does: a runner that let httpx's jar carry it would sign in every
    no-session probe as whoever logged in last."""
    gone: set[str] = set()

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/openapi.json":
            return httpx.Response(200, json=schema)
        if path == "/api/auth/test-login":
            uid = json.loads(request.content)["user_id"]
            return httpx.Response(
                200,
                json={"cookie_name": "sapling_session", "token": f"tok-{uid}"},
                headers={"set-cookie": f"sapling_session=tok-{uid}; Path=/; HttpOnly"},
            )
        cookie = request.headers.get("cookie", "")
        who = cookie.removeprefix("sapling_session=tok-") if cookie else ""
        if seen is not None:
            seen.append((request.method, path, who))
        if silent_delete and request.method == "DELETE" and who == p.OUTSIDER:
            # A delete that answers "refused" but deletes anyway.
            gone.add(path)
            return httpx.Response(403)
        if path == leak and who == p.OUTSIDER:
            return httpx.Response(200, json={})
        if who == p.VICTIM and request.method == "GET":
            ok = victim_ok and path not in victim_missing and path not in gone
            return httpx.Response(200 if ok else 404, json={})
        return httpx.Response(403 if who else 401)
    return httpx.Client(base_url="http://range", transport=httpx.MockTransport(handler))


def test_run_clean_backend_has_no_findings():
    report = run(_fake_backend(), safe_only=False)
    assert report["count"] == 0
    # The victim on each GET path the outsider probes.
    assert report["control"] == {"routes": 3, "reached": 3, "unreached": [], "lost": []}
    assert report["summary"]["outsider"]["refused"] == 4
    assert report["gaps"] == {"widget_id": ["/api/widgets/{widget_id}"]}


def test_run_reports_a_leak():
    report = run(_fake_backend(leak="/api/notes/rich-note-cs-week1"), safe_only=False)
    assert report["count"] == 2  # the GET and the DELETE
    assert {f["oracle"] for f in report["findings"]} == {"sec-outsider"}


def test_run_stops_when_the_positive_control_fails():
    with pytest.raises(InfraError, match="positive control"):
        run(_fake_backend(victim_ok=False), safe_only=False)


def test_run_sends_no_session_on_unauth_probes():
    """The cookie test-login set must never reach a no-session probe: on the
    clean backend every unauth probe is a 401, never the outsider's 403."""
    seen: list = []
    report = run(_fake_backend(seen=seen), safe_only=False)
    probes, _ = matrix.plan(SCHEMA)
    n_unauth = sum(pr.check == "unauth" for pr in probes)
    assert report["summary"]["unauth"]["refused"] == n_unauth
    assert sum(who == "" for _, _, who in seen) == n_unauth


def test_run_lists_the_control_paths_the_victim_could_not_reach():
    missing = f"/api/study/{p.VICTIM}/daily"
    report = run(_fake_backend(victim_missing=(missing,)), safe_only=False)
    assert report["control"]["unreached"] == ["/api/study/{user_id}/daily"]
    assert report["control"]["reached"] == 2


def test_run_stops_when_the_positive_control_is_empty():
    """No GET route the victim owns: nothing anchors a refusal."""
    schema = {"paths": {"/api/notes/{note_id}": {"delete": {}}}}
    with pytest.raises(InfraError, match="positive control is empty"):
        run(_fake_backend(schema=schema), safe_only=False)


def test_summary_counts_inconclusive_statuses():
    pr = matrix.Probe("outsider", p.OUTSIDER, "post", "/api/x/{note_id}", "/api/x/n", ("note_id",))
    results = [matrix.Result(pr, s, matrix.classify(s)) for s in (422, 422, 405, 403)]
    bucket = matrix.summarize(results)["outsider"]
    assert bucket["inconclusive"] == 3
    assert bucket["inconclusive_by_status"] == {"422": 2, "405": 1}


def test_run_reports_a_victim_object_lost_to_a_refused_delete():
    """A write answered as refused that changed the data anyway: only the
    post-run control can see it."""
    report = run(_fake_backend(silent_delete=True), safe_only=False)
    assert report["control"]["lost"] == ["/api/notes/{note_id}"]
    assert [f["oracle"] for f in report["findings"]] == ["sec-survival"]


# ── Request synthesis ───────────────────────────────────────────────────────

BODY_SCHEMA = {
    "paths": {
        "/api/notes/{note_id}": {
            "get": {"parameters": [
                {"name": "note_id", "in": "path", "required": True, "schema": {"type": "string"}},
                {"name": "user_id", "in": "query", "required": True, "schema": {"type": "string"}},
                {"name": "limit", "in": "query", "required": False, "schema": {"type": "integer"}},
            ]},
            "patch": {"requestBody": {"content": {"application/json": {
                "schema": {"$ref": "#/components/schemas/Patch"}}}}},
        },
    },
    "components": {"schemas": {
        "Patch": {
            "type": "object",
            "required": ["user_id", "title", "kind", "size", "due", "tags", "parent"],
            "properties": {
                "user_id": {"type": "string"},
                "title": {"type": "string", "minLength": 12, "maxLength": 20},
                "kind": {"enum": ["exam", "hw"]},
                "size": {"type": "integer", "minimum": 3},
                "due": {"anyOf": [{"type": "null"}, {"type": "string", "format": "date"}]},
                "tags": {"type": "array", "items": {"type": "string"}, "minItems": 1},
                "parent": {"$ref": "#/components/schemas/Parent"},
                "optional": {"type": "string"},
                "course_id": {"anyOf": [{"type": "string"}, {"type": "null"}]},
            },
        },
        "Parent": {"type": "object", "required": ["note_id"], "properties": {"note_id": {"type": "string"}}},
    }},
}


def test_required_query_parameters_name_the_victim():
    probes, _ = matrix.plan(BODY_SCHEMA)
    get = next(pr for pr in probes if pr.check == "outsider" and pr.method == "get")
    # Only the REQUIRED query parameter, and as the victim.
    assert get.query == (("user_id", p.VICTIM),)
    inactive = {pr.actor: pr.query for pr in probes if pr.check == "inactive"}
    assert inactive == {}  # owned is (note_id,), not a user_id route


def test_a_minimal_valid_body_is_built_from_the_schema():
    probes, _ = matrix.plan(BODY_SCHEMA)
    patch = next(pr for pr in probes if pr.check == "outsider" and pr.method == "patch")
    assert json.loads(patch.body) == {
        "user_id": p.VICTIM,
        "title": "sec-probexxx",
        "kind": "exam",
        "size": 3,
        "due": "2026-03-11",
        "tags": ["sec-probe"],
        "parent": {"note_id": "rich-note-cs-week1"},
        # Optional, but named like a known object: an attacker sends it.
        "course_id": "rich-course-cs101",
    }


def test_the_control_sends_what_the_outsider_sends_as_the_victim():
    probes, _ = matrix.plan(BODY_SCHEMA)
    (ctl,) = matrix.control_probes(probes)
    assert (ctl.actor, ctl.method, ctl.query) == (p.VICTIM, "get", (("user_id", p.VICTIM),))


def test_real_app_probes_send_required_query_parameters():
    """The notes routes take ?user_id=: probed without it, every one of them
    was a 422 that tested nothing."""
    from main import app

    probes, _ = matrix.plan(app.openapi())
    (get,) = [pr for pr in probes if pr.check == "outsider" and pr.method == "get"
              and pr.template == "/api/notes/{note_id}"]
    assert ("user_id", p.VICTIM) in get.query


QUERY_BODY_SCHEMA = {
    "paths": {
        "/api/quiz/attempts": {"get": {"parameters": [
            {"name": "user_id", "in": "query", "required": True, "schema": {"type": "string"}}]}},
        "/api/gradescope/credentials": {"delete": {"parameters": [
            {"name": "user_id", "in": "query", "required": False, "schema": {"type": "string"}}]}},
        "/api/notes": {"post": {"requestBody": {"content": {"application/json": {"schema": {
            "type": "object", "required": ["title"],
            "properties": {"title": {"type": "string"}, "user_id": {"type": "string"}}}}}}}},
        "/api/courses/search": {"get": {"parameters": [
            {"name": "q", "in": "query", "required": True, "schema": {"type": "string"}}]}},
        "/api/auth/test-login": {"post": {"requestBody": {"content": {"application/json": {"schema": {
            "type": "object", "required": ["user_id"], "properties": {"user_id": {"type": "string"}}}}}}}},
    }
}


def test_routes_naming_the_victim_in_query_or_body_are_probed():
    """`?user_id=` and a body `user_id` name the victim as surely as a path
    does; before, such routes were dropped without even a coverage gap."""
    probes, gaps = matrix.plan(QUERY_BODY_SCHEMA)
    outsider = {(pr.method, pr.template): pr for pr in probes if pr.check == "outsider"}
    assert set(outsider) == {
        ("get", "/api/quiz/attempts"),
        ("delete", "/api/gradescope/credentials"),  # optional ?user_id=, still sent
        ("post", "/api/notes"),
    }
    assert outsider[("delete", "/api/gradescope/credentials")].query == (("user_id", p.VICTIM),)
    assert json.loads(outsider[("post", "/api/notes")].body)["user_id"] == p.VICTIM
    assert all(pr.owned == ("user_id",) for pr in outsider.values())
    # The query-keyed GET is an inactive-account probe too, as the actor.
    inactive = {(pr.actor, pr.query) for pr in probes if pr.check == "inactive"}
    assert inactive == {(p.DELETED, (("user_id", p.DELETED),)), (p.PENDING, (("user_id", p.PENDING),))}
    # test-login mints any session by design: never a probe target.
    assert "/api/auth/test-login" not in {pr.template for pr in probes}
    assert gaps == {}
