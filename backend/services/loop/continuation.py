"""The #646 rescue: the tool-less continuation that finishes a run that ended
without a structured turn, and the run's request count.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Any
from pydantic_ai.messages import ModelRequest, ToolReturnPart
from pydantic_ai.usage import RunUsage, UsageLimits
from agents import CONTINUATION_LIMITS
from agents.usage import UnfinishedRun, record_agent_usage
from services.tutor import _CONTINUATION_NUDGE, _CONTINUATION_RUN_KEYS
from services import ai_budget
from services.ai_budget import AIBudgetExceeded

from services.loop.constants import (
    _FEEDBACK_ANSWER_LEAD,
    _FEEDBACK_NEXT_STEP,
    _FEEDBACK_VERDICT_LINES,
)

#: Every module of the package logs as the route always did (the ops-log
#: mirror and the tests key on this logger name).
logger = logging.getLogger("routes.learn_loop")


def _template_feedback(verdict: str, reference: str | None) -> str:
    """The hard-level feedback turn (no model): the verdict line, the stored
    reference when the answer is released (H6 content, legal after a wrong
    attempt, spec §3.3), and the fixed next-step line."""
    parts = [_FEEDBACK_VERDICT_LINES[verdict]]
    if reference:
        parts.append(_FEEDBACK_ANSWER_LEAD + reference)
    parts.append(_FEEDBACK_NEXT_STEP)
    return " ".join(parts)


def _continuation_history(messages: list) -> list | None:
    """The failed tool run's messages up to and including its last tool
    results (#646: what follows them is the model's empty answer and any
    output-retry prompts). None when no tool ran — there is nothing to
    continue from, so the turn is re-run tool-less instead."""
    for i in range(len(messages) - 1, -1, -1):
        m = messages[i]
        if isinstance(m, ModelRequest) and any(isinstance(p, ToolReturnPart) for p in m.parts):
            return list(messages[: i + 1])
    return None


#: Spec §13 A121: the v2 variant's run arguments
#: (`variant_run_args`) — a continuation finishes the turn in the same variant.
#: A flag-off run carries none of them.
_VARIANT_RUN_KEYS = ("output_type", "instructions", "metadata")


@dataclass(frozen=True)
class ContinuationPlan:
    """What the tool-less continuation run is: its prompt, its `agent.run`
    kwargs (tools are removed by the caller's override) and its usage feature."""

    #: The user prompt: the assembled text, or a sequence of image blocks
    #: then the text when the turn carries screenshots.
    prompt: Any
    run_kwargs: dict
    feature: str


def _continuation_limits(image_tokens: int) -> UsageLimits:
    """CONTINUATION_LIMITS with room for the images the rescue resends."""
    if image_tokens <= 0:
        return CONTINUATION_LIMITS
    # Both Optional: no ceiling stays no ceiling (`agents.loop_limits_for_images`).
    total, requests = CONTINUATION_LIMITS.total_tokens_limit, CONTINUATION_LIMITS.request_limit or 1
    return UsageLimits(
        request_limit=CONTINUATION_LIMITS.request_limit,
        tool_calls_limit=CONTINUATION_LIMITS.tool_calls_limit,
        total_tokens_limit=None if total is None else total + image_tokens * requests,
    )


def continuation_plan(
    *, assembled, run_kwargs: dict, messages: list, image_tokens: int = 0,
) -> ContinuationPlan:
    """The #646 continuation of a loop run that ended without a structured turn,
    as data (the route runs it; tests/evals/loop_tutor.py replays through it).
    It continues from the failed run's last tool results with the nudge under
    CONTINUATION_LIMITS, or — no tool ran — re-runs the turn itself under the
    turn's own limits. Same slot, same settings, minus `tool_choice` (no tools,
    so a tool_config would have nothing to choose). `image_tokens` is what the
    turn's screenshots cost per request, which both ceilings make room for."""
    carried = {
        k: run_kwargs[k]
        for k in (*_CONTINUATION_RUN_KEYS, *_VARIANT_RUN_KEYS)
        if k in run_kwargs
    }
    carried["model_settings"] = {
        k: v for k, v in (carried.get("model_settings") or {}).items() if k != "tool_choice"
    }
    history = _continuation_history(messages)
    if history is None:
        carried["message_history"] = list(run_kwargs.get("message_history") or [])
        carried["usage_limits"] = run_kwargs.get("usage_limits")
        return ContinuationPlan(prompt=assembled, run_kwargs=carried, feature="loop_tutor")
    carried["message_history"] = history
    # The failed run's messages carry this turn's image blocks, and the
    # continuation resends them on each of its own requests, so its ceiling
    # needs the same room the turn's did (`agents.loop_limits_for_images`).
    # `image_tokens` of 0 — the usual turn — is CONTINUATION_LIMITS itself.
    carried["usage_limits"] = _continuation_limits(image_tokens)
    return ContinuationPlan(
        prompt=_CONTINUATION_NUDGE, run_kwargs=carried, feature="loop_tutor_continuation"
    )


def _count_tutor_call(user_id: str) -> None:
    """Count one tutor model run (A39) and admit it (Z19): the atomic count is
    this run's place in the student's day, so a parallel burst that passed
    `ai_budget.check` together still runs no call past
    STUDENT_DAILY_TUTOR_CALLS — the one past it raises AIBudgetExceeded."""
    ai_budget.admit_counted_tutor_call(user_id, ai_budget.count_tutor_call(user_id))


async def _loop_continuation_text(turn, messages: list) -> str | None:
    """The #646 twin of routes.learn._continuation_text for the STRUCTURED loop
    turn. Lane B's live finding: after a tool call gemini flash-lite answered
    with empty responses and never wrote the LoopTurnOut — Gemini only takes
    the structured (JSON) turn with no tools declared (the agent now declares
    no tools after a tool round, so this is the rescue for what is left). So: a
    budget check FIRST (invariant 23; None at the hard level or when the
    existing slot exceeds the refreshed tier ceiling), one counted
    tutor call (A39), then `continuation_plan` run on the SAME slot with every
    tool removed — the safety property, `override(tools=[], toolsets=[])`
    (pinned). Returns the rendered turn (the output validator still judges it
    against deps.loop_turn)."""
    decision = await asyncio.to_thread(  # #117: off the event loop
        ai_budget.check,
        turn.user_id,
        "tutor",
        turn.band,
        **turn.budget_counters(include_current_run=True),
    )
    if decision.level == "hard" or (turn.tier == "deep" and decision.tier_ceiling != "deep"):
        # Never rescue on the old deep slot after the known primary work has
        # lowered its allowance. Replanning/rerouting would be a different turn.
        return None
    plan = continuation_plan(
        # `turn.prompt`, not `turn.assembled`: a continuation with no tool
        # results re-runs the turn, and re-running it without the screenshots
        # would answer a different question than the student asked.
        assembled=turn.prompt, run_kwargs=turn.run_kwargs, messages=messages,
        image_tokens=turn.image_tokens,
    )
    try:
        await asyncio.to_thread(_count_tutor_call, turn.user_id)  # #117
    except AIBudgetExceeded:
        return None  # Z19: the day's cap was reached by a parallel run: no rescue
    usage = RunUsage()
    result = None
    try:
        with turn.agent.override(tools=[], toolsets=[]):
            result = await turn.agent.run(plan.prompt, usage=usage, **plan.run_kwargs)
    finally:
        # A failed continuation still consumed its bounded model requests.
        # Keep an incomplete bill explicitly partial; never invent missing tokens.
        if result is None:
            logger.warning(
                "Loop continuation ended without final output; usage is incomplete "
                "(known model requests=%s); in-flight token usage may be missing",
                usage.requests,
            )
        if result is not None or usage.requests:
            billed = result if result is not None else UnfinishedRun(usage)
            turn.run_requests += _requests_of(billed)
            try:
                record_agent_usage(
                    billed,
                    feature=plan.feature,
                    task=turn.slot,
                    user_id=turn.user_id,
                    session_id=turn.session_id,
                    course_id=turn.course_id or None,  # #866 K60
                )
            except Exception as exc:  # noqa: BLE001 - usage accounting never replaces a provider error or a cancellation
                # The canonical helper never raises. Keep instrumentation from
                # replacing a provider error or cancellation if that changes.
                logger.warning("Usage accounting hook failed (stage=loop_continuation_usage, error_type=%s)", type(exc).__name__)
    return turn.render(result.output)


def _requests_of(run_result) -> int:
    """Model requests a run reports (RunResult.usage / UnfinishedRun.usage()); 0 unknown."""
    usage = getattr(run_result, "usage", None)
    if not hasattr(usage, "requests") and callable(usage):  # UnfinishedRun.usage()
        usage = usage()
    try:
        return int(getattr(usage, "requests", 0) or 0)
    except (TypeError, ValueError):
        return 0
