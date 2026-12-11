"""The one assembled payload (services/graph_mode/map.py::get_map).

The reads behind it are replaced with a shared fixture's rows, so this pins
what the map is assembled INTO: the keys the spec lists (8.3), the computed
fields on each concept, and that every part is computed from the same model.
"""

from __future__ import annotations

import asyncio
import json
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from services.graph_mode import map as map_mod
from services.graph_mode import signals as signals_mod

FIXTURE = Path(__file__).parent / "fixtures" / "graph_mode" / "stale_growing_exams.json"
UID = "user_andres"


@pytest.fixture
def reads(monkeypatch):
    fx = json.loads(FIXTURE.read_text())
    # Due dates relative to today, so "days until" does not depend on the day
    # the suite runs.
    assignments = [dict(a) for a in fx["assignments"]]
    for i, a in enumerate(assignments):
        if a.get("due_date"):
            a["due_date"] = (date.today() + timedelta(days=5 + i)).isoformat()
    graph = {"nodes": [dict(n) for n in fx["nodes"]], "edges": fx["edges"], "stats": {"mastered": 1}}
    coverage = {k: set(v) for k, v in fx["coverage_by_exam"].items()}
    reported = AsyncMock(return_value=False)
    monkeypatch.setattr(map_mod, "aget_graph", AsyncMock(return_value=graph))
    monkeypatch.setattr(map_mod, "aget_courses", AsyncMock(return_value=fx["courses"]))
    monkeypatch.setattr(map_mod, "_assignments_for", AsyncMock(return_value=assignments))
    monkeypatch.setattr(map_mod, "_exam_coverage", AsyncMock(return_value=(coverage, set())))
    monkeypatch.setattr(map_mod, "_activity", AsyncMock(return_value={}))
    monkeypatch.setattr(map_mod, "report_empty_result_async", reported)
    return {"fx": fx, "reported": reported, "activity": map_mod._activity}


@pytest.mark.anyio
async def test_the_payload_has_every_key_the_spec_lists(reads):
    out = await map_mod.get_map(UID, "Fall 2026")
    for key in ("nodes", "edges", "courses", "exams", "lenses", "constants", "stats"):
        assert key in out, key
    assert set(out["lenses"]) == {"ready", "exam", "bridges"}
    assert out["stats"] == {"mastered": 1}
    map_mod.aget_graph.assert_awaited_once_with(UID, "Fall 2026", skill=True)


@pytest.mark.anyio
async def test_every_concept_carries_its_computed_fields(reads):
    out = await map_mod.get_map(UID)
    concepts = [n for n in out["nodes"] if not n.get("is_subject_root")]
    assert concepts
    for n in concepts:
        for key in (
            "stage", "stage_reason", "needs", "unlocks", "ready", "further",
            "further_open", "ago", "tools", "signals", "slip",
        ):
            assert key in n, (n["id"], key)
        assert n["stage"] in out["constants"]["stage_names"]
    for root in (n for n in out["nodes"] if n.get("is_subject_root")):
        assert "stage" not in root


@pytest.mark.anyio
async def test_the_lenses_and_the_concepts_agree(reads):
    out = await map_mod.get_map(UID)
    by_id = {n["id"]: n for n in out["nodes"]}
    ready = out["lenses"]["ready"]
    assert sorted(ready["ids"]) == sorted(i for i, n in by_id.items() if n.get("ready"))
    exam_ids = [e["id"] for e in out["exams"]]
    assert [x["id"] for x in out["lenses"]["exam"]["exams"]] == exam_ids
    for exam, lens in zip(out["exams"], out["lenses"]["exam"]["exams"], strict=True):
        assert set(lens["then"]) <= set(exam["concept_ids"])
        assert set(lens["at_risk"]) <= set(lens["then"])
    for n in by_id.values():
        slip = n.get("slip")
        if slip:
            assert slip["exam_id"] in exam_ids


