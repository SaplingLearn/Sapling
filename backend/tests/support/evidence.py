"""Shared by the evidence tests: `apply_graph_update` over an in-memory journal
and the atomic RPC (#927).
"""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch


NOW = datetime(2026, 9, 26, 12, 0, tzinfo=timezone.utc)


def _ev(**kw):
    from learning.evidence import Evidence

    base = {"node_id": "n1", "channel": "free_response", "correct": True}
    base.update(kw)
    return Evidence(**base)


def _state_row(**over):
    row = {
        "user_id": "u1",
        "node_id": "n1",
        "p_known": 0.9,
        "n_strong_unassisted": 2,
        "streak_unassisted": 1,
        "max_streak_unassisted": 3,
        "opps": 4,
        "fsrs_d": 5.0,
        "fsrs_s": 10.0,
        "fsrs_last_review_at": (NOW - timedelta(days=3)).isoformat(),
        "fsrs_due_at": (NOW + timedelta(days=7)).isoformat(),
        "htc_k": 0.5,
        "unassisted_next": 0.7,
        "assist_gap": 0.1,
        "in_zone": True,
        "last_evidence_at": (NOW - timedelta(days=3)).isoformat(),
        "updated_at": (NOW - timedelta(days=3)).isoformat(),
    }
    row.update(over)
    return row


class _AtomicEvidenceRPC:
    """Hermetic transport emulator, not proof of PostgreSQL transactions.

    Fake table methods expose only acknowledged final rows to math assertions.
    Journal rejection aborts the whole fake commit; receipts make successful
    replay idempotent. Real lock/rollback behavior has separate DB tests.
    """
    def __init__(self, factory):
        self.factory = factory
        self.calls = []
        self.receipts = {}
        self.committed_events = []
        self.committed_states = {}
        self.committed_nodes = {}
        self.plans = []
        self.committed_plans = {}

    def __call__(self, name, params):
        self.calls.append((name, deepcopy(params)))
        user = params["p_user_id"]
        if name == "learning_evidence_receipt":
            receipt = self.receipts.get(params["p_operation_id"])
            if receipt is None:
                return {"status": "missing"}
            if receipt["user_id"] != user:
                return {"status": "conflict"}
            return {"status": "committed", "receipt": deepcopy(receipt)}
        if name == "learning_evidence_snapshot":
            course = params["p_course_id"]
            requested = set(params["p_node_ids"])
            nodes = self.factory("graph_nodes").select("*", filters={"user_id": f"eq.{user}"})
            owned = {r["id"]: {"user_id": user, "evidence_version": 0, **deepcopy(r)} for r in nodes
                     if r.get("user_id", user) == user and (course is None or r.get("course_id") == course)}
            owned.update({key: deepcopy(value) for key, value in self.committed_nodes.items() if key in owned})
            if not requested <= owned.keys():
                return {"status": "ownership"}
            raw_edges = self.factory("graph_edges").select("*", filters={"user_id": f"eq.{user}", "relationship_type": "eq.prerequisite"})
            edges = []
            ids = set(requested)
            for edge in raw_edges:
                source, target = edge["source_node_id"], edge["target_node_id"]
                if (edge.get("relationship_type", "prerequisite") != "prerequisite"
                    or edge.get("user_id", user) != user or source not in owned or target not in owned
                    or owned[source].get("course_id") != owned[target].get("course_id")
                    or not ({source, target} & requested)):
                    continue
                edges.append({"source": source, "target": target})
                ids.update((source, target))
            states = self.factory("learner_state").select("*", filters={"user_id": f"eq.{user}", "node_id": f"in.({','.join(sorted(ids))})"})
            states = {r["node_id"]: {"evidence_version": 0, **deepcopy(r)} for r in states
                      if r["node_id"] in ids and r.get("user_id", user) == user}
            states.update({key: deepcopy(value) for key, value in self.committed_states.items() if key in ids})
            checks = [
                {**check,
                 "count": sum(e.get("session_id") == check["session_id"] and e.get("question_hash") == check["question_hash"] for e in self.committed_events),
                 "global_count": sum(e.get("question_hash") == check["question_hash"] for e in self.committed_events)}
                for check in params["p_checks"]
            ]
            return {"status": "snapshot", "nodes": [owned[key] for key in sorted(ids)],
                    "states": list(states.values()), "edges": edges, "checks": checks}
        assert name == "learning_evidence_commit", name
        plan = deepcopy(params["p_plan"])
        self.plans.append(plan)
        operation = params["p_operation_id"]
        existing = self.receipts.get(operation)
        if existing is not None:
            if (existing["input_fingerprint"] != params["p_input_fingerprint"] or existing["user_id"] != user
                or existing["course_id"] != params["p_course_id"] or self.committed_plans[operation] != plan):
                return {"status": "conflict"}
            return {"status": "replay", "receipt": deepcopy(existing)}
        # Validate the entire journal before exposing any fake scalar writes.
        # An exception represents transaction rollback, not a dropped event.
        for event in plan["events"]:
            self.factory("node_mastery_events").insert(deepcopy(event))
        for state in plan["state_rows"]:
            self.factory("learner_state").upsert(deepcopy(state), on_conflict="user_id,node_id")
            self.committed_states[state["node_id"]] = {**deepcopy(state), "evidence_version": self.committed_states.get(state["node_id"], {}).get("evidence_version", 0) + 1}
        for mirror in plan["mirrors"]:
            payload = {key: value for key, value in mirror.items() if key != "id"}
            self.factory("graph_nodes").update(deepcopy(payload), filters={"id": f"eq.{mirror['id']}", "user_id": f"eq.{user}"})
            base = next(r for r in self.factory("graph_nodes").select.return_value if r["id"] == mirror["id"])
            self.committed_nodes[mirror["id"]] = {"user_id": user, "evidence_version": 0, **deepcopy(base), **deepcopy(mirror)}
        self.committed_events.extend(deepcopy(plan["events"]))
        receipt = {"operation_id": operation, "user_id": user, "course_id": params["p_course_id"],
                   "input_fingerprint": params["p_input_fingerprint"], "changes": deepcopy(plan["changes"]),
                   "posteriors": {r["id"]: r["mastery_score"] for r in plan["mirrors"]},
                   "observations": [deepcopy(e["planning_observation"]) for e in plan["events"]
                                    if e.get("planning_observation") is not None]}
        self.receipts[operation] = receipt
        self.committed_plans[operation] = deepcopy(plan)
        return {"status": "committed", "receipt": deepcopy(receipt)}


