"""The map tools' answers (services/graph_mode/tools.py): the bodies of the
route / trace / what-if / exam-slips handlers, over the map's own read.

``get_map`` is replaced with a small fixed payload, so these pin the answers'
shape and the failures, not the reads behind the map (``test_graph_mode_map``).
"""
from datetime import date, datetime, timedelta, timezone

import pytest

import services.graph_mode as graph_mode
from services.graph_mode import limits, tools

UID = "user_andres"
COURSE = "course-cs"


def _node(node_id, name, mastery, **extra):
    recent = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
    return {
        "id": node_id,
        "concept_name": name,
        "name": name,
        "course_id": COURSE,
        "mastery_score": mastery,
        "mastery_tier": graph_mode.tier_for(mastery),
        "is_subject_root": False,
        "last_studied_at": recent if mastery > 0 else None,
        "week_delta": 0.0,
        **extra,
    }


def _payload():
    """a (mastered) → b (weak) → c (weaker) → d (not started); the course root
    holds them. An exam in 20 days covers b and c."""
    nodes = [
        {"id": "root", "concept_name": "CS 101", "name": "CS 101", "course_id": COURSE,
         "mastery_score": 0.5, "is_subject_root": True},
        _node("a", "Alpha", 0.9),
        _node("b", "Beta", 0.5),
        _node("c", "Gamma", 0.3),
        _node("d", "Delta", 0.0),
    ]
    edges = [
        {"source": "a", "target": "b", "relationship_type": "prerequisite"},
        {"source": "b", "target": "c", "relationship_type": "prerequisite"},
        {"source": "c", "target": "d", "relationship_type": "prerequisite"},
    ]
    due = date.today() + timedelta(days=20)
    exams = [{
        "id": "exam-1", "title": "Midterm", "course_id": COURSE, "due": due.isoformat(),
        "days": 20, "concept_ids": ["b", "c"], "coverage": "topics",
    }]
    return {"nodes": nodes, "edges": edges, "courses": [], "exams": exams, "constants": {}, "stats": {}}


@pytest.fixture(autouse=True)
def the_map(monkeypatch):
    calls = []

    async def fake_get_map(user_id, semester=None):
        calls.append((user_id, semester))
        return _payload()

    monkeypatch.setattr(tools, "get_map", fake_get_map)
    return calls


@pytest.mark.anyio
async def test_a_route_lists_every_unmastered_step_in_build_order(the_map):
    out = await tools.get_route(UID, "d", "Fall 2026")
    assert [s["id"] for s in out["stops"]] == ["b", "c", "d"]
    # (0.8 − mastery) × 40 + 5, rounded to 5, at least 5.
    assert [s["minutes"] for s in out["stops"]] == [15, 25, 35]
    assert out["total_minutes"] == 75
    assert out["from_id"] == "a"
    assert out["skipped_ids"] == ["a"]
    assert the_map == [(UID, "Fall 2026")]


@pytest.mark.anyio
async def test_a_route_to_a_concept_not_on_the_map_is_not_found():
    with pytest.raises(graph_mode.ConceptNotFound) as err:
        await tools.get_route(UID, "nope")
    assert err.value.status == 404


@pytest.mark.anyio
async def test_a_mastered_concept_with_nothing_weak_under_it_has_no_route():
    with pytest.raises(graph_mode.NoRoute) as err:
        await tools.get_route(UID, "a")
    assert err.value.status == 404


@pytest.mark.anyio
async def test_a_trace_steps_down_the_weakest_prerequisites():
    out = await tools.get_trace(UID, "d")
    assert out == {"chain": ["d", "c", "b"]}


@pytest.mark.anyio
async def test_a_trace_with_nothing_weak_underneath_is_null():
    assert await tools.get_trace(UID, "b") == {"chain": None}


@pytest.mark.anyio
async def test_a_trace_of_a_concept_not_on_the_map_is_not_found():
    with pytest.raises(graph_mode.ConceptNotFound):
        await tools.get_trace(UID, "nope")


@pytest.mark.anyio
async def test_what_if_says_what_opens_and_how_the_course_moves():
    out = await tools.get_what_if(UID, ["b", "c"])
    # d rests on c alone; with c pretend-mastered it opens.
    assert out["opens"] == ["d"]
    (course,) = out["course_avgs"]
    assert course["course_id"] == COURSE
    assert course["before"] == pytest.approx((0.9 + 0.5 + 0.3 + 0.0) / 4, abs=1e-4)
    assert course["after"] == pytest.approx((0.9 + 0.8 + 0.8 + 0.0) / 4, abs=1e-4)


@pytest.mark.anyio
async def test_what_if_refuses_more_than_its_cap_before_reading(the_map):
    too_many = [f"n{i}" for i in range(limits.MAX_PRETEND_IDS + 1)]
    with pytest.raises(graph_mode.TooMany) as err:
        await tools.get_what_if(UID, too_many)
    assert err.value.status == 422
    assert the_map == []


@pytest.mark.anyio
async def test_what_if_at_the_cap_is_answered():
    at_cap = [f"n{i}" for i in range(limits.MAX_PRETEND_IDS)]
    out = await tools.get_what_if(UID, at_cap)
    assert out["opens"] == []


@pytest.mark.anyio
async def test_exam_slips_answers_for_the_exam_on_the_map():
    out = await tools.get_exam_slips(UID, "exam-1")
    assert out["coverage"] == "topics"
    ids = [r["concept_id"] for r in out["rows"]]
    # Only the concepts the exam covers can appear.
    assert set(ids) <= {"b", "c"}
    for row in out["rows"]:
        assert row["then"] < row["now"]


@pytest.mark.anyio
async def test_exam_slips_clamps_its_limit():
    out = await tools.get_exam_slips(UID, "exam-1", limit=0)
    assert len(out["rows"]) <= 1
    out = await tools.get_exam_slips(UID, "exam-1", limit=10_000)
    assert len(out["rows"]) <= limits.MAX_SLIP_ROWS


@pytest.mark.anyio
async def test_exam_slips_for_an_exam_not_on_the_calendar_is_not_found():
    with pytest.raises(graph_mode.ExamNotFound) as err:
        await tools.get_exam_slips(UID, "exam-9")
    assert err.value.status == 404


def test_the_card_offers_only_the_tools_that_have_an_answer():
    """`tools_for` is what the map payload sends per concept, so the card
    never offers a tool the server would refuse."""
    from services.graph_mode.model import build_model
    from services.graph_mode.paths import has_route, tools_for

    payload = _payload()
    model = build_model(payload["nodes"], payload["edges"])
    # Mastered with nothing weak under it: nothing to route, trace or pretend.
    assert tools_for(model, model.concepts["a"]) == []
    assert not has_route(model, "a")
    # Weak, resting on a mastered concept: a route (itself) and a what-if.
    assert tools_for(model, model.concepts["b"]) == ["route", "what_if"]
    # Not started, on a weak chain: all three.
    assert tools_for(model, model.concepts["d"]) == ["route", "trace", "what_if"]
    assert not has_route(model, "nope")