@pytest.mark.anyio
async def test_a_signal_read_reaches_the_concept(reads, monkeypatch):
    fx = reads["fx"]
    concept = next(n for n in fx["nodes"] if not n.get("is_subject_root"))
    activity = signals_mod.Activity(responses_14d=signals_mod.RESTING_RESPONSES, net_14d=0.0)
    monkeypatch.setattr(map_mod, "_activity", AsyncMock(return_value={concept["id"]: activity}))
    out = await map_mod.get_map(UID)
    found = next(n for n in out["nodes"] if n["id"] == concept["id"])
    assert [s["key"] for s in found["signals"]] == ["resting"]
    assert found["signals"][0]["name"] == "Resting"


@pytest.mark.anyio
async def test_an_empty_history_is_reported_only_when_it_is_implausible(reads):
    await map_mod.get_map(UID)
    (call,) = [c for c in reads["reported"].await_args_list if c.args[0] == "graph_mode.activity"]
    assert call.kwargs["count"] == 0
    assert call.kwargs["feature"] == "graph_mode"
    # The fixture has concepts studied inside the Resting window.
    assert call.kwargs["plausible"] is True


@pytest.mark.anyio
async def test_the_reads_that_need_only_the_graph_run_at_once(reads, monkeypatch):
    """The exams, the history, the bridges and the plan each wait here until
    all four have started: read one after another, the first never returns."""
    barrier = asyncio.Barrier(4)

    async def waits(answer):
        await asyncio.wait_for(barrier.wait(), 2)
        return answer

    monkeypatch.setattr(map_mod, "read_exams", lambda *a: waits(([], [])))
    monkeypatch.setattr(map_mod, "_activity", lambda *a: waits({}))
    monkeypatch.setattr(map_mod, "_bridges", lambda *a: waits([]))
    monkeypatch.setattr(map_mod.plan_mod, "read_open", AsyncMock(return_value=[]))
    monkeypatch.setattr(map_mod.plan_mod, "open_items", lambda *a: waits([]))
    out = await map_mod.get_map(UID)
    assert out["exams"] == [] and out["plan"] == [] and out["bridges"] == []


@pytest.mark.anyio
async def test_the_change_keys_move_with_what_the_student_sees(reads):
    first = await map_mod.get_map(UID)
    keys = map_mod.change_keys(first)
    assert keys == map_mod.change_keys(first)
    moved = json.loads(json.dumps(first))
    concept = next(n for n in moved["nodes"] if not n.get("is_subject_root"))
    concept["stage"] = "review" if concept["stage"] != "review" else "fading"
    assert map_mod.change_keys(moved) != keys
    if first["exams"]:
        closer = json.loads(json.dumps(first))
        closer["exams"][0]["days"] -= 1
        assert map_mod.change_keys(closer) != keys


def _paged_reads(monkeypatch, rows_by_table, voided=()):
    """``apage_all`` over canned rows (recording each read's order), and the
    student's void journal."""
    reads: dict[str, dict] = {}

    async def apage_all(handle, columns="*", *, filters=None, order, **_kw):
        reads[handle] = {"columns": columns, "filters": filters, "order": order}
        for row in rows_by_table.get(handle, []):
            yield row

    voids = []
    v2_rows = list(rows_by_table.get("quiz_v2", []))

    def concept_answers(user_id, node_ids, *, since):
        reads["quiz_v2"] = {"user_id": user_id, "node_ids": list(node_ids), "since": since}
        return v2_rows

    monkeypatch.setattr(map_mod, "table", lambda name: name)
    monkeypatch.setattr(map_mod, "apage_all", apage_all)
    monkeypatch.setattr(map_mod, "concept_answers", concept_answers)
    monkeypatch.setattr(
        map_mod, "voided_event_ids",
        lambda *, user_id: voids.append(user_id) or set(voided),
    )
    return reads, voids


