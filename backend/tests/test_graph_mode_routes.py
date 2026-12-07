"""/api/graph-mode: the HTTP surface (routes/graph_mode.py).

The handlers are thin, so what there is to pin is the surface itself: the
whole router 404s with ``graph_mode`` off, every handler checks the caller and
charges the one shared budget before any work, the map is a conditional GET
with a private ETag, and a ``GraphModeError`` becomes its own status.
"""
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import routes.graph_mode as route
import services.graph_mode as graph_mode
from services import abuse_limits

# Mounted alone, as main.py mounts it.
_app = FastAPI()
_app.include_router(route.router, prefix="/api/graph-mode")
client = TestClient(_app)

UID = "user_andres"

MAP = {
    "nodes": [{"id": "n1", "mastery_score": 0.8}, {"id": "n2", "mastery_score": 0.4}],
    "edges": [{"source": "n1", "target": "n2"}],
    "courses": [],
    "exams": [{"id": "e1"}],
    "constants": {},
    "stats": {"mastered": 1, "learning": 1, "struggling": 0},
}

#: (method, path, json body, the package function the handler returns).
ROUTES = [
    ("get", f"/api/graph-mode/{UID}/map", None, "get_map"),
    ("post", f"/api/graph-mode/{UID}/route", {"target_id": "n2"}, "get_route"),
    ("post", f"/api/graph-mode/{UID}/trace", {"concept_id": "n2"}, "get_trace"),
    ("post", f"/api/graph-mode/{UID}/what-if", {"pretend_ids": ["n1"]}, "get_what_if"),
    ("get", f"/api/graph-mode/{UID}/exams/e1/slips", None, "get_exam_slips"),
]


def _call(method, path, body=None, headers=None):
    if method == "get":
        return client.get(path, headers=headers)
    return client.post(path, json=body, headers=headers)


@pytest.fixture
def flag(monkeypatch):
    """`graph_mode` on (the default for these tests); set `.on = False` to
    turn it off."""
    class _Flag:
        on = True

    state = _Flag()
    monkeypatch.setattr(
        "services.feature_flags.flag_on",
        lambda key, uid=None: state.on if key == "graph_mode" else False,
    )
    return state


@pytest.fixture
def budget(monkeypatch):
    spent = AsyncMock()
    monkeypatch.setattr(route, "aenforce_abuse_limit", spent)
    return spent


@pytest.fixture
def answers(monkeypatch):
    """Every package function the handlers call, answering a canned value."""
    fns = {
        "get_map": AsyncMock(side_effect=lambda *a, **k: dict(MAP)),
        "get_route": AsyncMock(return_value={"stops": [], "total_minutes": 0}),
        "get_trace": AsyncMock(return_value={"chain": None}),
        "get_what_if": AsyncMock(return_value={"opens": [], "course_avgs": []}),
        "get_exam_slips": AsyncMock(return_value={"rows": [], "coverage": "course"}),
    }
    for name, fn in fns.items():
        monkeypatch.setattr(graph_mode, name, fn)
    return fns


@pytest.mark.parametrize("method,path,body,_fn", ROUTES)
def test_every_route_404s_with_the_flag_off(flag, budget, answers, method, path, body, _fn):
    flag.on = False
    res = _call(method, path, body)
    assert res.status_code == 404
    # Off means not deployed: no budget spent, no read made.
    budget.assert_not_awaited()
    for fn in answers.values():
        fn.assert_not_awaited()


@pytest.mark.parametrize("method,path,body,fn", ROUTES)
def test_every_route_answers_with_the_flag_on(flag, budget, answers, method, path, body, fn):
    res = _call(method, path, body)
    assert res.status_code == 200
    answers[fn].assert_awaited_once()


