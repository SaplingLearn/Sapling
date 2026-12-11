"""services/plans/{service,options,beliefs}.py: the plan layer's request bodies.

The graph, outline and assignment reads are replaced where the package looks
them up, and the store is replaced on its module; ``learning.plan_split`` is
the real (pure) one, so a preview here is the plan a student would see.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from learning.learner_state import LearnerState
from services.plans import beliefs as plan_beliefs
from services.plans import options as plan_options
from services.plans import service
from services.plans import store
from services.plans.beliefs import CourseGraph
from services.plans.errors import PlanActive, PlanEnded, PlanInvalid, PlanNotFound

#: The real `_today` (the `graph` fixture pins it to TODAY).
REAL_TODAY = service._today

ME = "user_plans_me"
COURSE = "course-cs112"
TODAY = date(2025, 12, 1)

#: Big-O -> Arrays -> Recursion -> Call stack -> Lists -> Trees, in course order;
#: the call stack is a prerequisite of recursion.
ORDER = ["c-bigo", "c-arrays", "c-rec", "c-stack", "c-lists", "c-trees"]
NAMES = {
    "c-bigo": "Big-O notation", "c-arrays": "Arrays", "c-rec": "Recursion",
    "c-stack": "The call stack", "c-lists": "Linked lists", "c-trees": "Trees",
}
EDGES = [("c-stack", "c-rec")]
BELIEFS = {"c-bigo": 0.86, "c-arrays": 0.81, "c-rec": 0.52, "c-stack": None, "c-lists": 0.24, "c-trees": None}

MIDTERM = {"id": "exam-mid1", "title": "Midterm 1", "due_date": "2025-12-10", "assignment_type": "exam"}
PSET = {"id": "ps-5", "title": "Problem set 5", "due_date": "2025-12-12T23:59:00+00:00", "assignment_type": "homework"}


def _draft(**over):
    """A ``PlanDraft`` as the service reads it (attribute access only)."""
    fields = dict(
        course_id=COURSE, target=SimpleNamespace(kind="exam", ref_id="exam-mid1"),
        concept_ids=[], excluded_ids=[], session_count=4, dates=[], check_in=True,
        practice_exam=True, note="",
    )
    fields.update(over)
    return SimpleNamespace(**fields)


def _patch(**over):
    fields = dict(concept_ids=None, session_count=None, dates=None, note=None, status=None)
    fields.update(over)
    return SimpleNamespace(**fields)


@pytest.fixture
def graph(monkeypatch):
    """The course graph and beliefs above; records each read."""
    reads: list = []
    g = CourseGraph(order=list(ORDER), names=dict(NAMES), edges=list(EDGES))

    def course_graph(user_id, course_id, *, edges=True):
        reads.append(("graph", user_id, course_id, edges))
        return g if edges else CourseGraph(order=g.order, names=g.names, edges=[])

    def beliefs(user_id, node_ids):
        reads.append(("beliefs", user_id, list(node_ids)))
        return {n: BELIEFS.get(n) for n in node_ids}

    monkeypatch.setattr(plan_beliefs, "course_graph", course_graph)
    monkeypatch.setattr(plan_beliefs, "beliefs", beliefs)
    monkeypatch.setattr(service, "_today", lambda tz_offset_min=0: TODAY)
    return reads


@pytest.fixture
def syllabus(monkeypatch):
    """The student's enrollment: the midterm (linked to every concept but the
    trees) and a problem set (linked to recursion)."""
    state = {"enrollment": "enr-1", "rows": [MIDTERM, PSET],
             "links": {"exam-mid1": ORDER[:5], "ps-5": ["c-rec"]}}
    monkeypatch.setattr(plan_options, "enrollment_id", lambda u, c: state["enrollment"])
    monkeypatch.setattr(plan_options, "_upcoming_rows", lambda e, today: list(state["rows"]))
    monkeypatch.setattr(
        plan_options, "_one_row", lambda e, ref: next((r for r in state["rows"] if r["id"] == ref), None),
    )
    monkeypatch.setattr(plan_options, "concept_links", lambda u, c, e, g: dict(state["links"]))
    return state


@pytest.fixture
def free(monkeypatch):
    """No budget charged (the charge has its own tests)."""
    charged: list = []
    monkeypatch.setattr(service, "_charge", charged.append)
    return charged


@pytest.fixture
def stored(monkeypatch):
    """The store, replaced: records every write."""
    s = MagicMock()
    s.active_plan.return_value = None
    s.new_plan_id.return_value = "plan-new"
    s.insert_plan.side_effect = lambda row, sessions: {"id": row["id"], "stored": True}
    for name in ("active_plan", "new_plan_id", "insert_plan", "get_plan", "list_plans",
                 "update_plan", "replace_open_sessions"):
        monkeypatch.setattr(store, name, getattr(s, name))
    return s


# ── options ────────────────────────────────────────────────────────────────


def test_options_list_what_is_ahead_then_the_course_and_own_pick(graph, syllabus):
    opts = service.options(ME, COURSE)
    assert [(t["kind"], t["ref_id"], t["title"], t["date"]) for t in opts["targets"]] == [
        ("exam", "exam-mid1", "Midterm 1", "2025-12-10"),
        ("assignment", "ps-5", "Problem set 5", "2025-12-12"),
        ("course", None, "Whole course", None),
        ("custom", None, "My own pick", None),
    ]
    assert opts["targets"][0]["concept_ids"] == ORDER[:5]
    assert opts["targets"][1]["concept_ids"] == ["c-rec"]
    assert opts["targets"][2]["concept_ids"] == ORDER
    assert opts["targets"][3]["concept_ids"] == []
    assert opts["default_index"] == 0
    assert opts["defaults"] == {"session_count": 4, "check_in": True, "practice_exam": True}
    assert opts["session_counts"] == [3, 4, 5, 6]
    assert "session_minutes" not in opts  # no "How long each" (owner, 2026-12-06)
    # The draft's own bounds, so New plan never mirrors them (hardcode audit).
    assert (opts["concepts_max"], opts["custom_concepts_max"], opts["note_max"]) == (40, 12, 500)
    # The options read no edges: only the concepts.
    assert graph == [("graph", ME, COURSE, False)]


def test_options_default_to_the_next_assignment_without_an_exam(graph, syllabus):
    syllabus["rows"] = [PSET]
    opts = service.options(ME, COURSE)
    assert opts["default_index"] == 0 and opts["targets"][0]["kind"] == "assignment"
    assert opts["defaults"]["practice_exam"] is False


def test_options_default_to_the_course_without_a_syllabus(graph, syllabus):
    syllabus["enrollment"] = None
    opts = service.options(ME, COURSE)
    assert [t["kind"] for t in opts["targets"]] == ["course", "custom"]
    assert opts["default_index"] == 0 and opts["defaults"]["practice_exam"] is False


def test_an_item_covers_the_hubs_concepts_kept_to_the_plans_graph(monkeypatch):
    """New plan reads the Study hub's map (services/assessment_links.py via
    topic_checklist_service), in course order, never a concept off the graph."""
    seen = []

    def links(user_id, course_id, enrollment):
        seen.append((user_id, course_id, enrollment))
        return {"exam-mid1": ["c-rec", "gone", "c-bigo"], "ps-5": ["c-rec"]}

    monkeypatch.setattr(plan_options.topic_checklist_service, "assessment_concepts", links)
    g = CourseGraph(order=list(ORDER), names=dict(NAMES), edges=[])
    assert plan_options.concept_links(ME, COURSE, "enr-1", g) == {
        "exam-mid1": ["c-bigo", "c-rec"], "ps-5": ["c-rec"],
    }
    assert seen == [(ME, COURSE, "enr-1")]


def test_no_enrollment_is_no_syllabus(monkeypatch):
    from fastapi import HTTPException

    def not_enrolled(user_id, course_id, semester):
        raise HTTPException(404, "You are not enrolled in this course and semester.")

    monkeypatch.setattr(plan_options.topic_checklist_service, "resolve_scope", not_enrolled)
    assert plan_options.enrollment_id(ME, COURSE) is None


# ── beliefs ────────────────────────────────────────────────────────────────


def test_a_belief_is_the_graph_routes_skill(monkeypatch):
    states = {
        "c-rec": LearnerState(user_id=ME, node_id="c-rec", p_known=0.523456, opps=2),
        "c-lists": LearnerState(user_id=ME, node_id="c-lists", p_known=0.4, opps=0),  # propagated only
    }
    seen: list = []
    monkeypatch.setattr(plan_beliefs, "read_states", lambda u, ids: seen.append((u, ids)) or states)
    assert plan_beliefs.beliefs(ME, ["c-rec", "c-lists", "c-trees", "c-rec"]) == {
        "c-rec": 0.5235, "c-lists": None, "c-trees": None,
    }
    assert seen == [(ME, ["c-rec", "c-lists", "c-trees"])]  # one read
    assert plan_beliefs.beliefs(ME, []) == {}


def test_the_course_concepts_leave_out_the_subject_root(monkeypatch):
    rows = [
        {"id": "c-1", "concept_name": "One", "mastery_tier": "learning"},
        {"id": "subject_root__x", "concept_name": "CS 112", "mastery_tier": "subject_root"},
        {"id": "c-2", "concept_name": "Two", "mastery_tier": "unexplored"},
    ]
    calls: list = []
    monkeypatch.setattr(plan_beliefs, "table", lambda name: name)
    monkeypatch.setattr(plan_beliefs, "page_all", lambda handle, cols, **kw: calls.append((handle, kw)) or iter(rows))
    assert plan_beliefs.course_concepts(ME, COURSE) == (["c-1", "c-2"], {"c-1": "One", "c-2": "Two"})
    assert calls == [("graph_nodes", {
        "filters": {"user_id": f"eq.{ME}", "course_id": f"eq.{COURSE}"}, "order": "created_at.asc,id.asc",
    })]


def test_prerequisite_edges_are_oriented_and_kept_inside_the_course(monkeypatch):
    rows = [
        {"id": "e1", "source_node_id": "c-stack", "target_node_id": "c-rec"},
        {"id": "e2", "source_node_id": "c-other", "target_node_id": "c-rec"},
        {"id": "e3", "source_node_id": "c-rec", "target_node_id": "c-rec"},
    ]
    monkeypatch.setattr(plan_beliefs, "table", lambda name: name)
    monkeypatch.setattr(plan_beliefs, "page_all", lambda handle, cols, **kw: iter(rows))
    monkeypatch.setattr(plan_beliefs, "EDGE_PREREQ_SOURCE_IS_PREREQ", True)
    assert plan_beliefs.prerequisite_edges(ME, ["c-stack", "c-rec"]) == [("c-stack", "c-rec")]
    monkeypatch.setattr(plan_beliefs, "EDGE_PREREQ_SOURCE_IS_PREREQ", False)
    assert plan_beliefs.prerequisite_edges(ME, ["c-stack", "c-rec"]) == [("c-rec", "c-stack")]


def test_proficient_is_the_profic_band():
    assert plan_beliefs.is_proficient(0.8) and plan_beliefs.is_proficient(0.95)
    assert not plan_beliefs.is_proficient(0.79) and not plan_beliefs.is_proficient(None)


# ── preview ────────────────────────────────────────────────────────────────


def test_preview_of_an_exam_plan(graph, syllabus, free):
    built = service.preview(ME, _draft())
    # The exam's concepts, the call stack before the recursion it is needed for.
    assert built["concept_ids"] == ["c-bigo", "c-arrays", "c-stack", "c-rec", "c-lists"]
    assert built["prerequisite_ids"] == []
    sessions = built["sessions"]
    assert [s["index"] for s in sessions] == [1, 2, 3, 4]
    assert [s["kind"] for s in sessions] == ["learn", "learn", "learn", "practice_exam"]
    assert [s["state"] for s in sessions] == ["next", "upcoming", "upcoming", "upcoming"]
    assert [s["check_in"] for s in sessions] == [True, False, False, False]
    assert all(s["session_id"] is None and s["finished_at"] is None for s in sessions)
    # Every concept planned once over the learn sessions, in learning order.
    learned = [c for s in sessions[:3] for c in s["concept_ids"]]
    assert learned == built["concept_ids"]
    assert sessions[3]["concept_ids"] == built["concept_ids"]
    # No length: no session is timed (owner, 2026-12-06)
    assert all("est_minutes" not in s for s in sessions)
    # Spread from today to the day before the exam (Dec 10).
    assert [s["date"] for s in sessions] == ["2025-12-01", "2025-12-03", "2025-12-06", "2025-12-09"]
    assert built["readiness_start"] == {n: BELIEFS[n] for n in built["concept_ids"]}
    assert free == [ME]


def test_preview_adds_what_a_picked_concept_needs_first(graph, syllabus, free):
    built = service.preview(ME, _draft(
        target=SimpleNamespace(kind="custom", ref_id=None), concept_ids=["c-rec"],
        practice_exam=False, session_count=3,
    ))
    assert built["concept_ids"] == ["c-stack", "c-rec"]
    assert built["prerequisite_ids"] == ["c-stack"]
    assert [s["kind"] for s in built["sessions"]] == ["learn"] * 3
    # No target day: every other day from today.
    assert [s["date"] for s in built["sessions"]] == ["2025-12-01", "2025-12-03", "2025-12-05"]


def test_a_dropped_prerequisite_is_not_added(graph, syllabus, free):
    built = service.preview(ME, _draft(
        target=SimpleNamespace(kind="custom", ref_id=None), concept_ids=["c-rec"], excluded_ids=["c-stack"],
        practice_exam=False, session_count=3,
    ))
    assert built["concept_ids"] == ["c-rec"]
    assert built["prerequisite_ids"] == []
    assert all(s["concept_ids"] == [] or s["concept_ids"] == ["c-rec"] for s in built["sessions"])


def test_nothing_reached_only_through_a_dropped_prerequisite_is_added(graph, syllabus, free, monkeypatch):
    # Big-O -> call stack -> recursion: dropping the call stack drops Big-O too.
    g = plan_beliefs.course_graph(ME, COURSE)
    g.edges[:] = [("c-bigo", "c-stack"), ("c-stack", "c-rec")]
    custom = dict(target=SimpleNamespace(kind="custom", ref_id=None), concept_ids=["c-rec"], practice_exam=False)
    assert service.preview(ME, _draft(**custom))["prerequisite_ids"] == ["c-bigo", "c-stack"]
    assert service.preview(ME, _draft(**custom, excluded_ids=["c-stack"]))["prerequisite_ids"] == []
    # an excluded id outside the course excludes nothing
    assert service.preview(ME, _draft(**custom, excluded_ids=["c-elsewhere"]))["prerequisite_ids"] == ["c-bigo", "c-stack"]


def test_preview_keeps_the_days_the_student_chose(graph, syllabus, free):
    days = ["2025-12-02", "2025-12-04", "2025-12-05", "2025-12-08"]
    built = service.preview(ME, _draft(dates=days))
    assert [s["date"] for s in built["sessions"]] == days


def test_a_whole_course_plan_with_no_pick_covers_the_course(graph, syllabus, free):
    built = service.preview(ME, _draft(target=SimpleNamespace(kind="course", ref_id=None), practice_exam=False))
    assert sorted(built["concept_ids"]) == sorted(ORDER)


def test_one_session_has_no_practice_exam(graph, syllabus, free):
    built = service.preview(ME, _draft(session_count=1))
    assert [s["kind"] for s in built["sessions"]] == ["learn"]


@pytest.mark.parametrize("draft, message", [
    (_draft(concept_ids=["c-elsewhere"]), "not in this course"),
    (_draft(target=SimpleNamespace(kind="custom", ref_id="exam-mid1")), "not for one exam"),
    (_draft(target=SimpleNamespace(kind="exam", ref_id=None)), "Pick the exam"),
    (_draft(target=SimpleNamespace(kind="exam", ref_id="exam-gone")), "was not found"),
    (_draft(target=SimpleNamespace(kind="exam", ref_id="x" * 101)), "was not found"),
    (_draft(target=SimpleNamespace(kind="custom", ref_id=None)), "at least one concept"),
    (_draft(dates=["not a day"]), "not a date"),
])
def test_preview_refuses_a_choice_that_does_not_hold(graph, syllabus, free, draft, message):
    with pytest.raises(PlanInvalid, match=message):
        service.preview(ME, draft)


@pytest.mark.parametrize("kind, ref, title", [("exam", "exam-mid1", "Midterm 1"), ("assignment", "ps-5", "Problem set 5")])
def test_an_item_the_outline_links_nothing_to_needs_a_pick_never_the_course(graph, syllabus, free, stored, kind, ref, title):
    """Owner, 2026-12-06: a zero-concept exam draft is a 422 naming the gap,
    for preview and create alike, never the whole course."""
    syllabus["links"] = {}
    draft = _draft(target=SimpleNamespace(kind=kind, ref_id=ref))
    message = f"Your syllabus doesn't list topics for {title} yet. Pick the concepts it covers."
    with pytest.raises(PlanInvalid, match=message):
        service.preview(ME, draft)
    with pytest.raises(PlanInvalid, match=message):
        service.create(ME, draft, MagicMock())
    stored.insert_plan.assert_not_called()
    # picked by hand, it plans just those
    assert service.preview(ME, _draft(concept_ids=["c-rec"]))["concept_ids"] == ["c-stack", "c-rec"]


# ── the practice exam's sample (owner, 2026-12-06) ─────────────────────────


def test_a_practice_exam_samples_the_weakest_across_the_sessions_up_to_its_capacity(graph, syllabus, free, monkeypatch):
    """A whole-course plan's exam is no longer every concept: at 21 minutes
    (7 a concept at practice cost) it is three, the weakest first and one
    from each learn session, and its estimate is the sample's."""
    monkeypatch.setattr("services.plans.split.PLAN_PRACTICE_CAPACITY", 21)
    built = service.preview(ME, _draft(target=SimpleNamespace(kind="course", ref_id=None)))
    *learn, exam = built["sessions"]
    assert exam["kind"] == "practice_exam"
    assert len(exam["concept_ids"]) == 3
    # below Proficient first, in turns across the learn sessions: the never
    # started call stack and trees lead theirs, then recursion (0.52) from the
    # call stack's session, before linked lists (0.24), the trees' second
    assert [s["concept_ids"] for s in learn] == [["c-bigo", "c-arrays"], ["c-stack", "c-rec"], ["c-lists", "c-trees"]]
    assert exam["concept_ids"] == ["c-stack", "c-rec", "c-trees"]  # plan order


