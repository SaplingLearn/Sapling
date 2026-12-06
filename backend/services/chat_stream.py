# backend/services/chat_stream.py
"""Translate a Pydantic AI chat run into Sapling SSE events.

The single seam for streaming chat turns (ADR 0006 vocabulary). Iterates
`agent.run_stream_events()` — the only API that yields BOTH text deltas and
mid-run tool events in one pass.

Graph deltas are READ from `deps.graph_updates` / `deps.mastery_changes`,
which the graph tools populate as they write through
`graph_service.apply_graph_update` (ADR 0004). This module never writes the
graph and never persists a message: persistence is the route's, via
`on_complete`.

`stream_structured_turn` streams a typed-output agent's run (PKG-07 unblock
S1, the learning loop's tutor): the RENDERED partial output instead of raw
text deltas, plus the `retract` event. (The legacy chat tutor's plain-text
`stream_agent_turn` was deleted with it, 2026-11-30.)
"""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import logging
from typing import Any, AsyncIterator, Awaitable, Callable

from starlette.exceptions import HTTPException as StarletteHTTPException

from services.agent_events import SaplingEvent
from services.llm_budget import budget_error_in

logger = logging.getLogger(__name__)


def _budget_event(exc: BaseException, request_id: str) -> SaplingEvent | None:
    """#119: the terminal `error` for a run the per-user LLM budget refused
    (services/llm_budget.py), or None for any other failure. Refused before
    the run's first model request, so nothing streamed or was written; and
    `retryable: False`, because a re-send (or the client's JSON rung) hits the
    same budget until it resets."""
    budget = budget_error_in(exc)
    if budget is None:
        return None
    return SaplingEvent(
        type="error",
        step="reply",
        message=budget.detail,
        data={
            "request_id": request_id,
            "retryable": False,
            "code": budget.code,
            "reset_at": budget.reset_at_iso,
        },
    )


def refusal_event(exc: BaseException, request_id: str) -> SaplingEvent | None:
    """#866 K11: the terminal `error` for a learning-loop turn a request-level
    refusal stopped — the per-user LLM budget (`_budget_event`: its `code` and
    `reset_at`), or a 4xx HTTPException a step of the turn raised (the session
    closed in another tab, a close in progress: `status` + `detail`, so the
    client reads it exactly as it reads the same refusal from a JSON route).
    `retryable: False`: a re-send meets the same refusal. None: any other
    failure, and a 4xx marked `retryable`, keeps its own ladder."""
    budget = _budget_event(exc, request_id)
    if budget is not None:
        return budget
    if not isinstance(exc, StarletteHTTPException) or not 400 <= exc.status_code < 500:
        return None
    if getattr(exc, "retryable", False):  # a lost race (the loop's CAS conflict): retry it
        return None
    if not isinstance(exc.detail, str):
        return None
    return SaplingEvent(
        type="error",
        step="reply",
        message=exc.detail,
        data={
            "request_id": request_id,
            "retryable": False,
            "status": exc.status_code,
            "detail": exc.detail,
        },
    )


#: Persist tasks whose stream was cancelled mid-write (a client disconnect):
#: held here so they run to completion instead of being garbage-collected.
_PERSISTING: set[asyncio.Task] = set()


async def _run_on_complete(on_complete: Callable, *args: Any) -> dict | None:
    """Run the route's persist hook so a cancelled stream never cuts it short.

    A coroutine hook (the tutor routes, over the async DB seam, #117 wave 3)
    runs as its own task under `asyncio.shield`: a client that disconnects
    while it runs cancels this await, not the persist. A sync hook keeps the
    worker-thread hop, which a cancellation cannot stop either (#761).
    """
    if not inspect.iscoroutinefunction(on_complete):
        return await asyncio.to_thread(on_complete, *args)
    task = asyncio.ensure_future(on_complete(*args))
    _PERSISTING.add(task)
    task.add_done_callback(_PERSISTING.discard)
    return await asyncio.shield(task)


def merge_graph_updates(updates: list[dict]) -> dict:
    """Merge tool-emitted payloads into one {key: [items]} dict.

    Mirrors the merge in `routes.learn._chat_via_agent` verbatim: keys
    concatenate (setdefault + extend), never clobber.
    """
    merged: dict = {}
    for gu in updates:
        for key, items in gu.items():
            merged.setdefault(key, []).extend(items)
    return merged


