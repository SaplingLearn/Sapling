"""backend/routes/quiz_v2.py — the /api/quiz/v2 HTTP surface (spec §7).

Thin handlers only, like ``routes/quiz.py``: each one is a wrapper over the
same-named function in ``services/quiz_v2/``, which holds the body. The route
owns the FastAPI signature, the status codes and the docstring OpenAPI
publishes, and nothing else.

Everything here is behind the per-user ``quiz_v2`` flag: the router is mounted
with ``require_flag("quiz_v2")``, so with the flag off every path answers 404
and the surface does not exist for that student. It is also under the
``hide_quiz`` nav gate, as /api/quiz is (``NAV_FEATURE_API``).

Errors come out in the #540 envelope with the spec §7 ``retryable`` field:
these paths start with /api/quiz/, so ``services/quiz/errors.py::is_quiz_path``
already matches them and main.py's handlers already wrap them.

``require_self`` on every path that names a student. The id in the body is
never trusted: a student's own session is found by the authenticated user
id, so a forged body reaches nothing (``services/quiz_v2/store.py`` filters
on it rather than checking afterwards).
"""

import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Query, Request
from fastapi.concurrency import run_in_threadpool
from sse_starlette.sse import EventSourceResponse

from services.agent_events import SSE_CACHE_CONTROL
from services.auth_guard import require_self
from services.quiz_v2 import items as item_service
from services.quiz_v2 import prefs
from services.quiz_v2 import sessions as session_service
from services.quiz_v2 import wire
from services.quiz_v2.catalog import config_payload

router = APIRouter()


def self_user(user_id: str, request: Request) -> str:
    """The student this request is for, after proving it is the caller.

    `require_self` VALIDATES and returns None, so `Depends(self_user)`
    binds the handler's `user_id` to None — the guard still fires, but every
    handler below it would hand `None` to the service layer and find nothing.
    This wraps it so the id comes back.

    `user_id` is declared here rather than on each handler so it is one
    query parameter on every route, documented once, and so a route cannot
    be added without it.
    """
    require_self(user_id, request)
    return user_id


@router.get("/config")
async def get_config() -> dict:
    """The question types, presets and lengths the Setup screen is built from.

    Static for a given deploy and the same for every student, so it carries no
    user data and takes no parameters: the client fetches it once and draws the
    whole type picker from it (spec §7, §10.3).
    """
    return config_payload()


@router.get("/setup")
async def get_setup(
    user_id: str = Depends(self_user),
    course_id: str | None = None,
    concepts: list[str] | None = Query(default=None),
    from_: str | None = Query(default=None, alias="from"),
) -> dict:
    """What the Setup screen draws: concept tiles, suggestions, preset reasons.

    Read-only and generated from the learner model, so opening Setup and
    changing your mind costs nothing (spec §7).

    `concepts` is `Query(...)` explicitly: a bare `list[str]` is read from
    the BODY by FastAPI, and a GET has none — the route answered 422 to
    every caller. `from` is spelled with an alias because `from` is a Python
    keyword and the spec's query string is `?from=hub|guide|tree|…`.
    """
    return await wire.setup(
        user_id=user_id, course_id=course_id, concepts=concepts or [],
        entry=from_,
    )


@router.get("/reviews")
async def get_reviews(
    user_id: str = Depends(self_user),
    course_id: str | None = None,
) -> dict:
    """§16's quick reviews: what is due to be tested again, and what is next.

    Read-only. A quick review is not a stored list — it is the concepts
    FSRS says are due, and the session it starts is an ordinary one entered
    as `quick_review`, so there is no review mode and no second grader.
    """
    return await wire.reviews(user_id=user_id, course_id=course_id)


@router.post("/sessions")
async def create_session(request: Request,
                         user_id: str = Depends(self_user)) -> dict:
    """Open a quiz and start writing it (handoff §10.3).

    Answers with the session's id as soon as its row and plan exist, before
    any question does. The questions are written after this response and
    followed on `GET /sessions/{id}/events`, so the student lands on their
    session's own page straight away and a reload does not lose it.
    """
    body = await _body(request)
    return await wire.create(user_id=user_id, body=body)


