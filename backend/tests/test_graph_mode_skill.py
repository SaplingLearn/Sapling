"""Graph Mode reads a concept by the learner model's skill, as the dashboard
does (services/graph_mode/skill.py, twin of the browser's
``lib/levels.ts::applySkill``): the same number and the same cuts, so a
concept is the same level on both sides of the morph."""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest

from learning.bkt import LEVEL_WORDS
from learning.params import BAND_DEVELOP_MAX, BAND_NOVICE_MAX
from services.graph_mode import map as map_mod
from services.graph_mode.model import MASTERED
from services.graph_mode.skill import LEVEL_TIER, apply_skill, level_for
from services.graph_mode.status import STAGE_NAME

UID = "user_andres"


def _node(node_id, skill, *, stored=0.97, tier="mastered", course="c1", **extra):
    row = {"id": node_id, "concept_name": node_id, "course_id": course,
           "mastery_score": stored, "mastery_tier": tier, **extra}
    if skill is not ...:
        row["skill"] = skill
    return row


def _root(course="c1"):
    return {"id": f"root-{course}", "concept_name": course, "course_id": course,
            "mastery_score": 0.5, "mastery_tier": "subject_root", "is_subject_root": True}


@pytest.mark.parametrize(
    "skill,level",
    [(None, "not_started"), (0.0, "novice"), (0.2999, "novice"), (0.3, "develop"),
     (0.7999, "develop"), (0.8, "profic"), (1.0, "profic"), (float("nan"), "not_started"),
     ("0.9", "not_started"), (True, "not_started")],
)
def test_a_skill_falls_in_the_ladders_levels(skill, level):
    assert level_for(skill) == level


def test_the_cuts_and_the_words_are_the_learner_models():
    assert (BAND_NOVICE_MAX, BAND_DEVELOP_MAX) == (0.3, 0.8)
    assert MASTERED == BAND_DEVELOP_MAX
    assert LEVEL_TIER == {
        "not_started": "unexplored", "novice": "struggling", "develop": "learning", "profic": "mastered",
    }
    assert [STAGE_NAME[s] for s in ("new", "review", "progress", "mastered")] == [
        LEVEL_WORDS[k] for k in ("not_started", "novice", "develop", "profic")
    ]


def test_each_concepts_skill_becomes_its_score_and_tier():
    graph = {
        "nodes": [
            _node("a", 0.9), _node("b", 0.5), _node("c", 0.1), _node("d", None, stored=0.6, tier="learning"),
            _root(),
        ],
        "edges": [],
        "stats": {"mastered": 4, "learning": 0, "struggling": 0, "unexplored": 0, "streak": 3},
    }
    out = apply_skill(graph)
    assert out is graph
    by_id = {n["id"]: n for n in graph["nodes"]}
    assert [(by_id[i]["mastery_score"], by_id[i]["mastery_tier"]) for i in "abcd"] == [
        (0.9, "mastered"), (0.5, "learning"), (0.1, "struggling"), (0.0, "unexplored"),
    ]
    # The stored score stays beside it, and the badge fields are untouched.
    assert (by_id["d"]["map_mastery_score"], by_id["d"]["map_mastery_tier"]) == (0.6, "learning")
    assert by_id["a"]["skill"] == 0.9
    # The course hub is its concepts' mean again; the counts are the new tiers'.
    assert by_id["root-c1"]["mastery_score"] == pytest.approx((0.9 + 0.5 + 0.1 + 0.0) / 4)
    assert graph["stats"] == {
        "mastered": 1, "learning": 1, "struggling": 1, "unexplored": 1, "streak": 3, "skill": True,
    }


def test_a_graph_with_no_skill_is_left_as_it_came():
    graph = {"nodes": [_node("a", ..., stored=0.6, tier="learning"), _root()], "edges": [], "stats": {"learning": 1}}
    before = {"nodes": [dict(n) for n in graph["nodes"]], "edges": [], "stats": {"learning": 1}}
    assert apply_skill(graph) == before


@pytest.mark.anyio
async def test_the_map_is_drawn_from_skill_not_the_stored_score(monkeypatch):
    """A concept stored at 97% that the learner model has at 25% is Getting
    started on the map, at 25%: what the dashboard shows for it."""
    graph = {
        "nodes": [
            _node("a", 0.25, last_studied_at=None), _node("b", None, last_studied_at=None), _root(),
        ],
        "edges": [{"source": "a", "target": "b", "relationship_type": "prerequisite"}],
        "stats": {},
    }
    monkeypatch.setattr(map_mod, "aget_graph", AsyncMock(return_value=graph))
    monkeypatch.setattr(map_mod, "aget_courses", AsyncMock(return_value=[]))
    monkeypatch.setattr(map_mod, "_enrollment_rows", AsyncMock(return_value=[]))
    monkeypatch.setattr(map_mod, "_activity", AsyncMock(return_value={}))
    monkeypatch.setattr(map_mod, "get_bridges", AsyncMock(return_value=[]))
    monkeypatch.setattr(map_mod.plan_mod, "read_open", AsyncMock(return_value=[]))
    monkeypatch.setattr(map_mod, "report_empty_result_async", AsyncMock(return_value=False))

    out = await map_mod.get_map(UID)

    map_mod.aget_graph.assert_awaited_once_with(UID, None, skill=True)
    by_id = {n["id"]: n for n in out["nodes"]}
    assert (by_id["a"]["mastery_score"], by_id["a"]["mastery_tier"], by_id["a"]["stage"]) == (
        0.25, "struggling", "review")
    assert by_id["a"]["stage_reason"] == "Studied, but still under 30%. Focus on it to improve."
    # b rests on a concept that is not proficient: not started, and not ready.
    assert (by_id["b"]["mastery_score"], by_id["b"]["stage"], by_id["b"]["ready"]) == (0.0, "new", False)
    assert out["constants"]["mastered"] == 0.8
    assert out["constants"]["stage_names"]["mastered"] == "Proficient"