def test_a_practice_exam_of_a_small_plan_is_the_whole_plan(graph, syllabus, free):
    built = service.preview(ME, _draft())  # 5 concepts, 3+3+7+7+7 = 27 of 45 minutes
    assert built["sessions"][-1]["concept_ids"] == built["concept_ids"]


def test_an_edit_samples_the_exam_again(graph, free, stored, monkeypatch):
    monkeypatch.setattr("services.plans.split.PLAN_PRACTICE_CAPACITY", 14)
    stored.get_plan.return_value = _plan()
    service.patch(ME, "plan-1", _patch(session_count=5), MagicMock())
    (_, rows), _ = stored.replace_open_sessions.call_args
    # the two weakest: the call stack (new), then linked lists (0.24)
    assert rows[-1]["kind"] == "practice_exam" and rows[-1]["concept_ids"] == ["c-stack", "c-lists"]


# ── a target due today (owner, 2026-12-06) ─────────────────────────────────


def test_a_target_due_today_is_one_session_today(graph, syllabus, free, stored):
    syllabus["rows"] = [{**MIDTERM, "due_date": TODAY.isoformat()}]
    built = service.preview(ME, _draft(session_count=4, dates=["2025-12-02", "2025-12-03", "2025-12-04", "2025-12-05"]))
    assert [(s["kind"], s["date"]) for s in built["sessions"]] == [("learn", "2025-12-01")]
    assert built["sessions"][0]["concept_ids"] == built["concept_ids"]
    service.create(ME, _draft(session_count=4), MagicMock())
    (row, sessions), _ = stored.insert_plan.call_args
    assert row["practice_exam"] is False
    assert [(s["idx"], s["planned_date"]) for s in sessions] == [(1, "2025-12-01")]


