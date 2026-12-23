"""Sapling Pydantic AI agents.

Exposes the per-run cost guardrails every agent call site passes via
the explicit `usage_limits=` kwarg. We keep two shapes: workers don't
call tools (tool_calls_limit=0) and never need many requests; the
orchestrator does call tools and may iterate.

OUTPUT-SCHEMA BUDGET (#153, codifying
docs/attempts/2026-05-03-orchestrator-schema-complexity.md)
---------------------------------------------------------------------
Gemini's native structured-output API compiles the output schema into a
constrained-decoding automaton and REJECTS rich schemas outright ("too
many states for serving") — the request fails before the model runs.
The original document-orchestrator output (classification + summary +
concepts + optional syllabus in one model) died exactly this way. Every
agent `output_type` must therefore stay small and flat:

- at most ~8 fields per object (aim for < 5), and one level of object
  nesting below the root (root -> list[Item] is the ceiling);
- no optional NESTED models (`Sub | None` fields — optional scalars are
  fine); if a sub-result is conditional, run a second agent or compose
  in route code;
- enums as flat string Literals, not constrained/patterned strings;
- rich results are composed deterministically in code from several
  small agent runs (see agents/document.py), never asked for whole;
- `PromptedOutput` is the escape hatch when a *specific* Pydantic
  feature trips the provider (e.g. `date` fields on syllabus
  extraction) — it moves enforcement into the prompt + local
  validation but does NOT exempt the schema from this budget.

`tests/test_agent_output_schemas.py` walks every registered agent and
fails CI when an output schema exceeds the budget, so the next rich
schema dies in review, not against Gemini's 400s. Its deliberate,
evidenced exceptions are pinned there by exact count
(`PER_OBJECT_EXCEPTIONS`, `DEPTH_EXCEPTIONS`): check_items' draft, and
its one list of four-scalar option objects one level deeper (learning
loop spec §13 A37 — parallel option arrays let the model drift a key off
its option, so each distractor states its own misconception).

Validation-retry policy (#153): idempotent structured-output generation
agents run with an output-retry budget of 2 (`retries=2` on tool-less
workers; `retries={"output": 2}` on quiz, whose tool retries stay at the
default) so a transiently malformed output re-rolls instead of failing
the request. Free-text agents (chat_tutor, note_chat, health,
ocr_vision) have no output validation to retry — and the streaming
tutor's failure handling belongs to `chat_stream.stream_agent_turn`'s
rung ladder, never to a hidden re-roll. Successful-but-retried runs are
logged by `agents.usage.record_agent_usage`.
"""

from pydantic_ai.usage import UsageLimits

from learning.params import GRADER_LIMITS as _GRADER_LIMITS_SPEC

WORKER_LIMITS = UsageLimits(
    # 3, not 2: a worker's only extra requests are output-validation
    # retries (#153 — output-retry budget of 2, so worst case is
    # 1 initial + 2 retries). At 2 the second retry would trip
    # UsageLimitExceeded instead of UnexpectedModelBehavior, which
    # misfiles "model kept emitting garbage" as "input too long" at the
    # routes that distinguish the two (routes/notes.py 413-vs-500).
    request_limit=3,
    tool_calls_limit=0,
    total_tokens_limit=50_000,
)

ORCHESTRATOR_LIMITS = UsageLimits(
    request_limit=8,
    tool_calls_limit=10,
    total_tokens_limit=100_000,
)

# #543 E2: the quiz generation top-up runs a SECOND agent call in the same
# request. Reusing ORCHESTRATOR_LIMITS would hand it a fresh full budget,
# silently doubling the per-request cost backstop that limit exists to be.
# The retry only rewrites a handful of questions and already has the
# concept context in its prompt, so a fraction of the budget is enough —
# and it keeps one request's worst case close to the intended ceiling.
TOPUP_LIMITS = UsageLimits(
    request_limit=4,
    tool_calls_limit=4,
    total_tokens_limit=40_000,
)

# The chat tutor's own ceiling (#149): its tool surface grew to seven
# (two graph readers joined the five ADR-0015 tools), so a legitimately
# tool-heavy turn — a couple of reads plus graph writes — needs more
# request/tool headroom than the generic orchestrator budget, while the
# token ceiling stays put as the cost backstop.
TUTOR_LIMITS = UsageLimits(
    request_limit=12,
    tool_calls_limit=12,
    total_tokens_limit=100_000,
)