@pytest.mark.anyio
async def test_activity_counts_only_the_answers_of_the_last_fourteen_days(monkeypatch):
    """Resting (spec 7.4) is ten ANSWERS in 14 days, so the read counts each
    answer by its own ``answered_at``; older answers still feed Stuck and
    Mix-up over the 30-day window."""
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    ago = lambda days: (now - timedelta(days=days)).isoformat()  # noqa: E731
    old = [{"attempt_id": "a1", "question_index": i, "selected_index": 0, "is_correct": False, "answered_at": ago(20)} for i in range(3)]
    new = [{"attempt_id": "a2", "question_index": i, "selected_index": 1, "is_correct": True, "answered_at": ago(2)} for i in range(4)]
    # A row with no readable time is an answer, but not one of the 14 days'.
    odd = [{"attempt_id": "a2", "question_index": 4, "selected_index": 1, "is_correct": True, "answered_at": None}]
    _paged_reads(monkeypatch, {
        "quiz_attempts": [
            {"id": "a1", "concept_node_id": "n1", "questions_json": None, "completed_at": ago(20)},
            {"id": "a2", "concept_node_id": "n1", "questions_json": None, "completed_at": ago(2)},
        ],
        "node_mastery_events": [
            {"id": "e1", "node_id": "n1", "delta": 0.02, "created_at": ago(2)},
            {"id": "e2", "node_id": "n1", "delta": -0.01, "created_at": ago(1)},
        ],
        "quiz_responses": old + new + odd,
    })

    act = (await map_mod._activity(UID, ["n1"], now))["n1"]
    assert len(act.responses) == 8
    assert act.responses_14d == 4
    assert act.net_14d == pytest.approx(0.01)
    assert act.attempts == 2


@pytest.mark.anyio
async def test_activity_reads_every_row_in_a_total_order(monkeypatch):
    """Each read is paged past PostgREST's row cap (``apage_all``), and offset
    paging is only sound over a total order: the timestamp, then ``id``."""
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    reads, _ = _paged_reads(monkeypatch, {
        "quiz_attempts": [{"id": "a1", "concept_node_id": "n1", "questions_json": None,
                           "completed_at": now.isoformat()}],
        "node_mastery_events": [{"id": "e1", "node_id": "n1", "delta": 0.1,
                                 "created_at": now.isoformat()}],
    })
    await map_mod._activity(UID, ["n1"], now)
    assert {name: r["order"] for name, r in reads.items() if name != "quiz_v2"} == {
        "quiz_attempts": "completed_at.asc,id.asc",
        "node_mastery_events": "created_at.asc,id.asc",
        "quiz_responses": "answered_at.asc,id.asc",
    }
    assert reads["node_mastery_events"]["columns"].split(",")[0] == "id"


@pytest.mark.anyio
async def test_activity_leaves_voided_evidence_out_of_the_net_move(monkeypatch):
    """Spec §13 A123: an event graded against a staff-retired item moved no
    mastery that stands (as aget_graph leaves it out of the week)."""
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    _, voids = _paged_reads(monkeypatch, {
        "node_mastery_events": [
            {"id": "e1", "node_id": "n1", "delta": 0.05, "created_at": now.isoformat()},
            {"id": "e2", "node_id": "n1", "delta": 0.30, "created_at": now.isoformat()},
            {"id": "e3", "node_id": "n2", "delta": 0.20, "created_at": now.isoformat()},
        ],
    }, voided={"e2", "e3"})
    out = await map_mod._activity(UID, ["n1", "n2"], now)
    assert voids == [UID]
    assert out["n1"].net_14d == pytest.approx(0.05)
    assert "n2" not in out  # its only event was void: no history at all


# ── Which concepts an exam covers ────────────────────────────────────────────