def _evidence_factory(nodes, edges=(), states=()):
    """Per-table mocks. learner_state.select returns `states` regardless of the
    filter (read_states maps by node_id); graph_edges.select returns every edge
    (the adapter picks the direction)."""
    mocks: dict = {}

    def factory(name):
        if name not in mocks:
            m = MagicMock()
            rows = {"graph_nodes": nodes, "graph_edges": edges, "learner_state": states}.get(
                name, []
            )
            m.select.return_value = [dict(r) for r in rows]
            for method in ("insert", "update", "upsert", "delete"):
                getattr(m, method).return_value = []
            if name == "graph_nodes":
                m.upsert.side_effect = lambda data, **kw: [data]
            mocks[name] = m
        return mocks[name]

    factory.rpc = _AtomicEvidenceRPC(factory)
    return factory, mocks


NODES = [
    {
        "id": "n1",
        "concept_name": "Recursion",
        "mastery_score": 0.5,
        "times_studied": 1,
        "course_id": "c1",
    },
    {
        "id": "n0",
        "concept_name": "Functions",
        "mastery_score": 0.5,
        "times_studied": 3,
        "course_id": "c1",
    },
    {
        "id": "n2",
        "concept_name": "Memoization",
        "mastery_score": 0.5,
        "times_studied": 0,
        "course_id": "c1",
    },
]
# n0 (Functions) is a prerequisite of n1 (Recursion); n1 is a prerequisite of n2.
EDGES = [
    {"source_node_id": "n0", "target_node_id": "n1", "relationship_type": "prerequisite"},
    {"source_node_id": "n1", "target_node_id": "n2", "relationship_type": "prerequisite"},
]

#: NODES as concepts the student never studied (score 0): the writer starts
#: them at the BKT prior. Tests of the prior arithmetic use these; a stored
#: score > 0 seeds the writer instead (#866 audit K03).
UNMEASURED = [dict(n, mastery_score=0.0) for n in NODES]


def _apply_unmeasured(payload, **kwargs):
    kwargs.setdefault("nodes", UNMEASURED)
    return _apply(payload, **kwargs)


def _apply(payload, nodes=NODES, edges=EDGES, states=(), now=None, **kwargs):
    """`kwargs` are apply_graph_update's keyword options (PKG-12: `retention`)."""
    from services.graph_service import apply_graph_update

    factory, mocks = _evidence_factory(nodes, edges, states)
    clock = patch("learning.evidence_transaction.datetime", wraps=datetime)
    with (
        patch("learning.evidence_transaction.rpc", side_effect=factory.rpc),
        patch("services.graph_service.table", side_effect=factory),
        patch("learning.learner_state.table", side_effect=factory),
        patch("services.graph_service.touch_streak_safe") as streak,
        patch("services.course_context_service.update_course_context"),
        patch("services.academics.user_offering_ids_for_course", return_value=[]),
        patch("services.achievement_service.check_achievements"),
        clock as fake_dt,
    ):
        fake_dt.now.return_value = now or NOW
        result = apply_graph_update("u1", payload, course_id="c1", **kwargs)
    return result, mocks, streak


def _event_rows(mocks):
    if "node_mastery_events" not in mocks:
        return []
    return [c.args[0] for c in mocks["node_mastery_events"].insert.call_args_list]


def _state_writes(mocks):
    if "learner_state" not in mocks:
        return []
    return [c.args[0] for c in mocks["learner_state"].upsert.call_args_list]