def test_a_target_due_tomorrow_still_plans_the_count(graph, syllabus, free):
    syllabus["rows"] = [{**MIDTERM, "due_date": "2025-12-02"}]
    built = service.preview(ME, _draft(session_count=3, practice_exam=False))
    assert len(built["sessions"]) == 3 and built["sessions"][0]["date"] == "2025-12-01"


def test_due_today_is_the_students_local_today(graph, syllabus, free, monkeypatch):
    """At 02:00 UTC on Dec 2 a midterm due Dec 2 is due today in UTC, and
    tomorrow in New York (still Dec 1 there): one session in UTC, the count
    in New York."""
    monkeypatch.setattr(service, "_today", REAL_TODAY)
    monkeypatch.setattr(service, "_now", lambda: LATE_EVENING_NY)
    syllabus["rows"] = [{**MIDTERM, "due_date": "2025-12-02"}]
    utc = service.preview(ME, _draft(session_count=3, practice_exam=False))
    local = service.preview(ME, _draft(session_count=3, practice_exam=False), tz_offset_min=300)
    assert [s["date"] for s in utc["sessions"]] == ["2025-12-02"]
    assert [s["date"] for s in local["sessions"]][0] == "2025-12-01" and len(local["sessions"]) == 3


def test_more_sessions_for_a_target_due_today_are_refused(graph, free, stored):
    plan = _plan(target={**_plan()["target"], "date": TODAY.isoformat()})
    stored.get_plan.return_value = plan
    with pytest.raises(PlanInvalid, match="Only today is left before Midterm 1"):
        service.patch(ME, "plan-1", _patch(session_count=5), MagicMock())
    stored.replace_open_sessions.assert_not_called()


