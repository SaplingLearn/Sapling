"""The /api/quiz/v2 HTTP surface (step 19; spec §7).

Two things this file exists to catch, both of which a service-level test
cannot see because they live entirely in the FastAPI signature:

1. **The handler gets the real student id.** `require_self` validates and
   returns None, so `Depends(require_self)` binds `user_id` to None and
   every handler silently asks the store for nobody's rows. That is a
   whole-surface outage that no unit test of `sessions.py` or `items.py`
   would notice, because they are called directly with a real id.

2. **A swapped `user_id` is refused.** The integration matrix judges this
   too, but only with the flag on and a seeded stack; this keeps the answer
   one `pytest` away.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

SELF = "user_me"
OTHER = "user_someone_else"


@pytest.fixture
def client(monkeypatch):
    """The app with quiz v2 on, a known signed-in student, and the REAL guard.

    `tests/conftest.py::_bypass_session_auth` replaces `require_self` with a
    no-op everywhere in the unit lane, so every route would accept any
    `user_id` and these assertions would be vacuous. It keeps the real one at
    `auth_guard._real_require_self` for exactly this; the session id is
    pinned to one student so a swapped param is genuinely a different person.
    """
    import main
    import routes.quiz_v2 as route
    from services import auth_guard

    monkeypatch.setattr(auth_guard, "get_session_user_id",
                        lambda request, **kw: SELF)
    monkeypatch.setattr(route, "require_self", auth_guard._real_require_self)
    yield TestClient(main.app)


@pytest.fixture
def rendered():
    """`sessions.render` replaced by a spy that records what it was given."""
    from services.quiz_v2 import sessions

    calls: list[str | None] = []

    def spy(session_id, *, user_id):
        calls.append(user_id)
        return {"session": {"id": session_id}, "items": [], "resume_position": None}

    original = sessions.render
    sessions.render = spy
    try:
        yield calls
    finally:
        sessions.render = original


# ── the handler receives the real id ────────────────────────────────────────


def test_the_handler_is_given_the_students_id_not_none(client, rendered):
    """`Depends(require_self)` would bind this to None — the guard still
    fires, but the service then looks up nobody's rows and every route
    answers 404. `self_user` returns the id it validated."""
    r = client.get(f"/api/quiz/v2/sessions/qs_1?user_id={SELF}")
    assert r.status_code == 200
    assert rendered == [SELF]


def test_the_id_is_a_string_the_store_can_filter_on(client, rendered):
    client.get(f"/api/quiz/v2/sessions/qs_1?user_id={SELF}")
    assert rendered and isinstance(rendered[0], str) and rendered[0]


# ── a swapped id is refused before anything runs ────────────────────────────


def test_another_students_id_is_forbidden(client, rendered):
    r = client.get(f"/api/quiz/v2/sessions/qs_1?user_id={OTHER}")
    assert r.status_code == 403


def test_a_forbidden_request_never_reaches_the_service(client, rendered):
    """403 before the body runs, so a swap cannot read a row and then be
    refused on the way out."""
    client.get(f"/api/quiz/v2/sessions/qs_1?user_id={OTHER}")
    assert rendered == []


@pytest.mark.parametrize("path", [
    "/api/quiz/v2/setup",
    "/api/quiz/v2/prefs",
    "/api/quiz/v2/resume",
    "/api/quiz/v2/history",
    "/api/quiz/v2/sessions/qs_1",
    "/api/quiz/v2/sessions/qs_1/events",
    "/api/quiz/v2/sessions/qs_1/items",
    "/api/quiz/v2/sessions/qs_1/hub-delta",
    "/api/quiz/v2/history/qs_1",
])
def test_every_get_refuses_a_swapped_id(client, path):
    """Each route declares the guard for itself; a route added without it
    would answer 200 here."""
    assert client.get(f"{path}?user_id={OTHER}").status_code == 403


@pytest.mark.parametrize("path", [
    "/api/quiz/v2/sessions",
    "/api/quiz/v2/sessions/qs_1/start",
    "/api/quiz/v2/sessions/qs_1/retry",
    "/api/quiz/v2/sessions/qs_1/complete",
    "/api/quiz/v2/sessions/qs_1/abandon",
    "/api/quiz/v2/sessions/qs_1/hub-delta/seen",
    "/api/quiz/v2/items/qi_1/answer",
    "/api/quiz/v2/items/qi_1/hint",
    "/api/quiz/v2/items/qi_1/skip",
    "/api/quiz/v2/items/qi_1/self-assess",
    "/api/quiz/v2/items/qi_1/dialogue",
    "/api/quiz/v2/items/qi_1/report",
    "/api/quiz/v2/source-sets",
])
def test_every_post_refuses_a_swapped_id(client, path):
    assert client.post(f"{path}?user_id={OTHER}", json={}).status_code == 403


def test_the_progress_patch_refuses_a_swapped_id(client):
    assert client.patch(f"/api/quiz/v2/sessions/qs_1/progress?user_id={OTHER}",
                        json={"item_id": "qi_1", "draft": {"text": "a"}}).status_code == 403


def test_the_prefs_patch_refuses_a_swapped_id(client):
    assert client.patch(f"/api/quiz/v2/prefs?user_id={OTHER}",
                        json={"skip_anytime": True}).status_code == 403


def test_config_carries_no_user_data_and_needs_no_id(client):
    """It is the same for every student, so it takes no parameters — the
    client fetches it once and draws the whole type picker from it."""
    r = client.get("/api/quiz/v2/config")
    assert r.status_code == 200
    body = r.json()
    assert len(body["types"]) == 26


# ── a client bug is never a server fault ────────────────────────────────────


@pytest.fixture
def no_item(monkeypatch):
    """No such item, so every route below reaches its own 404 rule."""
    from services.quiz_v2 import store, wire

    monkeypatch.setattr(store, "get_item", lambda *a, **k: None)
    monkeypatch.setattr(wire, "_concept_needs", lambda *a, **k: ([], None))
    return store


@pytest.mark.parametrize("path", [
    "/api/quiz/v2/items/nope/answer",
    "/api/quiz/v2/items/nope/dialogue",
    "/api/quiz/v2/items/nope/hint",
    "/api/quiz/v2/items/nope/report",
])
def test_a_post_with_no_body_is_not_a_500(client, no_item, path):
    """`await request.json()` raises JSONDecodeError on an empty body, which
    is an unhandled exception and a 500 — a client bug reported as a server
    fault. Every body on this router goes through `_body`, so the handler
    reaches its own rule instead: here, an item that does not exist."""
    r = client.post(f"{path}?user_id={SELF}")
    assert r.status_code == 404, r.text


@pytest.mark.parametrize("path", [
    "/api/quiz/v2/items/nope/answer",
    "/api/quiz/v2/items/nope/dialogue",
])
def test_a_post_with_an_unparseable_body_is_not_a_500(client, no_item, path):
    r = client.post(f"{path}?user_id={SELF}", content=b"{not json",
                    headers={"Content-Type": "application/json"})
    assert r.status_code == 404, r.text


def test_setup_takes_its_concepts_from_the_query_string(client, no_item):
    """A bare `list[str]` is read from the BODY by FastAPI, and a GET has
    none — the route answered 422 to every caller that named a concept."""
    r = client.get(
        f"/api/quiz/v2/setup?user_id={SELF}&course_id=c1"
        "&concepts=n1&concepts=n2"
    )
    assert r.status_code == 200, r.text


def test_setup_reads_the_entry_point_as_from(client, no_item):
    """Spec §7's query string is `?from=hub|guide|tree|…`; `from` is a
    Python keyword, so the parameter needs the alias."""
    r = client.get(f"/api/quiz/v2/setup?user_id={SELF}&from=hub")
    assert r.status_code == 200
    assert r.json()["entry"] == "hub"


# ── create first, then follow (handoff §10.3) ───────────────────────────────


def test_creating_a_quiz_answers_with_its_id_not_a_stream(client, monkeypatch):
    """The student is on their session's page before a question exists; the
    writing is followed on `/events`, so a reload does not lose it."""
    from services.quiz_v2 import wire

    seen = {}

    async def create(*, user_id, body):
        seen.update(user_id=user_id, body=body)
        return {"session_id": "qs_new", "wanted": 12}

    monkeypatch.setattr(wire, "create", create)
    r = client.post(f"/api/quiz/v2/sessions?user_id={SELF}",
                    json={"course_id": "c1", "length": "standard"})
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/json")
    assert r.json() == {"session_id": "qs_new", "wanted": 12}
    assert seen == {"user_id": SELF,
                    "body": {"course_id": "c1", "length": "standard"}}


def test_a_generation_is_followed_as_json_frames(client, monkeypatch):
    """One JSON object per `data:` line, the event name inside it — the
    shape the client's one parser reads."""
    import json

    from services.quiz_v2 import wire

    async def frames():
        yield {"event": "status", "step": "read", "detail": "4 passages"}
        yield {"event": "question_ready", "item_id": "qi_1", "position": 0,
               "ready": 1, "wanted": 5}
        yield {"event": "ready", "session_id": "qs_1", "items": 5, "short": False}

    async def events(session_id, *, user_id):
        return frames()

    monkeypatch.setattr(wire, "events", events)
    r = client.get(f"/api/quiz/v2/sessions/qs_1/events?user_id={SELF}")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    assert "no-transform" in r.headers["cache-control"]
    data = [json.loads(line[len("data: "):]) for line in r.text.splitlines()
            if line.startswith("data: ")]
    assert [f["event"] for f in data] == ["status", "question_ready", "ready"]


