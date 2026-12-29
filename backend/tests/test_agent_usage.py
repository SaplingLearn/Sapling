"""Unit tests for agents/usage.py::record_agent_usage (issue #118).

The helper is the single, one-line-per-call-site seam that reads a Pydantic AI
run result's usage + model and forwards it to events_service.log_llm_usage. It
must never raise (instrumentation can't break the agent run) and must return
the result so it can be used inline.
"""
from __future__ import annotations

import pytest

from agents.usage import record_agent_usage
from agents._providers import model_for, model_name_for
from services import events_service


class _FakeUsage:
    input_tokens = 320
    output_tokens = 80
    total_tokens = 400


class _FakeResponse:
    model_name = "gemini-2.5-pro"


class _FakeResult:
    output = "hello"

    def usage(self):
        return _FakeUsage()

    @property
    def response(self):
        return _FakeResponse()


@pytest.fixture
def sink(monkeypatch):
    rows: list = []

    class _FakeTable:
        def __init__(self, name):
            self.name = name

        def insert(self, r):
            rows.append((self.name, r))
            return r

    monkeypatch.setattr(events_service, "table", lambda name: _FakeTable(name))
    return rows


def test_records_usage_from_result(sink):
    result = record_agent_usage(_FakeResult(), feature="chat_tutor", task="chat_tutor")
    events_service.flush_now()

    assert result.output == "hello", "must return the original result for inline use"
    name, rows = sink[0]
    assert name == "llm_usage"
    row = rows[0]
    assert row["feature"] == "chat_tutor"
    assert row["task"] == "chat_tutor"
    assert row["model"] == "gemini-2.5-pro"
    assert row["prompt_tokens"] == 320
    assert row["completion_tokens"] == 80
    assert row["total_tokens"] == 400


def test_falls_back_to_task_model_when_result_has_no_model(sink):
    class _NoModelResult:
        output = "x"

        def usage(self):
            return _FakeUsage()

        @property
        def response(self):
            raise AttributeError("no response")

        def all_messages(self):
            return []

    record_agent_usage(_NoModelResult(), feature="quiz", task="quiz")
    events_service.flush_now()
    row = sink[0][1][0]
    assert row["model"] == model_for("quiz").model_name


def test_never_raises_on_broken_result(sink, caplog):
    class _Broken:
        def usage(self):
            raise RuntimeError("PRIVATE_USAGE_CAPTURE_CONTENT")

    # Must swallow: instrumentation cannot break the agent run.
    original = _Broken()
    out = record_agent_usage(original, feature="notes", task="note_chat")
    events_service.flush_now()
    assert out is original
    assert sink == []  # no fabricated usage row when extraction is unavailable
    records = [r for r in caplog.records if "stage=agent_usage_capture" in r.getMessage()]
    assert len(records) == 1 and records[0].levelname == "WARNING"
    assert "error_type=RuntimeError" in records[0].getMessage()
    assert records[0].exc_info is None and records[0].stack_info is None
    assert "PRIVATE_USAGE_CAPTURE_CONTENT" not in caplog.text


# The zero-token warning moved onto the one llm_usage write path
# (events_service._warn_zero_token_usage, #689): only the retry hook is left here.
@pytest.mark.parametrize("hook,stage", [
    ("_log_recovered_retries", "agent_retry_observability"),
])
def test_diagnostic_hook_failure_warns_privately_without_losing_usage(sink, monkeypatch, caplog, hook, stage):
    from agents import usage

    def broken(*args):
        raise ValueError("PRIVATE_USAGE_DIAGNOSTIC_CONTENT")

    monkeypatch.setattr(usage, hook, broken)
    original = _FakeResult()
    assert record_agent_usage(original, feature="notes", task="note_chat") is original
    events_service.flush_now()
    assert len(sink) == 1 and len(sink[0][1]) == 1
    records = [r for r in caplog.records if f"stage={stage}" in r.getMessage()]
    assert len(records) == 1 and records[0].levelname == "WARNING"
    assert "error_type=ValueError" in records[0].getMessage()
    assert records[0].exc_info is None and records[0].stack_info is None
    assert "PRIVATE_USAGE_DIAGNOSTIC_CONTENT" not in caplog.text