# ── create ─────────────────────────────────────────────────────────────────


def test_create_stores_the_plan_and_its_sessions(graph, syllabus, free, stored):
    out = service.create(ME, _draft(note="Focus on proofs"), MagicMock())
    assert out == {"id": "plan-new", "stored": True}
    (row, sessions), _ = stored.insert_plan.call_args
    assert row == {
        "id": "plan-new", "user_id": ME, "course_id": COURSE,
        "target_kind": "exam", "target_ref": "exam-mid1", "target_title": "Midterm 1",
        "target_date": "2025-12-10", "status": "active",
        "concept_ids": ["c-bigo", "c-arrays", "c-stack", "c-rec", "c-lists"], "prerequisite_ids": [],
        "note": "Focus on proofs", "check_in": True, "practice_exam": True,
        "readiness_start": {n: BELIEFS[n] for n in ["c-bigo", "c-arrays", "c-stack", "c-rec", "c-lists"]},
    }
    assert [(s["idx"], s["kind"], s["planned_date"], s["check_in"]) for s in sessions] == [
        (1, "learn", "2025-12-01", True), (2, "learn", "2025-12-03", False),
        (3, "learn", "2025-12-06", False), (4, "practice_exam", "2025-12-09", False),
    ]
    assert free == [ME]


def test_create_stores_only_the_prerequisites_still_included(graph, syllabus, free, stored):
    custom = dict(target=SimpleNamespace(kind="custom", ref_id=None), concept_ids=["c-rec", "c-lists"], practice_exam=False)
    service.create(ME, _draft(**custom), MagicMock())
    (row, _), _ = stored.insert_plan.call_args
    assert (row["concept_ids"], row["prerequisite_ids"]) == (["c-stack", "c-rec", "c-lists"], ["c-stack"])
    service.create(ME, _draft(**custom, excluded_ids=["c-stack"]), MagicMock())
    (row, sessions), _ = stored.insert_plan.call_args
    assert (row["concept_ids"], row["prerequisite_ids"]) == (["c-rec", "c-lists"], [])
    assert "c-stack" not in {n for s in sessions for n in s["concept_ids"]}


