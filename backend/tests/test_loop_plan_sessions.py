"""The learning loop's Tutor-plans rules (docs/design/tutor-plans-backend.md,
"Loop changes"): a plan session's keys on its loop state make the probe skip
the check-in (`skip_probe`) or serve the practice exam (`practice_exam`), fold
the plan's due reviews in as "Practice again" in plan order, and hand the
stored close to the plan layer once. A session without `plan_id` keeps every
rule as it was."""
from __future__ import annotations

import logging

import pytest

from learning.goals import encode_goal
from learning.params import PROBE_SESSION_CAP
from learning.planner import plan_session_reviews
from models import LoopGoal
from services.loop.flags import plan_concepts, plan_session_state, practice_exam, skips_probe
from test_learning_probe_planner import (  # the real CAS route harness
    LOOP,
    NEXT,
    PLAN_Q,
    _node_items,
    _served_until_done,
    client,
    probe as probe,
)
from tests.split_patches import patch_loop


def _doc(*, phase="probe", targets=("A",), concepts=("K", "B", "A"), plan=True, **keys):
    doc = {
        "phase": phase,
        "goal": encode_goal(LoopGoal(text="", target_node_ids=list(targets)), NEXT["session_id"]),
        "goal_version": 1,
    }
    if plan:
        keys = {"skip_probe": False, "practice_exam": False, **keys}
        doc.update(plan_session_state("p1", 1, list(concepts), **keys))
    return doc


# ── the keys ────────────────────────────────────────────────────────────────


def test_plan_session_state_is_ids_and_booleans_and_the_exam_never_skips():
    keys = plan_session_state("p1", 2, ["a", "b", "a"], skip_probe=True, practice_exam=True)
    assert keys == {"plan_id": "p1", "plan_index": 2, "skip_probe": False, "practice_exam": True,
                    "plan_concept_ids": ["a", "b"]}
    assert practice_exam(keys) and not skips_probe(keys) and plan_concepts(keys) == ["a", "b"]


def test_the_keys_mean_nothing_without_a_plan_id():
    stray = {"skip_probe": True, "practice_exam": True, "plan_concept_ids": ["a"]}
    assert not skips_probe(stray) and not practice_exam(stray) and plan_concepts(stray) is None
    assert skips_probe({**stray, "plan_id": "p1", "practice_exam": False})


# ── skip_probe ──────────────────────────────────────────────────────────────


def test_skip_probe_goes_straight_to_the_plan(probe):
    probe.store["doc"] = _doc(skip_probe=True)
    body = client.post(f"{LOOP}/probe/next", json=NEXT).json()
    assert body["done"] is True and body["phase"] == "plan"
    assert "no_check_items" not in body
    doc = probe.store["doc"]
    assert doc["phase"] == "plan" and doc["probe"]["stop_reason"] == "check_in_skipped"
    assert doc["probe"]["history"] == [] and doc["probe"]["skills"] == []
    probe.items.assert_not_called()  # no check item is read, none is posed
    probe.has_items.assert_not_called()
    plan = client.get(f"{LOOP}/plan", params=PLAN_Q)
    assert plan.status_code == 200 and [c["node_id"] for c in plan.json()["concepts"]] == ["A"]


@pytest.mark.parametrize("doc", [_doc(skip_probe=False), _doc(plan=False)])
def test_a_check_in_or_a_session_without_a_plan_probes_as_before(probe, doc):
    if "plan_id" not in doc:
        doc["skip_probe"] = True  # a stray key outside a plan session changes nothing
    probe.store["doc"] = doc
    body = client.post(f"{LOOP}/probe/next", json=NEXT).json()
    assert body["done"] is False and body["question_hash"]


# ── practice_exam ───────────────────────────────────────────────────────────


def test_the_practice_exam_asks_mixed_checks_over_its_sample(probe):
    # the goal's targets are the exam's sample of the plan (services/plans/
    # split.py::exam_sample): the plan's other concepts (K) are not asked
    probe.store["doc"] = _doc(practice_exam=True, targets=("A", "B", "unknown"), concepts=("K", "A", "B", "unknown"))
    probe.full = _node_items("A", 6) + _node_items("B", 6)
    served = _served_until_done(probe, PROBE_SESSION_CAP)
    pr = probe.store["doc"]["probe"]
    assert pr["skills"] == ["A", "B"] and pr["scope"] == ["A", "B"]  # graph concepts, plan order
    nodes = list(served)
    assert {q.split("-")[1] for q in nodes} == {"A", "B"}
    assert nodes[0].split("-")[1] != nodes[1].split("-")[1]  # mixed: strands take turns
    assert probe.store["doc"]["phase"] == "plan"  # no teaching between the items