def test_someone_elses_generation_is_a_404_not_an_open_stream(client, monkeypatch):
    """The stream used to open with 200 and say "not found" in its first
    frame. Nothing leaked, but every other route answers 404 for a session
    that is not the caller's, and the cross-user matrix reads the status."""
    from services.quiz_v2 import store

    monkeypatch.setattr(store, "get_session", lambda session_id, *, user_id: None)
    r = client.get(f"/api/quiz/v2/sessions/qs_theirs/events?user_id={SELF}")
    assert r.status_code == 404
    assert not r.headers["content-type"].startswith("text/event-stream")


def test_the_items_written_so_far_carry_no_key(client, monkeypatch):
    from services.quiz_v2 import sessions, store

    monkeypatch.setattr(sessions, "_require", lambda *a, **k: {"id": "qs_1"})
    monkeypatch.setattr(
        store, "session_items",
        lambda session_id: [{"id": "qi_1", "position": 0, "payload": {}}])
    r = client.get(f"/api/quiz/v2/sessions/qs_1/items?user_id={SELF}")
    assert r.status_code == 200
    assert r.json() == {"items": [{"id": "qi_1", "position": 0, "payload": {}}]}


# ── history ─────────────────────────────────────────────────────────────────


def test_history_is_asked_for_the_signed_in_student(client, monkeypatch):
    """The list is scoped by the id the guard validated, and what the
    service answers is what the route sends: no session column is added on
    the way out."""
    from services.quiz_v2 import wire

    asked: list[dict] = []
    row = {"id": "qs_1", "course_id": "c1", "completed_at": "2026-12-06T10:20:00+00:00",
           "questions": 5, "answered": 4, "correct": 3, "concepts": []}

    async def history(*, user_id, course_id, limit):
        asked.append({"user_id": user_id, "course_id": course_id, "limit": limit})
        return {"sessions": [row]}

    monkeypatch.setattr(wire, "history", history)
    r = client.get(f"/api/quiz/v2/history?user_id={SELF}&course_id=c1&limit=5")
    assert r.status_code == 200
    assert asked == [{"user_id": SELF, "course_id": "c1", "limit": 5}]
    assert r.json() == {"sessions": [row]}