# ── #689: tokens must survive the REAL Gemini → pydantic-ai extraction ──────
#
# Every test above feeds record_agent_usage a hand-built usage object, which
# is exactly why #689 went unseen: the zero tokens were produced one layer
# down, inside pydantic-ai's own `_metadata_as_usage` → `RequestUsage.extract`
# (genai-prices). With genai-prices >= 0.1.0 that extraction returns modality
# split fields (`input_text_tokens`) pydantic-ai 1.x's RequestUsage does not
# accept; the TypeError is swallowed inside pydantic-ai and the run reports
# 0/0 tokens. The deployed image (Dockerfile → unlocked requirements.txt)
# resolved genai-prices 0.1.x, so prod/staging recorded zeros while every
# local backend (older genai-prices) recorded real counts.
#
# This drives the production model object (`model_for` on a gemini-* slot, a
# _LoopSafeGoogleModel — the slot is pinned there because Claude is the
# default since ADR 0030; the Claude twin follows) over a canned
# GenerateContentResponse shaped like Gemini's real reply —
# including `promptTokensDetails`, the field that trips the extraction — and
# asserts the ledger row carries the tokens. Patched at `AsyncModels.
# generate_content`, above the hermetic transport guard.


_GEMINI_SLOT = "gemini-2.5-flash-lite"


def _gemini_reply():
    from google.genai import types

    return types.GenerateContentResponse(
        candidates=[
            types.Candidate(
                content=types.Content(role="model", parts=[types.Part(text="A blurb.")]),
                finish_reason=types.FinishReason.STOP,
            )
        ],
        model_version=_GEMINI_SLOT,
        response_id="resp-689",
        usage_metadata=types.GenerateContentResponseUsageMetadata(
            prompt_token_count=199,
            candidates_token_count=38,
            total_token_count=237,
            prompt_tokens_details=[
                types.ModalityTokenCount(modality=types.MediaModality.TEXT, token_count=199)
            ],
            traffic_type=types.TrafficType.ON_DEMAND,
        ),
    )


def test_real_gemini_response_records_nonzero_tokens(sink, monkeypatch):
    import asyncio

    from google.genai import models as genai_models
    from pydantic_ai import Agent

    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    monkeypatch.setenv("SAPLING_MODEL_CONCEPT_DESCRIBE", _GEMINI_SLOT)

    async def _fake_generate_content(self, *args, **kwargs):
        return _gemini_reply()

    monkeypatch.setattr(genai_models.AsyncModels, "generate_content", _fake_generate_content)

    agent = Agent(model_for("concept_describe"))

    async def _run():
        # `async with` closes the per-loop provider's HTTP client before
        # asyncio.run tears the loop down.
        async with agent:
            return await agent.run("Describe photosynthesis.")

    result = asyncio.run(_run())
    record_agent_usage(result, feature="graph", task="concept_describe")
    events_service.flush_now()

    row = sink[0][1][0]
    assert row["model"] == _GEMINI_SLOT
    assert row["provider"] == "gemini"
    assert (row["prompt_tokens"], row["completion_tokens"], row["total_tokens"]) == (
        199,
        38,
        237,
    ), "Gemini reported 199/38 tokens; the llm_usage row must carry them (#689)"
    assert (row["cost_usd"] or 0) > 0


def _claude_reply(model: str):
    from anthropic.types.beta import BetaMessage, BetaTextBlock, BetaUsage

    return BetaMessage(
        id="msg-689",
        type="message",
        role="assistant",
        model=model,
        content=[BetaTextBlock(type="text", text="A blurb.")],
        stop_reason="end_turn",
        usage=BetaUsage(
            input_tokens=150,
            output_tokens=38,
            cache_read_input_tokens=40,
            cache_creation_input_tokens=9,
        ),
    )


def test_real_claude_response_records_nonzero_tokens(sink, monkeypatch):
    """ADR 0030 twin: genai-prices is pydantic-ai's usage extractor for the
    Anthropic response too, so the #689 pairing break would zero Claude's
    ledger the same way. Drives the default (Claude) slot over a canned
    Messages reply, patched at the SDK's async beta `messages.create` — the
    one call pydantic-ai makes — above the hermetic transport guard."""
    import asyncio

    from anthropic.resources.beta.messages.messages import AsyncMessages
    from pydantic_ai import Agent

    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    monkeypatch.delenv("SAPLING_MODEL_CONCEPT_DESCRIBE", raising=False)
    slot = model_name_for("concept_describe")
    assert slot.startswith("claude-")

    async def _fake_create(self, **kwargs):
        return _claude_reply(slot)

    monkeypatch.setattr(AsyncMessages, "create", _fake_create)

    agent = Agent(model_for("concept_describe"))

    async def _run():
        async with agent:
            return await agent.run("Describe photosynthesis.")

    result = asyncio.run(_run())
    record_agent_usage(result, feature="graph", task="concept_describe")
    events_service.flush_now()

    row = sink[0][1][0]
    assert row["model"] == slot
    assert row["provider"] == "anthropic"
    # pydantic-ai folds cache reads and writes into input: 150 + 40 + 9.
    assert (row["prompt_tokens"], row["completion_tokens"], row["total_tokens"]) == (
        199,
        38,
        237,
    ), "Claude reported 199/38 tokens; the llm_usage row must carry them (#689)"
    # #639: the cache reads are measured; the thinking is not, which is no 0
    assert row["cached_tokens"] == 40 and row["thinking_tokens"] is None
    assert (row["cost_usd"] or 0) > 0