# #646: the textless-turn continuation is a SECOND chat_tutor call in the
# same request — the same shape TOPUP_LIMITS exists for. Reusing
# TUTOR_LIMITS (or, worse, passing nothing and inheriting pydantic-ai's
# defaults, which cap requests at 50 and tokens not at all) would hand the
# rescue a fresh full budget and silently double the per-turn cost
# backstop. That is not an edge case here: the whole premise of #646 is
# that 25-40% of Flash-Lite turns need the rescue.
#
# `tool_calls_limit=0` is deliberate belt-and-braces. The continuation
# already runs under `override(tools=[], toolsets=[])`, so there is nothing
# to call; this makes a regression in that override fail LOUDLY — as
# UsageLimitExceeded, which every call site already degrades on — instead
# of quietly re-applying a mastery write.
#
# The token ceiling is generous because the continuation resends the whole
# conversation as its prompt, and stingy enough to bound the doubling.
# Exceeding it raises UsageLimitExceeded, which the callers catch and turn
# into the pre-#646 terminal rung: the rescue fails safe.
CONTINUATION_LIMITS = UsageLimits(
    request_limit=3,
    tool_calls_limit=0,
    total_tokens_limit=50_000,
)

# Learning loop PKG-05 (spec §3.4): the rubric grader runs as its OWN agent
# call from agents/tools/check.py::grade_answer (a route helper, A16), charged
# via record_agent_usage(task="grader" / "grader_second"), never against
# TUTOR_LIMITS. The values are learning.params.GRADER_LIMITS (request 2 / tool
# calls 0 / tokens 20_000; one value, one name — PKG-01 keeps it a plain dict so
# learning/ never imports pydantic_ai). Request 2 with the agent's retries=2
# means a second validation retry trips UsageLimitExceeded rather than
# UnexpectedModelBehavior; both degrade to the same `unavailable`, so the
# WORKER_LIMITS 1 + 2-retry ladder buys no diagnosability here. The second
# opinion is a separate run with its own GRADER_LIMITS.
GRADER_LIMITS = UsageLimits(**_GRADER_LIMITS_SPEC)

# Learning loop (PKG-07, spec §3.4, A18): the loop tutor declares two read
# tools and writes at most STEP_MAX_SENTENCES sentences, so it gets a tight
# per-run budget (was 14/14/120_000 before the cost amendment). Per-run
# max_tokens (agents/loop_tutor.tier_run_kwargs) makes the output bound hard.
# The grader is a SEPARATE agent run under GRADER_LIMITS, called by the
# check-answer route, never by this agent. The #646 continuation for a loop
# turn still runs under CONTINUATION_LIMITS.
LOOP_LIMITS = UsageLimits(
    request_limit=4,
    tool_calls_limit=3,
    total_tokens_limit=40_000,
)


def loop_limits_for_images(image_tokens: int) -> UsageLimits:
    """LOOP_LIMITS for a turn carrying screenshots: the same request and tool
    bounds, with the token ceiling raised by what the images cost.

    `total_tokens_limit` is checked against the run's CUMULATIVE usage before
    every request (pydantic_ai `UsageLimits.check_before_request`), and a turn's
    image blocks are resent on each one, so a ceiling sized for text alone is
    spent by the images rather than by the tutor. Four screenshots at
    `tutor_screenshots.MAX_EDGE` square are ~13.1k tokens, which on the third
    request is already past 40,000: the student would get the degraded turn for
    attaching the number of pictures the composer offers them.

    So the images get their own room, `request_limit` times over because that
    is how often they are sent, and the text budget stays exactly what it was.
    This is a backstop, not a spend control — what a turn may cost is bounded
    by `request_limit`, `tool_calls_limit` and the student's AI budget, none of
    which this moves. `image_tokens` of 0 (no screenshots, or none readable)
    returns LOOP_LIMITS itself.
    """
    if image_tokens <= 0:
        return LOOP_LIMITS
    # Both are Optional on UsageLimits: no ceiling stays no ceiling, and a
    # run with no request cap still gets room for one request's images.
    total, requests = LOOP_LIMITS.total_tokens_limit, LOOP_LIMITS.request_limit or 1
    return UsageLimits(
        request_limit=LOOP_LIMITS.request_limit,
        tool_calls_limit=LOOP_LIMITS.tool_calls_limit,
        total_tokens_limit=None if total is None else total + image_tokens * requests,
    )

# Learning loop PKG-09 (spec §3.4 tool-less shape, mirrors GRADER_LIMITS): the
# session-close agent is ONE structured run with no tools. tool_calls_limit=0 is
# belt-and-braces — a regression that registers a tool fails loudly instead of
# looping; request 2 with the agent's retries=2 means a second validation retry
# trips UsageLimitExceeded, which run_session_close degrades to the
# deterministic fallback close exactly like UnexpectedModelBehavior (ADR 0024).
CLOSE_LIMITS = UsageLimits(
    request_limit=2,
    tool_calls_limit=0,
    total_tokens_limit=20_000,
)

__all__ = [
    "WORKER_LIMITS",
    "ORCHESTRATOR_LIMITS",
    "TUTOR_LIMITS",
    "CONTINUATION_LIMITS",
    "GRADER_LIMITS",
    "LOOP_LIMITS",
    "loop_limits_for_images",
    "CLOSE_LIMITS",
]
