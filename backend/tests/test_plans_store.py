"""`services/plans/store.py` against an in-memory PostgREST stand-in.

The stand-in holds `plans`, `plan_sessions` and `sessions`, honours the
filters the store sends (`eq.`, `in.(…)`, `not.in.(…)`, `is.null`), its order
and limit, and plays the two constraints the store leans on: the partial
unique index "one active plan per (student, course)" (a 409 with SQLSTATE
23505, as PostgREST answers it) and the (plan_id, idx) primary key the
upsert resolves on.
"""
from __future__ import annotations

import csv
import io
import itertools
from datetime import date, datetime, timezone

import httpx
import pytest

from models.plans import Plan
from services import encryption
from services.plans import store
from services.plans.errors import PlanActive, PlanEnded, PlanInvalid, PlanNotFound, PlanSessionLocked

ME, OTHER = "user_plans_me", "user_plans_other"
BIO, CS = "course-bio", "course-cs"


# ── A tiny PostgREST stand-in ───────────────────────────────────────────────


def _in_values(arg: str) -> set[str]:
    inner = arg[arg.index("(") + 1:-1]
    return set(next(csv.reader(io.StringIO(inner), quotechar='"', escapechar="\\")))


def _matches(row: dict, filters: dict | None) -> bool:
    for col, cond in (filters or {}).items():
        value = row.get(col)
        text = None if value is None else str(value)
        if cond == "is.null":
            ok = value is None
        elif cond.startswith("eq."):
            ok = text == cond[3:]
        elif cond.startswith("in.("):
            ok = text in _in_values(cond)
        elif cond.startswith("not.in.("):
            ok = text not in _in_values(cond)
        else:
            raise AssertionError(f"filter {col}={cond} not modelled")
        if not ok:
            return False
    return True


def _conflict() -> httpx.HTTPStatusError:
    req = httpx.Request("POST", "http://fake/plans")
    resp = httpx.Response(409, json={"code": "23505", "message": "duplicate key"}, request=req)
    return httpx.HTTPStatusError("409", request=req, response=resp)


class FakeDB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {"plans": [], "plan_sessions": [], "sessions": []}
        self.reads: list[str] = []
        self.fail_insert: set[str] = set()
        self._clock = itertools.count(1)

    def _stamp(self) -> str:
        return datetime(2026, 12, 1, 0, 0, next(self._clock), tzinfo=timezone.utc).isoformat()

    def _check_one_active(self, name: str) -> None:
        if name == "plan_sessions":  # the (plan_id, idx) primary key
            keys = [(r["plan_id"], r["idx"]) for r in self.rows["plan_sessions"]]
            if len(keys) != len(set(keys)):
                raise _conflict()
            return
        if name != "plans":
            return
        active = [(r["user_id"], r["course_id"]) for r in self.rows["plans"] if r.get("status") == "active"]
        if len(active) != len(set(active)):
            raise _conflict()

    def table(self, name: str) -> "FakeTable":
        return FakeTable(self, name)


