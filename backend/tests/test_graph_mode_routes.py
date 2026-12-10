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
    "plan": [],
    "constants": {},
    "stats": {"mastered": 1, "learning": 1, "struggling": 0},
}

PLAN = f"/api/graph-mode/{UID}/plan"

#: (method, path, json body, the package function the handler returns).
ROUTES = [
    ("get", f"/api/graph-mode/{UID}/map", None, "get_map"),
    ("post", f"/api/graph-mode/{UID}/route", {"target_id": "n2"}, "get_route"),
    ("post", f"/api/graph-mode/{UID}/trace", {"concept_id": "n2"}, "get_trace"),
    ("post", f"/api/graph-mode/{UID}/what-if", {"pretend_ids": ["n1"]}, "get_what_if"),
    ("get", f"/api/graph-mode/{UID}/exams/e1/slips", None, "get_exam_slips"),
    ("get", PLAN, None, "get_plan"),
    ("post", PLAN, {"node_ids": ["n1", "n2"], "source": "what_if"}, "add_to_plan"),
    ("delete", PLAN, {"node_ids": ["n1"]}, "remove_from_plan"),
]

#: The package functions that can refuse a request (a `GraphModeError`); the
#: map and the plan read answer whatever the student has.
REFUSING = [r for r in ROUTES if r[3] not in ("get_map", "get_plan")]


def _call(method, path, body=None, headers=None):
    if method == "get":
        return client.get(path, headers=headers)
    # `request`, not `post`/`delete`: the plan's DELETE carries a body.
    return client.request(method.upper(), path, json=body, headers=headers)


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
        "get_plan": AsyncMock(return_value={"items": []}),
        "add_to_plan": AsyncMock(return_value={"added": ["n2"], "already": ["n1"]}),
        "remove_from_plan": AsyncMock(return_value={"items": []}),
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


#: Every route, /events included, as (method, path, body).
_ALL = [(m, p, b) for m, p, b, _ in ROUTES] + [
    ("post", f"/api/graph-mode/{UID}/events", {"event": "lens", "lens": "exam"}),
]


@pytest.mark.parametrize("on", [False, True])
@pytest.mark.parametrize("method,path,body", _ALL)
def test_a_user_id_swap_is_403_whatever_the_flag(flag, budget, answers, monkeypatch, on, method, path, body):
    """Another student's id answers require_self's 403 like every self route
    (tests/cross_user_matrix.py), not the flag's 404, and nothing is read."""
    flag.on = on
    monkeypatch.setattr(route, "get_session_user_id", lambda request, **_k: "user_someone_else")
    refused = []

    def require_self(user_id, request, **_kwargs):
        # require_self's answer to that session (conftest stubs the real one).
        refused.append(user_id)
        raise HTTPException(status_code=403, detail="Forbidden: not your account")

    monkeypatch.setattr(route, "require_self", require_self)
    res = _call(method, path, body)
    assert res.status_code == 403
    assert refused == [UID]  # by the router's swap check, before the flag
    budget.assert_not_awaited()
    for fn in answers.values():
        fn.assert_not_awaited()


@pytest.mark.parametrize("method,path,body", _ALL)
def test_the_callers_own_id_still_404s_with_the_flag_off(flag, budget, answers, monkeypatch, method, path, body):
    flag.on = False
    monkeypatch.setattr(route, "get_session_user_id", lambda request, **_k: UID)
    res = _call(method, path, body)
    assert res.status_code == 404
    budget.assert_not_awaited()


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

    # Revalidated every time: the map is re-read right after the student's own
    # change (Plan these), so the browser must never answer from a fresh copy.
    assert first.headers["cache-control"] == "private, no-cache"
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


def test_the_map_etag_changes_when_the_plan_does(flag, budget, answers):
    """"Plan these" changes no concept, and the map on screen still does."""
    first = client.get(f"/api/graph-mode/{UID}/map").headers["etag"]
    item = {"node_id": "n2", "source": "what_if", "added_at": "2026-12-01T12:00:00+00:00"}
    changed = dict(MAP, plan=[item])
    answers["get_map"].side_effect = lambda *a, **k: changed
    res = client.get(f"/api/graph-mode/{UID}/map", headers={"If-None-Match": first})
    assert res.status_code == 200
    assert res.headers["etag"] != first
    assert res.json()["plan"] == [item]