def _links(monkeypatch, by_course, scope=None):
    """``assessment_concepts`` per course: a dict to serve, or an exception to
    raise. Records the (course, enrollment) each read was for."""
    seen: list[tuple[str, str]] = []

    def fake(user_id, course_id, enrollment_id):
        assert user_id == UID
        seen.append((course_id, enrollment_id))
        found = by_course[course_id]
        if isinstance(found, Exception):
            raise found
        return found

    def resolve(user_id, course_id, semester):
        assert scope is not None, "one enrollment needs no term resolution"
        return {"enrollment_id": scope(course_id, semester)}

    monkeypatch.setattr(map_mod, "assessment_concepts", fake)
    monkeypatch.setattr(map_mod, "resolve_scope", resolve)
    return seen


@pytest.mark.anyio
async def test_an_exams_concepts_are_the_apps_own_assessment_links(monkeypatch):
    """`assessment_concepts` (services/assessment_links.py) is THE link
    between an exam and its concepts: the Study hub, New plan and the
    calendar read it, and so does the By exam day lens. It is read per
    course, for the course's enrollment, never through the whole checklist."""
    seen = _links(monkeypatch, {
        "c1": {"exam-1": ["n1", "n2"], "hw-1": ["n2"], "exam-9": []},
        "c2": {"exam-2": ["n7"]},
    })
    out, read = await map_mod._exam_coverage(UID, {"c1": ["e1"], "c2": ["e2"]}, "Fall 2026")
    assert out == {"exam-1": {"n1", "n2"}, "hw-1": {"n2"}, "exam-2": {"n7"}}
    assert read == {"c1", "c2"}
    assert sorted(seen) == [("c1", "e1"), ("c2", "e2")]
    assert not hasattr(map_mod, "get_checklist")


@pytest.mark.anyio
async def test_a_course_taken_twice_reads_the_terms_enrollment(monkeypatch):
    seen = _links(
        monkeypatch, {"c1": {"exam-1": ["n1"]}},
        scope=lambda course, semester: f"{course}-{semester}",
    )
    out, _ = await map_mod._exam_coverage(UID, {"c1": ["e-old", "e-new"], "c9": []}, "Fall 2026")
    assert out == {"exam-1": {"n1"}}
    assert seen == [("c1", "c1-Fall 2026")]


@pytest.mark.anyio
async def test_unreadable_links_leave_their_exams_on_the_whole_course(monkeypatch):
    _links(monkeypatch, {"c1": RuntimeError("postgrest down"), "c2": {"exam-2": ["n7"]}})
    out, read = await map_mod._exam_coverage(UID, {"c1": ["e1"], "c2": ["e2"]}, None)
    assert out == {"exam-2": {"n7"}}
    assert read == {"c2"}


@pytest.mark.anyio
async def test_the_courses_links_are_read_at_once(monkeypatch):
    """Each course's read waits until the other has started: read one after
    another, the first would time out."""
    import threading

    barrier = threading.Barrier(2, timeout=5)

    def fake(user_id, course_id, enrollment_id):
        barrier.wait()
        return {f"exam-{course_id}": ["n1"]}

    monkeypatch.setattr(map_mod, "assessment_concepts", fake)
    out, read = await map_mod._exam_coverage(UID, {"c1": ["e1"], "c2": ["e2"]}, None)
    assert read == {"c1", "c2"} and set(out) == {"exam-c1", "exam-c2"}


def _exam(exam_id, course_id, coverage, concept_ids):
    return map_mod.Exam(id=exam_id, title="Midterm", course_id=course_id, due=date.today(),
                        days=3, concept_ids=concept_ids, coverage=coverage)