class FakeTable:
    def __init__(self, db: FakeDB, name: str):
        self.db, self.name = db, name

    @property
    def rows(self) -> list[dict]:
        return self.db.rows.setdefault(self.name, [])

    def select(self, columns="*", filters=None, order=None, limit=None, offset=None, **_):
        self.db.reads.append(self.name)
        rows = [dict(r) for r in self.rows if _matches(r, filters)]
        for part in reversed((order or "").split(",")):
            if part:
                col, _, direction = part.partition(".")
                rows.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=direction == "desc")
        rows = rows[offset or 0:]
        rows = rows[:limit] if limit else rows
        if columns == "*":
            return rows
        return [{c: r.get(c) for c in columns.split(",")} for r in rows]

    def select_with_count(self, columns="*", filters=None, order=None, limit=None, offset=None, **_):
        rows = self.select(columns, filters, order, limit, offset)
        return rows, len([r for r in self.rows if _matches(r, filters)])

    def insert(self, data):
        if self.name in self.db.fail_insert:
            raise RuntimeError("PostgREST down")
        out = []
        for row in data if isinstance(data, list) else [data]:
            row = dict(row)
            if self.name == "plans":
                row = {"status": "active", "prerequisite_ids": [], "readiness_start": {},
                       "readiness_end": None, "ended_at": None, "created_at": self.db._stamp(), **row}
            if self.name == "plan_sessions":
                row = {"session_id": None, "finished_at": None, **row}
            self.rows.append(row)
            out.append(row)
        try:
            self.db._check_one_active(self.name)
        except httpx.HTTPStatusError:
            for row in out:
                self.rows.remove(row)
            raise
        return [dict(r) for r in out]

    def update(self, data, filters, *, prefer_return_minimal=False):
        hit = [r for r in self.rows if _matches(r, filters)]
        before = [dict(r) for r in hit]
        for r in hit:
            r.update(data)
        try:
            self.db._check_one_active(self.name)
        except httpx.HTTPStatusError:
            for r, old in zip(hit, before, strict=True):
                r.clear()
                r.update(old)
            raise
        return [] if prefer_return_minimal else [dict(r) for r in hit]

    def upsert(self, data, on_conflict="id", *, ignore_duplicates=False, columns=None):
        keys = on_conflict.split(",")
        out = []
        for row in data if isinstance(data, list) else [data]:
            held = next((r for r in self.rows if all(r.get(k) == row.get(k) for k in keys)), None)
            if held is None:
                held = {"session_id": None, "finished_at": None, **row}
                self.rows.append(held)
            else:
                held.update(row)
            out.append(dict(held))
        return out

    def delete(self, filters):
        gone = [r for r in self.rows if _matches(r, filters)]
        self.db.rows[self.name] = [r for r in self.rows if r not in gone]
        if self.name == "plans":  # ON DELETE CASCADE
            ids = {r["id"] for r in gone}
            self.db.rows["plan_sessions"] = [
                s for s in self.db.rows["plan_sessions"] if s["plan_id"] not in ids]
        return [dict(r) for r in gone]


@pytest.fixture
def db(monkeypatch):
    fake = FakeDB()
    monkeypatch.setattr(store, "table", fake.table)
    return fake


def _row(**over) -> dict:
    return {
        "user_id": ME, "course_id": BIO, "target_kind": "exam", "target_ref": "exam-1",
        "target_title": "Midterm 1", "target_date": date(2026, 12, 12),
        "concept_ids": ["n-cells", "n-dna", "n-mitosis"], "prerequisite_ids": ["n-dna"],
        "note": "  Go slow on mitosis.  ", "check_in": True,
        "practice_exam": True, "readiness_start": {"n-cells": 0.4, "n-dna": None, "n-mitosis": 0.1},
        **over,
    }


def _sessions() -> list[dict]:
    return [
        {"idx": 1, "kind": "learn", "planned_date": date(2026, 12, 2),
         "concept_ids": ["n-dna", "n-cells"], "check_in": True},
        {"idx": 2, "kind": "learn", "planned_date": "2026-12-04", "concept_ids": ["n-mitosis"]},
        {"idx": 3, "kind": "practice_exam", "planned_date": None,
         "concept_ids": ["n-cells", "n-dna", "n-mitosis"]},
    ]


def _stored(db: FakeDB, plan_id: str) -> dict:
    return next(r for r in db.rows["plans"] if r["id"] == plan_id)


# ── insert + the wire shape ─────────────────────────────────────────────────


def test_new_plan_ids_are_distinct_hex():
    ids = {store.new_plan_id() for _ in range(50)}
    assert len(ids) == 50 and all(len(i) == 32 and int(i, 16) >= 0 for i in ids)


