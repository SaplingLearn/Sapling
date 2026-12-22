"""/api/learn/loop/* — the learning-loop tutor routes (PKG-07; spec §7, §9; A15–A20, A27).

Mounted at /api/learn/loop. Every endpoint is require_self first; every
model-calling endpoint also carries the A20 rate-limit dependency (and a
student-text endpoint the crisis screen ahead of it). The /api/learn tutor
routes delegate to the same bodies (routes/learn.py).

Split into ``services/loop/`` in #118. Each handler below is a thin wrapper
over the same-named function in that package, which holds the handler's body
verbatim; the wrapper keeps the FastAPI signature, the dependencies and the
docstring OpenAPI publishes. The route-level dependencies stay here:
`_screened` / `_rate_limited` (each carries the abuse budget a turn, a start or a
no-model write is charged, audit Z02; the routes without a dependency charge
theirs inline, after their gate and any inline crisis screen). A test patch must
target the module that LOOKS UP the name now (``patch_loop`` in
``tests/split_patches.py``).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from models import (
    ActionBody,
    ChatBody,
    CloseBody,
    LoopAttemptBody,
    LoopChatCheckBody,
    LoopChatCheckSkipBody,
    LoopCheckAnswerBody,
    LoopCheckNextBody,
    LoopHintBody,
    LoopRatingBody,
    LoopReportBody,
    LoopGoalBody,
    PlanApproveBody,
    PosttestAnswerBody,
    PosttestShownBody,
    PosttestStartBody,
    PrequestionAnswerBody,
    ProbeAnswerBody,
    ProbeExamDoneBody,
    ProbeNextBody,
    ReviewAnswerBody,
    SelfExplainBody,
    StartSessionBody,
)
from pydantic import ValidationError

from services import abuse_limits
from services.crisis import support as crisis_support
from services.ai_budget import enforce_rate_limit
from services.request_limits import AbuseLimit, aenforce_abuse_limit
from services.auth_guard import guard_off_loop
from services.csrf_origin import require_same_origin_fetch
import services.loop as loop_service
from routes._docs import same_doc
from services.tutor import note_title_version


router = APIRouter()


def _session_student(request: Request) -> str | None:
    """The session student, or None when no session user can be named (no
    cookie, an unapproved account): the handler's own require_self answers
    then. Sync (the account read may hit the store): `guard_off_loop` runs it."""
    from services.auth_guard import get_session_user_id

    try:
        return get_session_user_id(request)
    except HTTPException:
        return None


def _charged(limit: AbuseLimit):
    """The abuse budget `limit` (services/abuse_limits.py), charged to the
    session student (audit Z02). The A20 limiter counts llm_usage rows, so it
    never trips on a request that runs no model; this is the atomic claim the
    /api/learn routes take before they delegate here. With no session student
    (no cookie, an unapproved account), nothing is charged and the handler's
    require_self answers."""

    async def abuse_charge(request: Request) -> None:
        user_id = await guard_off_loop(_session_student, request)
        if user_id:
            await aenforce_abuse_limit(limit, user_id)

    abuse_charge.abuse_limit = limit  # type: ignore[attr-defined]  # read by the route pins
    return Depends(abuse_charge)


#: A GET that writes refuses a cross-site browser fetch (#866 Z39).
_SAME_ORIGIN = [Depends(require_same_origin_fetch)]


def _rate_limited(limit: AbuseLimit) -> list:
    """The abuse budget `limit`, then the A20 rate limit."""
    return [_charged(limit), Depends(enforce_rate_limit)]


def _screened(surface: str, *fields: str, respond, limit: AbuseLimit = abuse_limits.TUTOR_TURN) -> list:
    """`_rate_limited` for a route that takes student-written text: the crisis
    screen sits ahead of the limits
    (docs/safety/crisis-support.md). A crisis turn is answered with the card
    before any limiter is read, so it never meets a 429 and consumes no unit;
    any other request is charged one turn (`limit`), then meets the A20 rate
    limit."""
    return [
        crisis_support.screened(surface, *fields, respond=respond),
        _charged(limit),
        Depends(enforce_rate_limit),
    ]


#: Where a start's topic screen leaves the card of a note-titled topic, for the
#: handler to attach beside the session (`_beside_note_card`).
_NOTE_CARD = "loop_start_note_card"


async def _note_handoff(request: Request) -> StartSessionBody | None:
    """The start body when it names a note (`from_note_id`) and its student,
    validated; None otherwise (no JSON object, no note named, no student
    named, or a body the handler will refuse anyway). Only then can the topic
    be the note's title, Send to tutor's hand-over."""
    try:
        raw = await request.json()
    except Exception:  # noqa: BLE001 — no JSON object: nothing to hand over
        return None
    if not isinstance(raw, dict) or not raw.get("from_note_id") or not raw.get("user_id"):
        return None
    try:
        return StartSessionBody.model_validate(raw)
    except ValidationError:
        return None


def _start_screened(respond) -> list:
    """`_screened` for the two session starts (docs/safety/crisis-support.md).
    The goal is typed text and blocks, as on every loop route; so does the
    topic, unless the body names the student's own note (`from_note_id`) and
    the topic is exactly what Send to tutor derives from that note's title
    (services/tutor/note_topic.py, the legacy start route's rule, through
    `crisis_support.screen_tutor_start_async`). That topic is stored material:
    the session starts with the card beside it — on its answer, and on any
    error answer, the rate limit's 429 included — and the start Send to tutor
    hands over records no second card that day. Without a named note every
    field is screened as before."""
    # a just-ask chat's first `message` is typed text too (Tutor hierarchy, call 3)
    typed = crisis_support.screened("loop_start", "topic", "goal.text", "message", respond=respond).dependency
    goal = crisis_support.screened("loop_start", "goal.text", "message", respond=respond).dependency

    async def crisis_screen(request: Request) -> None:
        start = await _note_handoff(request)
        if start is None:
            await typed(request)
            return
        await goal(request)
        screened = await crisis_support.screen_tutor_start_async(
            request, start.user_id, start.topic, note_version=lambda: note_title_version(start),
            surface="loop_start",
        )
        if isinstance(screened, crisis_support.ContentScreen):
            if screened.support is not None:
                # an error answer before the handler (the limiter's 429) carries it too
                setattr(request.state, crisis_support.ERROR_CARD_STATE, screened.support.payload)
            setattr(request.state, _NOTE_CARD, screened)
        elif screened is not None:
            raise crisis_support.CrisisAnswered(respond(screened, request))

    crisis_screen.surface = "loop_start"  # type: ignore[attr-defined]  # read by the ordering tests
    return [
        Depends(crisis_screen),
        _charged(abuse_limits.TUTOR_SESSION_START),
        Depends(enforce_rate_limit),
    ]


async def _beside_note_card(request: Request, action):
    """`action` (the start's own work), with the card a note-titled topic's
    screen found attached beside its answer (`crisis_support.alongside`)."""
    screen = getattr(request.state, _NOTE_CARD, None)
    if screen is None:
        return await action
    return await crisis_support.alongside(screen, action)


# ── Endpoints ──────────────────────────────────────────────────────────────


@router.get("/status")
@same_doc(loop_service.status)
def status(request: Request, user_id: str = Query(...), session_id: str = Query(...)) -> dict:
    return loop_service.status(request, user_id, session_id)


@router.get("/sessions")
@same_doc(loop_service.list_open_sessions)
def list_open_sessions(
    request: Request,
    user_id: str = Query(...),
    course_id: str = Query(...),
    resume: str | None = Query(None),
) -> dict:
    return loop_service.list_open_sessions(request, user_id, course_id, resume)


@router.get("/checkable")
@same_doc(loop_service.checkable_concepts)
def checkable_concepts(request: Request, user_id: str = Query(...), session_id: str = Query(...)) -> dict:
    return loop_service.checkable_concepts(request, user_id, session_id)


@router.post("/chat", dependencies=_screened("loop_chat", "message", respond=crisis_support.turn_response))
@same_doc(loop_service.chat)
async def chat(body: ChatBody, request: Request):
    return await loop_service.chat(body, request)


@router.post("/chat/stream", dependencies=_screened("loop_chat", "message", respond=crisis_support.turn_stream))
@same_doc(loop_service.chat_stream)
async def chat_stream(body: ChatBody, request: Request):
    return await loop_service.chat_stream(body, request)


# The composer's screenshots (services/tutor_screenshots.py). The upload runs a
# vision model to write the image's record, so it is a model route: its own
# hourly budget, then the A20 rate limit. The read and the remove run no
# model, so they carry no budget, but they carry a rate limit of their own
# (`TUTOR_SCREENSHOT_READ`): the read pulls a whole image through a worker
# and the remove costs an indexed read even when it 404s, and neither was
# bounded by anything. The abuse budget ALONE, not `_rate_limited` — the
# A20 limiter it adds counts llm_usage rows and belongs to routes that run
# a model, which these two do not. None of the three takes student-written text, so
# none is crisis-screened — what a student photographs is screened as the
# material it is, by the turn that carries it.
@router.post("/screenshot", dependencies=_rate_limited(abuse_limits.TUTOR_SCREENSHOT_UPLOAD))
@same_doc(loop_service.upload_screenshot)
async def upload_screenshot(
    request: Request, user_id: str = Form(...), file: UploadFile = File(...),
):
    return await loop_service.upload_screenshot(user_id, file, request)


@router.get("/screenshot/{image_id}", dependencies=[_charged(abuse_limits.TUTOR_SCREENSHOT_READ)])
@same_doc(loop_service.read_screenshot)
async def read_screenshot(request: Request, image_id: str, user_id: str = Query(...)):
    return await loop_service.read_screenshot(user_id, image_id, request)


# The composer's Remove. Runs no model, so it carries no budget, and it
# deletes only the caller's own screenshot, so the gate is the whole of
# its authorisation — the limit below is about cost, not reach.
@router.delete("/screenshot/{image_id}", dependencies=[_charged(abuse_limits.TUTOR_SCREENSHOT_READ)])
@same_doc(loop_service.delete_screenshot)
async def delete_screenshot(request: Request, image_id: str, user_id: str = Query(...)):
    return await loop_service.delete_screenshot(user_id, image_id, request)


# crisis support: a crisis answer leaves the item posed and ungraded (no claim, no evidence)
@router.post(
    "/check/answer",
    dependencies=_screened("loop_check_answer", "answer", "reason", respond=crisis_support.turn_response),
)
@same_doc(loop_service.check_answer)
async def check_answer(body: LoopCheckAnswerBody, request: Request):
    return await loop_service.check_answer(body, request)


@router.post(
    "/check/answer/stream",
    dependencies=_screened("loop_check_answer", "answer", "reason", respond=crisis_support.turn_stream),
)
@same_doc(loop_service.check_answer_stream)
async def check_answer_stream(body: LoopCheckAnswerBody, request: Request):
    return await loop_service.check_answer_stream(body, request)


@router.post("/rating", dependencies=_rate_limited(abuse_limits.LOOP_ACTION))
@same_doc(loop_service.rating)
def rating(body: LoopRatingBody, request: Request) -> dict:
    return loop_service.rating(body, request)


@router.post("/report", dependencies=_rate_limited(abuse_limits.LOOP_ACTION))
@same_doc(loop_service.report_item)
def report_item(body: LoopReportBody, request: Request) -> dict:
    return loop_service.report_item(body, request)


@router.post("/posttest/start", dependencies=_rate_limited(abuse_limits.LOOP_ACTION))
@same_doc(loop_service.posttest_start)
def posttest_start(body: PosttestStartBody, request: Request) -> dict:
    return loop_service.posttest_start(body, request)


# crisis support: a crisis answer leaves the pose open and unclaimed, nothing graded
@router.post(
    "/posttest/answer",
    dependencies=_screened(
        "loop_posttest_answer", "answer", "reason", respond=crisis_support.plain_response(graded=False)
    ),
)
@same_doc(loop_service.posttest_answer)
async def posttest_answer(body: PosttestAnswerBody, request: Request):
    return await loop_service.posttest_answer(body, request)


@router.post("/posttest/shown")
@same_doc(loop_service.posttest_shown)
def posttest_shown(body: PosttestShownBody, request: Request) -> dict:
    return loop_service.posttest_shown(body, request)


@router.get("/posttest/due")
@same_doc(loop_service.posttest_due)
def posttest_due(request: Request, user_id: str = Query("")) -> dict:
    return loop_service.posttest_due(request, user_id)


# crisis support: a crisis attempt stops the hint flow — nothing counts toward a hint
@router.post(
    "/step/attempt",
    dependencies=_screened(
        "loop_step_attempt",
        "attempt_text",
        respond=crisis_support.plain_response(genuine=False, counted=False),
    ),
)
@same_doc(loop_service.step_attempt)
def step_attempt(body: LoopAttemptBody, request: Request) -> dict:
    return loop_service.step_attempt(body, request)


@router.post("/hint")
@same_doc(loop_service.hint)
def hint(body: LoopHintBody, request: Request) -> dict:
    return loop_service.hint(body, request)


@router.post("/action", dependencies=_rate_limited(abuse_limits.TUTOR_TURN))
@same_doc(loop_service.action)
async def action(body: ActionBody, request: Request):
    return await loop_service.action(body, request)


# crisis support: a crisis topic or goal opens no session (nothing is stashed or
# written), except a topic that is the student's own note title (Send to tutor):
# the session opens with the card beside it. The legacy /api/learn routes that
# delegate here screen first themselves.
@router.post("/start-session", dependencies=_start_screened(crisis_support.start_response))
@same_doc(loop_service.start_session)
async def start_session(body: StartSessionBody, request: Request):
    return await _beside_note_card(request, loop_service.start_session(body, request))


@router.post("/start-session/stream", dependencies=_start_screened(crisis_support.start_stream))
@same_doc(loop_service.start_session_stream)
async def start_session_stream(body: StartSessionBody, request: Request):
    return await _beside_note_card(request, loop_service.start_session_stream(body, request))


@router.post("/check/next")
@same_doc(loop_service.check_next)
def check_next(body: LoopCheckNextBody, request: Request) -> dict:
    return loop_service.check_next(body, request)


@router.post("/chat/check")
@same_doc(loop_service.chat_check)
def chat_check(body: LoopChatCheckBody, request: Request) -> dict:
    return loop_service.chat_check(body, request)


@router.post("/chat/check/skip", dependencies=_rate_limited(abuse_limits.LOOP_ACTION))
@same_doc(loop_service.chat_check_skip)
def chat_check_skip(body: LoopChatCheckSkipBody, request: Request) -> dict:
    return loop_service.chat_check_skip(body, request)


@router.post(
    "/prequestion/answer",
    dependencies=_screened("loop_prequestion_answer", "answer", "reason", respond=crisis_support.turn_response),
)
@same_doc(loop_service.prequestion_answer)
async def prequestion_answer(body: PrequestionAnswerBody, request: Request):
    return await loop_service.prequestion_answer(body, request)


@router.post(
    "/prequestion/answer/stream",
    dependencies=_screened("loop_prequestion_answer", "answer", "reason", respond=crisis_support.turn_stream),
)
@same_doc(loop_service.prequestion_answer_stream)
async def prequestion_answer_stream(body: PrequestionAnswerBody, request: Request):
    return await loop_service.prequestion_answer_stream(body, request)


# ── The self-explanation reply (spec §13 A139) ─────────────────────────────


@router.post(
    "/self-explain",
    dependencies=_screened("loop_self_explain", "reply", respond=crisis_support.plain_response(recorded=False)),
)
@same_doc(loop_service.self_explain_reply)
def self_explain_reply(body: SelfExplainBody, request: Request) -> dict:
    return loop_service.self_explain_reply(body, request)


@router.post("/close")
@same_doc(loop_service.close)
async def close(body: CloseBody, request: Request) -> dict:
    return await loop_service.close(body, request)


@router.post("/goal")
@same_doc(loop_service.set_goal)
def set_goal(body: LoopGoalBody, request: Request) -> dict:
    return loop_service.set_goal(body, request)


@router.post("/probe/next")
@same_doc(loop_service.probe_next)
def probe_next(body: ProbeNextBody, request: Request) -> dict:
    return loop_service.probe_next(body, request)


@router.post("/probe/exam-done")
@same_doc(loop_service.probe_exam_done)
def probe_exam_done(body: ProbeExamDoneBody, request: Request) -> dict:
    return loop_service.probe_exam_done(body, request)


@router.post("/probe/answer")
@same_doc(loop_service.probe_answer)
async def probe_answer(body: ProbeAnswerBody, request: Request) -> dict:
    return await loop_service.probe_answer(body, request)


@router.get("/plan", dependencies=_SAME_ORIGIN)  # it writes loop_state (#866 Z39)
@same_doc(loop_service.plan_get)
def plan_get(request: Request, user_id: str = Query(...), session_id: str = Query(...)) -> dict:
    return loop_service.plan_get(request, user_id, session_id)


@router.post("/plan/approve")
@same_doc(loop_service.plan_approve)
def plan_approve(body: PlanApproveBody, request: Request) -> dict:
    return loop_service.plan_approve(body, request)


@router.get("/review/next", dependencies=_SAME_ORIGIN)  # it serves and opens an item (#866 Z39)
@same_doc(loop_service.review_next)
def review_next(
    request: Request, user_id: str = Query(...), course_id: str | None = Query(None),
    tz_offset_min: int = Query(0),  # #866 K17: the student's day
) -> dict:
    return loop_service.review_next(request, user_id, course_id, tz_offset_min)


@router.post("/review/answer")
@same_doc(loop_service.review_answer)
async def review_answer(body: ReviewAnswerBody, request: Request) -> dict:
    return await loop_service.review_answer(body, request)


@router.get("/review/summary")
@same_doc(loop_service.review_summary)
def review_summary(
    request: Request, user_id: str = Query(...), course_id: str | None = Query(None),
    tz_offset_min: int = Query(0),  # #866 K17: the student's day
) -> dict:
    return loop_service.review_summary(request, user_id, course_id, tz_offset_min)