def test_a_row_decides_between_exam_and_assignment(graph, syllabus, free, stored):
    service.create(ME, _draft(target=SimpleNamespace(kind="exam", ref_id="ps-5"), practice_exam=False), MagicMock())
    (row, _), _ = stored.insert_plan.call_args
    assert (row["target_kind"], row["target_title"], row["target_date"]) == ("assignment", "Problem set 5", "2025-12-12")
    assert row["note"] is None and row["practice_exam"] is False


def test_create_refuses_a_second_active_plan(graph, syllabus, free, stored):
    stored.active_plan.return_value = {"id": "plan-old"}
    with pytest.raises(PlanActive) as exc:
        service.create(ME, _draft(), MagicMock())
    assert exc.value.detail == "plan_active"
    stored.insert_plan.assert_not_called()


def test_a_crisis_note_makes_nothing_and_charges_nothing(graph, syllabus, free, stored, monkeypatch):
    support = SimpleNamespace()
    screens: list = []
    monkeypatch.setattr(service.crisis_support, "screen", lambda req, u, surface, text: screens.append((u, surface, text)) or support)
    monkeypatch.setattr(service.crisis_support, "json_body", lambda s: {"reply": "card", "crisis_support": {}})
    out = service.create(ME, _draft(note="the note"), MagicMock())
    assert out == {"reply": "card", "crisis_support": {}}
    assert screens == [(ME, "loop_goal", "the note")]
    assert free == []
    stored.insert_plan.assert_not_called()


