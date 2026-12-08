"""A plan's tutor sessions (docs/design/tutor-plans-backend.md): starting one,
and what its close does to the plan.

`start_plan_session` opens a loop session exactly as the Tutor's own start
does with a goal (`services.tutor.start_session` over the loop's
`start_session`: ownership, the session-start and rate limits, the opener),
its goal the plan session's concepts still in the course graph and the
plan's note. The lazy session is then materialised at once (a plan session
always has a row: `plan_sessions.session_id` and `sessions.plan_id` name it),
claimed for the plan session (a compare-and-set: of two concurrent starts one
wins, the other answers the winner's session), and only then are its plan
keys written on its loop state by the loop itself
(`services.loop.record_plan_session`).

`after_session` is the loop close's hook (`services/loop/closing.py`): it marks
the plan session done, replans the sessions not started yet over the concepts
still below Proficient (`learning.plan_split.split`), and finishes the plan
after its last session. Idempotent, and it never raises: the close it follows
is already stored. A start that finds a closed session the hook never
finished runs it again (`_after_session`), so a failed hook loses nothing.

No LLM call: the opener of a probe-phase session is a template (the
practice exam's own, for the plan's exam session).
"""
from __future__ import annotations

import asyncio
import functools
import logging
from collections.abc import Collection
from datetime import datetime, timezone

from anyio import NoEventLoopError, from_thread
from starlette.requests import Request

from db.connection import table
from models import TOPIC_MAX, LoopGoal, StartSessionBody
from services import loop, tutor
from services.plans import beliefs as plan_beliefs
from services.plans import store
from services.plans.errors import PlanEnded, PlanInvalid, PlanNotFound, PlanSessionLocked
from services.plans.split import exam_sample, replan_split

logger = logging.getLogger(__name__)

#: LoopGoal's cap on target concepts: a plan session's goal is its first ones.
GOAL_MAX_TARGETS = 12
#: The plan session kind whose session is the practice exam.
PRACTICE_EXAM = "practice_exam"
LEARN = "learn"


# ── Start ───────────────────────────────────────────────────────────────────


def _plan_session(plan: dict, index: int) -> dict:
    session = next((s for s in plan.get("sessions") or [] if s.get("index") == index), None)
    if session is None:
        raise PlanNotFound("Plan session not found")
    return session


def _open_session_id(user_id: str, session_id: str | None) -> str | None:
    """`session_id` when it is still the student's open tutor session (no
    close stored, not ended), else None. One `sessions` read."""
    if not session_id:
        return None
    rows = table("sessions").select(
        "id",
        filters={
            "id": f"eq.{session_id}",
            "user_id": f"eq.{user_id}",
            "ended_at": "is.null",
            "close_json": "is.null",  # never an equality on the ciphertext
        },
        limit=1,
    )
    return session_id if rows else None


def _await(fn, *args):
    """Run the async start from this sync handler: on the server's event loop
    from FastAPI's worker thread, or on a fresh loop where there is none (a
    script, a unit test)."""
    try:
        return from_thread.run(fn, *args)
    except NoEventLoopError:
        return asyncio.run(fn(*args))


def _open_tutor_session(body: StartSessionBody, request: Request, *, practice_exam: bool) -> str:
    """The Tutor's own start (services/tutor/turns.py::start_session handing
    over to the loop's start_session, told whether the session is the plan's
    practice exam: its stored opener is then the exam's), then the lazy
    session materialised. Returns its id."""
    opener = functools.partial(loop.start_session, practice_exam=practice_exam)
    started = _await(tutor.start_session, body, request, opener)
    session_id = started["session_id"]
    tutor._consume_pending(session_id, body.user_id)
    return session_id


def _closed_session_id(user_id: str, session_id: str | None) -> bool:
    """Whether `session_id` is the student's tutor session with a stored
    close. One `sessions` read, never reading the ciphertext."""
    if not session_id:
        return False
    rows = table("sessions").select(
        "id",
        filters={"id": f"eq.{session_id}", "user_id": f"eq.{user_id}", "close_json": "not.is.null"},
        limit=1,
    )
    return bool(rows)