# ── #689 follow-up: a real run that reports 0 tokens must be loud ──────────
#
# The cap above fixes one dependency pairing; this catches the CLASS. A real
# model that made a request but reported no tokens means usage extraction
# broke somewhere below us, and every cost rollup and AI budget cap is about
# to read $0. Function mode legitimately reports zeros, so it stays quiet.


class _ZeroUsage:
    requests = 1
    input_tokens = 0
    output_tokens = 0
    total_tokens = 0


class _ZeroResult(_FakeResult):
    def usage(self):
        return _ZeroUsage()

    def all_messages(self):
        return []


def test_real_run_reporting_zero_tokens_warns(sink, monkeypatch, caplog):
    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    with caplog.at_level("WARNING"):
        record_agent_usage(_ZeroResult(), feature="graph", task="concept_describe")
    # Exactly once: the check lives in log_llm_usage, which record_agent_usage
    # writes through, so it must not ALSO warn on its own.
    assert sum("reported 0 tokens" in r.getMessage() for r in caplog.records) == 1


def test_direct_llm_usage_writer_reporting_zero_tokens_warns(sink, monkeypatch, caplog):
    """Writers that bypass record_agent_usage (services/decisions.py's Jev
    row) are covered too: the check sits on the llm_usage write itself."""
    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    with caplog.at_level("WARNING"):
        events_service.log_llm_usage(
            feature="tutor", task="decision", model="jev-1", usage={},
            provider="typesafe", requests=1,
        )
    assert any("reported 0 tokens" in r.getMessage() for r in caplog.records)


def test_function_mode_zero_tokens_stay_quiet(sink, monkeypatch, caplog):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    with caplog.at_level("WARNING"):
        record_agent_usage(_ZeroResult(), feature="graph", task="concept_describe")
    assert not any("reported 0 tokens" in r.getMessage() for r in caplog.records)


def test_real_run_with_tokens_stays_quiet(sink, monkeypatch, caplog):
    class _Usage(_FakeUsage):
        requests = 1

    class _Result(_ZeroResult):
        def usage(self):
            return _Usage()

    monkeypatch.delenv("SAPLING_MODEL_MODE", raising=False)
    with caplog.at_level("WARNING"):
        record_agent_usage(_Result(), feature="graph", task="concept_describe")
    assert not any("reported 0 tokens" in r.getMessage() for r in caplog.records)


# ── #679: a failed run's usage ───────────────────────────────────────────────


def test_failed_run_usage_is_recorded_like_a_successful_one(sink):
    """A run with no result still billed every request the provider answered,
    so the row is attributed exactly as the success path attributes one."""
    from pydantic_ai.usage import RunUsage

    from agents.usage import record_failed_agent_usage

    usage = RunUsage(input_tokens=300, output_tokens=20, requests=1)
    record_failed_agent_usage(usage, feature="test", task="decision",
                              user_id="u1", request_id="req-1")
    events_service.flush_now()

    name, rows = sink[0]
    (row,) = rows
    assert name == "llm_usage"
    assert (row["feature"], row["task"]) == ("test", "decision")
    assert (row["user_id"], row["request_id"]) == ("u1", "req-1")
    assert (row["prompt_tokens"], row["completion_tokens"]) == (300, 20)
    assert row["model"] == model_for("decision").model_name
    assert row["cost_usd"] is not None, "a billed failure must carry its cost"


def test_a_run_that_consumed_nothing_writes_no_row(sink):
    """"Nothing measured" and "measured nothing" must not look alike: a
    zero-token row bills a call that never completed, and trips the #689
    alarm that exists to catch broken usage extraction."""
    from pydantic_ai.usage import RunUsage

    from agents.usage import consumed_usage, record_failed_agent_usage

    assert consumed_usage(RunUsage()) is False
    record_failed_agent_usage(RunUsage(), feature="test", task="decision")
    events_service.flush_now()
    assert sink == []


def test_recording_a_failed_run_never_raises(sink, monkeypatch):
    """Instrumentation on the failure path must not turn a handled failure
    into an unhandled one."""
    from agents.usage import consumed_usage, record_failed_agent_usage

    class _Hostile:
        @property
        def requests(self):
            raise ValueError("no")

    assert consumed_usage(_Hostile()) is False
    record_failed_agent_usage(_Hostile(), feature="test", task="decision")
    record_failed_agent_usage(None, feature="test", task="decision")
    events_service.flush_now()
    assert sink == []
