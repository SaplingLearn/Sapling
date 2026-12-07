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
budget exists to stop a loop, not to ration a student's work.

The client is ``frontend/src/lib/graphMode/api.ts`` and the hooks under
``components/graphMode/``.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

import services.graph_mode as graph_mode
from services import abuse_limits
from services.auth_guard import require_self
from services.feature_flags import require_flag
from services.http_cache import cached_json, conditional, make_etag
from services.request_limits import aenforce_abuse_limit

router = APIRouter(dependencies=[Depends(require_flag("graph_mode"))])


def _answer(err: graph_mode.GraphModeError) -> HTTPException:
    """The one place a domain failure becomes HTTP."""
    return HTTPException(status_code=err.status, detail=err.message)


@router.get("/{user_id}/map")
async def get_map(user_id: str, request: Request, semester: str | None = None):
    """Everything Graph Mode draws, for one student and one term."""
    require_self(user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    payload = await graph_mode.get_map(user_id, semester)
    # Cheap change keys, not the built payload: a 304 skips the JSON
    # serialization and the transfer (the read is already done).
    etag = make_etag(user_id, semester or "", *graph_mode.change_keys(payload))
    return conditional(request, etag) or cached_json(payload, etag)


class RouteBody(BaseModel):
    target_id: str = Field(min_length=1)


@router.post("/{user_id}/route")
async def get_route(
    user_id: str, body: RouteBody, request: Request, semester: str | None = None
):
    """Directions to a concept: every unmastered step, in build order."""
    require_self(user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        return await graph_mode.get_route(user_id, body.target_id, semester)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err


class TraceBody(BaseModel):
    concept_id: str = Field(min_length=1)


@router.post("/{user_id}/trace")
async def get_trace(
    user_id: str, body: TraceBody, request: Request, semester: str | None = None
):
    """Why am I stuck on this? The weakest chain underneath it."""
    require_self(user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        return await graph_mode.get_trace(user_id, body.concept_id, semester)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err


class WhatIfBody(BaseModel):
    pretend_ids: list[str] = Field(default_factory=list)


@router.post("/{user_id}/what-if")
async def get_what_if(
    user_id: str, body: WhatIfBody, request: Request, semester: str | None = None
):
    """Pretend these are mastered: what opens, and how courses move."""
    require_self(user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        return await graph_mode.get_what_if(user_id, body.pretend_ids, semester)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err


@router.get("/{user_id}/exams/{assignment_id}/slips")
async def get_exam_slips(
    user_id: str,
    assignment_id: str,
    request: Request,
    semester: str | None = None,
    limit: int = 3,
):
    """The concepts on one exam that slip the most before it."""
    require_self(user_id, request)
    await aenforce_abuse_limit(abuse_limits.GRAPH_MODE_READ, user_id)
    try:
        return await graph_mode.get_exam_slips(user_id, assignment_id, semester, limit)
    except graph_mode.GraphModeError as err:
        raise _answer(err) from err