def test_the_map_etag_changes_at_utc_midnight(flag, budget, answers, monkeypatch):
    """Day-relative text ("Not studied in 25 days") moves with the date alone,
    so yesterday's ETag must not earn a 304 today."""
    from datetime import datetime as real_datetime, timezone

    class _Clock(real_datetime):
        day = 9

        @classmethod
        def now(cls, tz=None):
            return real_datetime(2026, 12, cls.day, 23, 59, tzinfo=timezone.utc)

    monkeypatch.setattr(route, "datetime", _Clock)
    first = client.get(f"/api/graph-mode/{UID}/map").headers["etag"]
    assert client.get(f"/api/graph-mode/{UID}/map", headers={"If-None-Match": first}).status_code == 304
    _Clock.day = 10
    res = client.get(f"/api/graph-mode/{UID}/map", headers={"If-None-Match": first})
    assert res.status_code == 200
    assert res.headers["etag"] != first


@pytest.mark.parametrize("method,path,field,cap", [
    ("post", f"/api/graph-mode/{UID}/what-if", "pretend_ids", graph_mode.MAX_PRETEND_IDS),
    ("post", PLAN, "node_ids", graph_mode.MAX_PLAN_IDS),
    ("delete", PLAN, "node_ids", graph_mode.MAX_PLAN_IDS),
])
def test_an_oversized_id_list_is_refused_at_parse_time(flag, budget, answers, method, path, field, cap):
    """The package's TooMany cap, held by the request model too: one id over
    it is a 422 before the package (or the budget) is reached."""
    body = {field: [f"n{i}" for i in range(cap + 1)]}
    if path == PLAN and method == "post":
        body["source"] = "what_if"
    res = _call(method, path, body)
    assert res.status_code == 422, res.text
    for fn in answers.values():
        fn.assert_not_awaited()
    at_cap = dict(body, **{field: body[field][:cap]})
    assert _call(method, path, at_cap).status_code == 200


def test_the_term_is_handed_to_the_package(flag, budget, answers):
    client.get(f"/api/graph-mode/{UID}/map?semester=Fall%202026")
    assert answers["get_map"].await_args.args == (UID, "Fall 2026")
    client.post(f"/api/graph-mode/{UID}/route?semester=Fall%202026", json={"target_id": "n2"})
    assert answers["get_route"].await_args.args == (UID, "n2", "Fall 2026")


def test_the_plan_routes_hand_the_request_to_the_package(flag, budget, answers):
    assert client.get(PLAN).json() == {"items": []}
    assert answers["get_plan"].await_args.args == (UID,)

    added = client.post(PLAN, json={"node_ids": ["n1", "n2"], "source": "route"})
    assert added.json() == {"added": ["n2"], "already": ["n1"]}
    assert answers["add_to_plan"].await_args.args == (UID, ["n1", "n2"], "route")

    removed = client.request("DELETE", PLAN, json={"node_ids": ["n1"]})
    assert removed.json() == {"items": []}
    assert answers["remove_from_plan"].await_args.args == (UID, ["n1"])


@pytest.mark.parametrize("source", ["what_if", "ready", "route"])
def test_a_plan_item_may_come_from_each_of_the_three_tools(flag, budget, answers, source):
    res = client.post(PLAN, json={"node_ids": ["n1"], "source": source})
    assert res.status_code == 200
    assert answers["add_to_plan"].await_args.args[2] == source


@pytest.mark.parametrize("error,status", [
    (graph_mode.ConceptNotFound("n9"), 404),
    (graph_mode.NoRoute("n2"), 404),
    (graph_mode.ExamNotFound("e9"), 404),
    (graph_mode.TooMany("concepts", 25), 422),
    (graph_mode.GraphModeError("No."), 400),
])
def test_a_domain_error_becomes_its_own_status(flag, budget, answers, error, status):
    assert len(REFUSING) == 6
    for method, path, body, fn in REFUSING:
        answers[fn].side_effect = error
        res = _call(method, path, body)
        assert res.status_code == status
        assert res.json()["detail"] == error.message


