"""``get_map``: the one payload Graph Mode draws itself from.

Everything else in this package is pure; this module does the reading and
assembles the answer. It never writes — the graph itself is read through
``graph_service.aget_graph``, and Graph Mode only adds computed fields.

Async throughout (``a*`` verbs, ``apage_all``). The handful of cached, sync
academics helpers are hopped off the loop with ``run_in_threadpool``, as
``aget_graph`` does for its own term lookup.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from starlette.concurrency import run_in_threadpool

from db.connection import table
from services.academics import offering_course_id, user_enrollment_ids
from services.graph_service import aget_graph
from services.tool_signals import report_empty_result
from services.topic_checklist_service import REVIEW_AFTER_DAYS, get_checklist

logger = logging.getLogger(__name__)

from . import bridges as bridges_mod
from . import signals as signals_mod
from .exams import exams_from
from .model import GraphModel, build_model
from .status import GROWING_WEEK, KEY_ORDER, STAGE_NAME, stage_of, stage_reason

#: How far back the activity window looks. One week, as every other
#: "this week" number on the Study page does.
WINDOW_DAYS = signals_mod.WINDOW_DAYS


async def _enrollment_rows(user_id: str) -> list[dict]:
    return await run_in_threadpool(user_enrollment_ids, user_id)


async def _assignments_for(enrollment_ids: list[str]) -> list[dict]:
    """Every dated assignment on the student's enrollments.

    ``assignments`` is enrollment-keyed — the gradebook table carries no
    ``user_id``/``course_id`` — so the scope is user → enrollments, the path
    ``exam_proximity`` and ``routes/calendar.py`` take.
    """
    if not enrollment_ids:
        return []
    return await table("assignments").aselect(
        "id,title,assignment_type,due_date,enrollment_id",
        filters={
            "enrollment_id": f"in.({','.join(enrollment_ids)})",
            "due_date": "not.is.null",
        },
        order="due_date.asc",
    ) or []


async def _course_by_enrollment(rows: list[dict]) -> dict[str, str]:
    """enrollment id → abstract course id, through its offering."""
    out: dict[str, str] = {}
    for row in rows:
        course_id = await run_in_threadpool(
            offering_course_id, row.get("offering_id") or ""
        )
        if course_id:
            out[row["id"]] = course_id
    return out


async def _activity(
    node_ids: list[str], since: datetime
) -> dict[str, signals_mod.Activity]:
    """Each concept's recent history, from the two tables that record it.

    ``node_mastery_events`` gives the answer count and net movement;
    ``quiz_attempts`` gives the run of failed attempts behind Mix-up.
    """
    if not node_ids:
        return {}
    cutoff = since.isoformat()
    events, attempts = await asyncio.gather(
        table("node_mastery_events").aselect(
            "node_id,delta,created_at",
            filters={
                "node_id": f"in.({','.join(node_ids)})",
                "created_at": f"gte.{cutoff}",
            },
        ),
        table("quiz_attempts").aselect(
            "concept_node_id,score,total,completed_at",
            filters={
                "concept_node_id": f"in.({','.join(node_ids)})",
                "completed_at": f"gte.{cutoff}",
            },
            order="completed_at.asc",
        ),
    )
    out: dict[str, signals_mod.Activity] = {}
    for ev in events or []:
        act = out.setdefault(ev["node_id"], signals_mod.Activity())
        act.answers += 1
        act.net += ev.get("delta") or 0.0
    # A "failed run" is the CURRENT streak of failed attempts, so a concept the
    # student has since got right is not still accused of a wall.
    for at in attempts or []:
        node_id = at.get("concept_node_id")
        if not node_id:
            continue
        act = out.setdefault(node_id, signals_mod.Activity())
        act.attempts += 1
        total = at.get("total") or 0
        score = at.get("score") or 0
        failed = total > 0 and (score / total) <= signals_mod.MIX_UP_SCORE
        act.failed_runs = act.failed_runs + 1 if failed else 0
    return out


async def _exam_coverage(
    user_id: str, course_ids: set[str], semester: str | None
) -> dict[str, set[str]]:
    """exam id → the concepts its checklist topics name.

    One checklist read per course, off the loop: ``get_checklist`` is a sync
    service that decrypts the stored outline and resolves each topic to a
    graph node. A topic lists the exams it is examined by in
    ``assessment_ids``, so inverting that gives each exam its concepts.

    A course with no checklist contributes nothing, and its exams fall back to
    the whole course (``coverage: "course"``) — the owner's decision for this
    case (handoff §7.3). A checklist that fails to read is treated the same
    way rather than failing the whole map: the lens degrades to the coarser
    answer instead of disappearing.
    """
    out: dict[str, set[str]] = {}
    for course_id in sorted(course_ids):
        try:
            checklist = await run_in_threadpool(
                get_checklist, user_id, course_id, semester
            )
        except Exception:  # noqa: BLE001 - one course's checklist must not fail the map
            logger.warning(
                "graph_mode: checklist unreadable for course %s", course_id,
                exc_info=True,
            )
            continue
        for topic in checklist.get("topics") or []:
            node_id = topic.get("node_id")
            if not node_id:
                continue
            for exam_id in topic.get("assessment_ids") or []:
                out.setdefault(exam_id, set()).add(node_id)
    return out


def _concept_payload(
    model: GraphModel,
    activity: dict[str, signals_mod.Activity],
    exam_risk: set[str],
) -> dict[str, dict]:
    """The computed fields Graph Mode adds to each concept node."""
    out: dict[str, dict] = {}
    for c in model.concepts.values():
        stage = stage_of(c, c.id in exam_risk)
        found = signals_mod.signals_for(c, activity.get(c.id))
        out[c.id] = {
            "stage": stage,
            "stage_reason": stage_reason(c, stage),
            "needs": list(c.pre),
            "unlocks": list(c.post),
            "ready": c.ready,
            "signals": [
                {"key": s.key, "name": s.name, "says": s.says} for s in found
            ],
        }
    return out


async def get_map(user_id: str, semester: str | None = None) -> dict:
    """Everything Graph Mode draws, for one student and one term."""
    graph = await aget_graph(user_id, semester)
    nodes = graph.get("nodes") or []
    edges = graph.get("edges") or []
    model = build_model(nodes, edges)

    enrollments = await _enrollment_rows(user_id)
    enrollment_ids = [r["id"] for r in enrollments]
    assignments, course_by_enrollment = await asyncio.gather(
        _assignments_for(enrollment_ids),
        _course_by_enrollment(enrollments),
    )
    for a in assignments:
        a["course_id"] = course_by_enrollment.get(a.get("enrollment_id") or "")

    courses = graph.get("courses") or []
    course_ids = {c.id for c in model.courses.values()}
    coverage = await _exam_coverage(user_id, course_ids, semester)
    exams = exams_from(assignments, courses, model, coverage)

    since = datetime.now(timezone.utc) - timedelta(days=WINDOW_DAYS)
    activity = await _activity(list(model.concepts), since)

    found_bridges = bridges_mod.find_bridges(model)
    report_empty_result(
        found_bridges,
        user_id=user_id,
        feature="graph_mode",
        what="bridges",
        plausible=len(model.courses) > 1,
    )

    computed = _concept_payload(model, activity, exam_risk=set())
    for n in nodes:
        extra = computed.get(n["id"])
        if extra:
            n.update(extra)

    return {
        "nodes": nodes,
        "edges": edges,
        "courses": courses,
        "exams": [
            {
                "id": e.id,
                "title": e.title,
                "course_id": e.course_id,
                "due": e.due.isoformat(),
                "days": e.days,
                "concept_ids": e.concept_ids,
                "coverage": e.coverage,
            }
            for e in exams
        ],
        "bridges": [
            {
                "strong_id": b.strong.id,
                "weak_id": b.weak.id,
                "gap": round(b.gap, 4),
                "why": b.why,
            }
            for b in found_bridges
        ],
        "constants": {
            "mastered": 0.75,
            "review_after_days": REVIEW_AFTER_DAYS,
            "growing_week": GROWING_WEEK,
            "stage_names": dict(STAGE_NAME),
            "key_order": list(KEY_ORDER),
        },
        "stats": graph.get("stats") or {},
    }
