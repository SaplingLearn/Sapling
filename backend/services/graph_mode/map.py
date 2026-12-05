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
from services.encryption import bind, decrypt_json_column
from services.graph_service import aget_courses, aget_graph
from services.quiz.identity import wire_question_hash
from services.tool_signals import Expect, report_empty_result_async
from services.topic_checklist_service import REVIEW_AFTER_DAYS, get_checklist

from . import bridges as bridges_mod
from . import signals as signals_mod
from .exams import exams_from
from .model import GraphModel, build_model
from .status import GROWING_WEEK, KEY_ORDER, STAGE_NAME, stage_of, stage_reason

logger = logging.getLogger(__name__)

#: The week the digest reports — the same seven days as `week_delta` and
#: every other "this week" number on the Study page. The signals read their
#: own, longer windows (`signals.WINDOW_DAYS`, `RESTING_WINDOW_DAYS`).
WEEK_DAYS = 7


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
    node_ids: list[str], now: datetime
) -> dict[str, signals_mod.Activity]:
    """Each concept's recent history, per the handoff's signal rules (§4.2).

    Two bounded reads: the student's completed attempts over the 30-day
    window with their answers, and the mastery events over the 14 days
    Resting looks at.

    Mix-up needs each answer's QUESTION identity, which lives in the
    attempt's encrypted ``questions_json``. One unreadable blob costs that
    attempt's answers and nothing else — the same way the quiz repetition
    guard treats it.
    """
    if not node_ids:
        return {}
    since = (now - timedelta(days=signals_mod.WINDOW_DAYS)).isoformat()
    resting_since = (
        now - timedelta(days=signals_mod.RESTING_WINDOW_DAYS)
    ).isoformat()
    attempts, events = await asyncio.gather(
        table("quiz_attempts").aselect(
            "id,concept_node_id,questions_json,completed_at",
            filters={
                "concept_node_id": f"in.({','.join(node_ids)})",
                "completed_at": f"gte.{since}",
            },
            order="completed_at.asc",
        ),
        table("node_mastery_events").aselect(
            "node_id,delta,created_at",
            filters={
                "node_id": f"in.({','.join(node_ids)})",
                "created_at": f"gte.{resting_since}",
            },
        ),
    )
    attempts = attempts or []
    out: dict[str, signals_mod.Activity] = {}

    for ev in events or []:
        act = out.setdefault(ev["node_id"], signals_mod.Activity())
        act.events_14d += 1
        act.net_14d += ev.get("delta") or 0.0

    if attempts:
        by_attempt = {a["id"]: a for a in attempts}
        rows = await table("quiz_responses").aselect(
            "attempt_id,question_index,selected_index,is_correct,answered_at",
            filters={"attempt_id": f"in.({','.join(by_attempt)})"},
            order="answered_at.asc",
        ) or []
        hashes = {a["id"]: _question_hashes(a) for a in attempts}
        for row in rows:
            attempt = by_attempt.get(row.get("attempt_id"))
            if attempt is None or not attempt.get("concept_node_id"):
                continue
            act = out.setdefault(
                attempt["concept_node_id"], signals_mod.Activity()
            )
            index = row.get("question_index")
            per_attempt = hashes.get(attempt["id"]) or []
            qhash = (
                per_attempt[index]
                if isinstance(index, int) and 0 <= index < len(per_attempt)
                else ""
            )
            act.responses.append(
                signals_mod.Response(
                    attempt_id=attempt["id"],
                    question_hash=qhash or "",
                    selected_index=row.get("selected_index") or 0,
                    is_correct=bool(row.get("is_correct")),
                )
            )
    return out


