"""``get_map``: the one payload Graph Mode draws itself from.

Everything else in this package is pure, except ``plan`` (the stored plan)
and ``bridges`` (the stored bridges, read here through ``get_bridges``); this
module does the reading and assembles the answer. It never writes the graph:
that is read through ``graph_service.aget_graph``, and Graph Mode only adds
computed fields. The one write a map read can cause is ``plan`` stamping an
item done once its concept was studied.

Async throughout (``a*`` verbs, ``apage_all``). The handful of cached, sync
academics helpers are hopped off the loop with ``run_in_threadpool``, as
``aget_graph`` does for its own term lookup.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from starlette.concurrency import run_in_threadpool

from db.async_connection import apage_all
from db.connection import table
from learning.void_store import voided_event_ids
from services.academics import offering_course_id, user_enrollment_ids
from services.encryption import bind, decrypt_json_column
from services.graph_service import aget_courses, aget_graph
from services.quiz_v2 import wire_question_hash
from services.timestamps import parse_ts
from services.tool_signals import Expect, report_empty_result_async
from services.topic_checklist_service import REVIEW_AFTER_DAYS, get_checklist

from . import plan as plan_mod
from . import signals as signals_mod
from .bridges import get_bridges
from .exams import exams_from
from .lenses import build_lenses, concept_slips
from .model import MASTERED, GraphModel, build_model
from .paths import PRETEND, tools_for
from .skill import apply_skill
from .status import GROWING_WEEK, KEY_ORDER, STAGE_NAME, stage_of, stage_reason

logger = logging.getLogger(__name__)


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


#: Offset paging needs a total order: `id` breaks the timestamp ties
#: (graph_service._NODE_EVENTS_ORDER does the same for its event read).
_ATTEMPTS_ORDER = "completed_at.asc,id.asc"
_EVENTS_ORDER = "created_at.asc,id.asc"
_RESPONSES_ORDER = "answered_at.asc,id.asc"


async def _all(name: str, columns: str, filters: dict, order: str) -> list[dict]:
    """Every row of one read, paged past PostgREST's max_rows cap (a plain
    select would stop at the cap and say nothing)."""
    return [row async for row in apage_all(table(name), columns, filters=filters, order=order)]


async def _activity(
    user_id: str, node_ids: list[str], now: datetime
) -> dict[str, signals_mod.Activity]:
    """Each concept's recent history, per the build spec's signal rules (7.4).

    Three paged reads: the student's completed attempts over the 30-day
    window, their answers, and the mastery events over the 14 days Resting
    looks at (it counts the ANSWERS of those 14 days, and how far mastery
    moved over them). Each is read whole (``apage_all``, a total order), so an
    active student's history is not cut at PostgREST's row cap. A VOIDED
    event (spec §13 A123: graded against an item staff retired) moved no
    mastery that stands, so it is left out of ``net_14d``, as ``aget_graph``
    leaves it out of the week (learning/void_store.py).

    Mix-up needs each answer's QUESTION identity, which lives in the
    attempt's encrypted ``questions_json``. One unreadable blob costs that
    attempt's answers and nothing else — the same way the quiz repetition
    guard treats it.
    """
    if not node_ids:
        return {}
    since = (now - timedelta(days=signals_mod.WINDOW_DAYS)).isoformat()
    resting_from = now - timedelta(days=signals_mod.RESTING_WINDOW_DAYS)
    resting_since = resting_from.isoformat()
    attempts, events = await asyncio.gather(
        _all(
            "quiz_attempts", "id,concept_node_id,questions_json,completed_at",
            {
                "concept_node_id": f"in.({','.join(node_ids)})",
                "completed_at": f"gte.{since}",
            },
            _ATTEMPTS_ORDER,
        ),
        _all(
            "node_mastery_events", "id,node_id,delta,created_at",
            {
                "node_id": f"in.({','.join(node_ids)})",
                "created_at": f"gte.{resting_since}",
            },
            _EVENTS_ORDER,
        ),
    )
    # The void read is sync (learning/void_store.py): off the event loop.
    voided = (
        await run_in_threadpool(voided_event_ids, user_id=user_id) if events else set()
    )
    out: dict[str, signals_mod.Activity] = {}

    for ev in events:
        if ev.get("id") in voided:
            continue
        act = out.setdefault(ev["node_id"], signals_mod.Activity())
        act.net_14d += ev.get("delta") or 0.0

    if attempts:
        by_attempt = {a["id"]: a for a in attempts}
        rows = await _all(
            "quiz_responses",
            "id,attempt_id,question_index,selected_index,is_correct,answered_at",
            {"attempt_id": f"in.({','.join(by_attempt)})"},
            _RESPONSES_ORDER,
        )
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
            answered = parse_ts(row.get("answered_at"))
            if answered is not None and answered >= resting_from:
                act.responses_14d += 1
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
    """exam id → the concepts it covers, as the whole app links them.

    One checklist read per course, off the loop: ``get_checklist`` is a sync
    service that decrypts the stored outline and serves
    ``assessment_concepts`` (``services/assessment_links.py``): every exam and
    assignment's concepts, by id, from the outline's topics or else the item's
    title. The Study hub, the calendar and the Tutor read an item's scope from
    the same map, so the By exam day lens agrees with them.

    An exam the map does not name (no outline, a bare "Midterm 2") falls back
    to the whole course (``coverage: "course"``): the owner's decision for
    this case (build spec 7.3). A checklist that fails to read is treated the
    same way rather than failing the whole map: the lens degrades to the
    coarser answer instead of disappearing.
    """
    out: dict[str, set[str]] = {}
    #: An upcoming item an outline topic lists that the link map still left
    #: without a concept: the link exists in the checklist and was lost on
    #: the way to the map.
    unresolved = 0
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
        covered = checklist.get("assessment_concepts") or {}
        for item_id, node_ids in covered.items():
            ids = {i for i in node_ids or [] if isinstance(i, str) and i}
            if ids:
                out.setdefault(item_id, set()).update(ids)
        listed = {
            a.get("id")
            for topic in checklist.get("topics") or []
            for a in topic.get("assessments") or []
        }
        unresolved += len({i for i in listed if i and not covered.get(i)})
    # No coverage at all is normal (no checklist, or one that names no exam).
    # No coverage while topics DO list exams means every link failed to
    # resolve to a concept, and each exam silently falls back to the whole
    # course.
    await report_empty_result_async(
        "graph_mode.exam_coverage",
        user_id=user_id,
        count=len(out),
        expect=Expect.HAS_GRAPH,
        feature="graph_mode",
        plausible=unresolved > 0,
        payload={"unresolved_items": unresolved},
    )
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
            #: Every concept further along, and how many of those are not
            #: mastered yet ("unlocks 3 more").
            "further": c.desc,
            "further_open": c.down,
            #: Whole days since it was studied; None when it never was.
            "ago": c.ago,
            #: The map tools that have an answer for it.
            "tools": tools_for(model, c),
            "signals": [
                {"key": s.key, "name": s.name, "label": s.label, "says": s.says}
                for s in found
            ],
        }
    return out


def change_keys(payload: dict) -> list[str]:
    """What the map's ETag is built from: one short key for everything a
    student can see change, without serialising the payload.

    Counts alone are not enough: a concept that moves inside its tier, a
    status that flips, or an exam that is a day closer changes no count, and a
    304 would then leave the old map on screen.
    """
    keys: list[str] = []
    for n in payload.get("nodes") or []:
        signals = ",".join(s.get("key", "") for s in n.get("signals") or [])
        keys.append(
            f"n:{n.get('id')}:{n.get('concept_name')}:{n.get('mastery_score')}"
            f":{n.get('last_studied_at')}:{n.get('stage')}:{n.get('ready')}:{signals}"
        )
        slip = n.get("slip") or {}
        if slip:
            keys.append(f"s:{n.get('id')}:{slip.get('exam_id')}:{slip.get('then')}")
    for e in payload.get("edges") or []:
        keys.append(f"e:{e.get('source')}>{e.get('target')}")
    for c in payload.get("courses") or []:
        keys.append(f"c:{c.get('id')}:{c.get('course_code')}:{c.get('color')}")
    for x in payload.get("exams") or []:
        covered = ",".join(x.get("concept_ids") or [])
        keys.append(
            f"x:{x.get('id')}:{x.get('title')}:{x.get('due')}:{x.get('days')}"
            f":{x.get('coverage')}:{covered}"
        )
    for p in payload.get("plan") or []:
        keys.append(f"p:{p.get('node_id')}:{p.get('source')}:{p.get('added_at')}")
    # The id alone: a refresh writes every bridge under a new id, and which
    # way a bridge runs follows the two masteries the node keys already carry.
    for b in payload.get("bridges") or []:
        keys.append(f"b:{b.get('id')}")
    return keys


async def _bridges(user_id: str, model: GraphModel) -> list[dict]:
    """The stored bridges on this map. A read that fails (the table not
    migrated yet, PostgREST down) empties the lens instead of failing the
    whole map, as an unreadable checklist does for an exam's coverage."""
    try:
        return await get_bridges(user_id, model)
    except Exception:  # noqa: BLE001 - the lens is optional; the map is not
        logger.warning("graph_mode: bridges unreadable; the lens is empty", exc_info=True)
        return []


