"""backend/routes/graph_mode.py — the /api/graph-mode HTTP surface.

Graph Mode is the knowledge graph as a full-screen map the student can ask
questions of (docs/design/graph-mode.md). Every handler here is thin: it checks
the caller, parses the request, and returns what ``services/graph_mode/``
answers. The package raises ``GraphModeError``; this file is the only place
that turns one into a status.

The whole router is behind ``require_flag("graph_mode")`` — off, every path
404s, exactly as if the feature were not deployed. The kill switch stays
``SAPLING_FLAG_GRAPH_MODE``.

The POSTs are pure functions over the same model the map is built from, so
they are cheap; the limits in ``services/graph_mode/limits.py`` exist to stop a
loop, not to ration a student's work.

The client is ``frontend/src/lib/api.ts::getGraphMap`` and the hooks under
``components/graphMode/``.
"""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

import services.graph_mode as graph_mode
from services.auth_guard import require_self
from services.feature_flags import require_flag
from services.graph_mode import limits
from services.http_cache import cached_json, make_etag

router = APIRouter(dependencies=[Depends(require_flag("graph_mode"))])


def _answer(err: graph_mode.GraphModeError) -> HTTPException:
    """The one place a domain failure becomes HTTP."""
    return HTTPException(status_code=err.status, detail=err.message)


async def _model_for(user_id: str, semester: str | None):
    """The concept model behind every POST here.

    Built from the same read the map uses, so a tool and the map it was
    clicked on can never disagree.
    """
    payload = await graph_mode.get_map(user_id, semester)
    return graph_mode.build_model(payload["nodes"], payload["edges"]), payload


@router.get("/{user_id}/map")
async def get_map(user_id: str, request: Request, semester: str | None = None):
    """Everything Graph Mode draws, for one student and one term."""
    require_self(user_id, request)
    payload = await graph_mode.get_map(user_id, semester)
    # Cheap change keys, not the built payload: a 304 then skips the JSON
    # serialization as well as the read.
    stats = payload.get("stats") or {}
    etag = make_etag(
        user_id,
        semester or "",
        str(len(payload.get("nodes") or [])),
        str(len(payload.get("edges") or [])),
        str(stats.get("mastered", 0)),
        str(stats.get("learning", 0)),
        str(stats.get("struggling", 0)),
        str(len(payload.get("exams") or [])),
    )
    return cached_json(payload, etag)


@router.get("/{user_id}/week")
async def get_week(user_id: str, request: Request, semester: str | None = None):
    """The seven-day digest behind the week replay: per concept its change,
    answer count and signal, plus per-day gain and loss.

    Derived from node_mastery_events alone — no new writes, and no table this
    feature owns.
    """
    require_self(user_id, request)
    return await graph_mode.get_week(user_id, semester)


class RouteBody(BaseModel):
    target_id: str = Field(min_length=1)


@router.post("/{user_id}/route")
async def route(
    user_id: str, body: RouteBody, request: Request, semester: str | None = None
):
    """Directions to a concept: every unmastered step, in build order."""
    require_self(user_id, request)
    model, _ = await _model_for(user_id, semester)
    found = graph_mode.route_to(model, body.target_id)
    if found is None:
        raise _answer(graph_mode.ConceptNotFound(body.target_id))
    if len(found.stops) <= 1 and found.to.p >= graph_mode.MASTERED:
        raise _answer(graph_mode.NoRoute(body.target_id))
    return {
        "stops": [
            {"id": stop.id, "minutes": mins}
            # strict: the two are built together in `route_to`, so a length
            # mismatch is a bug worth raising, not a silent truncation.
            for stop, mins in zip(found.stops, found.minutes, strict=True)
        ],
        "total_minutes": found.total,
        "from_id": found.from_.id if found.from_ else None,
        "skipped_ids": [c.id for c in found.skipped],
    }


class TraceBody(BaseModel):
    concept_id: str = Field(min_length=1)


@router.post("/{user_id}/trace")
async def trace(
    user_id: str, body: TraceBody, request: Request, semester: str | None = None
):
    """Why am I stuck on this? The weakest chain underneath it."""
    require_self(user_id, request)
    model, _ = await _model_for(user_id, semester)
    if body.concept_id not in model.concepts:
        raise _answer(graph_mode.ConceptNotFound(body.concept_id))
    chain = graph_mode.trace_chain(model, body.concept_id)
    return {"chain": [c.id for c in chain] if chain else None}


class WhatIfBody(BaseModel):
    pretend_ids: list[str] = Field(default_factory=list)


@router.post("/{user_id}/what-if")
async def what_if(
    user_id: str, body: WhatIfBody, request: Request, semester: str | None = None
):
    """Pretend these are mastered: what opens, and how courses move."""
    require_self(user_id, request)
    if len(body.pretend_ids) > limits.MAX_PRETEND_IDS:
        raise _answer(graph_mode.TooMany("concepts", limits.MAX_PRETEND_IDS))
    model, _ = await _model_for(user_id, semester)
    answer = graph_mode.what_if(model, set(body.pretend_ids))
    return {
        "opens": [c.id for c in answer.opens],
        "course_avgs": [
            {
                "course_id": shift.course_id,
                "before": round(shift.from_, 4),
                "after": round(shift.to, 4),
            }
            for shift in answer.courses
        ],
    }


@router.get("/{user_id}/exams/{assignment_id}/slips")
async def exam_slips(
    user_id: str,
    assignment_id: str,
    request: Request,
    semester: str | None = None,
    limit: int = 3,
):
    """The concepts on one exam that slip the most before it."""
    require_self(user_id, request)
    rows_limit = max(1, min(limit, limits.MAX_SLIP_ROWS))
    model, payload = await _model_for(user_id, semester)
    exam = next(
        (e for e in payload.get("exams") or [] if e["id"] == assignment_id), None
    )
    if exam is None:
        raise _answer(graph_mode.ExamNotFound(assignment_id))
    as_exam = graph_mode.Exam(
        id=exam["id"],
        title=exam["title"],
        course_id=exam["course_id"],
        due=date.fromisoformat(exam["due"]),
        days=exam["days"],
        concept_ids=exam["concept_ids"],
        coverage=exam["coverage"],
    )
    rows = graph_mode.exam_slips(model, as_exam, rows_limit)
    return {
        "rows": [
            {
                "concept_id": r.concept.id,
                "now": round(r.now, 4),
                "then": round(r.then, 4),
            }
            for r in rows
        ],
        "coverage": exam["coverage"],
    }
