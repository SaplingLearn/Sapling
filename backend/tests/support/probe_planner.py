"""Shared by the probe and plan route tests: the real compare-and-set store
harness (`probe`) and its items (#927).
"""

from __future__ import annotations

import json
from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

import services.loop.state
from agents.tools.check import CHANNEL_FOR_FORMAT
from learning import params as P
from learning.checks import CheckItem, RubricItem, WrongReason
from learning.learner_state import LearnerState
from learning.loop_state_store import LoadedLoopState, SaveOutcome
from learning.policy import LoopState
from main import app
from services import ai_budget
from tests.split_patches import patch_loop


_PROF = P.BKT_PROFICIENT
_BELOW = P.BKT_PROFICIENT - 0.2

client = TestClient(app)

LOOP = "/api/learn/loop"
UID = "u1"
NEXT = {"session_id": "s1", "user_id": UID}
PLAN_Q = {"session_id": "s1", "user_id": UID}
NOW = 1_790_000_000.0


def _ci(item_id, node, fmt, difficulty, qh, **over):
    """A decrypted PKG-04 item bound to the student's node (A2) the way the
    route binds it (`_BoundItem`)."""

    fields = dict(
        id=item_id,
        course_id="c1",
        concept_key=f"concept-{node.lower()}",
        format=fmt,
        difficulty=difficulty,
        prompt=f"Q {item_id}",
        reference_answer="SECRET-REFERENCE",
        final_answer="SECRET-FINAL",  # A34: every servable item states one
        rubric=[RubricItem(id="r1", text="SECRET-RUBRIC")],
        common_wrong=[WrongReason(key="wk", text="SECRET-WRONG")],
        source_chunk_ids=["ch-1"],
        question_hash=qh,
    )
    fields.update(over)
    return services.loop.planning._BoundItem(CheckItem(**fields), node)


def _node_items(node, n, *, difficulty=2):
    return [_ci(f"{node}-i{k}", node, "free", difficulty, f"h-{node}-{k}") for k in range(n)]


@pytest.fixture(autouse=True)
def _no_rate_limit():
    """The A20 dependency reads llm_usage; a dedicated test proves /probe/answer
    declares it (test_learn_loop_routes.test_rate_limit_dependency_on_model_routes_only)."""
    app.dependency_overrides[ai_budget.enforce_rate_limit] = lambda: None
    yield
    app.dependency_overrides.pop(ai_budget.enforce_rate_limit, None)


class _Boom:
    def __getattr__(self, _name):
        raise AssertionError("this path must not reach the database")


@pytest.fixture
def probe():
    """The loop routes with every impure seam patched; `ns.store["doc"]` is the
    session's loop_state document."""
    store = {"doc": {}, "rev": 0, "conflicts": 0, "racer": None}

    def _load(_session_id):
        return LoadedLoopState(
            LoopState.from_json(json.loads(json.dumps(store["doc"]))), store["rev"]
        )

    def _save(_session_id, state, *, expected_rev, require_open=False):
        if store["conflicts"]:
            store["conflicts"] -= 1
            if store["racer"] is not None:
                store["racer"](store["doc"])
            store["rev"] += 1
            return SaveOutcome.CONFLICT
        assert expected_rev == store["rev"], "saved against a stale revision"
        store["doc"] = json.loads(json.dumps(state.to_json()))
        store["rev"] += 1
        return SaveOutcome.SAVED

    p_known = {"A": 0.61, "B": _BELOW, "K": _PROF}

    def _read_states(user_id, node_ids, **_kw):
        return {
            n: LearnerState(user_id=user_id, node_id=n, p_known=p_known[n], exists=True)
            for n in node_ids
            if n in p_known
        }

    with ExitStack() as stack:

        def p(name, **kw):
            return stack.enter_context(patch_loop(name, **kw))

        ns = SimpleNamespace(store=store, p_known=p_known, receipts={}, commits=[])
        def canonical_history(user_id, course_id, nodes):
            """These mocked grades represent successful canonical journal writes.

            Reconcile them through the actual Evidence/projection contracts;
            snapshots with contradictory independence stay unknown.
            """
            from learning.evidence import Evidence, PlanningProvenance, planning_observation
            from learning.goals import planning_observations
            from learning.planning_history import project_planning_history

            rows = []
            for index, observation in enumerate(planning_observations(store["doc"])):
                if not isinstance(observation, dict):
                    continue
                qh = observation.get("question_hash")
                row = {"question_hash": qh, "graph_nodes": {"user_id": user_id, "course_id": course_id}}
                try:
                    ev = Evidence(
                        node_id=observation["node_id"], question_hash=qh,
                        check_item_id=f"item-{qh}", channel=observation["channel"],
                        correct=observation["correct"], idk=observation.get("idk", False),
                        max_rung=observation.get("max_rung", 0),
                        assisted=observation.get("assisted", False),
                        same_session_recheck=observation.get("same_session_recheck", False),
                        planning_provenance=PlanningProvenance(
                            check_item_id=f"item-{qh}", difficulty=observation["difficulty"],
                            synthetic_idk=observation.get("synthetic_idk", False),
                            previously_seen=observation.get("previously_seen", False),
                        ),
                    )
                    metadata = planning_observation(ev)
                    if metadata["independent"] is not observation.get("independent"):
                        metadata = None
                    row.update({**ev.model_dump(), "id": f"event-{index}",
                                "planning_observation": metadata,
                                "reason": f"evidence:{ev.channel}" + (":idk" if ev.idk else "")})
                except (ValueError, KeyError, TypeError):
                    pass
                rows.append(row)
            return project_planning_history(rows, user_id, course_id, nodes)

        ns.history = p("read_planning_history", side_effect=canonical_history)
        p("load_loop_state", side_effect=_load)
        stack.enter_context(patch("learning.loop_state_store.load_loop_state", side_effect=_load))
        ns.save = stack.enter_context(
            patch("learning.loop_state_store.save_loop_state", side_effect=_save)
        )
        ns.table = p("table", return_value=_Boom())
        ns.consume = p("_consume_pending")
        ns.scope = p("_session_scope", return_value=("off-1", "c1"))
        ns.states = p("_plan_states", return_value={"A": 0.5, "B": _BELOW, "K": _PROF})
        # the map's progress tiers: nothing studied yet, so new material is `new`
        ns.started = p("_plan_started", return_value=frozenset())
        ns.edges = p("_plan_prereq_edges", return_value=[("K", "B")])
        ns.has_items = p("_probe_course_has_items", return_value=True)
        ns.full = _node_items("A", P.PROBE_ITEMS_PER_SKILL_MAX) + _node_items("B", 2, difficulty=1)
        ns.items = p("_probe_items", side_effect=lambda _u, _c, _ids: list(ns.full))
        ns.revealed = p("revealed_hashes", return_value=set())
        ns.seen = p("seen_hashes", return_value=set())
        ns.read_states = p("read_states", side_effect=_read_states)
        ns.names = p("_plan_node_names", side_effect=lambda _u, ids: {i: f"name-{i}" for i in ids})
        # Most planner tests model an available bank. Dedicated availability
        # tests restore the real preflight and bind an explicit item inventory.
        ns.practice = p("_practice_unavailable", return_value=set())
        ns.due = p("_plan_due_reviews", return_value=[])
        ns.grade = p("grade_answer", new_callable=AsyncMock)
        ns.grade.side_effect = _grader(correct=True)
        # the REAL flush_pending (PKG-05's sanctioned persister) runs; the graph writer is faked
        def commit_evidence(user_id, update, course_id):
            rows = json.loads(json.dumps(update["evidence"]))
            operation = rows[0]["operation_id"]
            if operation not in ns.receipts:
                from learning.evidence import Evidence, planning_observation
                ns.receipts[operation] = {"operation_id": operation, "user_id": user_id,
                    "course_id": course_id, "posteriors": {ev["node_id"]: p_known[ev["node_id"]] for ev in rows},
                    "observations": [planning_observation(Evidence.model_validate(ev)) for ev in rows]}
                ns.commits.append(rows)
            return []
        ns.commit = commit_evidence
        ns.agu = stack.enter_context(patch("services.graph_service.apply_graph_update", side_effect=commit_evidence))
        ns.receipt = p("read_evidence_receipt", side_effect=lambda _uid, operation: ns.receipts.get(operation))
        ns.item = p("get_check_item", side_effect=lambda item_id: next((bound.item for bound in ns.full if bound.id == item_id), None))
        ns.events = stack.enter_context(patch("services.events_service.log_event"))
        ns.ai_budget = p("ai_budget")
        p("_now_s", return_value=NOW)
        yield ns


