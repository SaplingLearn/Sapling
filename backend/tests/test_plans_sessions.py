"""services/plans/sessions.py: starting a plan's tutor session, and what the
loop's close does to the plan (docs/design/tutor-plans-backend.md)."""
from __future__ import annotations

import logging
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

import services.plans.sessions as ps
from services import loop, tutor
from services.plans.errors import PlanEnded, PlanInvalid, PlanNotFound, PlanSessionLocked

UID = "user_1"
PLAN_ID = "plan1"
REQUEST = SimpleNamespace(state=SimpleNamespace())


def _session(index, concepts, *, kind="learn", check_in=False, session_id=None, finished_at=None):
    return {
        "index": index, "kind": kind, "state": "upcoming", "date": None,
        "concept_ids": list(concepts), "check_in": check_in,
        "session_id": session_id, "finished_at": finished_at,
    }


def _plan(sessions, *, status="active", concepts=("a", "b", "c", "d"), note="Midterm on Friday"):
    return {
        "id": PLAN_ID, "course_id": "c1", "status": status,
        "target": {"kind": "exam", "ref_id": "e1", "title": "Midterm 1", "date": None, "concept_ids": []},
        "concept_ids": list(concepts), "prerequisite_ids": [], "note": note,
        "sessions": sessions,
        "readiness_start": {}, "readiness_end": None, "created_at": None, "ended_at": None,
    }


@pytest.fixture
def start(monkeypatch):
    """start_plan_session with the store, the session read and the Tutor's start faked."""
    ns = SimpleNamespace(plan=None, open_rows=[], bodies=[], exams=[], recorded=[], started=[], expected=[],
                         live=None, winner=None, released=[])
    monkeypatch.setattr(ps.store, "get_plan", lambda uid, pid: ns.plan if (uid, pid) == (UID, PLAN_ID) else None)
    sessions = MagicMock()
    ns.closed_rows = []
    sessions.select.side_effect = lambda *a, **k: list(
        ns.closed_rows if k.get("filters", {}).get("close_json") == "not.is.null" else ns.open_rows)
    monkeypatch.setattr(ps, "table", lambda name: sessions)
    ns.sessions = sessions

    def open_tutor_session(body, request, *, practice_exam):
        ns.bodies.append(body)
        ns.exams.append(practice_exam)
        return "s-new"

    monkeypatch.setattr(ps, "_open_tutor_session", open_tutor_session)
    monkeypatch.setattr(loop, "record_plan_session", lambda sid, keys: ns.recorded.append((sid, keys)))

    def set_session_started(pid, idx, sid, *, expected=None):
        ns.started.append((pid, idx, sid))
        ns.expected.append(expected)
        return ns.winner or sid

    monkeypatch.setattr(ps.store, "set_session_started", set_session_started)
    monkeypatch.setattr(ps.store, "release_session_start", lambda pid, idx, sid: ns.released.append((pid, idx, sid)))

    def course_concepts(uid, course_id):
        """Every concept the plan names is in the course, unless `ns.live` says otherwise."""
        if ns.live is not None:
            ids = list(ns.live)
        else:
            plan = ns.plan or {}
            ids = [*plan.get("concept_ids", []), *(c for s in plan.get("sessions", []) for c in s["concept_ids"])]
        ids = list(dict.fromkeys(ids))
        return ids, {n: n for n in ids}

    monkeypatch.setattr(ps.plan_beliefs, "course_concepts", course_concepts)
    return ns


def test_start_opens_a_goal_session_and_records_the_plan_keys(start):
    start.plan = _plan([_session(1, ["a", "b"], check_in=True), _session(2, ["c", "d"])])
    assert ps.start_plan_session(UID, PLAN_ID, 2, REQUEST) == {"session_id": "s-new"}
    body = start.bodies[0]
    assert body.user_id == UID and body.course_id == "c1" and body.topic == "Midterm 1"
    assert body.goal.target_node_ids == ["c", "d"] and body.goal.text == "Midterm on Friday"
    assert body.origin is None
    assert start.recorded == [("s-new", {
        "plan_id": PLAN_ID, "plan_index": 2, "skip_probe": True, "practice_exam": False,
        "plan_concept_ids": ["a", "b", "c", "d"],
    })]
    assert start.started == [(PLAN_ID, 2, "s-new")]