@pytest.mark.anyio
async def test_an_exam_the_links_should_have_named_is_reported_as_lost(monkeypatch):
    """The links name an upcoming exam in a course with concepts by its
    calendar at the least, so one left on the whole course in a course whose
    links were read is a lost link."""
    reported = AsyncMock(return_value=False)
    monkeypatch.setattr(map_mod, "report_empty_result_async", reported)
    exams = [
        _exam("exam-1", "c1", "course", ["n1", "n2"]),   # lost
        _exam("exam-2", "c2", "course", ["n7"]),         # c2 unread: no claim
        _exam("exam-3", "c3", "course", []),             # no concepts to name
        _exam("exam-4", "c1", "topics", ["n1"]),
    ]
    await map_mod._report_lost_links(UID, {}, {"c1", "c3"}, exams)
    kwargs = reported.await_args.kwargs
    assert reported.await_args.args == ("graph_mode.exam_coverage",)
    assert (kwargs["count"], kwargs["plausible"], kwargs["payload"]) == (0, True, {"unresolved_items": 1})
    assert kwargs["feature"] == "graph_mode"

    await map_mod._report_lost_links(UID, {}, {"c3"}, exams)
    assert reported.await_args.kwargs["plausible"] is False


def test_the_course_counts_come_from_the_nodes_in_hand():
    nodes = [
        {"id": "r1", "course_id": "c1", "is_subject_root": True},
        {"id": "r2", "course_id": "c2", "is_subject_root": True},
        {"id": "a", "course_id": "c1"}, {"id": "b", "course_id": "c1"},
        {"id": "x", "course_id": "elsewhere"},
    ]
    assert map_mod._node_counts(nodes) == {"c1": 2, "c2": 0}


@pytest.mark.anyio
async def test_read_exams_reads_each_course_list_and_enrollment_once(monkeypatch):
    """The course list carries every enrollment, so neither the enrollments
    nor a course's node count is read again; the assignments and the links
    run together, and only a course on the map has its links read."""
    due = (date.today() + timedelta(days=4)).isoformat()
    courses = [
        {"course_id": "c1", "course_name": "Biology", "enrollment_ids": ["e1"]},
        {"course_id": "c9", "course_name": "Old", "enrollment_ids": ["e9"]},
    ]
    counts_asked = []

    async def aget_courses(user_id, node_counts=None):
        counts_asked.append(node_counts)
        return courses

    assignments = AsyncMock(return_value=[
        {"id": "exam-1", "title": "Midterm", "assignment_type": "exam",
         "due_date": due, "enrollment_id": "e1"},
    ])
    seen = _links(monkeypatch, {"c1": {"exam-1": ["n1"]}})
    monkeypatch.setattr(map_mod, "aget_courses", aget_courses)
    monkeypatch.setattr(map_mod, "_assignments_for", assignments)
    monkeypatch.setattr(map_mod, "report_empty_result_async", AsyncMock(return_value=False))
    nodes = [
        {"id": "r1", "course_id": "c1", "is_subject_root": True, "concept_name": "Biology"},
        {"id": "n1", "course_id": "c1", "concept_name": "Cells", "mastery_score": 0.5},
        {"id": "n2", "course_id": "c1", "concept_name": "DNA", "mastery_score": 0.5},
    ]
    model = map_mod.build_model(nodes, [])

    out_courses, exams = await map_mod.read_exams(UID, None, model, nodes)

    assert out_courses == courses
    assert counts_asked == [{"c1": 2}]
    assignments.assert_awaited_once_with(["e1", "e9"])
    assert seen == [("c1", "e1")]
    assert [(e.id, e.course_id, e.coverage, e.concept_ids) for e in exams] == [
        ("exam-1", "c1", "topics", ["n1"])]


# ── Both quizzes' answers feed the signals ────────────────────────────────────


def _at(now, days):
    return (now - timedelta(days=days)).isoformat()


@pytest.mark.anyio
async def test_the_old_quizs_attempts_are_read_as_the_student(monkeypatch):
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    reads, _ = _paged_reads(monkeypatch, {
        "quiz_attempts": [{"id": "a1", "concept_node_id": "n1", "questions_json": None,
                           "completed_at": now.isoformat()}],
    })
    await map_mod._activity(UID, ["n1"], now)
    assert reads["quiz_attempts"]["filters"]["user_id"] == f"eq.{UID}"
    assert reads["quiz_v2"]["user_id"] == UID and reads["quiz_v2"]["node_ids"] == ["n1"]