def _question_hashes(attempt: dict) -> list[str]:
    """Each question's stable identity, by position in the attempt.

    ``quiz_responses`` keys on ``question_index``, so the hashes are returned
    positionally. An attempt that does not decrypt yields none, and its
    answers simply carry no identity — Mix-up skips them rather than the whole
    concept losing its history.
    """
    try:
        questions = decrypt_json_column(
            attempt.get("questions_json"),
            bind=bind("quiz_attempts", "questions_json", attempt),
        )
    except Exception:  # noqa: BLE001 - one bad blob must not cost the rest
        logger.warning(
            "graph_mode: attempt %s did not decrypt; no question identity",
            attempt.get("id"),
        )
        return []
    if not isinstance(questions, list):
        return []
    return [wire_question_hash(q) or "" for q in questions]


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

    # `aget_graph` answers {nodes, edges, stats} and nothing else — the course
    # list is its own read. Without it every exam would fail to match a course
    # and the lens would be silently empty.
    courses = await aget_courses(user_id)
    course_ids = {c.id for c in model.courses.values()}
    coverage = await _exam_coverage(user_id, course_ids, semester)
    exams = exams_from(assignments, courses, model, coverage)

    activity = await _activity(list(model.concepts), datetime.now(timezone.utc))

    found_bridges = bridges_mod.find_bridges(model)
    # The async twin: the sync one probes Supabase inline and would stall the
    # event loop for every other request on this worker.
    await report_empty_result_async(
        "graph_mode.bridges",
        user_id=user_id,
        count=len(found_bridges),
        expect=Expect.HAS_GRAPH,
        feature="graph_mode",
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


async def get_week(user_id: str, semester: str | None = None) -> dict:
    """The seven-day digest behind Graph Mode's week replay.

    Per concept: how much it moved over the window, how many answers touched
    it, and the signal it is wearing. Plus per-day gain and loss, so the
    replay can run the week forward.

    Derived entirely from ``node_mastery_events`` — no new writes, and no
    table this feature owns. The design board asks for this as
    ``/api/graph/{uid}/week``; it lives under ``/api/graph-mode`` instead so
    it is covered by the same flag as everything else it is drawn with.
    """
    graph = await aget_graph(user_id, semester)
    model = build_model(graph.get("nodes") or [], graph.get("edges") or [])
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=WEEK_DAYS)
    node_ids = list(model.concepts)
    if not node_ids:
        return {"concepts": [], "days": [], "window_days": WEEK_DAYS}

    rows = await table("node_mastery_events").aselect(
        "node_id,delta,created_at",
        filters={
            "node_id": f"in.({','.join(node_ids)})",
            "created_at": f"gte.{since.isoformat()}",
        },
        order="created_at.asc",
    ) or []

    per_concept: dict[str, dict] = {}
    per_day: dict[str, dict] = {}
    for row in rows:
        delta = row.get("delta") or 0.0
        entry = per_concept.setdefault(
            row["node_id"], {"change": 0.0, "answers": 0}
        )
        entry["change"] += delta
        entry["answers"] += 1
        day = (row.get("created_at") or "")[:10]
        if not day:
            continue
        bucket = per_day.setdefault(day, {"day": day, "gain": 0.0, "loss": 0.0})
        if delta >= 0:
            bucket["gain"] += delta
        else:
            bucket["loss"] += delta

    # `_activity` windows itself from `now`; `since` here is the week the
    # digest reports, which is shorter.
    activity = await _activity(node_ids, now)
    concepts = []
    for concept_id, entry in sorted(per_concept.items()):
        concept = model.concepts[concept_id]
        found = signals_mod.signals_for(concept, activity.get(concept_id))
        concepts.append(
            {
                "concept_id": concept_id,
                "change": round(entry["change"], 4),
                "answers": entry["answers"],
                "signal": found[0].key if found else None,
            }
        )
    days = [
        {"day": d["day"], "gain": round(d["gain"], 4), "loss": round(d["loss"], 4)}
        for d in sorted(per_day.values(), key=lambda x: x["day"])
    ]
    return {"concepts": concepts, "days": days, "window_days": WEEK_DAYS}