def test_a_check_in_session_keeps_its_probe(start):
    start.plan = _plan([_session(1, ["a"], check_in=True)])
    ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.recorded[0][1]["skip_probe"] is False


def test_the_practice_exam_is_the_probe_over_the_plan(start):
    start.plan = _plan([_session(1, ["a"]), _session(2, ["a", "b", "c", "d"], kind="practice_exam")])
    ps.start_plan_session(UID, PLAN_ID, 2, REQUEST)
    keys = start.recorded[0][1]
    assert keys["practice_exam"] is True and keys["skip_probe"] is False
    assert start.exams == [True]  # its opener is the exam's own greeting


def test_a_learn_sessions_opener_is_the_check_ins(start):
    start.plan = _plan([_session(1, ["a"], check_in=True)])
    ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.exams == [False]


def test_the_goal_takes_the_first_twelve_concepts(start):
    many = [f"n{i}" for i in range(20)]
    start.plan = _plan([_session(1, many)], concepts=many, note="")
    ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    goal = start.bodies[0].goal
    assert goal.target_node_ids == many[:12] and goal.text == ""
    assert start.recorded[0][1]["plan_concept_ids"] == many


def test_an_open_session_is_returned_not_restarted(start):
    start.plan = _plan([_session(1, ["a"], session_id="s-old")])
    start.open_rows = [{"id": "s-old"}]
    assert ps.start_plan_session(UID, PLAN_ID, 1, REQUEST) == {"session_id": "s-old"}
    assert start.bodies == [] and start.recorded == [] and start.started == []
    filters = start.sessions.select.call_args.kwargs["filters"]
    assert filters == {"id": "eq.s-old", "user_id": f"eq.{UID}", "ended_at": "is.null", "close_json": "is.null"}


def test_a_session_that_ended_without_finishing_starts_again(start):
    start.plan = _plan([_session(1, ["a"], session_id="s-old")])
    start.open_rows = []
    assert ps.start_plan_session(UID, PLAN_ID, 1, REQUEST) == {"session_id": "s-new"}
    assert start.started == [(PLAN_ID, 1, "s-new")]
    assert start.expected == ["s-old"]  # the claim replaces only the id this start read


@pytest.mark.parametrize(
    "plan,index,error",
    [
        (None, 1, PlanNotFound),
        (_plan([_session(1, ["a"])], status="finished"), 1, PlanEnded),
        (_plan([_session(1, ["a"])], status="stopped"), 1, PlanEnded),
        (_plan([_session(1, ["a"])]), 3, PlanNotFound),
        (_plan([_session(1, ["a"], session_id="s0", finished_at="2026-12-01T10:00:00+00:00")]), 1, PlanSessionLocked),
    ],
)
def test_start_refuses(start, plan, index, error):
    start.plan = plan
    with pytest.raises(error):
        ps.start_plan_session(UID, PLAN_ID, index, REQUEST)
    assert start.bodies == [] and start.started == []


def test_starting_a_later_session_first_is_allowed(start):
    start.plan = _plan([_session(1, ["a"]), _session(2, ["b"]), _session(3, ["c"])])
    assert ps.start_plan_session(UID, PLAN_ID, 3, REQUEST) == {"session_id": "s-new"}