@router.get("/sessions/{session_id}/events")
async def session_events(session_id: str,
                         user_id: str = Depends(self_user)) -> EventSourceResponse:
    """A session's generation, replayed from the start and then followed.

    SSE because the student is watching: the loading screen draws each of
    the four steps as it lands, and each question as it is verified
    (`question_ready`). The stream always ends in `ready` or `error` —
    never silence, which would leave the spinner running forever. It reads
    what generation has recorded, so it says the same after a reload.

    A session that is not the caller's is a 404 before the stream opens.
    """
    return EventSourceResponse(
        # `EventSourceResponse`, not a hand-rolled `StreamingResponse`: it
        # is what every other stream in this app uses (the upload, the
        # tutor, the study guide), and the difference is not cosmetic.
        #
        # `no-transform` is the half that was missing, and the symptom was
        # ugly: a browser sends `Accept-Encoding: gzip`, an intermediary
        # compresses the stream, and compression BUFFERS it — so every
        # status frame arrived at once, after generation had finished. The
        # loading screen sat at "Getting started, 0%" for the entire wait
        # and then jumped to the preview. curl saw it stream perfectly,
        # because curl asks for no compression.
        _sse(await wire.events(session_id, user_id=user_id)),
        headers={"Cache-Control": SSE_CACHE_CONTROL, "X-Accel-Buffering": "no"},
    )


@router.get("/sessions/{session_id}/items")
async def session_items(session_id: str,
                        user_id: str = Depends(self_user)) -> dict:
    """The questions written so far, without keys (invariant 6).

    What a screen asks for each time `events` says another is ready.
    """
    return await wire.ready_items(session_id, user_id=user_id)


def _sse(frames: AsyncIterator[dict]) -> AsyncIterator[str]:
    """Each frame as the JSON `EventSourceResponse` puts on its data line.

    The payload ONLY. `EventSourceResponse` writes the `data: ` prefix and
    the blank line that ends a frame; yielding a pre-formatted frame here
    put the prefix on twice (`data: data: {…}`) and turned the trailing
    newlines into two empty `data:` lines, so the client parsed nothing and
    the loading screen never moved.

    `event` rides inside the JSON rather than as an SSE event name, so the
    client has one handler and one parse.

    A plain `def` returning the generator, not an `async def`: an async
    function here would hand the response a coroutine rather than the
    stream it iterates over.
    """
    async def lines() -> AsyncIterator[str]:
        async for frame in frames:
            yield json.dumps(frame, separators=(",", ":"))

    return lines()


@router.get("/sessions/{session_id}")
async def get_session(session_id: str,
                      user_id: str = Depends(self_user)) -> dict:
    """The whole session, for a first render or a resume (spec §7).

    No keys: an unanswered item's answer is not in this payload and is not
    read to build it (invariant 6). `concepts` rides alongside: the names
    and mastery the preview's focus list and the summary's meters show,
    which the item rows deliberately do not carry.
    """
    return await wire.session_view(session_id, user_id=user_id)


@router.post("/sessions/{session_id}/start")
async def start_session(session_id: str, request: Request,
                        user_id: str = Depends(self_user)) -> dict:
    """Mark the session in progress and start its clock (spec §7)."""
    body = await _body(request)
    return await run_in_threadpool(
        session_service.start,
        session_id, user_id=user_id, stopwatch_on=body.get("stopwatch_on"))


@router.post("/sessions/{session_id}/stopwatch")
async def stopwatch(session_id: str, request: Request,
                    user_id: str = Depends(self_user)) -> dict:
    """The stopwatch heartbeat: every 15 s and on blur (spec §9.5).

    The client counts and the server clamps — per item to 30 minutes, and
    the session total to the sum of its items.
    """
    body = await _body(request)
    return await run_in_threadpool(
        session_service.heartbeat,
        session_id,
        user_id=user_id,
        elapsed_ms=int(body.get("elapsed_ms") or 0),
        per_item=body.get("per_item") or {},
    )


@router.patch("/sessions/{session_id}/progress")
async def save_progress(session_id: str, request: Request,
                        user_id: str = Depends(self_user)) -> dict:
    """Keep the answer being written, so a refresh restores it (§9.2).

    Body `{item_id, draft, wager?, version?}`. Cheap and sent often: one
    conditional write, nothing graded, nothing counted.
    """
    body = await _body(request)
    return await run_in_threadpool(
        wire.save_progress, session_id, user_id=user_id, body=body)


@router.post("/sessions/{session_id}/retry")
async def retry_round(session_id: str,
                      user_id: str = Depends(self_user)) -> dict:
    """The retry set: up to five missed items, as isomorphs (spec §9.3).

    What is left over goes to the learning system's review queue rather than
    a list of its own — their concepts already carry the wrong observation,
    so FSRS makes them due (§19.2).
    """
    return await wire.retry(session_id, user_id=user_id)