# ── list, get ──────────────────────────────────────────────────────────────


def test_list_and_get(stored):
    stored.list_plans.return_value = [{"id": "p1"}]
    assert service.list_for(ME, None) == {"plans": [{"id": "p1"}]}
    stored.list_plans.assert_called_once_with(ME, None)
    stored.get_plan.return_value = {"id": "p1"}
    assert service.get(ME, "p1") == {"id": "p1"}
    stored.get_plan.return_value = None
    with pytest.raises(PlanNotFound):
        service.get(ME, "p1")


# ── patch ──────────────────────────────────────────────────────────────────


def _session(index, *, kind="learn", day=None, ids=(), check_in=False, session_id=None, finished_at=None):
    return {"index": index, "kind": kind, "state": "upcoming", "date": day, "concept_ids": list(ids),
            "check_in": check_in, "session_id": session_id, "finished_at": finished_at}


def _plan(**over):
    plan = {
        "id": "plan-1", "course_id": COURSE, "status": "active",
        "target": {"kind": "exam", "ref_id": "exam-mid1", "title": "Midterm 1", "date": "2025-12-10", "concept_ids": []},
        "concept_ids": ["c-bigo", "c-arrays", "c-stack", "c-rec", "c-lists"], "prerequisite_ids": [],
        "note": "",
        "sessions": [
            _session(1, day="2025-11-28", ids=["c-bigo", "c-arrays"], check_in=True, session_id="s-1",
                     finished_at="2025-11-28T19:00:00Z"),
            _session(2, day="2025-12-02", ids=["c-stack"]),
            _session(3, day="2025-12-05", ids=["c-rec", "c-lists"]),
            _session(4, kind="practice_exam", day="2025-12-09", ids=["c-bigo"]),
        ],
        "readiness_start": {}, "readiness_end": None, "created_at": "2025-11-27T10:00:00Z", "ended_at": None,
    }
    plan.update(over)
    return plan


def test_stopping_snapshots_the_beliefs(graph, free, stored):
    stored.get_plan.return_value = _plan()
    stored.update_plan.return_value = {"id": "plan-1", "status": "stopped"}
    out = service.patch(ME, "plan-1", _patch(status="stopped"), MagicMock())
    assert out == {"id": "plan-1", "status": "stopped"}
    (user_id, plan_id, fields), _ = stored.update_plan.call_args
    assert (user_id, plan_id, fields["status"]) == (ME, "plan-1", "stopped")
    assert fields["readiness_end"] == {n: BELIEFS[n] for n in _plan()["concept_ids"]}
    assert fields["ended_at"]
    stored.replace_open_sessions.assert_not_called()


@pytest.mark.parametrize("status", ["finished", "stopped"])
def test_an_ended_plan_is_not_edited(graph, free, stored, status):
    stored.get_plan.return_value = _plan(status=status)
    with pytest.raises(PlanEnded) as exc:
        service.patch(ME, "plan-1", _patch(note="x"), MagicMock())
    assert exc.value.detail == "plan_ended"
    stored.update_plan.assert_not_called()
    assert free == []


def test_a_missing_plan_is_not_found(graph, free, stored):
    stored.get_plan.return_value = None
    with pytest.raises(PlanNotFound):
        service.patch(ME, "plan-x", _patch(note="x"), MagicMock())