@pytest.mark.parametrize("method,path,body", [
    ("post", f"/api/graph-mode/{UID}/route", {}),
    ("post", f"/api/graph-mode/{UID}/route", {"target_id": ""}),
    ("post", f"/api/graph-mode/{UID}/trace", {"concept_id": ""}),
    # The plan: ids are required, and `source` is one of the three tools.
    ("post", PLAN, {}),
    ("post", PLAN, {"node_ids": ["n1"]}),
    ("post", PLAN, {"source": "ready"}),
    ("post", PLAN, {"node_ids": [], "source": "ready"}),
    ("post", PLAN, {"node_ids": "n1", "source": "ready"}),
    ("post", PLAN, {"node_ids": ["n1"], "source": "lasso"}),
    ("post", PLAN, {"node_ids": ["n1"], "source": ""}),
    ("delete", PLAN, None),
    ("delete", PLAN, {}),
    ("delete", PLAN, {"node_ids": []}),
])
def test_a_malformed_body_is_refused(flag, budget, answers, method, path, body):
    assert _call(method, path, body).status_code == 422
    for fn in answers.values():
        fn.assert_not_awaited()


# ── usage events (spec 8.8) ─────────────────────────────────────────────────


def test_usage_events_carry_counts_and_enums_only(monkeypatch):
    from services import events_service
    from services.graph_mode import usage

    seen: list[tuple[str, dict]] = []
    monkeypatch.setattr(
        events_service, "log_event",
        lambda event_type, **kw: seen.append((event_type, kw)),
    )
    usage.record_action("user_1", "route", 3)
    usage.record_clov_asked("user_1", "concept", 1)
    usage.record_opened("user_1", 13, 4)
    usage.record_lens("user_1", "exam")

    assert [(e, kw["category"], kw["user_id"], kw["payload"]) for e, kw in seen] == [
        ("graph_mode.action", "usage", "user_1", {"kind": "route", "count": 3}),
        ("graph_mode.clov_asked", "usage", "user_1", {"kind": "concept", "count": 1}),
        ("graph_mode.opened", "usage", "user_1", {"concepts": 13, "courses": 4}),
        ("graph_mode.lens", "usage", "user_1", {"lens": "exam"}),
    ]
    assert {e for e, _ in seen} <= events_service.EVENT_TAXONOMY


# ── POST /events: what only the browser knows happened (spec 8.8) ───────────

EVENTS = f"/api/graph-mode/{UID}/events"


@pytest.fixture
def logged(monkeypatch):
    from services import events_service

    seen: list[tuple[str, dict]] = []
    monkeypatch.setattr(
        events_service, "log_event",
        lambda event_type, **kw: seen.append((event_type, kw["payload"])),
    )
    return seen


@pytest.mark.parametrize("body,event", [
    ({"event": "opened", "concepts": 13, "courses": 4}, ("graph_mode.opened", {"concepts": 13, "courses": 4})),
    ({"event": "lens", "lens": "bridges"}, ("graph_mode.lens", {"lens": "bridges"})),
    ({"event": "lasso", "count": 3}, ("graph_mode.action", {"kind": "lasso", "count": 3})),
])
def test_a_browser_event_is_logged_as_its_usage_event(flag, budget, logged, body, event):
    res = client.post(EVENTS, json=body)
    assert res.status_code == 200 and res.json() == {"ok": True}
    assert logged == [event]
    budget.assert_awaited_once_with(abuse_limits.GRAPH_MODE_READ, UID)


@pytest.mark.parametrize("body", [
    {},
    {"event": "closed"},
    {"event": "lens", "lens": "week"},
    {"event": "lens"},
    {"event": "opened", "concepts": -1, "courses": 1},
    {"event": "opened", "concepts": 10**9, "courses": 1},
    {"event": "opened", "concepts": 3},
    {"event": "lasso", "count": 1},
    {"event": "lasso", "count": 7},
    # Never a name, an id or text: an event is its enum and its counts.
    {"event": "lasso", "count": "three"},
])
def test_a_browser_event_outside_the_enum_or_its_bounds_is_refused(flag, budget, logged, body):
    assert client.post(EVENTS, json=body).status_code == 422
    assert logged == []


def test_the_events_route_is_behind_the_flag_and_the_caller_check(flag, budget, logged, monkeypatch):
    def refuse(user_id, request, **_kwargs):
        raise HTTPException(status_code=403, detail="Not yours")

    monkeypatch.setattr(route, "require_self", refuse)
    assert client.post(EVENTS, json={"event": "lens", "lens": "ready"}).status_code == 403
    flag.on = False
    assert client.post(EVENTS, json={"event": "lens", "lens": "ready"}).status_code == 404
    assert logged == []
    budget.assert_not_awaited()