async def get_map(user_id: str, semester: str | None = None) -> dict:
    """Everything Graph Mode draws, for one student and one term."""
    # On the skill measure, as the dashboard draws it (skill.py).
    graph = apply_skill(await aget_graph(user_id, semester, skill=True))
    nodes = graph.get("nodes") or []
    edges = graph.get("edges") or []
    model = build_model(nodes, edges)

    enrollments = await _enrollment_rows(user_id)
    enrollment_ids = [r["id"] for r in enrollments]
    assignments, course_by_enrollment, plan_rows = await asyncio.gather(
        _assignments_for(enrollment_ids),
        _course_by_enrollment(enrollments),
        plan_mod.read_open(user_id),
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

    activity, bridges = await asyncio.gather(
        _activity(user_id, list(model.concepts), datetime.now(timezone.utc)),
        _bridges(user_id, model),
    )
    # A concept studied inside the Resting window has a mastery event inside
    # it (every mastery change writes one), so a read that finds no history
    # at all for such a student is a broken read, not a quiet week.
    await report_empty_result_async(
        "graph_mode.activity",
        user_id=user_id,
        count=len(activity),
        expect=Expect.HAS_GRAPH,
        feature="graph_mode",
        plausible=any(
            c.ago is not None and c.ago < signals_mod.RESTING_WINDOW_DAYS and c.p > 0
            for c in model.concepts.values()
        ),
    )

    # The open plan items whose concept is on this map: a map of one term
    # leaves another term's items out, and alone.
    plan = await plan_mod.open_items(user_id, plan_rows, nodes)

    computed = _concept_payload(model, activity, exam_risk=set())
    slips = concept_slips(model, exams)
    for n in nodes:
        extra = computed.get(n["id"])
        if extra:
            n.update(extra)
            # The forecast for the soonest exam that covers it; None when no
            # exam does.
            n["slip"] = slips.get(n["id"])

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
        # The plan leads the Ready now list (7.7).
        "lenses": build_lenses(
            model, exams, [p["node_id"] for p in plan], len(bridges)
        ),
        "plan": plan,
        "bridges": bridges,
        "constants": {
            "mastered": MASTERED,
            "review_after_days": REVIEW_AFTER_DAYS,
            "growing_week": GROWING_WEEK,
            #: What a pretend-mastered concept counts as in what-if.
            "pretend": PRETEND,
            "stage_names": dict(STAGE_NAME),
            "key_order": list(KEY_ORDER),
        },
        "stats": graph.get("stats") or {},
    }