@pytest.mark.parametrize("exam", [False, True])
def test_open_tutor_session_is_the_tutors_start_then_materialised(monkeypatch, exam):
    """The start reuses the Tutor's own path: services.tutor.start_session (its
    limits) handing over to the loop's start_session, told whether the session
    is the practice exam; outside a server worker thread the coroutine runs on
    a fresh loop."""
    tutor_start = AsyncMock(return_value={"session_id": "s9", "initial_message": "Welcome!"})
    consumed = []
    with (
        patch.object(tutor, "start_session", tutor_start),
        patch.object(tutor, "_consume_pending", lambda sid, uid: consumed.append((sid, uid))),
    ):
        body = ps._start_body(UID, _plan([_session(1, ["a"])]), _session(1, ["a"]), {"a"})
        assert ps._open_tutor_session(body, REQUEST, practice_exam=exam) == "s9"
    args = tutor_start.await_args.args
    assert args[0] is body and args[1] is REQUEST
    assert args[2].func is loop.start_session and args[2].keywords == {"practice_exam": exam}
    assert consumed == [("s9", UID)]


# ── a concept deleted from the course (review finding 1) ───────────────────


def test_a_deleted_concept_is_left_out_of_the_goal_and_the_plan_keys(start):
    start.plan = _plan([_session(1, ["a", "x"]), _session(2, ["c"])], concepts=("a", "x", "c"))
    start.live = ["a", "c"]  # "x" was deleted from the course graph
    ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.bodies[0].goal.target_node_ids == ["a"]
    assert start.recorded[0][1]["plan_concept_ids"] == ["a", "c"]


def test_a_session_whose_concepts_are_all_gone_falls_back_to_the_plans(start):
    start.plan = _plan([_session(1, ["x", "y"]), _session(2, ["c"])], concepts=("x", "y", "c", "d"))
    start.live = ["d", "c"]
    ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.bodies[0].goal.target_node_ids == ["c", "d"]  # the plan's order


def test_a_plan_with_no_concept_left_in_the_course_is_invalid(start):
    start.plan = _plan([_session(1, ["x"])], concepts=("x", "y"))
    start.live = ["other"]
    with pytest.raises(PlanInvalid, match="None of this plan's concepts"):
        ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.bodies == [] and start.started == [] and start.recorded == []


def test_a_replan_after_a_session_never_schedules_a_deleted_concept(after):
    plan = _plan([
        _session(1, ["a", "b"], session_id="s1"),
        _session(2, ["c", "x"]),
        _session(3, ["d"]),
        _session(4, ["a", "b", "c", "d", "x"], kind="practice_exam"),
    ], concepts=("a", "b", "c", "d", "x"))
    after.found = (plan, 1)
    after.live = ["a", "b", "c", "d"]
    after.beliefs = {"a": 0.2, "b": 0.3, "c": 0.1, "d": None, "x": None}
    ps.after_session("s1")
    [(_, sessions)] = after.replaced
    assert all("x" not in s["concept_ids"] for s in sessions)
    assert sessions[-1]["concept_ids"] == ["a", "b", "c", "d"]


# ── two concurrent starts (review finding 2) ────────────────────────────────


def test_the_plan_keys_are_written_only_after_the_claim_is_won(start, monkeypatch):
    events: list = []
    monkeypatch.setattr(ps.store, "set_session_started",
                        lambda pid, idx, sid, *, expected=None: events.append("claim") or sid)
    monkeypatch.setattr(loop, "record_plan_session", lambda sid, keys: events.append("keys"))
    start.plan = _plan([_session(1, ["a"])])
    ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert events == ["claim", "keys"]


def test_the_loser_of_a_race_answers_the_winners_session_and_stamps_nothing(start):
    start.plan = _plan([_session(1, ["a"])])
    start.winner = "s-winner"  # a concurrent start claimed the plan session first
    assert ps.start_plan_session(UID, PLAN_ID, 1, REQUEST) == {"session_id": "s-winner"}
    assert start.started == [(PLAN_ID, 1, "s-new")] and start.expected == [None]
    assert start.recorded == []  # s-new stays an ordinary tutor session
    assert start.released == []