@pytest.mark.anyio
async def test_two_wrong_written_answers_are_not_a_mix_up(monkeypatch):
    """A written answer stores no option (NULL): two of them on the same
    question in two attempts are not "the same wrong option". They are still
    answers to Stuck and Resting."""
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(map_mod, "_question_hashes", lambda attempt: ["q-same"])
    _paged_reads(monkeypatch, {
        "quiz_attempts": [
            {"id": "a1", "concept_node_id": "n1", "questions_json": None, "completed_at": _at(now, 3)},
            {"id": "a2", "concept_node_id": "n1", "questions_json": None, "completed_at": _at(now, 2)},
        ],
        "quiz_responses": [
            {"attempt_id": "a1", "question_index": 0, "selected_index": None,
             "is_correct": False, "answered_at": _at(now, 3)},
            {"attempt_id": "a2", "question_index": 0, "selected_index": None,
             "is_correct": False, "answered_at": _at(now, 2)},
        ],
    })
    act = (await map_mod._activity(UID, ["n1"], now))["n1"]
    assert [r.selected_index for r in act.responses] == [None, None]
    assert act.responses_14d == 2
    concept = map_mod.build_model([{"id": "n1", "concept_name": "Cells", "course_id": "c1"}], []).concepts["n1"]
    assert signals_mod.signals_for(concept, act) == []
    # The same wrong OPTION twice still is one.
    act.responses = [signals_mod.Response("a1", "q-same", 2, False),
                     signals_mod.Response("a2", "q-same", 2, False)]
    assert [s.key for s in signals_mod.signals_for(concept, act)] == ["mix_up"]


def _v2(session, concept, outcome, at, qhash="v2-q"):
    return {"session_id": session, "concept_node_id": concept, "question_hash": qhash,
            "outcome": outcome, "answered_at": at}


@pytest.mark.anyio
async def test_quiz_v2_answers_join_the_old_quizs_in_time_order(monkeypatch):
    """A quiz v2 session is one attempt; its answers interleave with the old
    quiz's by time, so Stuck reads one run across both."""
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    _paged_reads(monkeypatch, {
        "quiz_attempts": [
            {"id": "a1", "concept_node_id": "n1", "questions_json": None, "completed_at": _at(now, 5)},
        ],
        "quiz_responses": [
            {"attempt_id": "a1", "question_index": 0, "selected_index": 1,
             "is_correct": True, "answered_at": _at(now, 5)},
        ],
        "quiz_v2": [
            _v2("qs_1", "n1", "wrong", _at(now, 6)),
            _v2("qs_2", "n1", "correct", _at(now, 4)),
            _v2("qs_2", "n2", "partial", _at(now, 4)),
        ],
    })
    out = await map_mod._activity(UID, ["n1", "n2"], now)
    assert [(r.attempt_id, r.is_correct, r.selected_index) for r in out["n1"].responses] == [
        ("qs_1", False, None), ("a1", True, 1), ("qs_2", True, None)]
    assert out["n1"].attempts == 3
    assert [(r.attempt_id, r.is_correct) for r in out["n2"].responses] == [("qs_2", False)]


@pytest.mark.anyio
@pytest.mark.parametrize("moves, counted", [(False, 1), (True, 3)])
async def test_quiz_v2_answers_count_for_resting_only_once_they_move_mastery(
    monkeypatch, moves, counted,
):
    """Until quiz v2's evidence is on (#1015) its answers move no mastery, so
    a concept answered often there would read as practised and not moving."""
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(map_mod, "_v2_moves_mastery", lambda: moves)
    _paged_reads(monkeypatch, {
        "quiz_attempts": [
            {"id": "a1", "concept_node_id": "n1", "questions_json": None, "completed_at": _at(now, 1)},
        ],
        "quiz_responses": [
            {"attempt_id": "a1", "question_index": 0, "selected_index": 1,
             "is_correct": True, "answered_at": _at(now, 1)},
        ],
        "quiz_v2": [_v2("qs_1", "n1", "wrong", _at(now, 2)), _v2("qs_1", "n1", "correct", _at(now, 2))],
    })
    act = (await map_mod._activity(UID, ["n1"], now))["n1"]
    assert len(act.responses) == 3
    assert act.responses_14d == counted


