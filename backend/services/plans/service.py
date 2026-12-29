"""The plan layer's request bodies (docs/design/tutor-plans-backend.md):
what New plan offers, the plan a draft would make, making one, reading
them, and editing or stopping one.

Sync (the routes are plain ``def``, in the threadpool), no model call. Every
function takes an already-authorised ``user_id`` (the route's
``require_self``); a write is charged to the student's hourly plan budget
(``PLAN_RATE_LIMIT``) after any crisis screen, so a crisis answer never meets
a 429. The note is screened like the loop's goal text
(``services/loop/goal.py::set_goal``), because it rides every session's goal.

A plan's concepts are ordered by ``learning.plan_split.scope_order`` over the
course's prerequisite edges, and its learn sessions are cut by
``plan_split.split``; beliefs are the graph's ``skill``
(``services/plans/beliefs.py``), read once per request.
"""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Any

from starlette.requests import Request

from learning import plan_split
from models.plans import PlanDraft, PlanPatch
from services.crisis import support as crisis_support
from services.plans import beliefs as plan_beliefs
from services.plans import options as plan_options
from services.plans import store
from services.plans.beliefs import CourseGraph
from services.plans.split import exam_sample, learn_split, replan_split
from services.plans.errors import PlanActive, PlanEnded, PlanInvalid, PlanNotFound
from services.request_limits import AbuseLimit, enforce_abuse_limit
from services.study import local_date

logger = logging.getLogger(__name__)

#: Where the note's crisis screen runs: the note becomes each session's goal
#: text, the loop goal's surface.
CRISIS_SURFACE = "loop_goal"

RATE_WINDOW_S = 3600
RATE_LIMITED_DETAIL = "You have changed your plans a lot this hour."


def _limit(name: str, default: int) -> int:
    """`default`, or the positive whole number the environment gives under
    `name` (read once, at import; anything else is ignored with a warning,
    so a stray variable cannot switch the limit off)."""
    raw = (os.getenv(name) or "").strip()
    if raw.isdecimal() and int(raw) > 0:
        return int(raw)
    if raw:
        logger.warning("plans: %s=%r is not a positive whole number; using %d", name, raw, default)
    return default


#: Previews, creates and edits one student may make in an hour, together.
#: `scripts/e2e-up.sh` raises it; production sets none.
PLAN_LIMIT = AbuseLimit(
    "plan", _limit("PLAN_RATE_LIMIT", 120), RATE_WINDOW_S, RATE_LIMITED_DETAIL,
)


def _charge(user_id: str) -> None:
    """One preview, create or edit against the student's hourly budget; 429 past it."""
    enforce_abuse_limit(PLAN_LIMIT, user_id)


