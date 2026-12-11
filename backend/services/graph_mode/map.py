"""``get_map``: the one payload Graph Mode draws itself from.

Everything else in this package is pure, except ``plan`` (the stored plan)
and ``bridges`` (the stored bridges, read here through ``get_bridges``); this
module does the reading and assembles the answer. It never writes the graph:
that is read through ``graph_service.aget_graph``, and Graph Mode only adds
computed fields. The one write a map read can cause is ``plan`` stamping an
item done once its concept was studied.

Async throughout (``a*`` verbs, ``apage_all``). The sync reads (an exam's
assessment links, the void journal, quiz v2's answers) are hopped off the loop
with ``run_in_threadpool``, as ``aget_graph`` does for its own term lookup.
``read_graph`` and ``read_exams`` are the halves the map tools need
(``tools.py``), so a tool reads only those.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import NamedTuple

from starlette.concurrency import run_in_threadpool

from db.async_connection import apage_all
from db.connection import table
from learning.void_store import voided_event_ids
from services.encryption import bind, decrypt_json_column
from services.graph_service import aget_courses, aget_graph
from services.quiz_v2 import concept_answers, wire_question_hash
from services.timestamps import parse_ts
from services.tool_signals import Expect, report_empty_result_async
from services.topic_checklist_service import (
    REVIEW_AFTER_DAYS,
    assessment_concepts,
    resolve_scope,
)

from . import plan as plan_mod
from . import signals as signals_mod
from .bridges import get_bridges
from .exams import Exam, exams_from
from .lenses import build_lenses, concept_slips
from .model import MASTERED, GraphModel, build_model
from .paths import PRETEND, tools_for
from .skill import apply_skill
from .status import GROWING_WEEK, KEY_ORDER, STAGE_NAME, stage_of, stage_reason

logger = logging.getLogger(__name__)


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


def _enrollments_by_course(courses: list[dict]) -> dict[str, list[str]]:
    """abstract course id → the student's enrollments in it, off the course
    list (``aget_courses`` keeps every enrollment of a course)."""
    return {
        c["course_id"]: [e for e in c.get("enrollment_ids") or [] if e]
        for c in courses
        if c.get("course_id")
    }


def _node_counts(nodes: list[dict]) -> dict[str, int]:
    """Each course on this map → how many concepts it has, off the nodes in
    hand: every course on the map has a root, so a course with none counts
    0. ``aget_courses`` reads the count only of a course not on the map."""
    counts = {
        n["course_id"]: 0 for n in nodes if n.get("is_subject_root") and n.get("course_id")
    }
    for n in nodes:
        if not n.get("is_subject_root") and n.get("course_id") in counts:
            counts[n["course_id"]] += 1
    return counts


#: Offset paging needs a total order: `id` breaks the timestamp ties
#: (graph_service._NODE_EVENTS_ORDER does the same for its event read).
_ATTEMPTS_ORDER = "completed_at.asc,id.asc"
_EVENTS_ORDER = "created_at.asc,id.asc"
_RESPONSES_ORDER = "answered_at.asc,id.asc"


async def _all(name: str, columns: str, filters: dict, order: str) -> list[dict]:
    """Every row of one read, paged past PostgREST's max_rows cap (a plain
    select would stop at the cap and say nothing)."""
    return [row async for row in apage_all(table(name), columns, filters=filters, order=order)]


class _Answer(NamedTuple):
    """One answer on one concept, from either quiz, before it is summarised."""

    node_id: str
    at: datetime | None
    response: signals_mod.Response
    #: Whether the answer moves mastery, so that Resting may count it.
    moves: bool


async def _old_quiz_answers(
    user_id: str, node_ids: list[str], since: str
) -> list[_Answer]:
    """The old quiz's answers over the window: the student's completed
    attempts (``user_id`` scopes the read and uses its index), then their
    answers. Mix-up needs each answer's QUESTION identity, which lives in the
    attempt's encrypted ``questions_json``. One unreadable blob costs that
    attempt's answers their identity and nothing else — the same way the quiz
    repetition guard treats it."""
    attempts = await _all(
        "quiz_attempts", "id,concept_node_id,questions_json,completed_at",
        {
            "user_id": f"eq.{user_id}",
            "concept_node_id": f"in.({','.join(node_ids)})",
            "completed_at": f"gte.{since}",
        },
        _ATTEMPTS_ORDER,
    )
    if not attempts:
        return []
    by_attempt = {a["id"]: a for a in attempts}
    rows = await _all(
        "quiz_responses",
        "id,attempt_id,question_index,selected_index,is_correct,answered_at",
        {"attempt_id": f"in.({','.join(by_attempt)})"},
        _RESPONSES_ORDER,
    )
    hashes = {a["id"]: _question_hashes(a) for a in attempts}
    out: list[_Answer] = []
    for row in rows:
        attempt = by_attempt.get(row.get("attempt_id"))
        if attempt is None or not attempt.get("concept_node_id"):
            continue
        index = row.get("question_index")
        per_attempt = hashes.get(attempt["id"]) or []
        qhash = (
            per_attempt[index]
            if isinstance(index, int) and 0 <= index < len(per_attempt)
            else ""
        )
        selected = row.get("selected_index")
        out.append(_Answer(
            node_id=attempt["concept_node_id"],
            at=parse_ts(row.get("answered_at")),
            response=signals_mod.Response(
                attempt_id=attempt["id"],
                question_hash=qhash or "",
                # A written answer picked no option (stored NULL): it is an
                # answer to every signal but Mix-up, which compares options.
                selected_index=selected if isinstance(selected, int) else None,
                is_correct=bool(row.get("is_correct")),
            ),
            moves=True,
        ))
    return out


def _v2_moves_mastery() -> bool:
    """Whether a quiz v2 answer moves mastery yet: not until the quiz's
    evidence seam is on (``services/quiz_v2/wire.py::LEARNING_SYSTEM``,
    #1015). Read at call time: the module is loaded lazily."""
    import services.quiz_v2 as quiz_v2

    return bool(quiz_v2.LEARNING_SYSTEM)


async def _v2_answers(user_id: str, node_ids: list[str], since: str) -> list[_Answer]:
    """Quiz v2's graded answers over the window (``store.concept_answers``,
    the student's own through each item's session). A quiz v2 session is one
    attempt. Its answers pick no option Mix-up could compare, so they feed
    Stuck, and Resting only once they move mastery: until then a concept
    answered often in quiz v2 would read as practised and not moving, which
    says nothing about the student. A read that fails costs the signals this
    quiz's answers, never the map."""
    try:
        rows = await run_in_threadpool(concept_answers, user_id, node_ids, since=since)
    except Exception:  # noqa: BLE001 - the signals degrade; the map is not optional
        logger.warning("graph_mode: quiz v2 answers unreadable; signals read the old quiz only",
                       exc_info=True)
        return []
    moves = _v2_moves_mastery()
    return [
        _Answer(
            node_id=r["concept_node_id"],
            at=parse_ts(r.get("answered_at")),
            response=signals_mod.Response(
                attempt_id=str(r.get("session_id") or ""),
                question_hash=str(r.get("question_hash") or ""),
                selected_index=None,
                is_correct=r.get("outcome") == "correct",
            ),
            moves=moves,
        )
        for r in rows
        if r.get("concept_node_id")
    ]


async def _activity(
    user_id: str, node_ids: list[str], now: datetime
) -> dict[str, signals_mod.Activity]:
    """Each concept's recent history, per the build spec's signal rules (7.4).

    The answers of both quizzes over the 30-day window (the old quiz's and
    quiz v2's), and the mastery events over the 14 days Resting looks at (it
    counts the ANSWERS of those 14 days, and how far mastery moved over
    them). Each read is whole (``apage_all``, a total order), so an active
    student's history is not cut at PostgREST's row cap. A VOIDED event
    (spec §13 A123: graded against an item staff retired) moved no mastery
    that stands, so it is left out of ``net_14d``, as ``aget_graph`` leaves
    it out of the week (learning/void_store.py).
    """
    if not node_ids:
        return {}
    since = (now - timedelta(days=signals_mod.WINDOW_DAYS)).isoformat()
    resting_from = now - timedelta(days=signals_mod.RESTING_WINDOW_DAYS)
    old, new, events = await asyncio.gather(
        _old_quiz_answers(user_id, node_ids, since),
        _v2_answers(user_id, node_ids, since),
        _all(
            "node_mastery_events", "id,node_id,delta,created_at",
            {
                "node_id": f"in.({','.join(node_ids)})",
                "created_at": f"gte.{resting_from.isoformat()}",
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

    # Oldest first across both quizzes (Stuck reads runs); an answer with no
    # readable time goes last, in the order it was read.
    for answer in sorted(old + new, key=lambda a: (a.at is None, a.at or now)):
        act = out.setdefault(answer.node_id, signals_mod.Activity())
        if answer.moves and answer.at is not None and answer.at >= resting_from:
            act.responses_14d += 1
        act.responses.append(answer.response)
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


def _course_links(
    user_id: str, course_id: str, enrollment_ids: list[str], semester: str | None
) -> dict[str, list[str]]:
    """One course's assessment links (sync: run off the loop).

    The links are kept per enrollment, so the enrollment is the one the
    checklist would read: the only one there is, else the one
    ``resolve_scope`` picks for this term (a course taken twice)."""
    if len(enrollment_ids) == 1:
        enrollment_id = enrollment_ids[0]
    else:
        enrollment_id = resolve_scope(user_id, course_id, semester)["enrollment_id"]
    return assessment_concepts(user_id, course_id, enrollment_id)


async def _exam_coverage(
    user_id: str, enrollments: dict[str, list[str]], semester: str | None
) -> tuple[dict[str, set[str]], set[str]]:
    """exam id → the concepts it covers, as the whole app links them; and the
    courses whose links were read.

    One read per course, all at once and each off the loop:
    ``topic_checklist_service.assessment_concepts`` serves the same map the
    checklist does (``services/assessment_links.py``): every exam and
    assignment's concepts, by id, from the outline's topics, else the item's
    title, else (an exam) the calendar. The Study hub, the calendar, New plan
    and the Tutor read an item's scope from the same map, so the By exam day
    lens agrees with them. It reads the outline and the course's concepts
    only, never the checklist's evidence.

    An exam the map does not name falls back to the whole course
    (``coverage: "course"``): the owner's decision for this case (build spec
    7.3). A course whose links fail to read is treated the same way rather
    than failing the whole map: the lens degrades to the coarser answer
    instead of disappearing.
    """
    course_ids = sorted(c for c, ids in enrollments.items() if ids)

    async def one(course_id: str) -> dict[str, list[str]] | None:
        try:
            return await run_in_threadpool(
                _course_links, user_id, course_id, enrollments[course_id], semester
            )
        except Exception:  # noqa: BLE001 - one course's links must not fail the map
            logger.warning(
                "graph_mode: assessment links unreadable for course %s", course_id,
                exc_info=True,
            )
            return None

    found = await asyncio.gather(*(one(c) for c in course_ids))
    out: dict[str, set[str]] = {}
    read: set[str] = set()
    for course_id, links in zip(course_ids, found, strict=True):
        if links is None:
            continue
        read.add(course_id)
        for item_id, node_ids in links.items():
            ids = {i for i in node_ids or [] if isinstance(i, str) and i}
            if ids:
                out.setdefault(item_id, set()).update(ids)
    return out, read


async def _report_lost_links(
    user_id: str, coverage: dict[str, set[str]], read: set[str], exams: list[Exam]
) -> None:
    """Report an exam the links should have named and did not.

    The links name an upcoming exam in a course with concepts by its calendar
    at the least (``assessment_links._by_calendar``), so such an exam left on
    the whole course, in a course whose links were read, is a link lost on
    the way to the map, not a course without an outline."""
    lost = [
        e for e in exams if e.coverage == "course" and e.concept_ids and e.course_id in read
    ]
    await report_empty_result_async(
        "graph_mode.exam_coverage",
        user_id=user_id,
        count=len(coverage),
        expect=Expect.HAS_GRAPH,
        feature="graph_mode",
        plausible=bool(lost),
        payload={"unresolved_items": len(lost)},
    )


async def read_exams(
    user_id: str, semester: str | None, model: GraphModel, nodes: list[dict]
) -> tuple[list[dict], list[Exam]]:
    """The student's courses and the term's upcoming exams on this map, each
    with the concepts it covers. ``nodes`` are the map's own (the course
    list's counts come from them)."""
    # `aget_graph` answers {nodes, edges, stats} and nothing else — the course
    # list is its own read. Without it every exam would fail to match a course
    # and the lens would be silently empty.
    courses = await aget_courses(user_id, _node_counts(nodes))
    enrollments = _enrollments_by_course(courses)
    on_map = {c.id for c in model.courses.values()}
    course_of = {e: c for c, ids in enrollments.items() for e in ids}
    assignments, (coverage, read) = await asyncio.gather(
        _assignments_for(sorted(course_of)),
        _exam_coverage(
            user_id, {c: ids for c, ids in enrollments.items() if c in on_map}, semester
        ),
    )
    for a in assignments:
        a["course_id"] = course_of.get(a.get("enrollment_id") or "")
    exams = exams_from(assignments, courses, model, coverage)
    await _report_lost_links(user_id, coverage, read, exams)
    return courses, exams


async def read_graph(user_id: str, semester: str | None = None) -> dict:
    """The student's graph for one term, on the skill measure, as the
    dashboard draws it (skill.py): what the map and every tool are built on."""
    return apply_skill(await aget_graph(user_id, semester, skill=True))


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
    whole map, as unreadable assessment links do for an exam's coverage."""
    try:
        return await get_bridges(user_id, model)
    except Exception:  # noqa: BLE001 - the lens is optional; the map is not
        logger.warning("graph_mode: bridges unreadable; the lens is empty", exc_info=True)
        return []


async def get_map(user_id: str, semester: str | None = None) -> dict:
    """Everything Graph Mode draws, for one student and one term.

    The graph (and the stored plan beside it) first, because everything else
    is computed over it; then the reads that need only the graph, all at once.
    """
    graph, plan_rows = await asyncio.gather(
        read_graph(user_id, semester), plan_mod.read_open(user_id)
    )
    nodes = graph.get("nodes") or []
    edges = graph.get("edges") or []
    model = build_model(nodes, edges)

    (courses, exams), activity, bridges, plan = await asyncio.gather(
        read_exams(user_id, semester, model, nodes),
        _activity(user_id, list(model.concepts), datetime.now(timezone.utc)),
        _bridges(user_id, model),
        # The open plan items whose concept is on this map: a map of one term
        # leaves another term's items out, and alone.
        plan_mod.open_items(user_id, plan_rows, nodes),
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

