"""The Practice-from-your-files library reads (spec §6.8).

What this must hold is ownership: a student lists and reads only their own
sets, the practice counted against a set is only theirs, and a swapped
`user_id` is refused by the real guard before a service runs. The reads are
exercised against a small in-memory stand-in for the tables, because the
rules live in the filters each read sends.
"""
from __future__ import annotations

import asyncio

import pytest
from fastapi.testclient import TestClient

from services.quiz_v2 import store, wire

SELF = "user_me"
OTHER = "user_someone_else"


class FakeTable:
    def __init__(self, rows):
        self.rows = rows

    def select(self, cols="*", filters=None, order=None, limit=None, **kw):
        out = list(self.rows)
        for key, cond in (filters or {}).items():
            op, _, value = str(cond).partition(".")
            if op == "eq":
                out = [r for r in out if str(r.get(key)).lower() == value.lower()]
            elif op == "in":
                wanted = set(value.strip("()").split(","))
                out = [r for r in out if str(r.get(key)) in wanted]
        if order and order.startswith("created_at"):
            out.sort(key=lambda r: str(r.get("created_at")), reverse=True)
        elif order:
            out.sort(key=lambda r: str(r.get(order)))
        return out[:limit] if limit else out


@pytest.fixture
def tables(monkeypatch):
    data = {
        "quiz_v2_source_sets": [
            {"id": "s1", "user_id": SELF, "kind": "exam", "status": "ready",
             "course_id": "c1", "document_ids": ["d1"], "created_at": "2026-11-24"},
            {"id": "s2", "user_id": SELF, "kind": "homework", "status": "ready",
             "course_id": "c1", "document_ids": ["d2"], "created_at": "2026-11-27"},
            {"id": "x1", "user_id": OTHER, "kind": "exam", "status": "ready",
             "course_id": "c1", "document_ids": ["dx"], "created_at": "2026-11-28"},
        ],
        "quiz_v2_blueprints": [
            {"id": "b1", "set_id": "s1", "points": 4, "include": True},
            {"id": "b2", "set_id": "s1", "points": 6, "include": False},
            {"id": "b3", "set_id": "s2", "points": None, "include": True},
            {"id": "bx", "set_id": "x1", "points": 9, "include": True},
        ],
        "documents": [
            {"id": "d1", "user_id": SELF, "file_name": "Midterm 1"},
            {"id": "d2", "user_id": SELF, "file_name": "Homework 4"},
            {"id": "dx", "user_id": OTHER, "file_name": "Their exam"},
        ],
        "quiz_v2_items": [
            {"id": "i1", "session_id": "q1", "blueprint_id": "b1", "is_spare": False},
            {"id": "i2", "session_id": "q1", "blueprint_id": "b2", "is_spare": False},
            {"id": "i3", "session_id": "q2", "blueprint_id": "b1", "is_spare": False},
            {"id": "i9", "session_id": "q1", "blueprint_id": "b1", "is_spare": True},
        ],
        "quiz_v2_sessions": [
            {"id": "q1", "user_id": SELF, "status": "completed", "created_at": "2026-11-24"},
            {"id": "q2", "user_id": SELF, "status": "ready", "created_at": "2026-11-26"},
        ],
        "quiz_v2_item_responses": [
            {"item_id": "i1", "credit": 1, "answered_at": "1"},
            {"item_id": "i2", "credit": 0.5, "answered_at": "2"},
            {"item_id": "i2", "credit": 1, "answered_at": "3"},
        ],
    }
    monkeypatch.setattr(store, "table", lambda name: FakeTable(data[name]))
    # The decorator only matters under the db_user_scope flag; the fake has
    # no scope to resolve.
    return data


def test_a_student_lists_only_their_own_sets_newest_first(tables):
    rows = store.list_source_sets(SELF)
    assert [r["id"] for r in rows] == ["s2", "s1"]


def test_a_set_is_counted_by_its_rows_and_its_ticks(tables):
    s1 = next(r for r in store.list_source_sets(SELF) if r["id"] == "s1")
    assert (s1["question_count"], s1["included_count"], s1["points"]) == (2, 1, 10)


def test_another_students_sets_are_not_in_the_list(tables):
    assert all(r["id"] != "x1" for r in store.list_source_sets(SELF))
    assert [r["id"] for r in store.list_source_sets(OTHER)] == ["x1"]


def test_the_course_narrows_the_list(tables):
    assert store.list_source_sets(SELF, course_id="c2") == []


def test_titles_come_only_from_the_students_own_documents(tables):
    sets = [{"id": "s1", "document_ids": ["d1", "dx"]}]
    got = store.source_set_context(SELF, sets, with_practice=False)
    assert got["s1"]["titles"] == ["Midterm 1"]


def test_practice_counts_what_was_answered_and_earned(tables):
    sets = store.list_source_sets(SELF)
    got = store.source_set_context(SELF, sets)["s1"]["practice"]
    assert [p["session_id"] for p in got] == ["q1", "q2"]
    done, fresh = got
    # i9 is a spare, never served in the main round, so it is not a question.
    assert (done["total"], done["answered"], done["earned"]) == (2, 2, 2.0)
    assert (fresh["total"], fresh["answered"], fresh["earned"]) == (1, 0, 0)
    assert done["status"] == "completed" and fresh["status"] == "ready"


def test_a_set_with_no_practice_has_an_empty_list(tables):
    sets = store.list_source_sets(SELF)
    assert store.source_set_context(SELF, sets)["s2"]["practice"] == []


def test_the_library_is_assembled_for_the_student_asking(tables):
    out = asyncio.run(wire.list_source_sets(user_id=SELF))
    ids = [s["id"] for s in out["sets"]]
    assert ids == ["s2", "s1"]
    s1 = out["sets"][1]
    assert s1["titles"] == ["Midterm 1"] and len(s1["practice"]) == 2


# ── the surface ─────────────────────────────────────────────────────────────


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", "on")
    import main
    import routes.quiz_v2 as route
    from services import auth_guard

    monkeypatch.setattr(auth_guard, "get_session_user_id", lambda request, **kw: SELF)
    monkeypatch.setattr(route, "require_self", auth_guard._real_require_self)
    yield TestClient(main.app)


def test_the_list_route_is_given_the_real_id(client, monkeypatch):
    seen = []

    async def spy(*, user_id, course_id=None):
        seen.append((user_id, course_id))
        return {"sets": []}

    monkeypatch.setattr(wire, "list_source_sets", spy)
    r = client.get(f"/api/quiz/v2/source-sets?user_id={SELF}&course_id=c1")
    assert r.status_code == 200 and r.json() == {"sets": []}
    assert seen == [(SELF, "c1")]


@pytest.mark.parametrize("path", ["/api/quiz/v2/source-sets", "/api/quiz/v2/source-sets/s1"])
def test_a_swapped_id_is_refused_before_anything_is_read(client, monkeypatch, path):
    called = []

    async def spy(*a, **k):
        called.append(1)
        return {}

    monkeypatch.setattr(wire, "list_source_sets", spy)
    monkeypatch.setattr(wire, "get_source_set", spy)
    assert client.get(f"{path}?user_id={OTHER}").status_code == 403
    assert called == []


def test_the_list_route_is_gone_with_the_flag_off(monkeypatch):
    monkeypatch.setenv("SAPLING_FLAG_QUIZ_V2", "off")
    import main

    c = TestClient(main.app)
    assert c.get(f"/api/quiz/v2/source-sets?user_id={SELF}").status_code == 404