def test_insert_seals_the_note_to_the_row_and_answers_the_wire_plan(db):
    plan = store.insert_plan(_row(), _sessions())

    raw = _stored(db, plan["id"])
    assert raw["note"].startswith(encryption.V2_PREFIX) and "mitosis" not in raw["note"]
    assert encryption.decrypt(raw["note"], bind=encryption.bind("plans", "note", raw)) == (
        "Go slow on mitosis.")
    assert raw["target_date"] == "2026-12-12"  # dates go over the wire as ISO strings

    Plan.model_validate(plan)  # field for field the wire contract
    assert set(plan) == set(Plan.model_fields)
    assert plan["note"] == "Go slow on mitosis."
    assert plan["target"] == {"kind": "exam", "ref_id": "exam-1", "title": "Midterm 1",
                              "date": "2026-12-12", "concept_ids": ["n-cells", "n-mitosis"]}
    assert (plan["status"], plan["ended_at"], plan["readiness_end"]) == ("active", None, None)
    assert [(s["index"], s["kind"], s["state"], s["date"]) for s in plan["sessions"]] == [
        (1, "learn", "next", "2026-12-02"), (2, "learn", "upcoming", "2026-12-04"),
        (3, "practice_exam", "upcoming", None)]
    assert plan["sessions"][0]["check_in"] is True and plan["sessions"][1]["check_in"] is False
    assert store.get_plan(ME, plan["id"]) == plan


def test_the_id_given_is_kept_and_a_blank_note_is_stored_as_null(db):
    plan = store.insert_plan(_row(id="plan-fixed", note="   "), _sessions())
    assert plan["id"] == "plan-fixed" and plan["note"] == ""
    assert _stored(db, "plan-fixed")["note"] is None


def test_a_note_moved_to_another_plan_does_not_open(db):
    a = store.insert_plan(_row(), _sessions())
    b = store.insert_plan(_row(course_id=CS, note=""), _sessions())
    _stored(db, b["id"])["note"] = _stored(db, a["id"])["note"]
    assert store.get_plan(ME, b["id"])["note"] == ""


def test_wire_session_names_are_accepted_on_the_way_in(db):
    preview = [{"index": 1, "kind": "learn", "state": "next", "date": "2026-12-02",
                "concept_ids": ["n-cells"], "check_in": True, "session_id": None, "finished_at": None}]
    plan = store.insert_plan(_row(), preview)
    assert db.rows["plan_sessions"] == [{
        "plan_id": plan["id"], "idx": 1, "kind": "learn", "planned_date": "2026-12-02",
        "concept_ids": ["n-cells"], "check_in": True, "session_id": None, "finished_at": None}]


def test_a_custom_target_reads_back_with_no_target_concepts(db):
    plan = store.insert_plan(_row(target_kind="custom", target_ref=None, target_title="My own pick",
                                  target_date=None), _sessions())
    assert plan["target"]["concept_ids"] == [] and plan["target"]["date"] is None


@pytest.mark.parametrize("bad", [
    [{"idx": 0, "kind": "learn", "concept_ids": []}],
    [{"kind": "learn", "concept_ids": []}],
    [{"idx": 1, "kind": "lecture", "concept_ids": []}],
    [{"idx": 1, "concept_ids": []}, {"index": 1, "concept_ids": []}],
])
def test_malformed_sessions_are_refused_before_any_write(db, bad):
    with pytest.raises(PlanInvalid):
        store.insert_plan(_row(), bad)
    assert db.rows["plans"] == []


def test_an_unknown_column_is_a_programming_error(db):
    with pytest.raises(ValueError, match="target_concepts"):
        store.insert_plan(_row(target_concepts=["x"]), _sessions())


def test_a_second_active_plan_for_the_course_is_plan_active(db):
    store.insert_plan(_row(), _sessions())
    with pytest.raises(PlanActive) as err:
        store.insert_plan(_row(), _sessions())
    assert (err.value.status_code, err.value.detail) == (409, "plan_active")
    assert len(db.rows["plans"]) == 1
    # Another course, another student, or an ended plan does not collide.
    store.insert_plan(_row(course_id=CS), _sessions())
    store.insert_plan(_row(user_id=OTHER), _sessions())
    store.insert_plan(_row(status="stopped", ended_at=datetime(2026, 12, 1, tzinfo=timezone.utc)),
                      _sessions())
    assert len(db.rows["plans"]) == 4