def test_a_note_alone_replans_nothing(graph, free, stored):
    stored.get_plan.return_value = _plan()
    stored.update_plan.return_value = {"id": "plan-1", "note": "new"}
    out = service.patch(ME, "plan-1", _patch(note="new"), MagicMock())
    assert out == {"id": "plan-1", "note": "new"}
    stored.update_plan.assert_called_once_with(ME, "plan-1", {"note": "new"}, require_active=True)
    stored.replace_open_sessions.assert_not_called()
    assert graph == []  # no graph read for a note
    assert free == [ME]


def test_more_sessions_replan_the_open_ones_and_keep_the_done_one(graph, free, stored):
    stored.get_plan.return_value = _plan()
    service.patch(ME, "plan-1", _patch(session_count=5), MagicMock())
    stored.update_plan.assert_not_called()
    (plan_id, rows), _ = stored.replace_open_sessions.call_args
    assert plan_id == "plan-1"
    assert [r["idx"] for r in rows] == [2, 3, 4, 5]
    assert [r["kind"] for r in rows] == ["learn", "learn", "learn", "practice_exam"]
    # Big-O and arrays are Proficient now: the open sessions cover the rest.
    learned = [c for r in rows[:3] for c in r["concept_ids"]]
    assert set(learned) == {"c-stack", "c-rec", "c-lists"}
    assert rows[3]["concept_ids"] == _plan()["concept_ids"]
    # A new count spreads the open days from today to the day before the exam.
    assert [r["planned_date"] for r in rows] == ["2025-12-01", "2025-12-03", "2025-12-06", "2025-12-09"]
    assert all(r["check_in"] is False for r in rows)


def test_the_same_count_keeps_the_open_days(graph, free, stored):
    stored.get_plan.return_value = _plan()
    service.patch(ME, "plan-1", _patch(session_count=4), MagicMock())
    stored.update_plan.assert_not_called()
    (_, rows), _ = stored.replace_open_sessions.call_args
    assert [r["planned_date"] for r in rows] == ["2025-12-02", "2025-12-05", "2025-12-09"]


def test_chosen_days_for_every_session_place_the_open_ones(graph, free, stored):
    stored.get_plan.return_value = _plan()
    days = ["2025-11-28", "2025-12-03", "2025-12-04", "2025-12-08"]
    service.patch(ME, "plan-1", _patch(dates=days), MagicMock())
    (_, rows), _ = stored.replace_open_sessions.call_args
    assert [r["planned_date"] for r in rows] == days[1:]


def test_new_concepts_are_scoped_again(graph, free, stored):
    stored.get_plan.return_value = _plan()
    service.patch(ME, "plan-1", _patch(concept_ids=["c-rec", "c-trees"]), MagicMock())
    stored.update_plan.assert_called_once_with(ME, "plan-1", {
        "concept_ids": ["c-stack", "c-rec", "c-trees"], "prerequisite_ids": ["c-stack"],
    }, require_active=True)
    (_, rows), _ = stored.replace_open_sessions.call_args
    assert {c for r in rows[:-1] for c in r["concept_ids"]} == {"c-stack", "c-rec", "c-trees"}


def test_a_plan_cannot_shrink_below_its_started_sessions(graph, free, stored):
    plan = _plan()
    plan["sessions"][2]["session_id"] = "s-3"  # session 3 started before 2: allowed
    stored.get_plan.return_value = plan
    with pytest.raises(PlanInvalid, match="fewer sessions"):
        service.patch(ME, "plan-1", _patch(session_count=2), MagicMock())
    service.patch(ME, "plan-1", _patch(session_count=4), MagicMock())
    (_, rows), _ = stored.replace_open_sessions.call_args
    assert [(r["idx"], r["kind"]) for r in rows] == [(2, "learn"), (4, "practice_exam")]


def test_a_crisis_note_edits_nothing(graph, free, stored, monkeypatch):
    stored.get_plan.return_value = _plan()
    monkeypatch.setattr(service.crisis_support, "screen", lambda *a: SimpleNamespace())
    monkeypatch.setattr(service.crisis_support, "json_body", lambda s: {"reply": "card"})
    assert service.patch(ME, "plan-1", _patch(note="the note", status="stopped"), MagicMock()) == {"reply": "card"}
    stored.update_plan.assert_not_called()
    assert free == []


def test_stopping_is_a_compare_and_set_on_the_plan_being_active(graph, free, stored):
    """Review finding 5: a stop racing the last session's finish."""
    stored.get_plan.return_value = _plan()
    stored.update_plan.side_effect = PlanEnded()
    with pytest.raises(PlanEnded):
        service.patch(ME, "plan-1", _patch(status="stopped"), MagicMock())
    assert stored.update_plan.call_args.kwargs == {"require_active": True}


def test_an_edit_writes_its_sessions_before_the_plans_fields(graph, free, stored):
    """Review finding 6: the sessions (the write that can be refused) go
    first, the concepts after."""
    stored.get_plan.return_value = _plan()
    service.patch(ME, "plan-1", _patch(concept_ids=["c-rec"]), MagicMock())
    names = [c[0] for c in stored.mock_calls if c[0] in ("replace_open_sessions", "update_plan")]
    assert names == ["replace_open_sessions", "update_plan"]


