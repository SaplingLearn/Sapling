"""GET /plan and POST /plan/approve (PKG-08): the plan the probe built.
"""
from __future__ import annotations

import logging
from services.loop.errors import HTTPException
from services import abuse_limits
from services.request_limits import enforce_abuse_limit
from starlette.requests import Request
from learning.goals import goal_version, attempted_nodes, progress as goal_progress
from learning.learner_brief import store_brief
from learning.params import BKT_L0, PLAN_ORDER
from models import PlanApproveBody
from services import events_service

from services.loop.state import (
    _gate,
    _load_loop_state,
    _now_s,
    _refuse_while_closing,
    _request_id,
    _session_scope,
    _update_loop_state,
)
from services.loop.planning import (
    _check_goal_version,
    _current_plan,
    _goal_practice_unavailable,
    _learning_scope_payload,
    _plan_node_names,
    _plan_prereq_edges,
    _probe_plan_read_limit,
    _require_phase,
    _update_if_changed,
)
from services.loop.pose import _pose_prequestion, _posed_prequestion

#: Every module of the package logs as the route always did (the ops-log
#: mirror and the tests key on this logger name).
logger = logging.getLogger("routes.learn_loop")

#: /plan/approve of concepts the stored proposal no longer holds (#866 K27).
_PLAN_CHANGED = "The plan changed; review the current plan"


def _goal_reason(node_id: str, scope: frozenset[str] | None, targets: frozenset[str]) -> dict:
    """`reason`: why a goal session plans the concept — the goal itself or a
    prerequisite of it (a goal plan holds nothing outside the goal's scope).
    Absent without a goal: the concept's `kind` (review / new / started /
    sibling) is then the one thing to say about it, so the two can never
    disagree."""
    if scope is None or node_id not in scope:
        return {}
    return {"reason": "goal" if node_id in targets else "prerequisite"}


def plan_get(request: Request, user_id: str, session_id: str) -> dict:
    """Current goal-scoped frontier; every new frontier requires explicit approval."""
    _gate(user_id, request)
    _probe_plan_read_limit(user_id)
    _, course_id = _session_scope(session_id, user_id)
    state = _load_loop_state(session_id)
    _require_phase(state, "plan")
    version = goal_version(state)
    view = _current_plan(state, user_id, course_id)
    proposal, targets = view.proposal, view.targets
    ids = [c.node_id for c in proposal.concepts]
    kinds = {c.node_id: c.kind for c in proposal.concepts}

    def store(doc: dict) -> None:
        _require_phase(doc, "plan")
        _check_goal_version(doc, version)
        _refuse_while_closing(doc, _now_s())
        plan_doc_raw = doc.get("plan")
        plan_doc = plan_doc_raw if isinstance(plan_doc_raw, dict) else {}
        plan_doc["proposed"], plan_doc["proposed_kinds"] = list(ids), dict(kinds)
        plan_doc["goal_version"] = version
        if view.scope is not None:
            plan_doc["scope_signature"] = view.signature
            plan_doc["practice_unavailable_node_ids"] = sorted(view.practice_unavailable)
            plan_doc["goal_progress"] = goal_progress(doc, view.planning_states, view.scope,
                                                       continue_available=bool(ids))
        doc["plan"] = plan_doc
        if not ids:
            plan_doc["approved"], plan_doc["cursor"] = [], 0
            if view.scope is not None:
                plan_doc["done"] = True
            doc["phase"] = "teach"

    saved = _update_if_changed(session_id, state, store, require_open=bool(state.get("goal")))
    # W3.1: prereq pairs among today's proposal (+ goal targets), same orientation
    # as the planner (`EDGE_PREREQ_SOURCE_IS_PREREQ`). Additive for PlanPanel DAG.
    keep = set(ids) | set(targets)
    prereq_edges = [
        {"prerequisite": a, "dependent": b}
        for a, b in _plan_prereq_edges(user_id, list(keep))
        if a in keep and b in keep and a != b
    ]
    if not ids:
        return {
            "concepts": [],
            "order": list(PLAN_ORDER),
            "empty": True,
            "phase": "teach",
            "prereq_edges": [],
            **_learning_scope_payload(saved, session_id),
        }
    names = _plan_node_names(user_id, ids)
    scope_payload = _learning_scope_payload(saved, session_id)
    return {
        "concepts": [
            {
                "node_id": n,
                "concept_name": names.get(n, ""),
                "kind": kinds[n],
                "p_known": view.states.get(n, BKT_L0),
                **_goal_reason(n, view.scope, targets),
                "target_node_ids": sorted(targets),
            }
            for n in ids
        ],
        "order": list(PLAN_ORDER),
        "prereq_edges": prereq_edges,
        # Tutor redesign (`plan_v2`): where the student starts on each concept
        # the check-in measured, on the planner's own belief (planned or not)
        "starting": _starting(scope_payload.get("diagnosis"), view.states),
        **scope_payload,
    }