def test_a_failed_sessions_insert_takes_the_plan_back_out(db):
    db.fail_insert.add("plan_sessions")
    with pytest.raises(RuntimeError):
        store.insert_plan(_row(), _sessions())
    assert db.rows["plans"] == []


# ── reads ───────────────────────────────────────────────────────────────────


def test_get_plan_is_owner_scoped(db):
    plan = store.insert_plan(_row(), _sessions())
    assert store.get_plan(OTHER, plan["id"]) is None
    assert store.get_plan(ME, "no-such-plan") is None


def test_session_states_follow_finished_at_only(db):
    plan = store.insert_plan(_row(), _sessions())
    # Session 2 ran first; session 1 is still to do: it is the next one.
    for s in db.rows["plan_sessions"]:
        if s["idx"] == 2:
            s["finished_at"] = "2026-12-03T10:00:00+00:00"
    states = [(s["index"], s["state"]) for s in store.get_plan(ME, plan["id"])["sessions"]]
    assert states == [(1, "next"), (2, "done"), (3, "upcoming")]
    for s in db.rows["plan_sessions"]:
        s["finished_at"] = "2026-12-03T10:00:00+00:00"
    assert {s["state"] for s in store.get_plan(ME, plan["id"])["sessions"]} == {"done"}


def test_list_plans_active_first_then_newest_first_in_two_reads(db):
    old_ended = store.insert_plan(_row(course_id="c-old", status="finished",
                                       ended_at="2026-12-01T01:00:00+00:00"), _sessions())
    active_a = store.insert_plan(_row(course_id="c-a"), _sessions())
    new_ended = store.insert_plan(_row(course_id="c-new", status="stopped",
                                       ended_at="2026-12-01T02:00:00+00:00"), [])
    active_b = store.insert_plan(_row(course_id="c-b"), _sessions())
    store.insert_plan(_row(user_id=OTHER), _sessions())
    db.reads.clear()

    plans = store.list_plans(ME, None)

    assert [p["id"] for p in plans] == [active_b["id"], active_a["id"], new_ended["id"], old_ended["id"]]
    assert db.reads == ["plans", "plan_sessions"]
    assert [len(p["sessions"]) for p in plans] == [3, 3, 0, 3]
    assert all([s["index"] for s in p["sessions"]] == sorted(s["index"] for s in p["sessions"])
               for p in plans)


def test_list_plans_for_one_course(db):
    store.insert_plan(_row(), _sessions())
    cs = store.insert_plan(_row(course_id=CS), _sessions())
    assert [p["id"] for p in store.list_plans(ME, CS)] == [cs["id"]]
    assert store.list_plans(OTHER, None) == []


def test_active_plan(db):
    assert store.active_plan(ME, BIO) is None
    store.insert_plan(_row(status="stopped", ended_at="2026-12-01T00:00:00+00:00"), [])
    assert store.active_plan(ME, BIO) is None
    plan = store.insert_plan(_row(), _sessions())
    assert store.active_plan(ME, BIO) == plan
    assert store.active_plan(OTHER, BIO) is None


# ── update ──────────────────────────────────────────────────────────────────


def test_update_seals_a_new_note_and_answers_the_plan(db):
    plan = store.insert_plan(_row(), _sessions())
    out = store.update_plan(ME, plan["id"], {"note": " Mitosis first. ", "check_in": False})
    raw = _stored(db, plan["id"])
    assert raw["note"].startswith(encryption.V2_PREFIX) and "Mitosis" not in raw["note"]
    assert (out["note"], raw["check_in"], len(out["sessions"])) == ("Mitosis first.", False, 3)
    assert store.update_plan(ME, plan["id"], {"note": ""})["note"] == ""
    assert _stored(db, plan["id"])["note"] is None