def test_a_refused_replan_leaves_the_plans_fields_as_they_were(graph, free, stored):
    stored.get_plan.return_value = _plan()
    stored.replace_open_sessions.side_effect = PlanInvalid("Plan session 2 has started; it is never replanned")
    with pytest.raises(PlanInvalid):
        service.patch(ME, "plan-1", _patch(concept_ids=["c-rec"]), MagicMock())
    stored.update_plan.assert_not_called()


def test_an_edit_never_schedules_a_concept_deleted_from_the_course(graph, free, stored):
    """Review finding 1: an id no longer in the course graph is dropped from
    the concepts a replan splits."""
    plan = _plan(concept_ids=["c-bigo", "c-gone", "c-stack", "c-rec", "c-lists"])
    stored.get_plan.return_value = plan
    service.patch(ME, "plan-1", _patch(session_count=5), MagicMock())
    (_, rows), _ = stored.replace_open_sessions.call_args
    assert all("c-gone" not in r["concept_ids"] for r in rows)
    assert rows[-1]["concept_ids"] == ["c-bigo", "c-stack", "c-rec", "c-lists"]


def test_an_edit_of_a_plan_whose_concepts_are_all_gone_asks_for_new_ones(graph, free, stored):
    stored.get_plan.return_value = _plan(concept_ids=["c-gone"])
    with pytest.raises(PlanInvalid, match="None of this plan's concepts"):
        service.patch(ME, "plan-1", _patch(session_count=5), MagicMock())
    stored.replace_open_sessions.assert_not_called()
    # A new pick replaces them.
    service.patch(ME, "plan-1", _patch(concept_ids=["c-rec"]), MagicMock())
    stored.replace_open_sessions.assert_called_once()


# ── the student's day (review finding 4) ──────────────────────────────────


#: 02:00 UTC on Dec 2 is still Dec 1 in New York (getTimezoneOffset 300).
LATE_EVENING_NY = datetime(2025, 12, 2, 2, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize("offset, day", [
    (0, date(2025, 12, 2)), (300, date(2025, 12, 1)), (-540, date(2025, 12, 2)),
    (10_000, date(2025, 12, 1)),  # clamped to UTC-12
])
def test_today_is_the_students_local_day(monkeypatch, offset, day):
    monkeypatch.setattr(service, "_now", lambda: LATE_EVENING_NY)
    assert REAL_TODAY(offset) == day


def test_options_cut_what_is_ahead_at_the_students_today(graph, syllabus, monkeypatch):
    monkeypatch.setattr(service, "_today", REAL_TODAY)
    monkeypatch.setattr(service, "_now", lambda: LATE_EVENING_NY)
    seen: list = []
    monkeypatch.setattr(plan_options, "_upcoming_rows", lambda e, today: seen.append(today) or [])
    service.options(ME, COURSE, tz_offset_min=300)
    service.options(ME, COURSE)
    assert seen == [date(2025, 12, 1), date(2025, 12, 2)]


def test_a_preview_plans_from_the_students_today(graph, syllabus, free, monkeypatch):
    monkeypatch.setattr(service, "_today", REAL_TODAY)
    monkeypatch.setattr(service, "_now", lambda: LATE_EVENING_NY)
    local = service.preview(ME, _draft(), tz_offset_min=300)
    utc = service.preview(ME, _draft())
    assert local["sessions"][0]["date"] == "2025-12-01"
    assert utc["sessions"][0]["date"] == "2025-12-02"


def test_create_and_edit_plan_from_the_students_today(graph, syllabus, free, stored, monkeypatch):
    days: list = []
    monkeypatch.setattr(service, "_today", lambda tz_offset_min=0: days.append(tz_offset_min) or TODAY)
    service.create(ME, _draft(), MagicMock(), tz_offset_min=300)
    stored.get_plan.return_value = _plan()
    service.patch(ME, "plan-1", _patch(session_count=5), MagicMock(), tz_offset_min=-60)
    assert days == [300, -60]


# ── the budget ─────────────────────────────────────────────────────────────


def test_writes_charge_the_shared_plan_budget(monkeypatch):
    charged: list = []
    monkeypatch.setattr(service, "enforce_abuse_limit", lambda limit, subject: charged.append((limit, subject)))
    service._charge(ME)
    assert charged == [(service.PLAN_LIMIT, ME)]
    assert (service.PLAN_LIMIT.name, service.PLAN_LIMIT.window_sec) == ("plan", 3600)


@pytest.mark.parametrize("raw, expected", [("", 120), ("300", 300), ("0", 120), ("lots", 120), ("-5", 120)])
def test_the_budget_reads_PLAN_RATE_LIMIT(monkeypatch, raw, expected):
    monkeypatch.setenv("PLAN_RATE_LIMIT", raw)
    assert service._limit("PLAN_RATE_LIMIT", 120) == expected