@pytest.mark.parametrize("method,path,body,fn", ROUTES)
def test_every_route_checks_the_caller_before_any_work(
    flag, budget, answers, monkeypatch, method, path, body, fn,
):
    seen = []

    def refuse(user_id, request, **_kwargs):
        seen.append(user_id)
        raise HTTPException(status_code=403, detail="Not yours")

    monkeypatch.setattr(route, "require_self", refuse)
    res = _call(method, path, body)
    assert res.status_code == 403
    assert seen == [UID]
    budget.assert_not_awaited()
    answers[fn].assert_not_awaited()


@pytest.mark.parametrize("method,path,body,fn", ROUTES)
def test_every_route_charges_the_shared_budget_before_any_work(
    flag, answers, monkeypatch, method, path, body, fn,
):
    charged = []

    async def refuse(limit, subject):
        charged.append((limit, subject))
        raise HTTPException(status_code=429, detail=limit.detail)

    monkeypatch.setattr(route, "aenforce_abuse_limit", refuse)
    res = _call(method, path, body)
    assert res.status_code == 429
    assert charged == [(abuse_limits.GRAPH_MODE_READ, UID)]
    answers[fn].assert_not_awaited()


def test_the_budget_is_120_a_minute():
    assert abuse_limits.GRAPH_MODE_READ.limit == 120
    assert abuse_limits.GRAPH_MODE_READ.window_sec == 60


def test_the_map_is_a_private_conditional_get(flag, budget, answers):
    first = client.get(f"/api/graph-mode/{UID}/map")
    assert first.status_code == 200
    assert first.json()["nodes"] == MAP["nodes"]
    etag = first.headers["etag"]
    # User-scoped, app-decrypted data: never cacheable at a shared proxy.
    assert "private" in first.headers["cache-control"]
    assert "public" not in first.headers["cache-control"]

    again = client.get(f"/api/graph-mode/{UID}/map", headers={"If-None-Match": etag})
    assert again.status_code == 304
    assert again.content == b""


def test_the_map_etag_changes_when_a_concept_moves_inside_its_tier(flag, budget, answers):
    """No count changes here, and the map on screen still does."""
    first = client.get(f"/api/graph-mode/{UID}/map").headers["etag"]
    changed = dict(MAP, nodes=[MAP["nodes"][0], {"id": "n2", "mastery_score": 0.45}])
    answers["get_map"].side_effect = lambda *a, **k: changed
    res = client.get(f"/api/graph-mode/{UID}/map", headers={"If-None-Match": first})
    assert res.status_code == 200
    assert res.headers["etag"] != first


def test_the_term_is_handed_to_the_package(flag, budget, answers):
    client.get(f"/api/graph-mode/{UID}/map?semester=Fall%202026")
    assert answers["get_map"].await_args.args == (UID, "Fall 2026")
    client.post(f"/api/graph-mode/{UID}/route?semester=Fall%202026", json={"target_id": "n2"})
    assert answers["get_route"].await_args.args == (UID, "n2", "Fall 2026")


@pytest.mark.parametrize("error,status", [
    (graph_mode.ConceptNotFound("n9"), 404),
    (graph_mode.NoRoute("n2"), 404),
    (graph_mode.ExamNotFound("e9"), 404),
    (graph_mode.TooMany("concepts", 25), 422),
    (graph_mode.GraphModeError("No."), 400),
])
def test_a_domain_error_becomes_its_own_status(flag, budget, answers, error, status):
    for name in ("get_route", "get_trace", "get_what_if", "get_exam_slips"):
        answers[name].side_effect = error
    for method, path, body, _fn in ROUTES[1:]:
        res = _call(method, path, body)
        assert res.status_code == status
        assert res.json()["detail"] == error.message


@pytest.mark.parametrize("path,body", [
    (f"/api/graph-mode/{UID}/route", {}),
    (f"/api/graph-mode/{UID}/route", {"target_id": ""}),
    (f"/api/graph-mode/{UID}/trace", {"concept_id": ""}),
])
def test_a_malformed_body_is_refused(flag, budget, answers, path, body):
    assert client.post(path, json=body).status_code == 422