def test_ending_a_plan_stamps_ended_at(db):
    plan = store.insert_plan(_row(), _sessions())
    out = store.update_plan(ME, plan["id"], {"status": "stopped", "readiness_end": {"n-cells": 0.9}})
    assert out["status"] == "stopped" and out["ended_at"] and out["readiness_end"] == {"n-cells": 0.9}
    at = datetime(2026, 12, 9, tzinfo=timezone.utc)
    again = store.insert_plan(_row(), _sessions())  # the course is free again
    done = store.update_plan(ME, again["id"], {"status": "finished", "ended_at": at})
    assert done["ended_at"] == at.isoformat()


def test_reopening_into_a_second_active_plan_is_plan_active(db):
    ended = store.insert_plan(_row(status="stopped", ended_at="2026-12-01T00:00:00+00:00"), [])
    store.insert_plan(_row(), _sessions())
    with pytest.raises(PlanActive):
        store.update_plan(ME, ended["id"], {"status": "active"})
    assert _stored(db, ended["id"])["status"] == "stopped"


def test_update_is_owner_scoped_and_column_limited(db):
    plan = store.insert_plan(_row(), _sessions())
    with pytest.raises(PlanNotFound):
        store.update_plan(OTHER, plan["id"], {"check_in": False})
    with pytest.raises(PlanNotFound):
        store.update_plan(OTHER, plan["id"], {})
    assert store.update_plan(ME, plan["id"], {}) == plan
    # session_minutes is a stored column the app no longer reads or writes
    for frozen in ("target_title", "target_date", "course_id", "user_id", "id", "session_minutes"):
        with pytest.raises(ValueError):
            store.update_plan(ME, plan["id"], {frozen: "x"})
    assert _stored(db, plan["id"])["check_in"] is True


# ── sessions ────────────────────────────────────────────────────────────────


def test_replace_open_sessions_keeps_started_and_finished_ones(db):
    plan = store.insert_plan(_row(), _sessions())
    pid = plan["id"]
    store.set_session_finished(pid, 1, datetime(2026, 12, 2, 11, tzinfo=timezone.utc))
    store.set_session_started(pid, 2, "tutor-2")

    store.replace_open_sessions(pid, [
        {"idx": 3, "kind": "learn", "planned_date": "2026-12-06", "concept_ids": ["n-mitosis"]},
        {"idx": 4, "kind": "practice_exam", "planned_date": "2026-12-08",
         "concept_ids": ["n-cells", "n-dna", "n-mitosis"]},
    ])

    got = store.get_plan(ME, pid)["sessions"]
    assert [(s["index"], s["kind"], s["state"], s["session_id"], s["date"]) for s in got] == [
        (1, "learn", "done", None, "2026-12-02"),
        (2, "learn", "next", "tutor-2", "2026-12-04"),
        (3, "learn", "upcoming", None, "2026-12-06"),
        (4, "practice_exam", "upcoming", None, "2026-12-08"),
    ]
    # Fewer sessions: the open ones not named go.
    store.replace_open_sessions(pid, [{"idx": 3, "kind": "practice_exam", "concept_ids": ["n-cells"]}])
    assert [s["index"] for s in store.get_plan(ME, pid)["sessions"]] == [1, 2, 3]
    store.replace_open_sessions(pid, [])
    assert [s["index"] for s in store.get_plan(ME, pid)["sessions"]] == [1, 2]


@pytest.mark.parametrize("index", [1, 2])
def test_replace_open_sessions_never_rewrites_a_started_one(db, index):
    plan = store.insert_plan(_row(), _sessions())
    store.set_session_finished(plan["id"], 1, datetime(2026, 12, 2, tzinfo=timezone.utc))
    store.set_session_started(plan["id"], 2, "tutor-2")
    before = [dict(r) for r in db.rows["plan_sessions"]]
    with pytest.raises(PlanInvalid):
        store.replace_open_sessions(plan["id"], [{"idx": index, "concept_ids": ["n-cells"]}])
    assert db.rows["plan_sessions"] == before