@router.post("/sessions/{session_id}/complete")
async def complete_session(session_id: str,
                           user_id: str = Depends(self_user)) -> dict:
    """Finish: streak, achievements, summary. Claim-once (spec §7).

    Evidence and XP were written per answer, so a double-tapped Finish
    stamps nothing twice.
    """
    return await wire.complete(session_id, user_id=user_id)


@router.get("/sessions/{session_id}/hub-delta")
async def hub_delta(session_id: str, tz_offset_min: int = 0,
                    user_id: str = Depends(self_user)) -> dict:
    """What a finished quiz changed on the Study hub (handoff §8.6).

    `tz_offset_min` is JS `getTimezoneOffset`, as on `/api/study/.../daily`:
    today's minutes are the student's local today.
    """
    return await wire.hub_delta(
        session_id, user_id=user_id, tz_offset_min=tz_offset_min)


@router.post("/sessions/{session_id}/hub-delta/seen")
async def hub_delta_seen(session_id: str,
                         user_id: str = Depends(self_user)) -> dict:
    """The hub has played this session's update; a reload shows the end."""
    return await wire.hub_delta_seen(session_id, user_id=user_id)


@router.post("/sessions/{session_id}/abandon")
async def abandon_session(session_id: str,
                          user_id: str = Depends(self_user)) -> dict:
    """Leave: progress kept, resumable for seven days (spec §9.2)."""
    return await run_in_threadpool(
        session_service.abandon, session_id, user_id=user_id)


@router.get("/resume")
async def resume(user_id: str = Depends(self_user),
                 course_id: str | None = None) -> dict:
    """The newest session the student can walk back into (spec §9.6).

    Read by the Study hub's "Resume quiz" card, which is why it is exempt
    from the `hide_quiz` gate: the card is on a surface Quiz does not own.
    Carries the card's own two facts with it — how far in they got and what
    the quiz is about — so the hub needs one request, not three.
    """
    return await wire.resume(user_id=user_id, course_id=course_id)


@router.get("/history")
async def history(user_id: str = Depends(self_user),
                  course_id: str | None = None, limit: int = 20) -> dict:
    """Past sessions, newest first (spec §7)."""
    return await wire.history(user_id=user_id, course_id=course_id, limit=limit)


@router.get("/history/{session_id}")
async def history_detail(session_id: str,
                         user_id: str = Depends(self_user)) -> dict:
    """One past session, item by item, with the keys revealed.

    Revealed because the session is over: the student has already answered
    every item, so showing the key teaches rather than leaks (invariant 6 is
    about withholding until earned, not forever).
    """
    return await wire.history_detail(session_id, user_id=user_id)


# ── one item (spec §7) ──────────────────────────────────────────────────────


@router.post("/items/{item_id}/answer")
async def answer_item(item_id: str, request: Request,
                      user_id: str = Depends(self_user)) -> dict:
    """Grade one attempt, commit its evidence, reveal the key (spec §7).

    400 a malformed answer for the type (a client bug, never a wrong
    answer), 409 an attempt already answered, 422 a missing wager in the
    main round, 429 the grader's rate limit — which degrades to `ungraded`
    rather than failing, because a student who answered deserves a verdict
    (§5.4).
    """
    body = await _body(request)
    return await wire.answer(item_id, user_id=user_id, body=body)


@router.post("/items/{item_id}/hint")
async def hint_item(item_id: str, request: Request,
                    user_id: str = Depends(self_user)) -> dict:
    """Hint n of three, leak-checked before it leaves (spec §7, §19.3 Q4).

    Idempotent per rung: re-reading a hint is not more help.
    """
    body = await _body(request)
    # Off the event loop, like every handler here that reaches a sync
    # service: these read and write through the sync client, and an
    # `async def` that calls one inline stalls every other request for the
    # length of a database round trip (CLAUDE.md, `db.sync_on_loop`).
    return await run_in_threadpool(
        item_service.hint, item_id, user_id=user_id, rung=int(body.get("rung") or 1))


@router.post("/items/{item_id}/skip")
async def skip_item(item_id: str, request: Request,
                    user_id: str = Depends(self_user)) -> dict:
    """Move the item to the end, once. Unlocks after three hints (§9.2)."""
    body = await _body(request)
    return await run_in_threadpool(
        wire.skip,
        item_id,
        user_id=user_id,
        hints_taken=int(body.get("hints_taken") or 0),
        last_position=int(body.get("last_position") or 0),
        version=body.get("version"),
    )


@router.get("/prefs")
async def get_prefs(user_id: str = Depends(self_user)) -> dict:
    """The student's own quiz settings (handoff §6.5, §8)."""
    return await run_in_threadpool(prefs.read, user_id)


