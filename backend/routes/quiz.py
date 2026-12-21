"""
backend/routes/quiz.py — the /api/quiz HTTP surface.

Split into ``services/quiz/`` in #118. Each handler below is a thin wrapper
over the same-named function in that package, which holds the handler's body
verbatim; the wrapper keeps the FastAPI signature and the docstring OpenAPI
publishes. Every helper, constant and class that used to live in this file
moved under its old name (``services/quiz/__init__.py`` has the map); import
it from there. A test patch must target the module that LOOKS UP the name
now (see ``tests/split_patches.py``).
"""
from fastapi import APIRouter, BackgroundTasks, Request

import services.quiz as quiz_service
from models import AnswerQuestionBody, GenerateQuizBody, SubmitQuizBody
from routes._docs import same_doc
from services.quiz.config import quiz_config_payload

router = APIRouter()


# Request-side difficulties live in services/quiz/config.py (#540 A2):
# the concrete trio matches the quiz_attempts.difficulty CHECK (0025,
# extended with 'adaptive' by the #540 migration); 'adaptive' hands the
# per-question mix decision to the agent (A1).


@router.get("/config")
def quiz_config():
    """Selector options for the quiz UI (#540 A2). Single source of truth:
    the same constants bound the Pydantic request model, so a client that
    builds its selects from this payload can never send a value the route
    rejects. No user data, no auth needed."""
    return quiz_config_payload()


@router.post("/generate")
@same_doc(quiz_service.generate_quiz)
async def generate_quiz(body: GenerateQuizBody, request: Request):
    return await quiz_service.generate_quiz(body, request)


@router.get("/plan")
@same_doc(quiz_service.quiz_plan)
def quiz_plan(request: Request, user_id: str, course_id: str | None = None):
    return quiz_service.quiz_plan(request, user_id, course_id)


@router.get("/attempts")
@same_doc(quiz_service.list_attempts)
async def list_attempts(
    request: Request,
    user_id: str,
    limit: int = 20,
    offset: int = 0,
):
    return await quiz_service.list_attempts(request, user_id, limit, offset)


@router.get("/attempts/{attempt_id}")
@same_doc(quiz_service.get_attempt)
async def get_attempt(attempt_id: str, request: Request):
    return await quiz_service.get_attempt(attempt_id, request)


@router.post("/attempts/{attempt_id}/answer")
@same_doc(quiz_service.answer_question)
async def answer_question(attempt_id: str, body: AnswerQuestionBody, request: Request):
    return await quiz_service.answer_question(attempt_id, body, request)


@router.post("/attempts/{attempt_id}/abandon")
@same_doc(quiz_service.abandon_attempt)
async def abandon_attempt(attempt_id: str, request: Request):
    return await quiz_service.abandon_attempt(attempt_id, request)


@router.post("/submit")
@same_doc(quiz_service.submit_quiz)
def submit_quiz(body: SubmitQuizBody, background_tasks: BackgroundTasks, request: Request):
    return quiz_service.submit_quiz(body, background_tasks, request)