def _today(tz_offset_min: int = 0) -> date:
    """The student's local day: the client's ``tz_offset_min`` (JS
    ``Date#getTimezoneOffset``, minutes BEHIND UTC, clamped to real-world
    offsets), as the Study hub's days are (``services.study.local_date``).
    Every "today" of a plan (the options' still-ahead cut, the first planned
    day) is this one; with no offset sent it is the UTC day."""
    return local_date(_now(), tz_offset_min)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _day(value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def _days(values: list | None) -> list[date]:
    try:
        return [_day(v) for v in values or []]
    except ValueError as exc:
        raise PlanInvalid("A planned day is not a date.") from exc


# ── Sessions ───────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class _Session:
    index: int
    kind: str
    day: date | None
    concept_ids: list[str]
    check_in: bool

    def wire(self, state: str) -> dict:
        """The ``PlanSession`` a preview shows: nothing started yet."""
        return {
            "index": self.index, "kind": self.kind, "state": state,
            "date": self.day.isoformat() if self.day else None,
            "concept_ids": list(self.concept_ids), "check_in": self.check_in,
            "session_id": None, "finished_at": None,
        }

    def row(self) -> dict:
        """The ``plan_sessions`` row the store writes (``idx`` in SQL)."""
        return {
            "idx": self.index, "kind": self.kind,
            "planned_date": self.day.isoformat() if self.day else None,
            "concept_ids": list(self.concept_ids), "check_in": self.check_in,
        }


def _sessions(
    indices: list[int], days: list[date], learn: list[list[str]], practice_ids: list[str] | None,
    check_in: dict[int, bool],
) -> list[_Session]:
    """`learn` on the first indices, the practice exam (over `practice_ids`,
    its sample of the plan: `split.exam_sample`) on the last when there is one."""
    out = [
        _Session(i, "learn", days[k] if k < len(days) else None, learn[k], check_in.get(i, False))
        for k, i in enumerate(indices[: len(learn)])
    ]
    if practice_ids is not None and len(indices) > len(learn):
        k = len(learn)
        out.append(_Session(indices[k], "practice_exam", days[k] if k < len(days) else None,
                            list(practice_ids), check_in.get(indices[k], False)))
    return out


# ── Drafts ─────────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class _Built:
    target: dict
    concept_ids: list[str]
    prerequisite_ids: list[str]
    sessions: list[_Session]
    readiness_start: dict[str, float | None]


def _picked(requested: list[str], target: dict, graph: CourseGraph) -> list[str]:
    """The draft's concepts, or the target's when it names none (an exam or
    assignment the syllabus links no concept to has none: never the whole
    course). Every one must be a concept of the course."""
    picked = list(dict.fromkeys(requested)) or list(target["concept_ids"])
    if any(not graph.has(n) for n in picked):
        raise PlanInvalid("A concept you picked is not in this course.")
    if not picked and target.get("kind") in ("exam", "assignment"):
        raise PlanInvalid(
            f"Your syllabus doesn't list topics for {target.get('title') or 'this'} yet. Pick the concepts it covers."
        )
    if not picked:
        raise PlanInvalid("Pick at least one concept for this plan.")
    return picked


def _kept_edges(edges: list[tuple[str, str]], excluded: list[str]) -> list[tuple[str, str]]:
    """The edges the scope expands over: none out of a prerequisite the
    student dropped, so it is not added, nor what is reached only through it.
    A dropped id that is not a course concept drops nothing."""
    dropped = set(excluded)
    return [(pre, dep) for pre, dep in edges if pre not in dropped] if dropped else edges


def _due_by_today(target_day: date | None, today: date) -> bool:
    """The target is due today (or has passed): only today is left before it."""
    return target_day is not None and target_day <= today


def _build(user_id: str, draft: PlanDraft, today: date) -> _Built:
    graph = plan_beliefs.course_graph(user_id, draft.course_id)
    target = plan_options.resolve_target(user_id, draft.course_id, draft.target.kind, draft.target.ref_id, graph)
    concept_ids, prerequisite_ids = plan_split.scope_order(
        _picked(list(draft.concept_ids), target, graph), _kept_edges(graph.edges, draft.excluded_ids), graph.order,
    )
    belief = plan_beliefs.beliefs(user_id, concept_ids)
    target_day = _day(target["date"]) if target.get("date") else None
    # Due today: one session, today (New plan says so in its Sessions step).
    count = 1 if _due_by_today(target_day, today) else draft.session_count
    practice = bool(draft.practice_exam) and count >= 2
    learn = learn_split(concept_ids, belief, graph.edges, count - 1 if practice else count)
    days = plan_split.plan_days(count, today, target_day, _days(list(draft.dates)))
    exam = exam_sample(concept_ids, belief, learn) if practice else None
    sessions = _sessions(list(range(1, count + 1)), days, learn, exam, {1: bool(draft.check_in)})
    return _Built(target, concept_ids, prerequisite_ids, sessions, {n: belief.get(n) for n in concept_ids})


def _preview_sessions(sessions: list[_Session]) -> list[dict]:
    return [s.wire("next" if k == 0 else "upcoming") for k, s in enumerate(sessions)]


# ── The functions the routes call ──────────────────────────────────────────


def options(user_id: str, course_id: str, *, tz_offset_min: int = 0) -> dict:
    """``PlanOptions`` for one course: its exams and assignments still ahead
    of the student's local today (soonest first), then Whole course and My
    own pick."""
    graph = plan_beliefs.course_graph(user_id, course_id, edges=False)
    return plan_options.plan_options(user_id, course_id, graph, _today(tz_offset_min))


def preview(user_id: str, draft: PlanDraft, *, tz_offset_min: int = 0) -> dict:
    """``PlanPreview``: the plan the draft would make. Saves nothing."""
    _charge(user_id)
    built = _build(user_id, draft, _today(tz_offset_min))
    return {
        "concept_ids": built.concept_ids,
        "prerequisite_ids": built.prerequisite_ids,
        "sessions": _preview_sessions(built.sessions),
        "readiness_start": built.readiness_start,
    }


def create(user_id: str, draft: PlanDraft, request: Request, *, tz_offset_min: int = 0) -> dict:
    """Make the plan; the ``Plan``. ``PlanActive`` while the course has an
    active plan. A note that matches the crisis screen makes nothing: the
    answer is the support card (``crisis_support.json_body``)."""
    if crisis := crisis_support.screen(request, user_id, CRISIS_SURFACE, draft.note or None):
        return crisis_support.json_body(crisis)
    _charge(user_id)
    if store.active_plan(user_id, draft.course_id) is not None:
        raise PlanActive()
    built = _build(user_id, draft, _today(tz_offset_min))
    target = built.target
    row = {
        "id": store.new_plan_id(),
        "user_id": user_id,
        "course_id": draft.course_id,
        "target_kind": target["kind"],
        "target_ref": target["ref_id"],
        "target_title": target["title"],
        "target_date": target["date"],
        "status": "active",
        "concept_ids": built.concept_ids,
        "prerequisite_ids": built.prerequisite_ids,
        "note": draft.note or None,
        "check_in": bool(draft.check_in),
        "practice_exam": any(s.kind == "practice_exam" for s in built.sessions),
        "readiness_start": built.readiness_start,
    }
    return store.insert_plan(row, [s.row() for s in built.sessions])


def list_for(user_id: str, course_id: str | None) -> dict:
    """``PlanList``: active first, then ended, newest first in each."""
    return {"plans": store.list_plans(user_id, course_id)}


def get(user_id: str, plan_id: str) -> dict:
    """The ``Plan``; ``PlanNotFound`` when it is not this student's."""
    plan = store.get_plan(user_id, plan_id)
    if plan is None:
        raise PlanNotFound("Plan not found.")
    return plan


def patch(user_id: str, plan_id: str, patch: PlanPatch, request: Request, *, tz_offset_min: int = 0) -> dict:
    """Edit an active plan, or stop it (``status: stopped`` snapshots
    ``readiness_end``). An edit to its concepts, sessions or days
    replans the sessions not yet started; a started or done one keeps its
    place. ``PlanEnded`` once it has finished or stopped, including by a
    write that lands while this one runs (every plan write here is
    conditional on the plan still being active).

    A replan writes its sessions first and the plan's own fields after, so a
    replan refused part way (a session started meanwhile: ``PlanInvalid``)
    leaves the plan's concepts as they were."""
    plan = get(user_id, plan_id)
    if plan.get("status") != "active":
        raise PlanEnded()
    if crisis := crisis_support.screen(request, user_id, CRISIS_SURFACE, patch.note or None):
        return crisis_support.json_body(crisis)
    _charge(user_id)
    if patch.status == "stopped":
        return _stop(user_id, plan)
    fields: dict[str, Any] = {}
    if patch.note is not None:
        fields["note"] = patch.note
    sessions = None
    if any(v is not None for v in (patch.concept_ids, patch.session_count, patch.dates)):
        replanned, sessions = _replan(user_id, plan, patch, _today(tz_offset_min))
        fields.update(replanned)
    if sessions is not None:
        store.replace_open_sessions(plan_id, [s.row() for s in sessions])
    if fields:
        return store.update_plan(user_id, plan_id, fields, require_active=True)
    return get(user_id, plan_id) if sessions is not None else plan


def _stop(user_id: str, plan: dict) -> dict:
    return store.update_plan(user_id, plan["id"], {
        "status": "stopped",
        "readiness_end": plan_beliefs.beliefs(user_id, list(plan.get("concept_ids") or [])),
        "ended_at": _now().isoformat(),
    }, require_active=True)


# ── Replanning an edited plan ──────────────────────────────────────────────


def _locked(session: dict) -> bool:
    """A session that ran or is running keeps its place and its concepts."""
    return bool(session.get("session_id") or session.get("finished_at"))


def _open_indices(sessions: list[dict], total: int) -> list[int]:
    taken = {int(s["index"]) for s in sessions if _locked(s)}
    if total < len(taken) or (taken and max(taken) > total):
        raise PlanInvalid("A plan cannot have fewer sessions than it has already started.")
    return [i for i in range(1, total + 1) if i not in taken]


def _open_days(
    plan: dict, open_idx: list[int], patch: PlanPatch, total: int, today: date,
) -> list[date]:
    """The days of the sessions being replanned. Chosen days (one per
    session, or one per open session) are kept; with none chosen, the open
    sessions keep their days while their number is unchanged, else the days
    are spread from today to the target's day. Days never move on their own."""
    chosen = _days(list(patch.dates)) if patch.dates is not None else []
    if chosen and len(chosen) == total:
        return [chosen[i - 1] for i in open_idx]
    if chosen and len(chosen) == len(open_idx):
        return sorted(chosen)
    old = [s for s in plan["sessions"] if not _locked(s)]
    if patch.dates is None and len(old) == len(open_idx) and all(s.get("date") for s in old):
        return [_day(s["date"]) for s in sorted(old, key=lambda s: s["index"])]
    target = plan.get("target") or {}
    target_day = _day(target["date"]) if target.get("date") else None
    if _due_by_today(target_day, today) and len(open_idx) > 1:
        title = target.get("title") or "this plan's target"
        raise PlanInvalid(f"Only today is left before {title}, so only one more session fits.")
    return plan_split.plan_days(len(open_idx), today, target_day, [])


def _replan(user_id: str, plan: dict, patch: PlanPatch, today: date) -> tuple[dict, list[_Session]]:
    """(the plan's changed fields, its new open sessions)."""
    graph = plan_beliefs.course_graph(user_id, plan["course_id"])
    fields: dict[str, Any] = {}
    # A concept deleted from the course since the plan was made is never
    # scheduled again.
    concept_ids = [n for n in plan.get("concept_ids") or [] if graph.has(n)]
    if patch.concept_ids is None and not concept_ids:
        raise PlanInvalid("None of this plan's concepts are in the course any more. Pick new ones.")
    if patch.concept_ids is not None:
        picked = _picked(list(patch.concept_ids), {"concept_ids": []}, graph)
        concept_ids, prerequisite_ids = plan_split.scope_order(picked, graph.edges, graph.order)
        fields.update(concept_ids=concept_ids, prerequisite_ids=prerequisite_ids)
    sessions = list(plan.get("sessions") or [])
    total = patch.session_count or len(sessions)
    open_idx = _open_indices(sessions, total)
    practice = any(s.get("kind") == "practice_exam" and not _locked(s) for s in sessions) and bool(open_idx)
    belief = plan_beliefs.beliefs(user_id, concept_ids)
    learn_count = len(open_idx) - 1 if practice else len(open_idx)
    learn = replan_split(concept_ids, belief, graph.edges, learn_count)
    days = _open_days(plan, open_idx, patch, total, today)
    check_in = {int(s["index"]): bool(s.get("check_in")) for s in sessions if not _locked(s)}
    exam = None
    if practice:
        taught = [list(s.get("concept_ids") or []) for s in sessions if _locked(s) and s.get("kind") != "practice_exam"]
        exam = exam_sample(concept_ids, belief, taught + learn)
    return fields, _sessions(open_idx, days, learn, exam, check_in)