def _grader(*, correct=True, unavailable=False, refused=None):
    """Stands in for PKG-05's grade_answer: builds the one Evidence dict an
    explicit answer yields (an idk never reaches the grader, so never refuses)."""

    async def grade(item, answer, *, deps, node_id, **_kw):
        if answer.idk:
            ok, backend, conf = False, None, None
        elif refused:
            return SimpleNamespace(
                unavailable=True,
                refused=refused,
                correct=None,
                confidence=None,
                wrong_key=None,
                grader_backend=None,
                evidence=None,
            )
        elif unavailable:
            return SimpleNamespace(
                unavailable=True,
                refused=None,
                correct=None,
                confidence=None,
                wrong_key=None,
                grader_backend=None,
                evidence=None,
            )
        else:
            ok, backend, conf = correct, "gemini", 0.9
        ev = {
            "node_id": node_id,
            "channel": CHANNEL_FOR_FORMAT[item.format],
            "idk": bool(answer.idk),
            "correct": ok,
            "assisted": int(_kw.get("max_rung", 0)) > 0,
            "max_rung": int(_kw.get("max_rung", 0)),
            "same_session_recheck": bool(_kw.get("same_session_recheck", False)),
            "weight": 1.0,
            "session_id": deps.session_id,
            "check_item_id": item.id,
            "question_hash": item.question_hash,
            "confidence": conf,
            "grader_backend": backend,
        }
        if answer.confidence is not None and not answer.idk:  # spec §13 A127, as grade_answer
            from learning.evidence import stated_confidence

            ev["student_confidence"] = stated_confidence(answer.confidence)
        deps.pending_evidence.append(ev)  # what grade_answer does (PKG-05)
        return SimpleNamespace(
            unavailable=False,
            refused=None,
            correct=ok,
            confidence=conf,
            wrong_key=None,
            grader_backend=backend,
            evidence=ev,
        )

    return grade


def _probing(ns, *, current=None, history=None, skills=("A",), **probe):
    """The document mid-probe (skills fixed, `current` posed)."""
    ns.store["doc"] = {
        "phase": "probe",
        "probe": {
            "skills": list(skills),
            "history": list(history or []),
            "current": current,
            "unavailable": [],
            "refusals": {},
            **probe,
        },
    }


# h-A-0 is concept A's post-test reserve (PKG-04's rule), so the posed item is A-i3.
CURRENT = {
    "check_item_id": "A-i3",
    "question_hash": "h-A-3",
    "node_id": "A",
    "difficulty": 2,
    "channel": "free_response",
}


def _answer(**extra):
    return {"session_id": "s1", "user_id": UID, "question_hash": "h-A-3", **extra}


def _answer_doc(ns, **kw):
    _probing(ns, current=dict(CURRENT), **kw)