def test_set_session_started_links_both_ways(db):
    plan = store.insert_plan(_row(), _sessions())
    db.rows["sessions"].append({"id": "tutor-1", "user_id": ME, "plan_id": None})

    store.set_session_started(plan["id"], 1, "tutor-1")

    assert store.get_plan(ME, plan["id"])["sessions"][0]["session_id"] == "tutor-1"
    assert db.rows["sessions"][0]["plan_id"] == plan["id"]
    assert store.plan_for_session("tutor-1") == (store.get_plan(ME, plan["id"]), 1)
    assert store.plan_for_session("tutor-unknown") is None


def test_set_session_started_refuses_a_done_or_missing_session(db):
    plan = store.insert_plan(_row(), _sessions())
    store.set_session_finished(plan["id"], 1, datetime(2026, 12, 2, tzinfo=timezone.utc))
    with pytest.raises(PlanSessionLocked) as err:
        store.set_session_started(plan["id"], 1, "tutor-1")
    assert (err.value.status_code, err.value.detail) == (409, "plan_session_locked")
    with pytest.raises(PlanNotFound):
        store.set_session_started(plan["id"], 9, "tutor-1")
    assert db.rows["sessions"] == []


def test_set_session_finished_is_idempotent(db):
    plan = store.insert_plan(_row(), _sessions())
    first = datetime(2026, 12, 2, 10, tzinfo=timezone.utc)
    store.set_session_finished(plan["id"], 1, first)
    store.set_session_finished(plan["id"], 1, datetime(2026, 12, 5, tzinfo=timezone.utc))
    (s1, s2, _) = store.get_plan(ME, plan["id"])["sessions"]
    assert (s1["state"], s1["finished_at"]) == ("done", first.isoformat())
    assert s2["state"] == "next"


# ── compare-and-set writes (review findings 2, 5, 6) ────────────────────────


def test_two_concurrent_starts_one_claim_wins_the_other_answers_it(db):
    """Both starts read the plan session unstarted (`expected=None`) and each
    made its own tutor session; only the first claim lands. The second is
    answered the winner's id and its own tutor session is never marked the
    plan's."""
    plan = store.insert_plan(_row(), _sessions())
    db.rows["sessions"] += [{"id": "tutor-A", "user_id": ME, "plan_id": None},
                            {"id": "tutor-B", "user_id": ME, "plan_id": None}]

    assert store.set_session_started(plan["id"], 1, "tutor-A") == "tutor-A"
    assert store.set_session_started(plan["id"], 1, "tutor-B") == "tutor-A"

    assert store.get_plan(ME, plan["id"])["sessions"][0]["session_id"] == "tutor-A"
    assert {r["id"]: r["plan_id"] for r in db.rows["sessions"]} == {"tutor-A": plan["id"], "tutor-B": None}


def test_a_restart_replaces_only_the_stale_session_it_read(db):
    plan = store.insert_plan(_row(), _sessions())
    pid = plan["id"]
    store.set_session_started(pid, 1, "tutor-old")  # it ended without finishing
    # Two restarts both read tutor-old: the first replaces it, the second loses.
    assert store.set_session_started(pid, 1, "tutor-new", expected="tutor-old") == "tutor-new"
    assert store.set_session_started(pid, 1, "tutor-late", expected="tutor-old") == "tutor-new"
    # A start that read the session unstarted never overwrites a claim either.
    assert store.set_session_started(pid, 1, "tutor-x") == "tutor-new"
    assert store.get_plan(ME, pid)["sessions"][0]["session_id"] == "tutor-new"


def test_a_released_claim_opens_the_session_again(db):
    plan = store.insert_plan(_row(), _sessions())
    db.rows["sessions"].append({"id": "tutor-1", "user_id": ME, "plan_id": None})
    store.set_session_started(plan["id"], 1, "tutor-1")
    store.release_session_start(plan["id"], 1, "tutor-1")
    assert store.get_plan(ME, plan["id"])["sessions"][0]["session_id"] is None
    assert db.rows["sessions"][0]["plan_id"] is None
    # A start that read tutor-1 before the release still claims the open row.
    assert store.set_session_started(plan["id"], 1, "tutor-2", expected="tutor-1") == "tutor-2"