@router.patch("/prefs")
async def set_prefs(request: Request, user_id: str = Depends(self_user)) -> dict:
    """Settings → Quiz → "Hints and skip"."""
    body = await _body(request)
    return await run_in_threadpool(
        prefs.save, user_id, skip_anytime=body.get("skip_anytime") is True)


@router.post("/items/{item_id}/self-assess")
async def self_assess_item(item_id: str, request: Request,
                           user_id: str = Depends(self_user)) -> dict:
    """"I got it" / "I missed it" on an ungraded answer (spec §5.4).

    Stored for the score and for calibration. Never evidence: it moves
    neither mastery nor XP, and the response says so.
    """
    body = await _body(request)
    return await run_in_threadpool(
        item_service.self_assess,
        item_id, user_id=user_id, got_it=bool(body.get("got_it")))


@router.post("/items/{item_id}/dialogue")
async def dialogue_turn(item_id: str, request: Request,
                        user_id: str = Depends(self_user)) -> dict:
    """One turn of a `dialogue` item, up to six (spec §4.15).

    The turns are not evidence — only the graded answer at the end is
    (invariant 2).
    """
    body = await _body(request)
    return await wire.dialogue(item_id, user_id=user_id,
                               text=str(body.get("text") or ""),
                               transcript=body.get("transcript"))


@router.post("/items/{item_id}/report")
async def report_item(item_id: str, request: Request,
                      user_id: str = Depends(self_user)) -> dict:
    """Report a problem; the item stops counting for mastery (spec §7)."""
    body = await _body(request)
    return await wire.report(
        item_id,
        user_id=user_id,
        reason=str(body.get("reason") or "other"),
        note=body.get("note"),
    )


@router.get("/items/{item_id}/source")
async def item_source(item_id: str,
                      user_id: str = Depends(self_user)) -> dict:
    """The material this question was written from (spec §9.2's drawer).

    The same text the student could open in their own library, not a key:
    the item's answer is never read here, and the passages are the chunks
    already named on the item's public source chip.
    """
    return await wire.source_passages(item_id, user_id=user_id)


# ── Practice from your files (spec §6.8) ────────────────────────────────────


@router.post("/source-sets")
async def create_source_set(request: Request,
                            user_id: str = Depends(self_user)) -> dict:
    """Point at exams, homework or study guides already in the library.

    A blueprint agent reads each question into a row; generation then makes
    TWINS — same type and skill, new numbers and context (spec §6.8).
    """
    body = await _body(request)
    return await wire.create_source_set(user_id=user_id, body=body)


@router.get("/source-sets")
async def list_source_sets(course_id: str | None = None,
                           user_id: str = Depends(self_user)) -> dict:
    """The student's own past sets and the practice made from each (spec
    §6.8), for the "Your practice" screen."""
    return await wire.list_source_sets(user_id=user_id, course_id=course_id)


@router.get("/source-sets/{set_id}")
async def get_source_set(set_id: str,
                         user_id: str = Depends(self_user)) -> dict:
    """The blueprint rows, for the screen where the student unticks what they
    do not want (spec §6.8)."""
    return await wire.get_source_set(set_id, user_id=user_id)


@router.patch("/source-sets/{set_id}")
async def update_source_set(set_id: str, request: Request,
                            user_id: str = Depends(self_user)) -> dict:
    """Which blueprint questions the student wants practised (spec §6.8).

    Stored, not held in the browser: they untick here and generate on the
    next screen, and a reload between the two must not put back the
    questions they just removed.
    """
    body = await _body(request)
    return await wire.update_source_set(set_id, user_id=user_id, body=body)


async def _body(request: Request) -> dict:
    """The JSON body, or {} when there is none or it will not parse.

    EVERY body on this router goes through here, including the ones that
    always have a body in practice. `await request.json()` raises
    `JSONDecodeError` on an empty body, which is an unhandled exception and
    a 500 — a client bug reported as a server fault, and one the integration
    matrix caught on `answer` and `dialogue`.

    `{}` instead lets the handler reach its own rule: an unknown item is a
    404, an answer that is not a shape its type accepts is a 400 (§7). Both
    are things the client can act on. Several endpoints are also
    legitimately bodyless — Start with the defaults, Skip from a keyboard
    shortcut — and a 422 on a button press would be a bug a student cannot
    work around.
    """
    try:
        found = await request.json()
    except Exception:  # noqa: BLE001 - no body is a valid request here
        return {}
    return found if isinstance(found, dict) else {}