async def _rung1_fallback_events(
    nonstream_fallback: Callable[[], Awaitable[dict]] | None,
    request_id: str,
) -> AsyncIterator[SaplingEvent]:
    """The Rung-1 tail shared by 'agent failed before text' and 'agent
    finished but produced a blank reply' (#153): degrade to the route's
    non-streaming turn when one exists, else a terminal `error`. The
    fallback owns its own persistence, so callers must NOT also run
    on_complete.

    Callers guarantee NO graph/mastery writes landed before entering (the
    writes-guard in `stream_agent_turn` short-circuits to a terminal
    `retryable: False` error instead), so both error events here are safely
    `retryable: True` — re-running the turn has nothing to double-apply."""
    if nonstream_fallback is None:
        yield SaplingEvent(
            type="error",
            step="reply",
            message="The tutor is unavailable. Please retry.",
            data={"request_id": request_id, "retryable": True},
        )
        return
    try:
        fallback_result = await nonstream_fallback()
    except Exception as exc:
        budget_event = _budget_event(exc, request_id)
        if budget_event is not None:
            yield budget_event
            return
        logger.exception("Nonstream fallback also failed")
        # PR #472 review: the fallback is itself a tool-calling agent run.
        # If ITS tools wrote graph/mastery before it failed, a client retry
        # would re-apply them — the route helpers stamp `sapling_wrote` on
        # the exception for exactly this decision. Absent attribute (a
        # pre-run failure, or a caller that can't write) → retryable.
        yield SaplingEvent(
            type="error",
            step="reply",
            message="The tutor is unavailable. Please retry.",
            data={
                "request_id": request_id,
                "retryable": not getattr(exc, "sapling_wrote", False),
            },
        )
        return
    # nonstream_fallback persisted its own rows; the caller must NOT call
    # on_complete after this. Wire shape: ONE token carrying the whole
    # fallback reply, then done.
    yield SaplingEvent(
        type="token", step="reply", message="",
        data={"delta": fallback_result.get("reply", "")},
    )
    yield SaplingEvent(
        type="done", step="reply", message="Complete.", data=fallback_result
    )


# ── Structured turns (PKG-07 unblock S1) ──────────────────────────────────


def _new_graph_events(deps: Any, marks: list[int]) -> list[SaplingEvent]:
    """A `graph_update` for tool writes not yet emitted (same shape and
    high-water-mark rule as stream_agent_turn's FunctionToolResultEvent arm)."""
    new_nodes = merge_graph_updates(deps.graph_updates[marks[0]:])
    new_mastery = deps.mastery_changes[marks[1]:]
    marks[0], marks[1] = len(deps.graph_updates), len(deps.mastery_changes)
    if not (new_nodes or new_mastery):
        return []
    return [
        SaplingEvent(
            type="graph_update",
            step="graph",
            message="Knowledge graph updated.",
            data={"nodes": new_nodes, "mastery_changes": new_mastery},
        )
    ]


_END = object()  # the structured producer's end-of-run marker


def _token(delta: str) -> SaplingEvent:
    return SaplingEvent(type="token", step="reply", message="", data={"delta": delta})


def _retract(reason: str) -> SaplingEvent:
    return SaplingEvent(
        type="retract",
        step="reply",
        message="Replacing the streamed reply.",
        data={"reason": reason},
    )


async def _relay_structured_run(
    agent: Any,
    user_message: str,
    run_kwargs: dict,
    deps: Any,
    queue: asyncio.Queue,
    outcome: dict[str, Any],
    xf: Callable[[str], str],
    render_partial: Callable[[Any], str],
) -> None:
    """`stream_structured_turn`'s producer body: run the agent, relaying each
    model request's partial output (rendered, transformed, as token/retract
    events) and each tool round's graph events over `queue`; record the run's
    messages, result and shown text on `outcome`. Raises what the run raises."""
    from pydantic_ai import capture_run_messages

    shown = ""  # the transformed text the client currently displays
    marks = [0, 0]  # graph / mastery high-water marks
    with capture_run_messages() as captured:
        outcome["messages"] = captured
        async with agent.iter(user_message, **run_kwargs) as run:
            async for node in run:
                if type(agent).is_model_request_node(node):
                    if shown:
                        # A new model request after shown text: that text
                        # was not the answer (an output retry, or text
                        # before a tool call). Discard it first.
                        queue.put_nowait(_retract("retry"))
                        shown = ""
                    shown = await _relay_partials(node, run, queue, shown, xf, render_partial)
                elif type(agent).is_call_tools_node(node):
                    _relay_tool_round(node, deps, marks, queue)
            for ev in _new_graph_events(deps, marks):
                queue.put_nowait(ev)
            outcome["result"] = run.result
            outcome["shown"] = shown