def _starting(diagnosis: dict | None, states: dict[str, float]) -> list[dict]:
    """The planning belief of each concept the check-in answered at least once,
    in the diagnosis's order. A concept it never reached is left out: the
    client calls it Not started rather than show the prior as a level."""
    skills = (diagnosis or {}).get("skills") or []
    return [
        {"node_id": s["node_id"], "p_known": states[s["node_id"]]}
        for s in skills
        if isinstance(s, dict) and s.get("observations") and s.get("node_id") in states
    ]


def plan_approve(body: PlanApproveBody, request: Request) -> dict:
    """Behaviour 14 / A27: store the approved concepts (a non-empty, duplicate-
    free subset of the proposal, in the student's order), point PKG-07's
    activation at the first one (`plan.cursor` 0, `concept`, counters 0), and
    move to `teach`. Activates nothing. PKG-09 post-hoc (spec §13 A19): after
    the plan is saved the learner brief is built and stored once for the
    session; a brief failure never changes the response."""
    _gate(body.user_id, request)
    enforce_abuse_limit(abuse_limits.LOOP_ACTION, body.user_id)  # audit Z02
    _, course_id = _session_scope(body.session_id, body.user_id)
    snapshot = _load_loop_state(body.session_id)
    view = _current_plan(snapshot, body.user_id, course_id) if snapshot.get("goal") else None
    chosen = list(body.concept_ids)
    out: dict = {}
    # spec §13 A138: the first concept's segment starts here — its prequestion
    # is posed (or skipped) in the approval's own write

    def approve(doc: dict) -> None:
        _require_phase(doc, "plan")
        _refuse_while_closing(doc, _now_s())
        plan_doc_raw = doc.get("plan")
        plan_doc = plan_doc_raw if isinstance(plan_doc_raw, dict) else {}
        version = goal_version(doc)
        if version and (body.goal_version != version or plan_doc.get("goal_version") != version):
            raise HTTPException(status_code=409, detail="Goal changed; review the current plan")
        if view is not None:
            if plan_doc.get("scope_signature") != view.signature:
                raise HTTPException(status_code=409, detail="Goal prerequisites changed; review the current plan")
            # Tutor plans: a plan session's "Practice again" reviews are approvable too
            allowed = (view.scope or frozenset()) | view.practice_again
            allowed = allowed & view.ready - set(attempted_nodes(doc))
            if not set(chosen) <= allowed:
                raise HTTPException(status_code=409, detail="Goal prerequisites changed; review the current plan")
            if _goal_practice_unavailable(body.user_id, course_id, doc, chosen):
                raise HTTPException(status_code=409, detail="Fresh practice is unavailable; review the current plan")
        proposed = plan_doc.get("proposed") or []
        if len(set(chosen)) != len(chosen):
            raise HTTPException(
                status_code=422, detail="concept_ids must be distinct ids from the proposed plan"
            )
        if not set(chosen) <= set(proposed):
            # #866 K27: every GET /plan stores the proposal it shows, so another
            # tab's read may have replaced this one: the client re-reads the plan
            raise HTTPException(status_code=409, detail=_PLAN_CHANGED)
        kinds = plan_doc.get("proposed_kinds") or {}
        lead = 0
        while lead < len(chosen) and kinds.get(chosen[lead]) == "review":
            lead += 1
        out["n_reviews_first"] = lead
        plan_doc["approved"], plan_doc["cursor"] = list(chosen), 0
        plan_doc.pop("done", None)
        plan_doc.pop("goal_progress", None)
        doc["plan"] = plan_doc
        doc["concept"] = chosen[0]
        doc["teach_turns"] = 0
        doc["concept_checks"] = 0
        doc["phase"] = "teach"
        out["pose"] = _pose_prequestion(body.user_id, course_id, doc, now=_now_s())

    _update_loop_state(body.session_id, approve, require_open=bool(snapshot.get("goal")))
    prequestion = _posed_prequestion(body.user_id, body.session_id, _request_id(request), out["pose"])
    # PKG-09 post-hoc (spec §13 A19): the learner brief is built once per session, here.
    try:
        store_brief(body.session_id, body.user_id, course_id or None, chosen)
    except Exception as exc:  # noqa: BLE001 - the brief is advisory: the first loop turn builds it if this write fails
        logger.warning(
            "learner brief not stored at plan approval (%s); the first loop turn builds it",
            type(exc).__name__,
        )
    events_service.log_event(
        "learn.plan_approved",
        category="usage",
        user_id=body.user_id,
        request_id=_request_id(request),
        payload={"concept_ids": chosen, "n_reviews_first": out["n_reviews_first"]},
    )
    # spec §13 A138: present only when a prequestion was posed (never null)
    return {"phase": "teach", "concept_ids": chosen, **({"prequestion": prequestion} if prequestion else {})}