def _live(concept_ids: list[str] | None, live: Collection[str]) -> list[str]:
    """`concept_ids` (deduplicated, in order) less the ones no longer a node of
    the course graph (deleted since the plan was made)."""
    return [n for n in dict.fromkeys(concept_ids or []) if n in live]


def _goal_targets(plan: dict, session: dict, live: Collection[str]) -> list[str]:
    """The goal's target concepts: the plan session's that are still in the
    course, else the plan's (the loop's start refuses a target that is not a
    node of the course). `PlanInvalid` when none of the plan's are left."""
    targets = _live(session.get("concept_ids"), live) or _live(plan.get("concept_ids"), live)
    if not targets:
        raise PlanInvalid(
            "None of this plan's concepts are in the course any more. "
            "Pick new concepts for it, or stop it and make a new plan."
        )
    return targets[:GOAL_MAX_TARGETS]


def _start_body(user_id: str, plan: dict, session: dict, live: Collection[str]) -> StartSessionBody:
    """The start request a plan session makes: the plan's course, its target as
    the topic, and the goal (its concepts still in the course, the first
    GOAL_MAX_TARGETS, and the plan's note)."""
    return StartSessionBody(
        user_id=user_id,
        course_id=plan["course_id"],
        topic=((plan.get("target") or {}).get("title") or "")[:TOPIC_MAX],
        goal=LoopGoal(target_node_ids=_goal_targets(plan, session, live), text=plan.get("note") or ""),
    )


def _startable(user_id: str, plan_id: str, index: int) -> tuple[dict, dict]:
    """(the plan, its session `index`) when that session may be started or
    resumed; else `PlanNotFound`, `PlanEnded` or `PlanSessionLocked`."""
    plan = store.get_plan(user_id, plan_id)
    if plan is None:
        raise PlanNotFound()
    if plan.get("status") != "active":
        raise PlanEnded()
    session = _plan_session(plan, index)
    if session.get("finished_at"):
        raise PlanSessionLocked()
    return plan, session


def start_plan_session(user_id: str, plan_id: str, index: int, request: Request) -> dict:
    """POST /api/learn/plans/{plan_id}/sessions/{index}/start (`PlanSessionStart`).

    The plan session's open tutor session when it has one; otherwise a new loop
    session with the plan session's goal and plan keys (`plan_id`,
    `plan_index`, `skip_probe` unless it starts with a check-in, and
    `practice_exam` for the exam). Starting session n while an earlier one is
    not done is allowed. `PlanNotFound` (not the student's, or no such
    session), `PlanEnded` (finished or stopped), `PlanSessionLocked` (this
    session is done), `PlanInvalid` (none of the plan's concepts is in the
    course any more). The caller has checked the student is `user_id`.

    A tutor session that closed while its close hook failed (a stored close,
    no `finished_at`) is not lost: its after-session update runs now
    (idempotent), and the start answers the plan as that update left it.

    Two concurrent starts of one plan session race on the claim
    (`store.set_session_started`, a compare-and-set on the `session_id` read
    here): the winner writes the loop's plan keys, the loser answers the
    winner's session. The loser's own freshly made tutor session stays an
    ordinary (non-plan) session: no plan keys, no `sessions.plan_id`."""
    plan, session = _startable(user_id, plan_id, index)
    stale = session.get("session_id")
    if stale:
        if _open_session_id(user_id, stale) is not None:
            return {"session_id": stale}
        if _closed_session_id(user_id, stale):
            _after_session(stale)  # the close's hook did not finish it: finish it now
            plan, session = _startable(user_id, plan_id, index)
            stale = session.get("session_id")
    live = set(plan_beliefs.course_concepts(user_id, plan["course_id"])[0])
    exam = session.get("kind") == PRACTICE_EXAM
    session_id = _open_tutor_session(_start_body(user_id, plan, session, live), request, practice_exam=exam)
    holder = store.set_session_started(plan_id, index, session_id, expected=stale)
    if holder != session_id:
        logger.info("plan %s session %d: a concurrent start won; %s stays a plain session",
                    plan_id, index, session_id)
        return {"session_id": holder}
    try:
        loop.record_plan_session(session_id, loop.plan_session_state(
            plan_id, index, _live(plan.get("concept_ids"), live),
            skip_probe=not session.get("check_in"), practice_exam=exam,
        ))
    except BaseException:
        store.release_session_start(plan_id, index, session_id)  # never a plan session without its keys
        raise
    return {"session_id": session_id}