async def _relay_partials(
    node: Any,
    run: Any,
    queue: asyncio.Queue,
    shown: str,
    xf: Callable[[str], str],
    render_partial: Callable[[Any], str],
) -> str:
    """One model request's partially-validated output as token / retract
    events; returns the text now shown."""
    async with node.stream(run.ctx) as stream:
        async for response in stream.stream_response(debounce_by=None):
            try:
                partial = await stream.validate_response_output(response, allow_partial=True)
            except Exception:  # noqa: BLE001 - a partial that does not validate yet is simply not shown; the graph validates the final
                # Not parseable yet (or not output at all, e.g. a tool call):
                # the graph validates the final response for real.
                continue
            text = xf(render_partial(partial))
            if not text or text == shown:
                continue
            if not text.startswith(shown):
                queue.put_nowait(_retract("transform"))
                shown = ""
            queue.put_nowait(_token(text[len(shown):]))
            shown = text
    return shown


def _relay_tool_round(node: Any, deps: Any, marks: list[int], queue: asyncio.Queue) -> None:
    """A call-tools node: the graph events its tools wrote, then one progress
    event per tool call."""
    for ev in _new_graph_events(deps, marks):
        queue.put_nowait(ev)
    for part in node.model_response.parts:
        if getattr(part, "part_kind", None) == "tool-call":
            tool = getattr(part, "tool_name", None) or "tool"
            queue.put_nowait(SaplingEvent(type="progress", step=tool, message=f"Calling {tool}."))


def _settle_structured_usage(
    outcome: dict[str, Any],
    run_kwargs: dict,
    on_usage: Callable[[Any], None] | None,
    on_incomplete_usage: Callable[[Any], None] | None,
) -> None:
    """The producer's usage settlement (never raises): `on_usage(result)` for a
    finished run, else `on_incomplete_usage` with the usage known so far."""
    try:
        result = outcome.get("result")
        if result is not None:
            if on_usage is not None:
                on_usage(result)
        else:
            usage = run_kwargs.get("usage")
            logger.warning(
                "Structured run ended without final output; usage is %s "
                "(known model requests=%s); in-flight token usage may be missing",
                "incomplete" if usage is not None else "unavailable",
                getattr(usage, "requests", "unknown"),
            )
            if on_incomplete_usage is not None:
                on_incomplete_usage(usage)
    except Exception as exc:  # noqa: BLE001 - usage accounting never replaces a provider error or a cancellation
        logger.warning("Usage accounting hook failed (stage=structured_stream_usage, error_type=%s)", type(exc).__name__)


async def _structured_failure_events(
    exc: BaseException,
    deps: Any,
    *,
    streamed_any: bool,
    outcome: dict[str, Any],
    nonstream_fallback: Callable[[list], Awaitable[dict]] | None,
    request_id: str,
) -> AsyncIterator[SaplingEvent]:
    """`stream_structured_turn`'s failure ladder (its docstring): a per-user
    LLM budget refusal is the terminal budget `error` (#119, as in
    `stream_agent_turn`: refused before the run's first request, nothing was
    shown or written, and a fallback would meet the same budget); text already
    shown → "interrupted"; writes before the first token → terminal,
    non-retryable; otherwise the Rung-1 fallback."""
    budget_event = _budget_event(exc, request_id)
    if budget_event is not None:
        yield budget_event
        return
    write_count = len(deps.graph_updates) + len(deps.mastery_changes)
    if streamed_any:
        # Text already shown: never silently re-run. Persist nothing.
        logger.warning("Structured stream failed after tokens", exc_info=exc)
        yield SaplingEvent(
            type="error",
            step="reply",
            message="The tutor was interrupted. Please retry.",
            data={"request_id": request_id, "retryable": write_count == 0},
        )
        return
    if write_count:
        logger.warning(
            "Structured agent failed before first token but AFTER %d graph "
            "write(s); terminal error instead of a fallback that would "
            "re-apply them", write_count, exc_info=exc,
        )
        yield SaplingEvent(
            type="error",
            step="reply",
            message="The tutor was interrupted. Please retry.",
            data={"request_id": request_id, "retryable": False},
        )
        return
    logger.warning(
        "Structured agent failed before first token; using the nonstream "
        "fallback", exc_info=exc,
    )
    failed_messages = list(outcome.get("messages") or [])
    fallback = (
        (lambda: nonstream_fallback(failed_messages))
        if nonstream_fallback is not None
        else None
    )
    async for ev in _rung1_fallback_events(fallback, request_id):
        yield ev


