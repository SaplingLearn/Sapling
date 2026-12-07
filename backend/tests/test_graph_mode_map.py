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
    map_mod.aget_graph.assert_awaited_once_with(UID, "Fall 2026")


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
    activity = signals_mod.Activity(events_14d=signals_mod.RESTING_EVENTS, net_14d=0.0)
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
