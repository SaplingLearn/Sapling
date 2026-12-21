"""
backend/routes/learn.py — the /api/learn HTTP surface (the AI tutor).

Split into ``services/tutor/`` in #118. Each handler below is a thin wrapper
over the same-named function in that package, which holds the handler's body
verbatim; the wrapper keeps the FastAPI signature and the docstring OpenAPI
publishes. Every helper and constant that used to live in this file moved
under its old name (``services/tutor/__init__.py`` has the map) and is
re-exported here, so ``from routes.learn import _foo`` keeps working. A test
patch must target the module that LOOKS UP the name now (``patch_tutor`` in
``tests/split_patches.py``).
"""
from __future__ import annotations

from fastapi import APIRouter, Query, Request

import services.tutor as tutor_service
from db.scope import service_route
from services.crisis import support as crisis_support
from models import StartSessionBody, ChatBody, RenameSessionBody
from routes._docs import same_doc
from services.quiz_ask import quoted_question_texts

router = APIRouter()


def _loop_delegate(name: str):
    """The learning loop's handler `name` (its body in services/loop/, #118),
    resolved lazily, at the hand-off. Here, not in services/tutor/: the tutor
    body is handed this callable and calls it at its hand-off point (spec §7),
    so the tutor domain never imports the loop's.

    #115 (spec §13 A148): a delegated request runs as the loop router does,
    as the service role under `db_user_scope` — the loop's tables are
    service-only. Marked on the request's shared state (not a ContextVar), so
    a streamed loop response keeps it after this handler returns. Marked when
    the body hands off, never before: the checks ahead of the hand-off run as
    the student."""

    def delegate(body, request: Request):
        import services.loop as loop_service

        service_route(request)
        return getattr(loop_service, name)(body, request)

    return delegate


def _quoting(body: ChatBody) -> dict:
    """What a chat turn quotes, for its crisis screen (#866 K12): the quiz
    question the Ask panel's first message names, read off the student's own
    attempt (services/quiz_ask.py) on a match only; a Retry re-sends the same
    message, so its card's event is recorded once a day per question."""
    question = (body.quiz_attempt_id, body.quiz_question_index)
    return {
        "quoted": lambda: quoted_question_texts(body),
        "once_a_day": ("quiz_ask", *question) if body.quiz_attempt_id else None,
    }


@router.post("/start-session")
@same_doc(tutor_service.start_session)
async def start_session(body: StartSessionBody, request: Request):
    # docs/safety/crisis-support.md: first, before every limit and budget; no session is opened...
    # (the loop's goal text and a chat's first message are typed too: they block like a typed topic)
    if crisis := await crisis_support.screen_async(
        request, body.user_id, "tutor_start", body.goal.text if body.goal else None, body.message,
    ):
        return crisis_support.start_json(crisis)
    screened = await crisis_support.screen_tutor_start_async(
        request, body.user_id, body.topic, note_version=lambda: tutor_service.note_title_version(body),
    )
    loop_handler = _loop_delegate("start_session")
    if isinstance(screened, crisis_support.ContentScreen):
        # ...unless the topic is the student's own note title (Send to tutor): the card beside the session
        return await crisis_support.alongside(
            screened, tutor_service.start_session(body, request, loop_handler=loop_handler),
        )
    if screened is not None:
        return crisis_support.start_json(screened)
    return await tutor_service.start_session(body, request, loop_handler=loop_handler)


@router.post("/chat")
@same_doc(tutor_service.chat)
async def chat(body: ChatBody, request: Request):
    # docs/safety/crisis-support.md: first, before every limit and budget; nothing of the turn is written
    screened = await crisis_support.screen_quoting_async(
        request, body.user_id, "tutor_chat", body.message, **_quoting(body),
    )
    if screened is not None and not isinstance(screened, crisis_support.ContentScreen):
        return crisis_support.turn_json(screened)
    turn = tutor_service.chat(body, request, loop_handler=_loop_delegate("chat"))
    if screened is not None:
        # ...unless what matched is the quiz question the turn quotes (#866 K12): the card beside the reply
        return await crisis_support.alongside(screened, turn)
    return await turn


@router.post("/chat/stream")
@same_doc(tutor_service.chat_stream)
async def chat_stream(body: ChatBody, request: Request):
    # docs/safety/crisis-support.md: first, before every limit and budget; nothing of the turn is written
    screened = await crisis_support.screen_quoting_async(
        request, body.user_id, "tutor_chat", body.message, **_quoting(body),
    )
    if screened is not None and not isinstance(screened, crisis_support.ContentScreen):
        return crisis_support.sse_response(screened, request)
    turn = tutor_service.chat_stream(
        body, request, loop_handler=_loop_delegate("chat_stream")
    )
    if screened is not None:
        # ...unless what matched is the quiz question the turn quotes (#866 K12): the card in `done`
        return await crisis_support.alongside(screened, turn)
    return await turn


@router.post("/start-session/stream")
@same_doc(tutor_service.start_session_stream)
async def start_session_stream(body: StartSessionBody, request: Request):
    # docs/safety/crisis-support.md: first, before every limit and budget; no session is opened...
    # (the loop's goal text and a chat's first message are typed too: they block like a typed topic)
    if crisis := await crisis_support.screen_async(
        request, body.user_id, "tutor_start", body.goal.text if body.goal else None, body.message,
    ):
        return crisis_support.sse_response(crisis, request, session_id=None)
    screened = await crisis_support.screen_tutor_start_async(
        request, body.user_id, body.topic, note_version=lambda: tutor_service.note_title_version(body),
    )
    loop_handler = _loop_delegate("start_session_stream")
    if isinstance(screened, crisis_support.ContentScreen):
        # ...unless the topic is the student's own note title (Send to tutor): the card in `done`
        return await crisis_support.alongside(
            screened, tutor_service.start_session_stream(body, request, loop_handler=loop_handler),
        )
    if screened is not None:
        return crisis_support.sse_response(screened, request, session_id=None)
    return await tutor_service.start_session_stream(body, request, loop_handler=loop_handler)




@router.get("/sessions/{user_id}")
@same_doc(tutor_service.list_sessions)
async def list_sessions(user_id: str, request: Request, limit: int = 10):
    return await tutor_service.list_sessions(user_id, request, limit)


@router.patch("/sessions/{session_id}")
@same_doc(tutor_service.rename_session)
def rename_session(session_id: str, body: RenameSessionBody, request: Request):
    return tutor_service.rename_session(session_id, body, request)


@router.delete("/sessions/{session_id}")
@same_doc(tutor_service.delete_session)
def delete_session(session_id: str, request: Request, user_id: str | None = Query(None)):
    return tutor_service.delete_session(session_id, request, user_id)


@router.get("/sessions/{session_id}/resume")
@same_doc(tutor_service.resume_session)
async def resume_session(session_id: str, request: Request):
    return await tutor_service.resume_session(session_id, request)