async def stream_structured_turn(
    *,
    agent: Any,
    user_message: str,
    run_kwargs: dict,
    deps: Any,
    on_complete: Callable[[str, dict, list], dict | None],
    nonstream_fallback: Callable[[list], Awaitable[dict]] | None = None,
    on_usage: Callable[[Any], None] | None = None,
    on_incomplete_usage: Callable[[Any], None] | None = None,
    request_id: str = "",
    transform: Callable[[str], str] | None = None,
    transform_final: Callable[[str], str] | None = None,
    render_final: Callable[[Any], str] | None = None,
    render_partial: Callable[[Any], str] | None = None,
) -> AsyncIterator[SaplingEvent]:
    """Stream one STRUCTURED agent turn (an agent whose output is a typed
    object, e.g. a `LoopTurnOut` through `PromptedOutput`) as SaplingEvents.

        status:start -> (progress:<tool> -> graph_update?)* -> token*
                     -> [retract -> token*]* -> done

    `stream_agent_turn` streams TEXT parts; here the model's text is JSON, so
    raw deltas would show the student braces and keys. Instead each model
    request streams its partially-validated output, rendered with
    `render_partial` (completed sentences only, in render order) and passed
    through `transform` (the caller's filter — a leak strip, say) on the
    CUMULATIVE text BEFORE anything is emitted; a `token` carries the new
    suffix. When a later text no longer extends what was shown — an output
    retry superseded the attempt (`retract {reason: "retry"}`, sent when the
    next model request starts), or the transform rewrote earlier text
    (`{reason: "transform"}`) — a `retract` tells the client to discard every
    token so far, and the full current text follows as tokens.

    Partials are read with `AgentStream.stream_response` +
    `validate_response_output(allow_partial=True)`, NOT `stream_output`:
    `stream_output`'s final validation raises UnexpectedModelBehavior instead of
    taking the agent's output retries (pydantic-ai 1.107). Final validation —
    output validators included, with `partial_output=False` — happens in the
    graph's call-tools step, where a ModelRetry becomes a retry request.

    The final output is rendered with `render_final`; `on_complete(raw_reply,
    merged_graph_update, mastery_changes)` receives the UNtransformed render
    (the caller persists — and may re-check — what the model actually wrote),
    while the flushed tokens and `done.data["reply"]` carry the TRANSFORMED
    render, so the client's streamed text and `done.reply` always agree.
    `on_usage(run.result)` runs once after the producer completes, before
    on_complete (guarded, as in stream_agent_turn), even if the consumer
    disconnects before receiving the final event. If no result exists,
    `on_incomplete_usage(run_kwargs.get("usage"))` receives the usage known
    after the producer has unwound. It can account for completed responses
    on an exhausted, failed or cancelled run, but an in-flight response may
    not have reported its usage: this is a lower bound, not a complete bill.
    Neither callback retries the model or persists a tutor reply.

    `transform_final` (default: `transform`) makes the FINAL text instead —
    a caller whose partial filter hides text (the loop's leak cut) may serve a
    replacement for the final one (the loop's ladder line, fix round 2).
    `render_final` / `render_partial` default to learning.turn_shape's
    `render_turn` / `render_partial`, imported here lazily so the legacy
    stream never loads learning/ (PKG-07 review round 3, m6).

    Failure ladder (stream_agent_turn's, minus the textless-turn rungs — a
    structured output that is missing fields is an output retry, not a blank
    reply):
      - failure before the first token, no tool writes → the caller's
        `nonstream_fallback(messages)` (Rung 1; it persists itself), handed
        the failed run's messages so it can CONTINUE from its tool results
        instead of replaying the turn (review round 3, m2), else a terminal
        retryable `error`;
      - failure before the first token AFTER tool writes → terminal `error`,
        `retryable: False` (the fallback would re-apply them);
      - failure after any token (retracted or not) → terminal `error`
        "interrupted"; never a silent re-run;
      - on_complete raising → terminal `error`.
    At most one of on_complete / nonstream_fallback runs; the error rungs run
    neither. asyncio.CancelledError propagates (a disconnect persists nothing).
    """
    from learning import turn_shape  # lazy (m6): only structured turns need it

    render_final = render_final or turn_shape.render_turn
    render_partial = render_partial or turn_shape.render_partial
    yield SaplingEvent(type="status", step="start", message="Starting.")

    xf = transform or (lambda text: text)
    # The run happens in a PRODUCER task that hands events over a queue; this
    # generator only relays them. Yielding from inside pydantic-ai's
    # agent.iter / node.stream contexts breaks a consumer's aclose() (the
    # nested async generators end in "generator didn't stop after athrow()"),
    # and a cancelled consumer must be able to stop the run cleanly.
    queue: asyncio.Queue = asyncio.Queue()
    outcome: dict[str, Any] = {}

    async def _produce() -> None:
        try:
            await _relay_structured_run(
                agent, user_message, run_kwargs, deps, queue, outcome, xf, render_partial,
            )
        # Exception, never BaseException: cancelling the producer must stay a
        # cancellation.
        except Exception as exc:  # noqa: BLE001 - the producer owns settlement: every failure is carried to the failure events
            outcome["error"] = exc
        finally:
            # The producer owns settlement: a consumer can close at any yield,
            # before the ordinary final-result path runs. Wait until the agent
            # contexts unwind so every usage count they did report is included.
            try:
                _settle_structured_usage(outcome, run_kwargs, on_usage, on_incomplete_usage)
            finally:
                queue.put_nowait(_END)

    producer = asyncio.create_task(_produce())
    streamed_any = False  # any token relayed this turn (retracted or not)
    try:
        while (ev := await queue.get()) is not _END:
            if ev.type == "token":
                streamed_any = True
            yield ev
    finally:
        if not producer.done():
            producer.cancel()
            with contextlib.suppress(BaseException):
                await producer

    run_result = outcome.get("result")
    final = getattr(run_result, "output", None)
    exc = outcome.get("error")
    if exc is None and final is None:
        exc = RuntimeError("structured run ended without an output")
    if exc is None:
        try:
            raw_reply = render_final(final)
            reply = (transform_final or xf)(raw_reply)
        except Exception as render_exc:  # noqa: BLE001 - a render failure is carried to the failure events like any other
            exc = render_exc

    if exc is not None:
        async for ev in _structured_failure_events(
            exc, deps, streamed_any=streamed_any, outcome=outcome,
            nonstream_fallback=nonstream_fallback, request_id=request_id,
        ):
            yield ev
        return

    # Flush: the final render includes the last field's trailing sentence,
    # which no partial could mark complete.
    shown = outcome.get("shown", "")
    if reply != shown:
        if not reply.startswith(shown):
            yield _retract("transform")
            shown = ""
        yield _token(reply[len(shown):])

    merged = merge_graph_updates(deps.graph_updates)
    mastery = list(deps.mastery_changes)
    try:
        # #117: the hook makes DB writes; never inline on the event loop (the
        # sync hook hops to a worker thread, as stream_agent_turn's does, #761)
        extra = await _run_on_complete(on_complete, raw_reply, merged, mastery) or {}
    except Exception as complete_exc:  # noqa: BLE001 - on_complete persistence never turns a streamed reply into a 500
        logger.warning(
            "on_complete persistence failed after streamed reply", exc_info=complete_exc
        )
        refused = refusal_event(complete_exc, request_id)  # #866 K11: e.g. closed meanwhile
        if refused is not None and not (deps.graph_updates or deps.mastery_changes):
            yield refused
            return
        yield SaplingEvent(
            type="error",
            step="reply",
            message="The tutor was interrupted. Please retry.",
            data={
                "request_id": request_id,
                "retryable": not (deps.graph_updates or deps.mastery_changes),
            },
        )
        return

    yield SaplingEvent(
        type="done",
        step="reply",
        message="Complete.",
        data={
            "graph_update": merged,
            "mastery_changes": mastery,
            **extra,
            "reply": reply,
        },
    )
