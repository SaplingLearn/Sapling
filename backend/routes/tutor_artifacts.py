"""`/api/learn/artifacts`: the Tutor's lesson artifacts and mistake log (the
chat-first Tutor's artifacts pane; learning-loop spec §13 A154). Thin handlers over
services/tutor_artifacts, whose `TutorArtifactError` carries the HTTP answer.

Each kind follows its own section's flag (`services/tutor_artifacts/kinds.py`):
a hidden kind's rows are not listed, and the mistake log (quiz misses) 404s
while Quiz is hidden. Artifacts are made in the conversation
(`services/tutor_artifacts/chat.py`), never by a route of their own; a
practice set made there links the quiz attempt its chat quiz started.
"""
from __future__ import annotations

from contextlib import contextmanager

from fastapi import APIRouter, HTTPException, Request

from models.tutor_artifact import PracticeAttemptBody
from services.auth_guard import require_self
from services.tutor_artifacts import (
    TutorArtifactError,
    delete_artifact,
    link_practice_attempt,
    list_artifacts,
    visible_mistake_log,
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


@router.get("/{user_id}")
def get_artifacts(user_id: str, course_id: str, request: Request):
    _own(user_id, request)
    return {"artifacts": list_artifacts(user_id, course_id)}


@router.get("/{user_id}/mistakes")
def get_mistakes(user_id: str, course_id: str, request: Request):
    _own(user_id, request)
    with _errors():
        return {"mistakes": visible_mistake_log(user_id, course_id)}


@router.put("/{artifact_id}/attempt")
def link_attempt(artifact_id: str, body: PracticeAttemptBody, request: Request):
    """A chat's practice set started its quiz: the attempt, kept on the set."""
    _own(body.user_id, request)
    with _errors():
        return {"artifact": link_practice_attempt(body.user_id, artifact_id, body.attempt_id)}


@router.delete("/{artifact_id}")
def remove_artifact(artifact_id: str, user_id: str, request: Request):
    _own(user_id, request)
    with _errors():
        delete_artifact(user_id, artifact_id)
    return {"deleted": True}