def test_a_failed_plan_keys_write_gives_the_claim_back(start, monkeypatch):
    def broken(sid, keys):
        raise RuntimeError("loop state write failed")

    monkeypatch.setattr(loop, "record_plan_session", broken)
    start.plan = _plan([_session(1, ["a"])])
    with pytest.raises(RuntimeError):
        ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.released == [(PLAN_ID, 1, "s-new")]


# ── a close whose hook failed (review finding 3) ────────────────────────────


def _recovering(start, monkeypatch, after_plan):
    """Session 1 ran as s-old, which is closed, but its close hook never
    finished it; the after-session update, run again, leaves `after_plan`."""
    start.plan = _plan([_session(1, ["a"], session_id="s-old"), _session(2, ["b"])])
    start.closed_rows = [{"id": "s-old"}]
    hooks: list = []

    def after_session(sid):
        hooks.append(sid)
        start.plan = after_plan

    monkeypatch.setattr(ps, "_after_session", after_session)
    return hooks


def test_a_closed_session_the_hook_missed_is_finished_not_restarted(start, monkeypatch):
    done = _plan([_session(1, ["a"], session_id="s-old", finished_at="2026-12-01T10:00:00+00:00"),
                  _session(2, ["b"])])
    hooks = _recovering(start, monkeypatch, done)
    with pytest.raises(PlanSessionLocked):
        ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert hooks == ["s-old"]
    assert start.bodies == [] and start.started == []
    # The next session then starts as usual.
    assert ps.start_plan_session(UID, PLAN_ID, 2, REQUEST) == {"session_id": "s-new"}


def test_a_recovered_last_session_answers_the_finished_plan(start, monkeypatch):
    finished = _plan([_session(1, ["a"], session_id="s-old", finished_at="2026-12-01T10:00:00+00:00")],
                     status="finished")
    _recovering(start, monkeypatch, finished)
    with pytest.raises(PlanEnded):
        ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert start.bodies == []


def test_the_recovery_runs_the_real_after_session_update(start, monkeypatch):
    """`_after_session` is idempotent: run from a start, it finishes the plan
    session through the store (no plan keys are needed)."""
    start.plan = _plan([_session(1, ["a"], session_id="s-old"), _session(2, ["b"])])
    start.closed_rows = [{"id": "s-old"}]
    finished: list = []

    def set_session_finished(pid, idx, at):
        finished.append((pid, idx))
        start.plan = _plan([_session(1, ["a"], session_id="s-old", finished_at=at.isoformat()), _session(2, ["b"])])

    monkeypatch.setattr(ps.store, "plan_for_session", lambda sid: (start.plan, 1) if sid == "s-old" else None)
    monkeypatch.setattr(ps.store, "set_session_finished", set_session_finished)
    monkeypatch.setattr(ps, "_session_owner", lambda sid: UID)
    monkeypatch.setattr(ps.plan_beliefs, "beliefs", lambda uid, ids: {n: None for n in ids})
    monkeypatch.setattr(ps.plan_beliefs, "prerequisite_edges", lambda uid, ids: [])
    monkeypatch.setattr(ps.store, "replace_open_sessions", lambda pid, sessions: None)
    with pytest.raises(PlanSessionLocked):
        ps.start_plan_session(UID, PLAN_ID, 1, REQUEST)
    assert finished == [(PLAN_ID, 1)]


# ── after_session ───────────────────────────────────────────────────────────


