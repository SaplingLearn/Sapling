"""The one assembled payload (services/graph_mode/map.py::get_map).

The reads behind it are replaced with a shared fixture's rows, so this pins
what the map is assembled INTO: the keys the spec lists (8.3), the computed
fields on each concept, and that every part is computed from the same model.
"""

from __future__ import annotations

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
    monkeypatch.setattr(map_mod, "_enrollment_rows", AsyncMock(return_value=[]))
    monkeypatch.setattr(map_mod, "_assignments_for", AsyncMock(return_value=assignments))
    monkeypatch.setattr(map_mod, "_course_by_enrollment", AsyncMock(return_value={}))
    monkeypatch.setattr(map_mod, "_exam_coverage", AsyncMock(return_value=coverage))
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


@pytest.mark.anyio
async def test_activity_counts_only_the_answers_of_the_last_fourteen_days(monkeypatch):
    """Resting (spec 7.4) is ten ANSWERS in 14 days, so the read counts each
    answer by its own ``answered_at``; older answers still feed Stuck and
    Mix-up over the 30-day window."""
    from datetime import datetime, timezone

    from tests.db_fakes import fake_table

    now = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)
    ago = lambda days: (now - timedelta(days=days)).isoformat()  # noqa: E731
    handles = {name: fake_table() for name in ("quiz_attempts", "node_mastery_events", "quiz_responses")}
    handles["quiz_attempts"].select.return_value = [
        {"id": "a1", "concept_node_id": "n1", "questions_json": None, "completed_at": ago(20)},
        {"id": "a2", "concept_node_id": "n1", "questions_json": None, "completed_at": ago(2)},
    ]
    handles["node_mastery_events"].select.return_value = [
        {"node_id": "n1", "delta": 0.02, "created_at": ago(2)},
        {"node_id": "n1", "delta": -0.01, "created_at": ago(1)},
    ]
    old = [{"attempt_id": "a1", "question_index": i, "selected_index": 0, "is_correct": False, "answered_at": ago(20)} for i in range(3)]
    new = [{"attempt_id": "a2", "question_index": i, "selected_index": 1, "is_correct": True, "answered_at": ago(2)} for i in range(4)]
    # A row with no readable time is an answer, but not one of the 14 days'.
    odd = [{"attempt_id": "a2", "question_index": 4, "selected_index": 1, "is_correct": True, "answered_at": None}]
    handles["quiz_responses"].select.return_value = old + new + odd
    monkeypatch.setattr(map_mod, "table", lambda name: handles[name])

    act = (await map_mod._activity(["n1"], now))["n1"]
    assert len(act.responses) == 8
    assert act.responses_14d == 4
    assert act.net_14d == pytest.approx(0.01)
    assert act.attempts == 2


# ── Which concepts an exam covers ────────────────────────────────────────────


def _checklists(monkeypatch, by_course):
    """``get_checklist`` per course: a dict to serve, or an exception to raise."""
    def fake(user_id, course_id, semester=None):
        found = by_course[course_id]
        if isinstance(found, Exception):
            raise found
        return found

    reported = AsyncMock(return_value=False)
    monkeypatch.setattr(map_mod, "get_checklist", fake)
    monkeypatch.setattr(map_mod, "report_empty_result_async", reported)
    return reported


@pytest.mark.anyio
async def test_an_exams_concepts_are_the_apps_own_assessment_links(monkeypatch):
    """The checklist's `assessment_concepts` (services/assessment_links.py) is
    THE link between an exam and its concepts: the Study hub and the calendar
    read it, and so does the By exam day lens."""
    reported = _checklists(monkeypatch, {
        "c1": {"assessment_concepts": {"exam-1": ["n1", "n2"], "hw-1": ["n2"], "exam-9": []}, "topics": []},
        "c2": {"assessment_concepts": {"exam-2": ["n7"]}, "topics": []},
    })
    out = await map_mod._exam_coverage(UID, {"c1", "c2"}, "Fall 2026")
    assert out == {"exam-1": {"n1", "n2"}, "hw-1": {"n2"}, "exam-2": {"n7"}}
    assert reported.await_args.kwargs["count"] == 3
    assert reported.await_args.kwargs["plausible"] is False


@pytest.mark.anyio
async def test_an_unreadable_checklist_leaves_its_exams_on_the_whole_course(monkeypatch):
    reported = _checklists(monkeypatch, {
        "c1": RuntimeError("postgrest down"),
        "c2": {"assessment_concepts": {"exam-2": ["n7"]}, "topics": []},
    })
    assert await map_mod._exam_coverage(UID, {"c1", "c2"}, None) == {"exam-2": {"n7"}}
    reported.assert_awaited_once()


@pytest.mark.anyio
async def test_a_listed_exam_with_no_concepts_is_reported_as_a_lost_link(monkeypatch):
    """A topic lists the exam, yet the link map names no concept for it: the
    exam falls back to the whole course, and the empty result is reported."""
    reported = _checklists(monkeypatch, {
        "c1": {"assessment_concepts": {}, "topics": [{"assessments": [{"id": "exam-1"}]}, {"assessments": []}]},
    })
    assert await map_mod._exam_coverage(UID, {"c1"}, None) == {}
    kwargs = reported.await_args.kwargs
    assert reported.await_args.args == ("graph_mode.exam_coverage",)
    assert (kwargs["count"], kwargs["plausible"], kwargs["payload"]) == (0, True, {"unresolved_items": 1})
    assert kwargs["feature"] == "graph_mode"