# ── After a plan session's close ───────────────────────────────────────────


def _session_owner(session_id: str) -> str | None:
    rows = table("sessions").select("user_id", filters={"id": f"eq.{session_id}"}, limit=1)
    return rows[0].get("user_id") if rows else None


def _replanned(plan: dict, concept_ids: list[str], belief: dict, edges: list[tuple[str, str]],
               live: Collection[str]) -> list[dict]:
    """The plan's sessions not started yet, their learn sessions re-split by
    `split.replan_split` over `concept_ids` (the plan's, less any no longer in
    the course), and a practice exam sampled again (`split.exam_sample`: the
    weakest now, across the learn sessions as they stand), so a deleted
    concept is never scheduled again."""
    every = plan.get("sessions") or []
    open_sessions = [s for s in every if not s.get("finished_at") and not s.get("session_id")]
    learn = [s for s in open_sessions if s.get("kind", LEARN) == LEARN]
    split = replan_split(concept_ids, belief, edges, len(learn)) if learn else []
    concepts = iter(split)
    taught = [_live(s.get("concept_ids"), live) for s in every
              if s.get("kind", LEARN) == LEARN and s not in open_sessions]
    out = []
    for s in open_sessions:
        kept = _live(s.get("concept_ids"), live)
        if s.get("kind", LEARN) == LEARN:
            kept = next(concepts, None) or kept
        else:
            kept = exam_sample(concept_ids, belief, taught + split) or kept
        out.append({**s, "concept_ids": kept})
    return out


def _after_session(session_id: str) -> None:
    found = store.plan_for_session(session_id)
    if found is None:
        return
    plan, index = found
    session = _plan_session(plan, index)
    if session.get("finished_at"):
        return  # already done: a repeat close or a retried hook changes nothing
    now = datetime.now(timezone.utc)
    store.set_session_finished(plan["id"], index, now)
    if plan.get("status") != "active":
        return  # a stopped plan keeps its sessions as they were
    user_id = _session_owner(session_id)
    if not user_id:
        return
    belief = plan_beliefs.beliefs(user_id, list(plan.get("concept_ids") or []))
    left = [s for s in plan.get("sessions") or [] if not s.get("finished_at") and s.get("index") != index]
    if not left:
        try:
            store.update_plan(user_id, plan["id"], {"status": "finished", "readiness_end": belief, "ended_at": now},
                              require_active=True)
        except PlanEnded:
            logger.info("plan %s: stopped meanwhile; not finished", plan["id"])
        return
    live = set(plan_beliefs.course_concepts(user_id, plan["course_id"])[0])
    concept_ids = _live(plan.get("concept_ids"), live)
    replanned = _replanned(plan, concept_ids, belief, plan_beliefs.prerequisite_edges(user_id, concept_ids), live)
    if not replanned:
        return
    try:
        store.replace_open_sessions(plan["id"], replanned)
    except PlanInvalid:
        # A concurrent start claimed an open session meanwhile: it keeps its
        # concepts, the rest are replanned after its own close.
        logger.info("plan %s: an open session started meanwhile; not replanned", plan["id"])


def after_session(session_id: str) -> None:
    """The loop close's hook for a plan session (once per stored close): set
    its `finished_at`, replan the plan's sessions not started yet with
    `plan_split.split` over the concepts still below Proficient, and after the
    plan's last session finish the plan (`status` finished, the beliefs as
    `readiness_end`, `ended_at`). A session no plan runs, or one already
    finished, changes nothing. Never raises (logs): the close is stored."""
    try:
        _after_session(session_id)
    except Exception:  # noqa: BLE001 — never raises into the close; logged with the traceback
        logger.warning("plan session %s: after-session update failed", session_id, exc_info=True)