@pytest.fixture
def after(monkeypatch):
    ns = SimpleNamespace(found=None, finished=[], updated=[], replaced=[], beliefs={}, edges=[], owner=UID)
    monkeypatch.setattr(ps.store, "plan_for_session", lambda sid: ns.found)
    monkeypatch.setattr(ps.store, "set_session_finished", lambda pid, idx, at: ns.finished.append((pid, idx)))
    ns.live = None
    ns.update_error = None
    ns.replace_error = None

    def update_plan(uid, pid, fields, **kw):
        assert kw == {"require_active": True}  # finishing a plan is a compare-and-set on it being active
        if ns.update_error:
            raise ns.update_error
        ns.updated.append((uid, pid, fields))

    def replace_open_sessions(pid, sessions):
        if ns.replace_error:
            raise ns.replace_error
        ns.replaced.append((pid, sessions))

    def course_concepts(uid, course_id):
        if ns.live is not None:
            ids = list(ns.live)
        else:
            plan = ns.found[0] if ns.found else {}
            ids = list(plan.get("concept_ids", []))
        return ids, {n: n for n in ids}

    monkeypatch.setattr(ps.store, "update_plan", update_plan)
    monkeypatch.setattr(ps.store, "replace_open_sessions", replace_open_sessions)
    monkeypatch.setattr(ps.plan_beliefs, "course_concepts", course_concepts)
    monkeypatch.setattr(ps.plan_beliefs, "beliefs", lambda uid, ids: {n: ns.beliefs.get(n) for n in ids})
    monkeypatch.setattr(ps.plan_beliefs, "prerequisite_edges", lambda uid, ids: list(ns.edges))
    monkeypatch.setattr(ps, "_session_owner", lambda sid: ns.owner)
    return ns


def test_a_session_no_plan_runs_changes_nothing(after):
    ps.after_session("s1")
    assert after.finished == [] and after.updated == [] and after.replaced == []


def test_a_finished_session_is_not_finished_again(after):
    plan = _plan([_session(1, ["a"], session_id="s1", finished_at="2026-12-01T10:00:00+00:00"), _session(2, ["b"])])
    after.found = (plan, 1)
    ps.after_session("s1")
    assert after.finished == [] and after.updated == [] and after.replaced == []


def test_a_middle_session_replans_the_open_ones_over_what_is_still_weak(after):
    plan = _plan([
        _session(1, ["a", "b"], session_id="s1"),
        _session(2, ["c"], session_id="s2"),  # started, not done: never replanned
        _session(3, ["c"]),
        _session(4, ["d"]),
        _session(5, ["a", "b", "c", "d"], kind="practice_exam"),
    ])
    after.found = (plan, 1)
    after.beliefs = {"a": 0.9, "b": 0.4, "c": None, "d": 0.2}  # a is Proficient now
    ps.after_session("s1")
    assert after.finished == [(PLAN_ID, 1)]
    assert after.updated == []
    [(pid, sessions)] = after.replaced
    assert pid == PLAN_ID
    assert [s["index"] for s in sessions] == [3, 4, 5]
    learn = [s["concept_ids"] for s in sessions if s["kind"] == "learn"]
    assert sorted(n for c in learn for n in c) == ["b", "c", "d"]  # a is left out
    assert sessions[-1]["concept_ids"] == ["a", "b", "c", "d"]  # the exam keeps the plan


def test_a_session_samples_the_practice_exam_again(after, monkeypatch):
    """The exam is the plan's weakest now (owner, 2026-12-06: a practice exam
    is sampled to about 45 minutes), so a close re-samples it: at 14 minutes
    (7 a concept) the two weakest, in turns across the learn sessions."""
    monkeypatch.setattr("services.plans.split.PLAN_PRACTICE_CAPACITY", 14)
    plan = _plan([
        _session(1, ["a", "b"], session_id="s1"),
        _session(2, ["c", "d"]),
        _session(3, ["a", "b", "c", "d"], kind="practice_exam"),
    ])
    after.found = (plan, 1)
    after.beliefs = {"a": 0.3, "b": 0.6, "c": None, "d": 0.5}
    ps.after_session("s1")
    [(_, sessions)] = after.replaced
    assert sessions[-1]["kind"] == "practice_exam"
    # c (never started) leads the open session's group, a (0.3) the taught one's
    assert sessions[-1]["concept_ids"] == ["a", "c"]