def test_the_practice_exam_is_graded_as_probe_evidence(probe):
    probe.store["doc"] = _doc(practice_exam=True, concepts=("A", "B"))
    pose = client.post(f"{LOOP}/probe/next", json=NEXT).json()
    result = client.post(
        f"{LOOP}/probe/answer",
        json={**NEXT, "question_hash": pose["question_hash"], "answer": "attempt"},
    )
    assert result.status_code == 200, result.text
    assert probe.commits, "an exam answer is written as evidence, like any check"
    assert probe.store["doc"]["probe"]["history"][0]["question_hash"] == pose["question_hash"]


# ── "Practice again": the plan's due reviews ────────────────────────────────


def test_plan_session_reviews_keep_plan_order_and_only_plan_concepts():
    assert plan_session_reviews(["z", "b", "k", "b"], ["k", "a", "b"]) == ["k", "b"]
    assert plan_session_reviews([], ["k"]) == []


def _due(ids_due):
    return lambda _uid, ids, **_kw: [n for n in ids_due if n in ids]


def test_a_plan_session_practises_the_plans_due_reviews_first_in_plan_order(probe):
    probe.store["doc"] = _doc(phase="plan")
    probe.due.side_effect = _due(("B", "K", "X"))
    response = client.get(f"{LOOP}/plan", params=PLAN_Q)
    assert response.status_code == 200, response.text
    concepts = response.json()["concepts"]
    assert [(c["node_id"], c["kind"]) for c in concepts] == [("K", "review"), ("B", "review"), ("A", "new")]
    assert "reason" not in concepts[0] and "reason" not in concepts[1]  # "Practice again", not the goal
    assert concepts[2]["reason"] == "goal"
    assert probe.due.call_args.args[1] == ["K", "B", "A"]  # only the plan's concepts are read
    with patch_loop("store_brief"):
        approved = client.post(
            f"{LOOP}/plan/approve",
            json={**NEXT, "concept_ids": ["K", "A"], "goal_version": response.json()["goal_version"]},
        )
    assert approved.status_code == 200, approved.text


def test_a_plan_session_leaves_out_reviews_of_concepts_outside_the_plan(probe):
    probe.store["doc"] = _doc(phase="plan", concepts=("A",))
    probe.due.side_effect = _due(("B", "K"))
    concepts = client.get(f"{LOOP}/plan", params=PLAN_Q).json()["concepts"]
    assert [c["node_id"] for c in concepts] == ["A"]


def test_a_goal_session_without_a_plan_plans_as_before(probe):
    probe.store["doc"] = _doc(phase="plan", plan=False)
    probe.due.side_effect = _due(("B", "K"))
    concepts = client.get(f"{LOOP}/plan", params=PLAN_Q).json()["concepts"]
    assert [c["node_id"] for c in concepts] == ["A"]  # reviews outside the goal stay out
    assert probe.due.call_args.args[1] == ["A", "B", "K"]  # the whole course's due queue


# ── the close hands a plan session to the plan layer, once ─────────────────


@pytest.fixture
def plan_hook(monkeypatch):
    calls: list = []
    monkeypatch.setattr("services.plans.after_session", calls.append, raising=False)
    return calls


def test_a_plan_sessions_close_calls_after_session_once(monkeypatch, plan_hook):
    from test_learning_close_brief import UID, _wire_close

    _wire_close(monkeypatch, loop_state={"phase": "teach", "plan_id": "p1", "plan_index": 1})
    close = {"session_id": "s1", "user_id": UID}
    assert client.post("/api/learn/loop/close", json=close).status_code == 200
    assert plan_hook == ["s1"]
    from services.loop import closing

    monkeypatch.setattr(closing, "_stored_close", lambda row: {"close": {}, "model_written": False,
                                                               "close_phase": "teach"})
    assert client.post("/api/learn/loop/close", json=close).status_code == 200  # the stored close
    assert plan_hook == ["s1"]


def test_a_close_without_a_plan_never_reaches_the_plan_layer(monkeypatch, plan_hook):
    from test_learning_close_brief import UID, _wire_close

    _wire_close(monkeypatch, loop_state={"phase": "teach"})
    assert client.post("/api/learn/loop/close", json={"session_id": "s1", "user_id": UID}).status_code == 200
    assert plan_hook == []


def test_a_failing_plan_hook_never_fails_the_close(monkeypatch, caplog):
    from test_learning_close_brief import UID, _wire_close

    def boom(_sid):
        raise RuntimeError("plans unavailable")

    monkeypatch.setattr("services.plans.after_session", boom, raising=False)
    _wire_close(monkeypatch, loop_state={"phase": "teach", "plan_id": "p1"})
    with caplog.at_level(logging.WARNING):
        r = client.post("/api/learn/loop/close", json={"session_id": "s1", "user_id": UID})
    assert r.status_code == 200, r.text
    assert "the plan session was not finished" in caplog.text