def test_ending_a_plan_requires_it_to_be_active(db):
    """A stop and the last session's finish race: whichever lands second
    finds the plan no longer active and changes nothing."""
    plan = store.insert_plan(_row(), _sessions())
    store.update_plan(ME, plan["id"], {"status": "stopped"}, require_active=True)
    with pytest.raises(PlanEnded):
        store.update_plan(ME, plan["id"], {"status": "finished", "readiness_end": {}}, require_active=True)
    with pytest.raises(PlanEnded):
        store.update_plan(ME, plan["id"], {}, require_active=True)
    assert _stored(db, plan["id"])["status"] == "stopped"
    with pytest.raises(PlanNotFound):
        store.update_plan(OTHER, plan["id"], {"check_in": False}, require_active=True)


def test_an_active_plan_is_written_under_require_active(db):
    plan = store.insert_plan(_row(), _sessions())
    store.update_plan(ME, plan["id"], {"check_in": False}, require_active=True)
    assert _stored(db, plan["id"])["check_in"] is False


def _start_during_the_replan(db, monkeypatch, index: int, session_id: str) -> None:
    """A concurrent start claims plan session `index` right after
    replace_open_sessions has read which sessions are open."""
    real = FakeTable.select

    def select(self, columns="*", filters=None, *args, **kwargs):
        out = real(self, columns, filters, *args, **kwargs)
        if self.name == "plan_sessions" and columns == "idx,session_id,finished_at":
            next(r for r in db.rows["plan_sessions"] if r["idx"] == index)["session_id"] = session_id
        return out

    monkeypatch.setattr(FakeTable, "select", select)


def test_a_replan_never_rewrites_a_session_started_meanwhile(db, monkeypatch):
    plan = store.insert_plan(_row(), _sessions())
    pid = plan["id"]
    _start_during_the_replan(db, monkeypatch, 1, "tutor-race")
    with pytest.raises(PlanInvalid, match="Plan session 1 has started"):
        store.replace_open_sessions(pid, [
            {"idx": 1, "kind": "learn", "concept_ids": ["n-mitosis"]},
            {"idx": 2, "kind": "learn", "concept_ids": ["n-cells"]},
        ])
    rows = {r["idx"]: r for r in db.rows["plan_sessions"]}
    assert (rows[1]["session_id"], rows[1]["concept_ids"]) == ("tutor-race", ["n-dna", "n-cells"])
    assert rows[2]["concept_ids"] == ["n-mitosis"]  # stopped at the clash: nothing after it written
    assert sorted(rows) == [1, 2, 3]  # nothing deleted


def test_a_replan_adding_a_session_another_replan_added_is_invalid(db):
    plan = store.insert_plan(_row(), _sessions()[:2])
    pid = plan["id"]
    real = FakeTable.select
    added = {"idx": 3, "kind": "learn", "concept_ids": ["n-dna"]}

    def select(self, columns="*", filters=None, *args, **kwargs):
        out = real(self, columns, filters, *args, **kwargs)
        if self.name == "plan_sessions" and columns == "idx,session_id,finished_at":
            db.rows["plan_sessions"].append({"plan_id": pid, "session_id": None, "finished_at": None, **added})
        return out

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(FakeTable, "select", select)
        with pytest.raises(PlanInvalid, match="changed while"):
            store.replace_open_sessions(pid, [{"idx": 3, "kind": "learn", "concept_ids": ["n-cells"]}])


def test_a_session_reads_back_with_no_length(db):
    """No session is timed, so none carries a length, and no stored length is
    read (plans.session_minutes is kept, unread)."""
    plan = store.insert_plan(_row(), _sessions())
    assert all("est_minutes" not in s for s in plan["sessions"])
    assert "session_minutes" not in plan
