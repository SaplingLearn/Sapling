"""`/api/learn/artifacts`: the Tutor's lesson artifacts and mistake log (the
chat-first Tutor's artifacts pane; learning-loop spec §13 A154). Thin handlers over
services/tutor_artifacts, whose `TutorArtifactError` carries the HTTP answer.
"""
from __future__ import annotations

from contextlib import contextmanager
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from models import Id
from services import abuse_limits, crisis_support
from services.auth_guard import require_self
from services.request_limits import aenforce_abuse_limit
from services.tutor_artifacts import (
    TutorArtifactError,
    delete_artifact,
    list_artifacts,
    make_artifact,
    mistake_log,
    open_guard,
)

router = APIRouter()

def _own(user_id: str, request: Request) -> None:
    """The caller is the student (403 otherwise)."""
    require_self(user_id, request)


@contextmanager
def _errors():
    try:
        yield
    except TutorArtifactError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from exc


class MakeArtifactBody(BaseModel):
    user_id: Id
    course_id: Id
    kind: Literal["example", "trace", "diagram", "sheet"]
    topic: str = Field(min_length=1, max_length=300)
    session_id: Id | None = None


@router.get("/{user_id}")
def get_artifacts(user_id: str, course_id: str, request: Request):
    _own(user_id, request)
    return {"artifacts": list_artifacts(user_id, course_id)}


@router.get("/{user_id}/mistakes")
def get_mistakes(user_id: str, course_id: str, request: Request):
    _own(user_id, request)
    with _errors():
        return {"mistakes": mistake_log(user_id, course_id, open_guard(user_id, []))}


@router.post("")
async def make(body: MakeArtifactBody, request: Request):
    # docs/safety/crisis-support.md: first, before the budget; nothing is made
    if crisis := await crisis_support.screen_async(request, body.user_id, "tutor_artifact", body.topic):
        return crisis_support.json_body(crisis, artifact=None)
    return await _make(body, request)


async def _make(body: MakeArtifactBody, request: Request) -> dict:
    await run_in_threadpool(_own, body.user_id, request)
    await aenforce_abuse_limit(abuse_limits.TUTOR_ARTIFACT, body.user_id)

    def run() -> dict:
        with _errors():
            return {"artifact": make_artifact(
                body.user_id, course_id=body.course_id, kind=body.kind, topic=body.topic,
                session_id=body.session_id,
            )}

    return await run_in_threadpool(run)


@router.delete("/{artifact_id}")
def remove_artifact(artifact_id: str, user_id: str, request: Request):
    _own(user_id, request)
    with _errors():
        delete_artifact(user_id, artifact_id)
    return {"deleted": True}
