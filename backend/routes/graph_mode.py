"""backend/routes/graph_mode.py — the /api/graph-mode HTTP surface.

Graph Mode is the knowledge graph as a full-screen map the student can ask
questions of (docs/design/graph-mode.md; build spec
docs/design/graph-mode-spec.html). Every handler here is thin: it checks the
caller, charges the shared budget, parses the request, and returns what the
same-named function in ``services/graph_mode/`` answers. The package raises
``GraphModeError``; this file is the only place that turns one into a status.

The whole router is behind ``require_flag("graph_mode")`` — off, every path
404s, exactly as if the feature were not deployed. The kill switch stays
``SAPLING_FLAG_GRAPH_MODE``.

Every route charges one per-student budget, ``abuse_limits.GRAPH_MODE_READ``
(spec 8.3): the tools are computed answers over the map's own read, and the
budget exists to stop a loop, not to ration a student's work. The three
``/plan`` routes (the stored plan, spec 8.6) charge it too, the two that write
included.

``POST /{user_id}/events`` is how the browser reports the three things that
happen only there (spec 8.8; owner decision 2026-12-07): the screen was
opened, a lens was picked, a lasso's concepts went to one quiz. The body is an
enum and bounded counts, never a name, an id or text.

The client is ``frontend/src/lib/graphMode/api.ts`` and the hooks under
``components/graphMode/``.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import services.graph_mode as graph_mode
from services import abuse_limits
from services.auth_guard import require_self
from services.feature_flags import require_flag
from services.http_cache import (
    REVALIDATE_CACHE_CONTROL,
    cached_json,
    conditional,
    make_etag,
)
from services.request_limits import aenforce_abuse_limit

router = APIRouter(dependencies=[Depends(require_flag("graph_mode"))])


def _answer(err: graph_mode.GraphModeError) -> HTTPException:
    """The one place a domain failure becomes HTTP."""
    return HTTPException(status_code=err.status, detail=err.message)


@router.get("/{user_id}/map")
async def get_map(user_id: str, request: Request, semester: str | None = None):
    """Everything Graph Mode draws, for one student and one term."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    payload = await graph_mode.get_map(user_id, semester)
    # Cheap change keys, not the built payload: a 304 skips the JSON
    # serialization and the transfer (the read is already done).
    etag = make_etag(user_id, semester or "", *graph_mode.change_keys(payload))
    # Revalidated on every read: the map is re-read straight after the
    # student's own change (Plan these, a concept added or deleted from a
    # card), and a browser answering from its 30s-fresh copy would show the
    # map from before it.
    return conditional(request, etag, REVALIDATE_CACHE_CONTROL) or cached_json(
        payload, etag, REVALIDATE_CACHE_CONTROL
    )


class RouteBody(BaseModel):
    target_id: str = Field(min_length=1)


@router.post("/{user_id}/route")
async def get_route(
    user_id: str, body: RouteBody, request: Request, semester: str | None = None
):
    """Directions to a concept: every unmastered step, in build order."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        answer = await graph_mode.get_route(user_id, body.target_id, semester)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err
    graph_mode.record_action(user_id, "route", len(answer["stops"]))
    return answer


class TraceBody(BaseModel):
    concept_id: str = Field(min_length=1)


@router.post("/{user_id}/trace")
async def get_trace(
    user_id: str, body: TraceBody, request: Request, semester: str | None = None
):
    """Why am I stuck on this? The weakest chain underneath it."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        answer = await graph_mode.get_trace(user_id, body.concept_id, semester)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err
    graph_mode.record_action(user_id, "trace", len(answer.get("chain") or []))
    return answer


class WhatIfBody(BaseModel):
    pretend_ids: list[str] = Field(default_factory=list)


@router.post("/{user_id}/what-if")
async def get_what_if(
    user_id: str, body: WhatIfBody, request: Request, semester: str | None = None
):
    """Pretend these are mastered: what opens, and how courses move."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        answer = await graph_mode.get_what_if(user_id, body.pretend_ids, semester)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err
    if body.pretend_ids:
        graph_mode.record_action(user_id, "what_if", len(answer["opens"]))
    return answer


@router.get("/{user_id}/exams/{assignment_id}/slips")
async def get_exam_slips(
    user_id: str,
    assignment_id: str,
    request: Request,
    semester: str | None = None,
    limit: int = 3,
):
    """The concepts on one exam that slip the most before it."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        return await graph_mode.get_exam_slips(user_id, assignment_id, semester, limit)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err


@router.get("/{user_id}/plan")
async def get_plan(user_id: str, request: Request):
    """The student's open plan items, oldest first."""
    # Off the loop: the guard's account read is a blocking call
    # (tests/test_auth_session_access_756.py pins this for every async route).
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    return await graph_mode.get_plan(user_id)


class PlanAddBody(BaseModel):
    # The cap (limits.MAX_PLAN_IDS) is the package's, so its sentence answers.
    node_ids: list[str] = Field(min_length=1)
    source: graph_mode.PlanSource


@router.post("/{user_id}/plan")
async def add_to_plan(user_id: str, body: PlanAddBody, request: Request):
    """Plan these: put the picked concepts in the stored plan."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        answer = await graph_mode.add_to_plan(user_id, body.node_ids, body.source)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err
    graph_mode.record_action(user_id, "plan", len(answer["added"]))
    return answer


class PlanRemoveBody(BaseModel):
    node_ids: list[str] = Field(min_length=1)


@router.delete("/{user_id}/plan")
async def remove_from_plan(user_id: str, body: PlanRemoveBody, request: Request):
    """Take concepts out of the plan; answers the plan that is left."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        return await graph_mode.remove_from_plan(user_id, body.node_ids)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err


class OpenedEvent(BaseModel):
    event: Literal["opened"]
    concepts: int = Field(ge=0, le=graph_mode.MAX_REPORTED_CONCEPTS)
    courses: int = Field(ge=0, le=graph_mode.MAX_REPORTED_COURSES)


class LensEvent(BaseModel):
    event: Literal["lens"]
    lens: graph_mode.LensKey


class LassoEvent(BaseModel):
    event: Literal["lasso"]
    count: int = Field(ge=graph_mode.LASSO_MIN, le=graph_mode.LASSO_MAX)


EventBody = Annotated[
    OpenedEvent | LensEvent | LassoEvent, Field(discriminator="event")
]


@router.post("/{user_id}/events")
async def record_event(user_id: str, body: EventBody, request: Request):
    """Something that happened only in the browser, as a usage event."""
    await run_in_threadpool(require_self, user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    if isinstance(body, OpenedEvent):
        graph_mode.record_opened(user_id, body.concepts, body.courses)
    elif isinstance(body, LensEvent):
        graph_mode.record_lens(user_id, body.lens)
    else:
        graph_mode.record_action(user_id, "lasso", body.count)
    return {"ok": True}