def test_everything_proficient_leaves_practice_of_the_plan(after):
    plan = _plan([_session(1, ["a"], session_id="s1"), _session(2, ["b"])], concepts=("a", "b"))
    after.found = (plan, 1)
    after.beliefs = {"a": 0.99, "b": 0.97}
    ps.after_session("s1")
    [(_, sessions)] = after.replaced
    assert sessions[0]["concept_ids"]  # never an empty learn session


def test_the_last_session_finishes_the_plan(after):
    plan = _plan([
        _session(1, ["a"], session_id="s0", finished_at="2026-12-01T10:00:00+00:00"),
        _session(2, ["a", "b"], kind="practice_exam", session_id="s1"),
    ], concepts=("a", "b"))
    after.found = (plan, 2)
    after.beliefs = {"a": 0.9, "b": None}
    ps.after_session("s1")
    assert after.finished == [(PLAN_ID, 2)]
    [(uid, pid, fields)] = after.updated
    assert (uid, pid) == (UID, PLAN_ID)
    assert fields["status"] == "finished" and fields["readiness_end"] == {"a": 0.9, "b": None}
    assert fields["ended_at"] is not None
    assert after.replaced == []


def test_a_plan_with_a_session_left_is_not_finished(after):
    """The last-numbered session done while an earlier one is not: the plan
    stays active (it finishes when no session is left to do)."""
    plan = _plan([_session(1, ["a"]), _session(2, ["b"], session_id="s1")], concepts=("a", "b"))
    after.found = (plan, 2)
    ps.after_session("s1")
    assert after.updated == [] and after.finished == [(PLAN_ID, 2)]


def test_a_stopped_plan_only_marks_the_session_done(after):
    plan = _plan([_session(1, ["a"], session_id="s1"), _session(2, ["b"])], status="stopped")
    after.found = (plan, 1)
    ps.after_session("s1")
    assert after.finished == [(PLAN_ID, 1)] and after.updated == [] and after.replaced == []


def test_after_session_never_raises(after, caplog):
    def boom(_sid):
        raise RuntimeError("db down")

    with patch.object(ps.store, "plan_for_session", boom), caplog.at_level(logging.WARNING):
        ps.after_session("s1")
    assert "after-session update failed" in caplog.text


def test_the_async_start_runs_on_the_servers_loop_from_a_sync_route():
    """The plan routes are sync (threadpool): the Tutor's async start is run on
    the server's own event loop from the worker thread, not on a new one."""
    import asyncio
    from contextlib import asynccontextmanager

    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    loops: dict = {}

    @asynccontextmanager
    async def lifespan(_app):
        loops["server"] = asyncio.get_running_loop()
        yield

    app = FastAPI(lifespan=lifespan)

    async def start(value):
        loops["start"] = asyncio.get_running_loop()
        return value * 2

    @app.get("/probe")
    def route() -> dict:
        return {"value": ps._await(start, 21)}

    with TestClient(app) as test_client:
        assert test_client.get("/probe").json() == {"value": 42}
    assert loops["start"] is loops["server"]


def test_a_plan_stopped_before_its_last_session_finishes_stays_stopped(after):
    """Review finding 5: the finishing write is a compare-and-set on the plan
    being active; a plan stopped meanwhile is a logged no-op."""
    plan = _plan([_session(1, ["a"], session_id="s1")], concepts=("a",))
    after.found = (plan, 1)
    after.update_error = PlanEnded()
    ps._after_session("s1")  # does not raise
    assert after.finished == [(PLAN_ID, 1)] and after.updated == []


def test_a_replan_that_meets_a_concurrent_start_is_a_logged_no_op(after):
    plan = _plan([_session(1, ["a"], session_id="s1"), _session(2, ["b"])], concepts=("a", "b"))
    after.found = (plan, 1)
    after.replace_error = PlanInvalid("Plan session 2 has started; it is never replanned")
    ps._after_session("s1")  # does not raise
    assert after.finished == [(PLAN_ID, 1)]