def test_quiz_v2_moves_mastery_follows_its_evidence_seam(monkeypatch):
    from services.quiz_v2 import wire

    monkeypatch.setattr(wire, "LEARNING_SYSTEM", False)
    assert map_mod._v2_moves_mastery() is False
    monkeypatch.setattr(wire, "LEARNING_SYSTEM", True)
    assert map_mod._v2_moves_mastery() is True


@pytest.mark.anyio
async def test_an_unreadable_quiz_v2_costs_its_answers_not_the_map(monkeypatch):
    from datetime import datetime, timezone

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    _paged_reads(monkeypatch, {
        "node_mastery_events": [{"id": "e1", "node_id": "n1", "delta": 0.1, "created_at": now.isoformat()}],
    })

    def broken(*_a, **_k):
        raise RuntimeError("postgrest down")

    monkeypatch.setattr(map_mod, "concept_answers", broken)
    out = await map_mod._activity(UID, ["n1"], now)
    assert out["n1"].net_14d == pytest.approx(0.1) and out["n1"].responses == []


def test_quiz_v2s_concept_answers_are_the_students_own_graded_answers(monkeypatch):
    """The store read behind the signals: the student's own items through the
    session that owns each, then only those items' graded answers, oldest
    first. Plaintext columns only: nothing is decrypted."""
    from services.quiz_v2 import store

    reads = []

    def page_all(handle, columns="*", *, filters=None, order):
        reads.append((handle, columns, filters, order))
        if handle == "quiz_v2_items":
            return iter([
                {"id": "qi_1", "session_id": "qs_1", "concept_node_id": "n1", "question_hash": "h1"},
                {"id": "qi_2", "session_id": "qs_2", "concept_node_id": "n2", "question_hash": None},
            ])
        return iter([
            {"id": "qr_2", "item_id": "qi_2", "outcome": "wrong", "answered_at": "2026-12-06T10:00:00+00:00"},
            {"id": "qr_1", "item_id": "qi_1", "outcome": "correct", "answered_at": "2026-12-05T10:00:00+00:00"},
        ])

    monkeypatch.setattr(store, "table", lambda name: name)
    monkeypatch.setattr(store, "page_all", page_all)

    out = store.concept_answers(UID, ["n1", "n2", "n1"], since="2026-11-07T00:00:00+00:00")

    assert out == [
        {"session_id": "qs_1", "concept_node_id": "n1", "question_hash": "h1",
         "outcome": "correct", "answered_at": "2026-12-05T10:00:00+00:00"},
        {"session_id": "qs_2", "concept_node_id": "n2", "question_hash": "",
         "outcome": "wrong", "answered_at": "2026-12-06T10:00:00+00:00"},
    ]
    (items, columns, filters, _), (responses, r_columns, r_filters, r_order) = reads
    assert items == "quiz_v2_items" and "quiz_v2_sessions!inner(user_id)" in columns
    assert filters["quiz_v2_sessions.user_id"] == f"eq.{UID}"
    assert filters["concept_node_id"] == 'in.("n1","n2")'
    assert filters["is_spare"] == "is.false"
    assert responses == "quiz_v2_item_responses"
    assert "answer_json" not in r_columns and "feedback_json" not in r_columns
    assert r_filters["item_id"] == 'in.("qi_1","qi_2")'
    assert r_filters["outcome"] == "in.(correct,partial,wrong)"
    assert r_order == "answered_at.asc,id.asc"

    reads.clear()
    assert store.concept_answers("", ["n1"], since="x") == []
    assert store.concept_answers(UID, [], since="x") == []
    assert reads == []