def test_history_for_another_student_never_reaches_the_service(client, monkeypatch):
    from services.quiz_v2 import wire

    async def history(**_kw):
        raise AssertionError("the list was read for a student who did not ask")

    monkeypatch.setattr(wire, "history", history)
    assert client.get(f"/api/quiz/v2/history?user_id={OTHER}").status_code == 403


def test_history_lists_only_the_callers_finished_sessions(client, monkeypatch):
    """End to end through the real service, over a table holding two
    students' sessions: the caller's finished ones, and no sealed column."""
    import services.graph_service as graph
    from services.quiz_v2 import store

    def session(session_id, user, status, completed_at):
        return {"id": session_id, "user_id": user, "course_id": "c1", "status": status,
                "plan_json": "enc2:0:sealed", "completed_at": completed_at,
                "hub_delta_json": None}

    rows = [
        session("qs_mine", SELF, store.COMPLETED, "2026-12-06T10:20:00+00:00"),
        session("qs_open", SELF, store.IN_PROGRESS, None),
        session("qs_theirs", OTHER, store.COMPLETED, "2026-12-07T10:20:00+00:00"),
    ]

    class Table:
        def select(self, columns, *, filters, order, limit):
            owner = filters["user_id"].removeprefix("eq.")
            status = filters["status"].removeprefix("eq.")
            return [{c: r.get(c) for c in columns.split(",")} for r in rows
                    if r["user_id"] == owner and r["status"] == status]

    monkeypatch.setattr(store, "table", lambda name: Table())
    monkeypatch.setattr(graph, "get_graph", lambda user_id: {"nodes": []})
    r = client.get(f"/api/quiz/v2/history?user_id={SELF}")
    assert r.status_code == 200
    body = r.json()["sessions"]
    assert [s["id"] for s in body] == ["qs_mine"]
    assert "plan_json" not in body[0] and "user_id" not in body[0]
