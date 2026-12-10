"""routes/learn_plans.py: the /api/learn/plans HTTP surface.

Each package function is replaced on the module the route looks it up on
(``routes.learn_plans.plans`` / ``.plan_sessions``), so these tests pin what
the route owns: the paths, what each handler passes on, the caller check,
the status and detail of each domain error, and that every answer carries
the fields of ``frontend/src/lib/plans/types.ts``, no more and no fewer.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from main import app
from routes import learn_plans as route
from services.plans import beliefs as plan_beliefs
from services.plans import options as plan_options
from services.plans import service
from services.plans.beliefs import CourseGraph
from services.plans.errors import (
    PlanActive,
    PlanEnded,
    PlanInvalid,
    PlanNotFound,
    PlanSessionLocked,
)

client = TestClient(app)

ME = "user_route_me"
COURSE = "course-cs112"
BASE = "/api/learn/plans"
TYPES = Path(__file__).resolve().parents[2] / "frontend/src/lib/plans/types.ts"

DRAFT = {
    "course_id": COURSE, "target": {"kind": "exam", "ref_id": "exam-mid1"}, "concept_ids": ["c-rec"],
    "session_count": 4, "dates": [], "check_in": True, "practice_exam": True,
    "note": "",
}


def _fields(interface: str) -> set[str]:
    """The field names of one ``export interface`` in types.ts."""
    source = TYPES.read_text(encoding="utf-8")
    body = re.search(rf"export interface {interface} \{{(.*?)\n\}}", source, re.S)
    assert body, interface
    lines = re.sub(r"/\*.*?\*/", "", body.group(1), flags=re.S).splitlines()
    return {m.group(1) for line in lines if (m := re.match(r"\s{2}(\w+)\??:", line))}


def _session(index: int, **over) -> dict:
    return {"index": index, "kind": "learn", "state": "upcoming", "date": "2025-12-03", "concept_ids": ["c-rec"],
            "check_in": False, "session_id": None, "finished_at": None, **over}


PLAN = {
    "id": "plan-1", "course_id": COURSE,
    "target": {"kind": "exam", "ref_id": "exam-mid1", "title": "Midterm 1", "date": "2025-12-10",
               "concept_ids": ["c-rec"]},
    "status": "active", "concept_ids": ["c-stack", "c-rec"], "prerequisite_ids": ["c-stack"], "note": "",
    "sessions": [_session(1, state="done", session_id="s-1", finished_at="2025-12-01T19:00:00+00:00"),
                 _session(2, state="next"), _session(3, kind="practice_exam")],
    "readiness_start": {"c-stack": None, "c-rec": 0.52}, "readiness_end": None,
    "created_at": "2025-11-30T15:00:00+00:00", "ended_at": None,
}


def _replace(monkeypatch, name: str, result=None, error: Exception | None = None, on=None) -> list:
    """Replace one package function with a stand-in that records its call."""
    calls: list = []

    def stand_in(*args, **kwargs):
        calls.append((args, kwargs))
        if error is not None:
            raise error
        return result

    monkeypatch.setattr(on or route.plans, name, stand_in)
    return calls


# ── Each endpoint calls its one function ─────────────────────────────────────


def test_list_passes_the_course(monkeypatch):
    calls = _replace(monkeypatch, "list_for", {"plans": [PLAN]})
    r = client.get(BASE, params={"user_id": ME, "course_id": COURSE})
    assert (r.status_code, r.json()) == (200, {"plans": [PLAN]})
    assert calls == [((ME, COURSE), {})]
    client.get(BASE, params={"user_id": ME})
    assert calls[1] == ((ME, None), {})


def test_options_need_the_course(monkeypatch):
    calls = _replace(monkeypatch, "options", {})
    assert client.get(f"{BASE}/options", params={"user_id": ME}).status_code == 422
    assert calls == []


def test_preview_passes_the_draft(monkeypatch):
    preview = {"concept_ids": ["c-rec"], "prerequisite_ids": [], "sessions": [_session(1, state="next")],
               "readiness_start": {"c-rec": 0.5}}
    calls = _replace(monkeypatch, "preview", preview)
    r = client.post(f"{BASE}/preview", json={"user_id": ME, **DRAFT})
    assert (r.status_code, r.json()) == (200, preview)
    ((user_id, draft), _), = calls
    assert user_id == ME and draft.course_id == COURSE and draft.target.ref_id == "exam-mid1"


def test_create_passes_the_draft_and_the_request(monkeypatch):
    calls = _replace(monkeypatch, "create", PLAN)
    r = client.post(BASE, json={"user_id": ME, **DRAFT})
    assert (r.status_code, r.json()) == (200, PLAN)
    ((user_id, draft, request), _), = calls
    assert user_id == ME and draft.session_count == 4 and request.url.path == BASE


def test_create_answers_a_crisis_card_as_it_is(monkeypatch):
    card = {"reply": "We're here.", "crisis_support": {"kind": "crisis"}}
    _replace(monkeypatch, "create", card)
    r = client.post(BASE, json={"user_id": ME, **DRAFT, "note": "a note"})
    assert (r.status_code, r.json()) == (200, card)


def test_get_passes_the_plan(monkeypatch):
    calls = _replace(monkeypatch, "get", PLAN)
    r = client.get(f"{BASE}/plan-1", params={"user_id": ME})
    assert (r.status_code, r.json()) == (200, PLAN)
    assert calls == [((ME, "plan-1"), {})]


def test_patch_passes_only_what_was_sent(monkeypatch):
    calls = _replace(monkeypatch, "patch", {**PLAN, "status": "stopped"})
    r = client.patch(f"{BASE}/plan-1", json={"user_id": ME, "status": "stopped"})
    assert r.status_code == 200 and r.json()["status"] == "stopped"
    ((user_id, plan_id, patch, _request), _), = calls
    assert (user_id, plan_id) == (ME, "plan-1")
    assert patch.model_dump(exclude={"user_id", "tz_offset_min"}, exclude_none=True) == {"status": "stopped"}


def test_start_passes_the_session_index(monkeypatch):
    calls = _replace(monkeypatch, "start_plan_session", {"session_id": "s-9"}, on=route.plan_sessions)
    r = client.post(f"{BASE}/plan-1/sessions/2/start", json={"user_id": ME})
    assert (r.status_code, r.json()) == (200, {"session_id": "s-9"})
    ((user_id, plan_id, index, _request), _), = calls
    assert (user_id, plan_id, index) == (ME, "plan-1", 2)


def test_every_plan_call_but_the_list_passes_the_students_day(monkeypatch):
    """Review finding 4: `tz_offset_min` (JS getTimezoneOffset) rides the
    options' query and each write's body; 0 when not sent."""
    answer = {"targets": [], "default_index": 0, "session_counts": [4],
              "defaults": {"session_count": 4, "check_in": True, "practice_exam": False}}
    options = _replace(monkeypatch, "options", answer)
    client.get(f"{BASE}/options", params={"user_id": ME, "course_id": COURSE, "tz_offset_min": 300})
    client.get(f"{BASE}/options", params={"user_id": ME, "course_id": COURSE})
    assert [kw for _, kw in options] == [{"tz_offset_min": 300}, {"tz_offset_min": 0}]
    for name, method, path, body in [
        ("preview", "POST", f"{BASE}/preview", DRAFT),
        ("create", "POST", BASE, DRAFT),
        ("patch", "PATCH", f"{BASE}/plan-1", {"note": "x"}),
    ]:
        calls = _replace(monkeypatch, name, PLAN)
        client.request(method, path, json={"user_id": ME, **body, "tz_offset_min": -540})
        assert calls[0][1] == {"tz_offset_min": -540}, name
    start = _replace(monkeypatch, "start_plan_session", {"session_id": "s-9"}, on=route.plan_sessions)
    r = client.post(f"{BASE}/plan-1/sessions/2/start", json={"user_id": ME, "tz_offset_min": 300})
    assert r.status_code == 200 and len(start) == 1


@pytest.mark.parametrize("body", [
    {**DRAFT, "session_count": 9},
    {**DRAFT, "note": "x" * 501},
    {**DRAFT, "dates": ["2025-12-03", "2025-12-02"]},
    {**DRAFT, "target": {"kind": "custom"}, "concept_ids": []},
    {**DRAFT, "target": {"kind": "exam"}},
])
def test_a_malformed_draft_never_reaches_the_package(monkeypatch, body):
    calls = _replace(monkeypatch, "create", PLAN)
    assert client.post(BASE, json={"user_id": ME, **body}).status_code == 422
    assert calls == []


# ── The caller ──────────────────────────────────────────────────────────────


def _forbid_others(monkeypatch) -> list:
    """`require_self` that admits only ME."""
    checked: list = []

    def require_self(user_id, request, **_kw):
        checked.append(user_id)
        if user_id != ME:
            raise HTTPException(403, "Forbidden: not your account")

    monkeypatch.setattr(route, "require_self", require_self)
    return checked


@pytest.mark.parametrize("method, path, name, body", [
    ("GET", f"{BASE}?user_id=other", "list_for", None),
    ("GET", f"{BASE}/options?user_id=other&course_id={COURSE}", "options", None),
    ("POST", f"{BASE}/preview", "preview", {"user_id": "other", **DRAFT}),
    ("POST", BASE, "create", {"user_id": "other", **DRAFT}),
    ("GET", f"{BASE}/plan-1?user_id=other", "get", None),
    ("PATCH", f"{BASE}/plan-1", "patch", {"user_id": "other", "note": "x"}),
])
def test_another_students_request_is_refused_first(monkeypatch, method, path, name, body):
    checked = _forbid_others(monkeypatch)
    calls = _replace(monkeypatch, name, PLAN)
    r = client.request(method, path, json=body) if body is not None else client.request(method, path)
    assert r.status_code == 403
    assert checked == ["other"] and calls == []


def test_another_students_start_is_refused_first(monkeypatch):
    _forbid_others(monkeypatch)
    calls = _replace(monkeypatch, "start_plan_session", {"session_id": "s"}, on=route.plan_sessions)
    assert client.post(f"{BASE}/plan-1/sessions/1/start", json={"user_id": "other"}).status_code == 403
    assert calls == []


def test_a_body_without_a_student_is_the_sessions_student(monkeypatch):
    checked = _forbid_others(monkeypatch)
    monkeypatch.setattr(route, "get_session_user_id", lambda request, **_kw: ME)
    calls = _replace(monkeypatch, "start_plan_session", {"session_id": "s"}, on=route.plan_sessions)
    assert client.post(f"{BASE}/plan-1/sessions/1/start", json={}).status_code == 200
    assert checked == [ME] and calls[0][0][0] == ME


def test_reads_need_the_student():
    assert client.get(BASE).status_code == 422
    assert client.get(f"{BASE}/plan-1").status_code == 422


# ── Domain errors ───────────────────────────────────────────────────────────


@pytest.mark.parametrize("error, status, detail", [
    (PlanNotFound(), 404, "Plan not found"),
    (PlanActive(), 409, "plan_active"),
    (PlanInvalid("A concept you picked is not in this course."), 422, "A concept you picked is not in this course."),
    (PlanEnded(), 409, "plan_ended"),
    (PlanSessionLocked(), 409, "plan_session_locked"),
])
def test_each_domain_error_answers_its_status_and_detail(monkeypatch, error, status, detail):
    for name, method, path, body in [
        ("create", "POST", BASE, {"user_id": ME, **DRAFT}),
        ("patch", "PATCH", f"{BASE}/plan-1", {"user_id": ME, "note": "x"}),
        ("get", "GET", f"{BASE}/plan-1?user_id={ME}", None),
    ]:
        _replace(monkeypatch, name, error=error)
        r = client.request(method, path, json=body) if body is not None else client.request(method, path)
        assert (r.status_code, r.json()["detail"]) == (status, detail), name
    _replace(monkeypatch, "start_plan_session", error=error, on=route.plan_sessions)
    r = client.post(f"{BASE}/plan-1/sessions/3/start", json={"user_id": ME})
    assert (r.status_code, r.json()["detail"]) == (status, detail)


def test_the_plan_budget_answers_429(monkeypatch):
    def over(limit, subject):
        raise HTTPException(429, "You have changed your plans a lot this hour. Try again in 5 minutes.",
                            headers={"Retry-After": "300"})

    monkeypatch.setattr(service, "enforce_abuse_limit", over)
    r = client.post(f"{BASE}/preview", json={"user_id": ME, **DRAFT})
    assert r.status_code == 429 and r.headers["Retry-After"] == "300"


# ── The wire: field for field types.ts ──────────────────────────────────────

ORDER = ["c-bigo", "c-stack", "c-rec"]
NAMES = {"c-bigo": "Big-O", "c-stack": "The call stack", "c-rec": "Recursion"}


@pytest.fixture
def course(monkeypatch):
    """A course graph and syllabus under the real service (reads replaced)."""
    g = CourseGraph(order=ORDER, names=NAMES, edges=[("c-stack", "c-rec")])
    monkeypatch.setattr(plan_beliefs, "course_graph", lambda u, c, *, edges=True: g)
    monkeypatch.setattr(plan_beliefs, "beliefs", lambda u, ids: {n: (0.5 if n == "c-rec" else None) for n in ids})
    row = {"id": "exam-mid1", "title": "Midterm 1", "due_date": "2099-12-10", "assignment_type": "exam"}
    monkeypatch.setattr(plan_options, "enrollment_id", lambda u, c: "enr-1")
    monkeypatch.setattr(plan_options, "_upcoming_rows", lambda e, today: [row])
    monkeypatch.setattr(plan_options, "_one_row", lambda e, ref: row if ref == row["id"] else None)
    monkeypatch.setattr(plan_options, "concept_links", lambda u, c, e, g: {"exam-mid1": ["c-rec"]})
    monkeypatch.setattr(service, "_charge", lambda user_id: None)


def test_options_carry_the_fields_of_PlanOptions(course):
    r = client.get(f"{BASE}/options", params={"user_id": ME, "course_id": COURSE})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == _fields("PlanOptions")
    assert set(body["defaults"]) == {"session_count", "check_in", "practice_exam"}
    assert all(set(t) == _fields("PlanTarget") for t in body["targets"])
    assert [t["kind"] for t in body["targets"]] == ["exam", "course", "custom"]


def test_a_preview_carries_the_fields_of_PlanPreview(course):
    r = client.post(f"{BASE}/preview", json={"user_id": ME, **DRAFT})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == _fields("PlanPreview")
    assert all(set(s) == _fields("PlanSession") for s in body["sessions"])
    assert body["concept_ids"] == ["c-stack", "c-rec"] and body["prerequisite_ids"] == ["c-stack"]
    assert body["readiness_start"] == {"c-stack": None, "c-rec": 0.5}


def test_a_stored_plan_carries_the_fields_of_Plan(course, monkeypatch):
    from services.plans import store

    stored_row = {
        "id": "plan-1", "user_id": ME, "course_id": COURSE, "target_kind": "exam", "target_ref": "exam-mid1",
        "target_title": "Midterm 1", "target_date": "2099-12-10", "status": "active",
        "concept_ids": ["c-stack", "c-rec"], "prerequisite_ids": ["c-stack"], "note": None,
        "session_minutes": 30, "check_in": True, "practice_exam": True,  # a stored column the app no longer reads
        "readiness_start": {"c-stack": None, "c-rec": 0.5}, "readiness_end": None,
        "created_at": "2099-12-01T10:00:00+00:00", "ended_at": None,
    }
    sessions = [{"plan_id": "plan-1", "idx": 1, "kind": "learn", "planned_date": "2099-12-02",
                 "concept_ids": ["c-stack", "c-rec"], "check_in": True, "session_id": None, "finished_at": None}]
    monkeypatch.setattr(store, "get_plan", lambda u, p: store._wire(stored_row, sessions))
    r = client.get(f"{BASE}/plan-1", params={"user_id": ME})
    assert r.status_code == 200
    body = r.json()
    assert set(body) == _fields("Plan") and "session_minutes" not in body
    assert "est_minutes" not in body["sessions"][0]  # no session is timed
    assert set(body["target"]) == _fields("PlanTarget")
    assert all(set(s) == _fields("PlanSession") for s in body["sessions"])
    monkeypatch.setattr(store, "list_plans", lambda u, c: [store._wire(stored_row, sessions)])
    listed = client.get(BASE, params={"user_id": ME}).json()
    assert set(listed) == _fields("PlanList") and listed["plans"] == [body]


def test_a_started_session_carries_the_fields_of_PlanSessionStart(monkeypatch):
    _replace(monkeypatch, "start_plan_session", {"session_id": "s-1"}, on=route.plan_sessions)
    body = client.post(f"{BASE}/plan-1/sessions/1/start", json={"user_id": ME}).json()
    assert set(body) == _fields("PlanSessionStart")


def test_the_routes_are_mounted_where_the_client_calls_them():
    paths = {(m, r.path) for r in app.routes for m in getattr(r, "methods", ()) if r.path.startswith(BASE)}
    if not paths:  # FastAPI 0.138+: included routers are not flattened
        from tests.cross_user_matrix import iter_api_routes

        paths = {(r.method, r.path) for r in iter_api_routes(app.routes) if r.path.startswith(BASE)}
    assert paths >= {
        ("GET", BASE), ("POST", BASE), ("GET", f"{BASE}/options"), ("POST", f"{BASE}/preview"),
        ("GET", f"{BASE}/{{plan_id}}"), ("PATCH", f"{BASE}/{{plan_id}}"),
        ("POST", f"{BASE}/{{plan_id}}/sessions/{{index}}/start"),
    }
