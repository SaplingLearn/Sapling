"""What each lens found (services/graph_mode/lenses.py), over the shared
fixtures: the rows, the counts and the per-exam forecasts all come from one
model, so they are checked against each other as well as against the rules.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pytest

from services.graph_mode.exams import exam_slips, exams_from
from services.graph_mode.forecast import at_risk, project
from services.graph_mode.lenses import LENS_ROWS, build_lenses, concept_slips, ready_order
from services.graph_mode.model import build_model

FIXTURES = sorted((Path(__file__).parent / "fixtures" / "graph_mode").glob("*.json"))


def _load(path: Path):
    fx = json.loads(path.read_text())
    now = datetime.fromisoformat(fx["now"].replace("Z", "+00:00")).astimezone().replace(tzinfo=None)
    model = build_model(fx["nodes"], fx["edges"], now)
    coverage = {k: set(v) for k, v in fx["coverage_by_exam"].items()}
    exams = exams_from(fx["assignments"], fx["courses"], model, coverage, now)
    return model, exams


@pytest.fixture(params=FIXTURES, ids=lambda p: p.stem)
def loaded(request):
    return _load(request.param)


def test_ready_lists_every_ready_concept_once(loaded):
    model, _ = loaded
    order = ready_order(model)
    assert sorted(order) == sorted(c.id for c in model.concepts.values() if c.ready)
    assert len(order) == len(set(order))


def test_ready_ranks_by_what_it_unlocks_then_mastery(loaded):
    model, _ = loaded
    ranked = [model.concepts[i] for i in ready_order(model)]
    for a, b in zip(ranked, ranked[1:], strict=False):
        assert (-a.down, -a.desc, -a.p, a.id) <= (-b.down, -b.desc, -b.p, b.id)


def test_plan_items_come_first_in_the_order_added(loaded):
    model, _ = loaded
    ids = list(model.concepts)
    if len(ids) < 2:
        pytest.skip("needs two concepts")
    plan = [ids[-1], ids[0], "not-on-the-map"]
    order = ready_order(model, plan)
    assert order[:2] == [ids[-1], ids[0]]
    assert "not-on-the-map" not in order
    assert len(order) == len(set(order))


def test_ready_counts_agree(loaded):
    model, exams = loaded
    ready = build_lenses(model, exams)["ready"]
    assert ready["count"] == len(ready["ids"])
    assert sum(ready["by_course"].values()) == ready["count"]
    for course_id in ready["by_course"]:
        assert course_id in model.courses


def test_each_exam_lens_matches_the_forecast(loaded):
    model, exams = loaded
    lens = build_lenses(model, exams)["exam"]
    assert [x["id"] for x in lens["exams"]] == [e.id for e in exams]
    slipping = set()
    for exam, found in zip(exams, lens["exams"], strict=True):
        covered = [model.concepts[i] for i in exam.concept_ids if i in model.concepts]
        assert found["at_risk"] == [c.id for c in covered if at_risk(c, exam.days)]
        assert set(found["then"]) == {c.id for c in covered}
        for c in covered:
            assert found["then"][c.id] == pytest.approx(project(c, exam.days), abs=1e-4)
        rows = exam_slips(model, exam, LENS_ROWS)
        assert [r["concept_id"] for r in found["rows"]] == [r.concept.id for r in rows]
        assert len(found["rows"]) <= LENS_ROWS
        slipping.update(found["at_risk"])
    assert lens["count"] == len(slipping)


def test_a_concept_slip_is_for_the_soonest_exam_that_covers_it(loaded):
    model, exams = loaded
    slips = concept_slips(model, exams)
    for concept_id, slip in slips.items():
        covering = [e for e in exams if concept_id in e.concept_ids]
        soonest = min(covering, key=lambda e: (e.days, e.id))
        assert slip["exam_id"] == soonest.id
        c = model.concepts[concept_id]
        assert slip["then"] == pytest.approx(project(c, soonest.days), abs=1e-4)
        assert slip["at_risk"] == at_risk(c, soonest.days)
    covered = {i for e in exams for i in e.concept_ids if i in model.concepts}
    assert set(slips) == covered


def test_the_bridge_count_is_what_it_is_given(loaded):
    model, exams = loaded
    assert build_lenses(model, exams)["bridges"] == {"count": 0}
    assert build_lenses(model, exams, bridge_count=7)["bridges"] == {"count": 7}
