"""Shared model/provider construction for Sapling agents.

Each agent has a task-specific default. Operators can override any model
via env vars without touching code:

    SAPLING_MODEL_CLASSIFIER=claude-haiku-5-5
    SAPLING_MODEL_QUIZ=claude-haiku-5-5
    SAPLING_MODEL_CHAT_TUTOR=claude-sonnet-5-5
    SAPLING_MODEL_SYLLABUS=gemini-2.5-flash      # roll one slot back to Gemini

The provider is inferred from the model name (`claude-*` → Anthropic,
`gemini-*` → Google; ADR 0030), so a slot moves between providers with an
env flip and no code change. Defaults are tuned per task: Claude Haiku 5.5
for every generation slot (it prices at or below the Gemini Flash/Flash-Lite
tiers it replaced — the no-price-increase rule) with per-task `effort`, and
Claude Sonnet 5.5 for the conversational tutor where reasoning depth matters.
RAG embeddings are NOT an agent and stay on Gemini (`services/rag_service.py`):
Anthropic has no embeddings API.

Every real model also retries, times out, trips a per-provider circuit
breaker and — when the `llm_fallback` flag is on — falls back to the other
provider (#119; see `_ResilientModelMixin` and `agents/_resilience.py`).
`SAPLING_MODEL_FALLBACK_<TASK>` overrides a slot's fallback model name.
"""

from __future__ import annotations

import asyncio
import functools
import importlib
import logging
import os
import threading
import weakref
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import replace
from typing import TYPE_CHECKING, Any, Callable, Literal, cast

import httpx
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.models.anthropic import AnthropicModel, AnthropicModelSettings
from pydantic_ai.models.google import GoogleModel, GoogleModelSettings
from pydantic_ai.profiles.anthropic import AnthropicModelProfile
from pydantic_ai.providers.anthropic import AnthropicProvider
from pydantic_ai.providers.google import GoogleProvider

from config import ANTHROPIC_API_KEY, GEMINI_API_KEY

from agents import _resilience

if TYPE_CHECKING:  # keep pydantic-ai's function-model imports out of the prod path
    from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
    from pydantic_ai.models import Model
    from pydantic_ai.models.function import AgentInfo


AgentTask = Literal[
    "classifier", "summary", "concepts", "syllabus", "quiz", "chat_tutor",
    "note_summary", "note_concepts", "note_chat",
    "study_guide", "social_summary",
    "flashcard",
    # The Tutor's lesson artifacts: worked example, step-through, diagram, cheat sheet (§13 A154).
    "tutor_artifact",
    # Whether a chat message asks the Tutor to make one, and which (docs/design/tutor-artifacts-in-chat.md).
    "artifact_request",
    "quiz_context",
    "concept_scan", "concept_describe", "concept_edges", "concept_prune",
    "concept_bridges",
    "ocr_vision",
    "topic_checklist",
    # Learning loop series (spec §2 slots): check-item generation (PKG-04).
    "check_items",
    # The drafted items' alignment check: rubric vs question, concept tag (§13 A119).
    "check_items_verify",
    # The drafted items' key check: a blind independent solve, and the
    # free-text key match on the same slot (§13 A124).
    "check_items_solve",
    # The quiz's item gates (§13 A145): the A119 concept check, the A124 blind
    # solve and key match, run on generated quiz questions on a model other
    # than the quiz writer's.
    "quiz_check",
    # The rubric grader and its one second opinion (PKG-05; spec §3.5, A22).
    "grader", "grader_second",
    # The typed decision seam's closed judgments (PKG-05b; spec §3.6, A24).
    "decision", "learning_decision",
    # The loop tutor's three tier slots — ONE agent, slot chosen per run (PKG-07; spec §3.5, A15).
    "loop_tutor_lite", "loop_tutor", "loop_tutor_deep",
    # The end-of-session close: summary, self-evaluation, if-then plan (PKG-09; spec §13 A12).
    "session_close",
    # Quiz v2 (docs/design/quiz-v2.md). Every one of these is Haiku 5.5 by
    # owner decision (spec §15.4), including the exam preset: no Sonnet
    # escalation anywhere in the new quiz. The item GATES are the one
    # exception, and they are the learning loop's `quiz_check` slot, which
    # already runs on a different model from the writer on purpose (A145).
    "quiz_v2_write",     # §6.4: a batch of up to four items
    "quiz_v2_relevance", # §6.2: one cheap rerank of a session's chunks
    "quiz_v2_profile",   # §16.1: one chunk's affordances, at index time
    "quiz_v2_diagram",   # §4.16: a typed diagram spec, never SVG
    "quiz_v2_blueprint", # §6.8: one uploaded exam question, as a spec
    "quiz_v2_dialogue",  # §4.15: one reply from the dialogue type's classmate
    "quiz_v2_title",     # a session's short title, written beside its build
]


# Defaults are conservative. Bumping a model up costs more; the env var
# escape hatch lets us A/B (or roll a slot back to a gemini-* model) without
# redeploying.
#
# Gemini → Claude mapping (ADR 0030). Haiku 5.5 lists at $0.10/$0.50 per MTok
# (prompts ≤100K tokens) against Flash-Lite's $0.10/$0.40 and Flash's
# $0.30/$2.50, so every former Flash and Flash-Lite slot moves to Haiku and the
# quality/cost dial is `effort` (see `_ANTHROPIC_EFFORT`) rather than a model
# tier. The tutor keeps a step-up model, Sonnet 5.5, like it kept Pro.
_DEFAULTS: dict[AgentTask, str] = {
    "topic_checklist": "claude-haiku-5-5",
    "classifier": "claude-haiku-5-5",
    "summary": "claude-haiku-5-5",
    "concepts": "claude-haiku-5-5",
    "syllabus": "claude-haiku-5-5",
    # Quiz generation is a single-shot non-streaming call where the agent
    # pulls structured graph data via tools, so the bulk of the value is in
    # tool wiring, not raw model strength.
    "quiz": "claude-haiku-5-5",
    # Chat tutor runs on the step-up model: it streams a multi-turn
    # pedagogical conversation where reasoning depth and instruction following
    # drive perceived quality (the role gemini-2.5-pro held, PR #73/#74).
    "chat_tutor": "claude-sonnet-5-5",
    "note_summary": "claude-haiku-5-5",
    "note_concepts": "claude-haiku-5-5",
    "note_chat": "claude-haiku-5-5",
    "study_guide": "claude-haiku-5-5",
    "social_summary": "claude-haiku-5-5",
    "flashcard": "claude-haiku-5-5",
    # One JSON artifact per call from retrieved course passages (§13 A154).
    "tutor_artifact": "claude-haiku-5-5",
    # One short typed choice per chat message that looks like a request to make something.
    "artifact_request": "claude-haiku-5-5",
    "quiz_context": "claude-haiku-5-5",
    # Quiz v2 (spec §15.4): Haiku 5.5 on every slot, every preset. The
    # quality dial is `effort`, below, not the model.
    "quiz_v2_write": "claude-haiku-5-5",
    "quiz_v2_relevance": "claude-haiku-5-5",
    "quiz_v2_profile": "claude-haiku-5-5",
    "quiz_v2_diagram": "claude-haiku-5-5",
    "quiz_v2_blueprint": "claude-haiku-5-5",
    "quiz_v2_dialogue": "claude-haiku-5-5",
    "quiz_v2_title": "claude-haiku-5-5",
    "concept_scan": "claude-haiku-5-5",
    "concept_describe": "claude-haiku-5-5",
    # How a course's concepts depend on each other (the graph's ring depth).
    "concept_edges": "claude-haiku-5-5",
    # Which graph entries are course logistics or another subject, not concepts.
    "concept_prune": "claude-haiku-5-5",
    # Graph Mode bridges: which concepts of two courses are the same idea
    # (the graph.bridges.refresh job, services/graph_mode/bridges.py).
    "concept_bridges": "claude-haiku-5-5",
    # Page-image OCR (handwritten/scanned coursework). Must be a
    # vision-capable model; every Claude model takes image input.
    "ocr_vision": "claude-haiku-5-5",
    # The typed decision seam's LLM backend (services/decisions.py, ADR 0027):
    # a handful of yes/no / choice / ordered-scale judgments per call, short
    # structured output, latency-sensitive. This is the `flash_lite` decision
    # backend (the variant name predates the provider swap) and the fallback
    # when Jev is unavailable.
    "decision": "claude-haiku-5-5",
    # ── Learning loop slots (spec §2/§3.5) ──────────────────────────────
    # On Claude by owner decision (2026-11-19, "everything runs on Claude for
    # now"), mapped by ADR 0030's rule: former Flash-Lite slots → Haiku at
    # `low`, former Flash → Haiku at `medium`, Pro → Sonnet at `low`. Their
    # quality gates (grader agreement, served-turn ceiling compliance,
    # no-reveal, check-item validity) were first recorded on Gemini; the A111
    # pass re-recorded them on these Claude defaults and emptied
    # `LOOP_SLOTS_PENDING_CLAUDE_EVAL` (2026-11-24), so the evidence-slot guard
    # is silent on every default. The per-run settings pick the Claude shape by
    # provider (`settings_for_slot`).
    #
    # Ingest-time check-item drafting (PKG-04): single-shot structured
    # generation off the request path; SAPLING_MODEL_CHECK_ITEMS overrides.
    # On Sonnet, not Haiku: the items ARE the assessment, and the drafter must
    # stay off the Haiku that its A119/A124 checks were accepted on.
    "check_items": "claude-sonnet-5-5",
    # The drafted items' alignment check (spec §13 A119): per item, does the
    # question ask for each rubric criterion, and which listed concept does it
    # test. On Claude from the start, and NOT pending: the pending set guards
    # quality gates recorded on Gemini, and this slot was born after ADR 0030
    # with no gate on either provider — its baseline is recorded on Claude.
    # A different model from the check_items drafter (Sonnet since the
    # 2026-11-19 Claude move), so the check is not the drafter grading itself.
    "check_items_verify": "claude-haiku-5-5",
    # The drafted items' key check (spec §13 A124): a blind independent solve
    # of each item (agents/check_items_solve.py) and, for a free-text pair code
    # cannot settle, the key match (agents/check_items_key_match.py). On Claude,
    # NOT in the pending set, for A119's reason — the set guards quality gates
    # recorded on Gemini, and this slot was born after ADR 0030 with no gate on
    # either provider, so its baseline is recorded on Claude — and for one of
    # its own: the solve must come from a different model family than the
    # gemini-2.5-flash-lite drafter, or a correlated solver would agree with
    # its own family's mistakes and a wrong key would pass as "verified". A
    # Gemini default would have to join the pending set with nothing pending.
    # When check_items moved to Claude (2026-11-19) it went to Sonnet, NOT
    # this slot's Haiku, so the solve stays on the model it was accepted on
    # and still comes from a different model (INDEPENDENT_SLOTS enforces it).
    "check_items_solve": "claude-haiku-5-5",
    # The quiz's item gates (spec §13 A145): the A119 concept check, the A124
    # blind solve and the key match, run by their own agents on generated quiz
    # questions with this slot's model. The solve must come from a model other
    # than the quiz writer's (A124: a solver sharing the writer's mistakes
    # passes a wrong key as verified), and the quiz writes on Haiku, so the
    # checks run on the other Claude model. The gate itself refuses to verify
    # a key when both slots resolve to one model
    # (services/quiz_learning.py::checks_independent). Pointing it at a
    # gemini-* model (SAPLING_MODEL_QUIZ_CHECK) keeps it independent at a
    # fraction of the cost: the owner's call (the cost projection's "Quiz item
    # gates" section).
    "quiz_check": "claude-sonnet-5-5",
    # The rubric grader (PKG-05): short per-item binary judgments (spec §2).
    "grader": "claude-haiku-5-5",
    # One second opinion on a DIFFERENT model, same agent and prompt (spec
    # §3.5, A22): the grader is on Haiku, so the second opinion is Sonnet.
    "grader_second": "claude-sonnet-5-5",
    # The loop's own closed judgments (ADR 0032), separate from the
    # observe-only `decision` seam above.
    "learning_decision": "claude-haiku-5-5",
    # Loop tutor tier slots (PKG-07, spec §3.5, A15): ONE loop_tutor_agent;
    # services/loop/ picks the slot per run from learning.policy.model_tier
    # and never reads model_pref, so these defaults ARE the routing.
    "loop_tutor_lite": "claude-haiku-5-5",
    "loop_tutor": "claude-haiku-5-5",
    "loop_tutor_deep": "claude-sonnet-5-5",
    # Session close (PKG-09): single-shot, tool-less, structured.
    "session_close": "claude-haiku-5-5",
}


# ── Resilience tables (#119; mechanism in `_ResilientModelMixin` below) ────
#
# The cross-provider fallback per slot, used only when the `llm_fallback` flag
# is on and the slot's own provider is unavailable (retries exhausted or its
# circuit breaker open). A Claude slot falls back to the Gemini model it ran
# on before ADR 0030 — the configuration the eval baselines were measured on —
# and a slot pointed back at Gemini (SAPLING_MODEL_<TASK>=gemini-*) falls back
# to its Claude default. `SAPLING_MODEL_FALLBACK_<TASK>` overrides the name,
# the same ADR-0008 tuning knob the primary has; the flag still gates.
#
# Learning-loop slots: each defaults to Claude (2026-11-19) and falls back to
# the Gemini model its quality gates were recorded on. The two key/alignment checks (A119 check_items_verify, A124
# check_items_solve) have NO fallback (None): they must come from a different
# model family than the gemini-* drafter, or a correlated check would pass the
# drafter's own mistakes, and an unavailable check already fails closed
# (the item is held), which is the safe outage behaviour. The quiz's
# `quiz_check` (A145) has none for the same reason.
_GEMINI_FALLBACKS: dict[AgentTask, str | None] = {
    "topic_checklist": "gemini-2.5-flash",
    "classifier": "gemini-2.5-flash-lite",
    "summary": "gemini-2.5-flash-lite",
    "concepts": "gemini-2.5-flash",
    "syllabus": "gemini-2.5-flash",
    "quiz": "gemini-2.5-flash-lite",
    # Quiz v2: the same tier each slot's neighbour falls back to.
    "quiz_v2_write": "gemini-2.5-flash",
    "quiz_v2_relevance": "gemini-2.5-flash-lite",
    "quiz_v2_profile": "gemini-2.5-flash-lite",
    "quiz_v2_diagram": "gemini-2.5-flash",
    "quiz_v2_blueprint": "gemini-2.5-flash-lite",
    "quiz_v2_dialogue": "gemini-2.5-flash-lite",
    "quiz_v2_title": "gemini-2.5-flash-lite",
    "chat_tutor": "gemini-2.5-pro",
    "note_summary": "gemini-2.5-flash-lite",
    "note_concepts": "gemini-2.5-flash-lite",
    "note_chat": "gemini-2.5-flash",
    "study_guide": "gemini-2.5-flash",
    "social_summary": "gemini-2.5-flash-lite",
    "flashcard": "gemini-2.5-flash",
    "tutor_artifact": "gemini-2.5-flash",
    "artifact_request": "gemini-2.5-flash-lite",
    "quiz_context": "gemini-2.5-flash-lite",
    "concept_scan": "gemini-2.5-flash-lite",
    "concept_describe": "gemini-2.5-flash-lite",
    "concept_edges": "gemini-2.5-flash",
    "concept_prune": "gemini-2.5-flash",
    "concept_bridges": "gemini-2.5-flash-lite",
    "ocr_vision": "gemini-2.5-flash",
    "decision": "gemini-2.5-flash-lite",
    # Learning loop (see above): each slot's Gemini-era default.
    "check_items": "gemini-2.5-flash-lite",
    "check_items_verify": None,
    "check_items_solve": None,
    "grader": "gemini-2.5-flash-lite",
    "grader_second": "gemini-2.5-flash",
    "learning_decision": "gemini-2.5-flash-lite",
    "loop_tutor_lite": "gemini-2.5-flash-lite",
    "loop_tutor": "gemini-2.5-flash",
    "loop_tutor_deep": "gemini-2.5-pro",
    "session_close": "gemini-2.5-flash-lite",
    # The quiz's item gates (A145) check on a model other than the quiz
    # writer's (services/quiz_learning.py::checks_independent compares the
    # SLOTS' models, not a fallback's), and an unavailable check is no
    # evidence: no fallback, like the loop's own two checks above.
    "quiz_check": None,
}

# Per-request timeout, seconds. On a plain request it is the TOTAL deadline
# (plus `_DEADLINE_SLACK_S`, so the SDK's own read timeout normally fires
# first) and the HTTP read timeout; on a STREAMED request it is only the
# read timeout — the longest silence between two chunks, which also bounds
# time-to-first-chunk — so a long tutor answer is never cut mid-stream by a
# total meant for short calls. Before #119 every call had the SDK default:
# 600 s read, no total. Generous on purpose: a timeout that fires on a slow
# but healthy call turns into a retry that costs a second generation.
_DEFAULT_TIMEOUT_S = 120.0
_SLOT_TIMEOUT_S: dict[AgentTask, float] = {
    # Long structured outputs (up to `_ANTHROPIC_MAX_TOKENS` after a think).
    "quiz": 240.0,
    # Quiz v2: a session runs four batches concurrently inside the
    # generation's own 90 s wall clock, so one batch gets well under it;
    # the profiler and the reranker are single cheap calls.
    "quiz_v2_write": 60.0,
    "quiz_v2_relevance": 20.0,
    "quiz_v2_profile": 30.0,
    "quiz_v2_diagram": 45.0,
    "quiz_v2_blueprint": 45.0,
    # A line of conversation, awaited by a student looking at typing dots.
    "quiz_v2_dialogue": 20.0,
    # A few words, written while the session builds; a slow one leaves
    # the title empty rather than holding anything up.
    "quiz_v2_title": 15.0,
    "study_guide": 240.0,
    "syllabus": 240.0,
    "concepts": 180.0,
    "topic_checklist": 180.0,
    "flashcard": 180.0,
    "tutor_artifact": 180.0,
    "concept_edges": 180.0,
    "concept_prune": 180.0,
    "note_chat": 180.0,
    # Worker-side (graph.bridges.refresh), one call per pair of courses: two
    # capped concept lists in, a short capped list out. Nobody waits on it, so
    # the bound only has to stop a hung call holding the job.
    "concept_bridges": 120.0,
    # Streamed in the SSE routes: the read (inter-chunk) bound.
    "chat_tutor": 180.0,
    # Latency-sensitive, short output.
    "decision": 60.0,
    # Read before a chat turn's reply: a short choice, never a long wait.
    "artifact_request": 60.0,
}
# The health probe (no task) only needs a round-trip.
_PROBE_TIMEOUT_S = 30.0
_CONNECT_TIMEOUT_S = 5.0  # the SDKs' own default, unchanged
_DEADLINE_SLACK_S = 5.0


def timeout_for(task: AgentTask | None) -> float:
    if task is None:
        return _PROBE_TIMEOUT_S
    return _SLOT_TIMEOUT_S.get(task, _DEFAULT_TIMEOUT_S)


def _settings_timeout_s(model_settings: Any) -> float | None:
    """The HTTP timeout an agent or run set for itself, in seconds (a number,
    or an httpx.Timeout's longest phase), or None when it set none."""
    raw = model_settings.get("timeout") if isinstance(model_settings, dict) else None
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        return float(raw)
    if isinstance(raw, httpx.Timeout):
        phases = [v for v in (raw.connect, raw.read, raw.write, raw.pool) if v is not None]
        return float(max(phases)) if phases else None
    return None


def deadline_for(task: AgentTask | None, model_settings: Any = None) -> float:
    """The per-attempt bound `call_with_retries` enforces: the slot's timeout,
    or a LONGER one the agent or run set for itself (the learning loop's Flex
    drafting waits up to FLEX_TIMEOUT_S for the queued tier), so the run's own
    HTTP timeout can still fire first as the slack intends. Never shorter than
    the slot's: a run that pins a short timeout (ocr_vision) keeps the slot's
    deadline."""
    own = _settings_timeout_s(model_settings)
    slot = timeout_for(task)
    return max(slot, own) if own is not None else slot


def fallback_model_name_for(task: AgentTask, primary_name: str) -> str | None:
    """The other-provider model `task` falls back to when `primary_name`'s
    provider is down, or None when there is none."""
    override = (os.getenv(f"SAPLING_MODEL_FALLBACK_{task.upper()}") or "").strip()
    if override:
        return override
    if provider_for_model(primary_name) == "anthropic":
        return _GEMINI_FALLBACKS.get(task)
    default = _DEFAULTS[task]
    return default if provider_for_model(default) == "anthropic" else None


# ── Per-task request settings ────────────────────────────────────────────
#
# Attached to the Model instance (`Model(settings=...)`), so they are the
# BOTTOM layer of pydantic-ai's merge: an agent's own `model_settings` and a
# run-level `model_settings=` both override them. Keyed by provider because
# the knobs don't translate — Gemini has a thinking *budget*, Claude 5.x has
# only adaptive thinking steered by `effort` (a budget is a 400 there).

# Claude requires `max_tokens` on every request and pydantic-ai defaults it to
# 4096 — thinking tokens count against it, so a long structured output (a
# study guide, a 10-question quiz) after a think would truncate mid-JSON.
# 16K keeps every non-streaming call well under the SDK's 10-minute
# non-streaming guard while leaving headroom.
_ANTHROPIC_MAX_TOKENS = 16_000

# `effort` is the Claude quality/cost dial. Haiku 5.5 defaults to `medium`;
# the slots that ran on Flash-Lite (no thinking) drop to `low`, the slots that
# ran on full Flash (dynamic thinking) keep `medium`. Measured live over the
# eval datasets (2026-10-22, ADR 0030): quiz at `low` scored 1.0 on every
# evaluator at 41% less than `medium`; the tutor at `low` matched `medium` on
# every evaluator at 41% under gemini-2.5-pro's cost. Disabling thinking
# outright is NOT a further saving worth having — it cut quiz question-count
# and coverage scores and classifier shareability accuracy (the field that
# gates sharing) for a few percent.
_ANTHROPIC_EFFORT: dict[AgentTask, Literal["low", "medium", "high"]] = {
    "classifier": "low",
    "summary": "low",
    "quiz": "low",
    # Quiz v2 (spec §6.4): writing a good question is the expensive
    # judgement in the product, so the writer and the diagram get medium;
    # the rerank, the profile and the blueprint are extraction, which low
    # does as well and faster.
    "quiz_v2_write": "medium",
    "quiz_v2_diagram": "medium",
    "quiz_v2_relevance": "low",
    "quiz_v2_profile": "low",
    "quiz_v2_blueprint": "low",
    "quiz_v2_dialogue": "low",
    "quiz_v2_title": "low",
    "concepts": "medium",
    "syllabus": "medium",
    "topic_checklist": "medium",
    "chat_tutor": "low",
    "note_summary": "low",
    "note_concepts": "low",
    "note_chat": "medium",
    "study_guide": "medium",
    "social_summary": "low",
    # Flashcards ran on Flash with thinking disabled for parity with the
    # legacy call_gemini path; `low` is the nearest Claude setting.
    "flashcard": "low",
    # A step-through's line numbers and frames have to agree with its code.
    "tutor_artifact": "medium",
    # A closed choice off one message, the decision slot's shape.
    "artifact_request": "low",
    "quiz_context": "low",
    "concept_scan": "low",
    "concept_describe": "low",
    # Relational reasoning over a whole course (up to ~110 concepts at once).
    "concept_edges": "medium",
    "concept_prune": "medium",
    # Matching two short lists by meaning; a short answer, no long reasoning.
    "concept_bridges": "low",
    "ocr_vision": "medium",
    "decision": "low",
    # Learning-loop slots, on Claude since 2026-11-19, their Claude eval pass
    # (A111) recorded at these levels; levels by ADR 0030's mapping: the slots
    # that ran on Flash-Lite (no thinking) → `low`, full Flash → `medium`, Pro
    # (now Sonnet) → `low`.
    # check_items authors the assessment items themselves, so it takes the
    # quality-side level despite its Flash-Lite origin.
    "check_items": "medium",
    # A119: closed yes/no judgments per criterion and a pick from a listed set —
    # the grader's and the decision seam's kind of work, so their level.
    "check_items_verify": "low",
    # A124: the solve works each item out (a computation, an application, a
    # transfer question at difficulty 3) — the item author's kind of work, so
    # check_items' level; the key match rides the slot.
    "check_items_solve": "medium",
    # A145 †: the quiz checks on the step-up model, at its lowest effort: the
    # questions are single-concept practice items, and Sonnet's thinking is
    # billed at $10/MTok. Measured with the live smoke before the flag is on.
    "quiz_check": "low",
    "grader": "low",
    # Sonnet (independence from the Haiku grader, A22) at its lowest effort:
    # a short binary judgment, and Sonnet's thinking bills at $10/MTok.
    "grader_second": "low",
    "learning_decision": "low",
    "loop_tutor_lite": "low",
    "loop_tutor": "medium",
    # Pro → Sonnet at `low` (ADR 0030's tutor mapping).
    "loop_tutor_deep": "low",
    "session_close": "low",
}

#: Learning-loop slots that DEFAULT to Claude (owner decision 2026-11-19) but
#: whose Claude eval pass (A111) has not run. EMPTY since 2026-11-24: the pass
#: re-recorded every slot's quality gates — grader rubric agreement, served-turn
#: ceiling compliance and no-reveal, check-item validity — on its Claude
#: default. A slot in it is reported `pending_claude_eval` by the evidence-slot
#: guard (a warning, never a block: a grader verdict is learning evidence); a
#: slot leaves it in the same change that adds its Claude model to
#: `EVALUATED_MODELS`. It tracks model SLOTS on their default prompts only: a
#: flag's prompt variant (`loop_tutor_v2`, `__flags`) with no passing floors is
#: not in it and warns nowhere.
LOOP_SLOTS_PENDING_CLAUDE_EVAL: frozenset[AgentTask] = frozenset()


# ── The evidence-slot guard (spec §13 A128) ──────────────────────────────
#
# The slots whose output IS learning evidence or what evidence is graded
# against — the items and their keys (check_items, its alignment check and
# its blind key solve), the grader and its second opinion, the loop's typed
# decisions, the tutor tiers whose turns the gates were measured on, and the
# session close. Their quality gates were recorded on specific models (A111,
# A119, A124); an env flip (`SAPLING_MODEL_<SLOT>`) moves one with no code
# change, and nothing said so at runtime — `LOOP_SLOTS_PENDING_CLAUDE_EVAL`
# was read only by tests. Now a slot resolved to a model outside its
# evaluated set logs ONE warning per process and emits ONE
# `system.unevaluated_slot` event (slot, model — no secrets), at boot
# (`check_slot_guards`, the lifespan) and wherever the slot's model is
# resolved (`model_for`). Warn only: it never blocks a run.
EVIDENCE_SLOTS: tuple[AgentTask, ...] = (
    "check_items", "check_items_verify", "check_items_solve",
    "grader", "grader_second", "learning_decision",
    "loop_tutor_lite", "loop_tutor", "loop_tutor_deep", "session_close",
)

#: The models each evidence slot's quality gates were recorded and passed on.
#: A pending slot's set holds no claude-* model until its A111 eval pass
#: lands (that change adds the Claude model here and leaves the pending set
#: together); until then its Claude default is reported `pending_claude_eval`. check_items_verify and
#: check_items_solve were built and accepted on claude-haiku-5-5 (A119, A124).
EVALUATED_MODELS: dict[AgentTask, frozenset[str]] = {
    "check_items": frozenset({"gemini-2.5-flash-lite", "claude-sonnet-5-5"}),
    "check_items_verify": frozenset({"claude-haiku-5-5"}),
    "check_items_solve": frozenset({"claude-haiku-5-5"}),
    "grader": frozenset({"gemini-2.5-flash-lite", "claude-haiku-5-5"}),
    "grader_second": frozenset({"gemini-2.5-flash", "claude-sonnet-5-5"}),
    "learning_decision": frozenset({"gemini-2.5-flash-lite", "claude-haiku-5-5"}),
    "loop_tutor_lite": frozenset({"gemini-2.5-flash-lite", "claude-haiku-5-5"}),
    "loop_tutor": frozenset({"gemini-2.5-flash", "claude-haiku-5-5"}),
    "loop_tutor_deep": frozenset({"gemini-2.5-pro", "claude-sonnet-5-5"}),
    # Re-recorded on claude-haiku-5-5, three runs (2026-11-20, #866).
    "session_close": frozenset({"gemini-2.5-flash-lite", "claude-haiku-5-5"}),
}

#: Slots whose verdict must come from a DIFFERENT model than another slot's:
#: (slot, the slot it must be independent of, the rule). A22: the grader's
#: second opinion "runs on a different model" (§3.5 GRADER_SECOND_OPINION_SLOT)
#: — the same model again is a correlated resample, not a second opinion.
#: A22/A124 (f): `canonical_verified` is set only by an INDEPENDENT second-model
#: agreement — the blind solve must run off the drafter's model, or a solver
#: sharing the drafter's mistakes passes a wrong key as verified.
INDEPENDENT_SLOTS: tuple[tuple[AgentTask, AgentTask, str], ...] = (
    ("grader_second", "grader", "A22"),
    ("check_items_solve", "check_items", "A124"),
)

#: Reasons a slot's model is outside its evaluated set.
PENDING_CLAUDE_EVAL = "pending_claude_eval"  # a pending slot on claude-* (A111)
NOT_EVALUATED = "not_evaluated"  # any other model outside the set

_slot_guard_lock = threading.Lock()
#: (slot, model) pairs already warned about in this process (once each).
_slot_warned: set[tuple[str, str]] = set()
#: (slot, model, independent_of) violations already reported in this process.
_independence_warned: set[tuple[str, str, str]] = set()


# Slots whose runs are TOOL LOOPS — several requests per run, each resending
# the same system prompt + tool definitions + growing history — get automatic
# prompt caching (top-level `cache_control`; the breakpoint follows the last
# cacheable block). Measured live on the tutor: the second request of a turn
# read ~99% of its input from cache at 0.1x the input rate. Single-shot
# structured workers are left uncached: a 5-minute cache write costs 1.25x
# and they rarely repeat a prefix in time to read it back.
_ANTHROPIC_CACHED_TASKS: frozenset[AgentTask] = frozenset({"chat_tutor", "quiz", "note_chat"})

#: Learning-loop slots whose STATIC prefix (tool definitions + system prompt,
#: identical for every student and every run of the slot's agents) is long
#: enough to cache, cached with ONE explicit breakpoint on the last static
#: system block (`anthropic_cache_instructions`; spec §13 A137). Claude Haiku
#: 5.5 and Sonnet 5.5 cache a prefix of 512 tokens or more; measured offline as
#: characters / 4 from the request pydantic-ai builds: grader and its second
#: opinion ~1,480 tokens, check_items ~1,650 (its top-up ~1,380),
#: check_items_verify ~570, the loop tutor tiers ~2,000. Their calls recur well
#: inside the 5-minute TTL: several grades per session, a drafting pass sends
#: its calls seconds apart, a tutor turn every minute or so, and every student
#: shares the one prefix. Below the minimum, left out: session_close (~450,
#: one call per session), learning_decision (~130) and check_items_solve
#: (~380; its key match rides the slot).
#:
#: Not automatic caching (`anthropic_cache`): its breakpoint follows the LAST
#: block, which on these slots is per-request content. A grader or drafting
#: call ends in the answer or the passages, and a tutor turn's history is
#: re-enveloped with a fresh nonce every turn (A63) while its second request
#: declares no tools (`_tools_until_first_round`), so an entry written at the
#: end would never be read: a 1.25x write on every call. The breakpoint at the
#: end of the static prefix is read by every later call within the TTL.
#: Settings of the claude-* model only: a slot pointed at a gemini-* model
#: and function mode are unchanged.
_ANTHROPIC_CACHED_PREFIX_TASKS: frozenset[AgentTask] = frozenset({
    "check_items", "check_items_verify", "grader", "grader_second",
    "loop_tutor_lite", "loop_tutor", "loop_tutor_deep",
})


#: Slots whose adaptive thinking comes back as readable text (`display:
#: "summarized"`), shown in the Tutor's activity trail as "Thought for Ns"
#: (docs/design/tutor-activity-trail.md). Claude 5.x Haiku already thinks at
#: these efforts with its reasoning omitted; display changes what is returned,
#: not what is thought or billed. Measured 2026-12-06 over 10 loop-tutor eval
#: cases per slot (A/B, the slot's effort): same cost per turn, first text
#: +0.75 s (lite) / +0.44 s (standard), readable text on every turn that
#: thought. `loop_tutor_deep` (Sonnet at `low`) thought on none of them, so it
#: is left as it is.
_ANTHROPIC_THINKING_SHOWN: frozenset[AgentTask] = frozenset({"loop_tutor_lite", "loop_tutor"})


def _anthropic_settings_for(task: AgentTask | None) -> AnthropicModelSettings:
    settings = AnthropicModelSettings(max_tokens=_ANTHROPIC_MAX_TOKENS)
    if task is not None and task in _ANTHROPIC_EFFORT:
        settings["anthropic_effort"] = _ANTHROPIC_EFFORT[task]
    if task in _ANTHROPIC_THINKING_SHOWN:
        settings["anthropic_thinking"] = {"type": "adaptive", "display": "summarized"}
    if task in _ANTHROPIC_CACHED_TASKS:
        settings["anthropic_cache"] = True
    if task in _ANTHROPIC_CACHED_PREFIX_TASKS:
        settings["anthropic_cache_instructions"] = True
    return settings


def _google_settings_for(task: AgentTask | None) -> GoogleModelSettings | None:
    """Gemini-only knobs that used to live on individual agents. Only reached
    when a slot is pointed back at a gemini-* model."""
    if task == "flashcard":
        # Parity with the legacy call_gemini flashcard path: temperature 0.7,
        # an 8192-token output cap, thinking disabled. (Claude 4.7+ rejects
        # non-default sampling settings, and on Claude thinking counts
        # against max_tokens, so none of this can sit on the agent anymore.)
        from google.genai.types import ThinkingConfig

        return GoogleModelSettings(
            temperature=0.7,
            max_tokens=8192,
            google_thinking_config=ThinkingConfig(thinking_budget=0),
        )
    return None


# ── Claude 5.x model profile ─────────────────────────────────────────────
#
# pydantic-ai picks request behaviour from a per-model-name profile, and the
# pinned 1.x line (`requirements.txt` caps <2 over the run_stream_events
# change) predates the Claude 5.x generation: for `claude-haiku-5-5` /
# `claude-sonnet-5-5` / `claude-opus-5-5` it falls back to a legacy profile
# that (a) sends a forced `tool_choice: any` for every structured output —
# Opus 5.5 and Sonnet 5.5 reject forcing with a 400, and Haiku 5.5 thinks by
# default, which also refuses forcing — (b) forwards `temperature`, which
# Claude 4.7+ rejects, and (c) never enables native JSON output. The
# overrides below are the 5.x facts pydantic-ai 2.x encodes for these names.
_CLAUDE_5_PREFIXES = (
    "claude-opus-5",
    "claude-sonnet-5",
    "claude-haiku-5",
    "claude-fable-5",
    "claude-mythos-5",
)


def _anthropic_profile(model_name: str) -> AnthropicModelProfile:
    profile = AnthropicModelProfile.from_profile(
        AnthropicProvider.model_profile(model_name)
    )
    if model_name.startswith(_CLAUDE_5_PREFIXES):
        profile = profile.update(
            AnthropicModelProfile(
                supports_json_schema_output=True,
                anthropic_supports_adaptive_thinking=True,
                anthropic_supports_effort=True,
                anthropic_supports_xhigh_effort=True,
                anthropic_disallows_budget_thinking=True,
                anthropic_disallows_sampling_settings=True,
                anthropic_supports_forced_tool_choice=False,
            )
        )
    if profile.supports_json_schema_output:
        # Structured output via `output_config.format` (constrained JSON)
        # instead of pydantic-ai's default output TOOL: the output tool is
        # what forces `tool_choice`, which thinking-on Claude models refuse.
        # Set here, at the provider, so the agents keep a plain
        # `output_type=Model` and a slot pointed back at Gemini keeps
        # Gemini's own default (tool output — Gemini 2.5 can't combine native
        # output with function tools, which the quiz agent has).
        profile = replace(profile, default_structured_output_mode="native")
    return profile


def _new_provider() -> GoogleProvider:
    """A fresh `GoogleProvider` (fresh `google.genai` client + httpx connection
    pool). CI and import-time tools don't have GEMINI_API_KEY set; the dummy
    keeps imports clean and only fails at .run() time when the agent actually
    needs Gemini."""
    return GoogleProvider(api_key=GEMINI_API_KEY or "dummy-key-for-import")


def _new_anthropic_provider() -> AnthropicProvider:
    """A fresh `AnthropicProvider` — a fresh `AsyncAnthropic` client over its
    OWN httpx pool (pydantic-ai's `create_async_http_client()`, not a cached
    shared one), so the per-loop cache below gets a genuinely loop-private
    connection pool. Same dummy-key-for-import rule as `_new_provider`.

    The SDK's own retries are OFF (#119): `_ResilientModelMixin` owns the
    whole attempt budget (`_resilience.RETRY_ATTEMPTS`), so the two never
    multiply and every attempt is visible to the circuit breaker. (google-genai
    already makes a single attempt unless handed `retry_options`.)"""
    provider = AnthropicProvider(api_key=ANTHROPIC_API_KEY or "dummy-key-for-import")
    provider.client.max_retries = 0
    return provider


def _require_anthropic_key(model_name: str) -> None:
    """Fail a Claude request before it leaves the process when no key is set.

    APP_ENV=local boots without ANTHROPIC_API_KEY (`config.validate_config`),
    and the dummy key above would otherwise send every request to Anthropic
    only to come back as a 401 whose cause sits in the response body of a long
    traceback. It raises the same `ModelHTTPError(401)` a rejected key would,
    so `_resilience` classifies it as permanent (never retried, never a
    fallback trigger) and every route's existing handling is unchanged; only
    the message now names the fix. Reads the module global at call time so
    tests can patch it."""
    if not ANTHROPIC_API_KEY:
        raise ModelHTTPError(
            401,
            model_name,
            "ANTHROPIC_API_KEY is not set, so Claude cannot be called. Set it "
            "in backend/.env and restart the backend (APP_ENV=local boots "
            "without it, but every Claude-backed feature needs it).",
        )


def anthropic_key_missing() -> bool:
    """True when a real-mode slot would call Claude with no key configured.

    For the startup warning in `main._lifespan`. Function mode never reaches a
    provider, and a deployment that points every slot back at Gemini needs no
    Anthropic key, so neither counts as missing."""
    if ANTHROPIC_API_KEY or _model_mode() != "real":
        return False
    return any(
        provider_for_model(model_name_for(task)) == "anthropic" for task in _DEFAULTS
    )


def warn_if_anthropic_key_missing() -> None:
    """Log once at boot when Claude-backed work will fail for want of a key.

    Called by both entry points that run `config.validate_config()` (the API
    lifespan and `python -m worker`), since APP_ENV=local lets either boot
    without ANTHROPIC_API_KEY."""
    if anthropic_key_missing():
        _logger.warning(
            "ANTHROPIC_API_KEY is not set: the process is up, but every "
            "Claude-backed feature (document processing, the tutor, quizzes, "
            "note actions) will fail until it is set in backend/.env."
        )
        return
    fallback_tasks = claude_fallback_tasks_without_key()
    if fallback_tasks:
        _logger.warning(
            "ANTHROPIC_API_KEY is not set: no primary slot needs it, but %d "
            "slot(s) (%s) fall back to Claude when the llm_fallback flag is on; "
            "those fallbacks will fail until the key is set.",
            len(fallback_tasks), ", ".join(fallback_tasks),
        )


def claude_fallback_tasks_without_key() -> list[str]:
    """Tasks whose llm_fallback model is Claude while no key is configured.

    Separate from `anthropic_key_missing` (primaries only): the fallback runs
    only behind the `llm_fallback` flag, which is a per-request DB read and
    cannot be checked at boot, so this is a softer warning."""
    if ANTHROPIC_API_KEY or _model_mode() != "real":
        return []
    return [
        task
        for task in _DEFAULTS
        if (name := fallback_model_name_for(task, model_name_for(task)))
        and provider_for_model(name) == "anthropic"
    ]


# ── #354 root-cause fix: loop-scoped provider, resolved at READ time ───────
#
# Every agent is built ONCE, at import time, from `Agent(model=model_for(task),
# ...)` — so whatever `Model` instance `model_for`/`provider_model` hand back is
# shared across every later `.run()` call for that agent's whole process
# lifetime, across every concurrent request. Until this fix, that model
# wrapped ONE module-level `GoogleProvider` singleton, and `GoogleProvider.
# __init__` eagerly builds an `httpx.AsyncClient` whose connection pool binds
# internal asyncio primitives (locks, etc.) to whichever event loop is running
# the first time a request actually goes out over it.
#
# `run_agent_sync` (`agents/_run.py`, `asyncio.run`) drives agents on a BRAND
# NEW throwaway loop per call, closed on return — and, identically, so does any
# test that calls `asyncio.run()` more than once against the same shared agent
# in one process (e.g. `tests/test_ocr_pipeline.py::test_agent_parse` then
# the `parsed_assignments` fixture feeding `test_save_to_db`, #436). Reusing
# the singleton's client after its original loop closes trips
# `RuntimeError: Event loop is closed` on the very next call through it —
# every SECOND real call, alternating forever.
#
# A prior attempt (#358, never merged) fixed this by sweeping every
# `run_agent_sync` call SITE to pass a `model=` override built on a fresh
# provider. That requires every current AND future caller to remember the
# override — `agents/ocr_vision.py` already needed its own ad hoc copy of the
# same idea for the one path #358 didn't wait for (OCR page transcription),
# and `test_save_to_db`'s failure shows a caller (`calendar_service`'s
# syllabus-extraction agent) that wasn't even on #358's sweep list. The issue
# itself flagged this as "the tactical sweep", with "make the shared provider
# loop-safe" as the strategic fix.
#
# FIX-ROUND-1 CORRECTION (PR review finding, concurrency bug): the first
# version of `_LoopSafeGoogleModel` resolved the right provider under a lock
# in `_bind_to_current_loop()`, but then handed it off through a single
# shared MUTABLE `self._provider` attribute — and `self` is itself a
# module-level singleton shared by every concurrent call to the agent it
# backs. `GoogleModel._generate_content` reads `self.client` (→
# `self._provider.client`) only AFTER an `await` (`self._build_content_and_
# config(...)`); in that window, a DIFFERENT thread running a DIFFERENT event
# loop — exactly what happens under concurrent requests, since every
# sync-`def` route drives `run_agent_sync` on a fresh thread + throwaway
# loop, and `gemini_vision_backend._run_from_anywhere` does the same for OCR
# — could call its OWN `_bind_to_current_loop()` and overwrite that same
# shared attribute. The first call would then resume and read a provider
# bound to someone ELSE's — possibly already-closed — loop: a deterministic
# every-second-call flake turned into a probabilistic, load-dependent one,
# not fixed. Confirmed empirically: 6 threads × 20 sequential `asyncio.run`
# calls against one shared instance, with an `asyncio.sleep` standing in for
# the real await gap, produced 95/120 mismatches between the provider bound
# for a call and the one actually read back.
#
# The fix below removes the hand-off entirely — there is no longer any
# instance attribute that one thread resolves and a later expression, on
# a possibly-different thread, trusts is still current. `self._provider` (the
# base `GoogleModel`/`Model` attribute) is now a FIXED TEMPLATE: constructed
# once, in `__init__`, and never reassigned afterward. It backs only the
# handful of reads that are genuinely loop-INDEPENDENT — `system`/`base_url`,
# and the bare `.name`/`.base_url` pydantic-ai's own inherited `count_tokens`/
# usage-metadata code reads directly off `self._provider` — which are
# identical no matter which provider instance answers them, because every
# provider this module ever constructs (`_new_provider()`) is built with the
# exact same arguments (deterministic given the API key). This module does
# NOT override `system`/`base_url`; they stay on the inherited GoogleModel
# implementation, reading the fixed template, by this explicit design choice.
#
# The ONE read that IS loop-affine — `.client`, the actual `google.genai.
# Client` that makes real HTTP requests — is overridden below as a PROPERTY
# that resolves `asyncio.get_running_loop()` → the loop-keyed cache FRESH, AT
# THE MOMENT OF EVERY ACCESS, and returns immediately: no `await`, no
# instance-attribute write, nothing for a concurrent thread to race against
# in between "resolve" and "use". Every inherited method (`request`,
# `count_tokens`, `request_stream`, `_generate_content`, ...) reads
# `self.client` through ordinary Python attribute lookup, so this one
# override covers every one of them automatically — none of `request`/
# `count_tokens`/`request_stream` need to be (and are no longer) overridden
# themselves. Because there is no shared pointer left to go stale, correctness
# no longer depends on timing: whichever thread/loop happens to be running
# when `.client` is evaluated gets exactly (and only) the provider that
# belongs to it, cached per-loop in a `WeakKeyDictionary` keyed by the loop
# object itself so entries vanish on their own once a throwaway loop is
# garbage-collected (no unbounded growth over a long process's lifetime of
# `run_agent_sync` calls). The one persistent loop that matters most —
# FastAPI's per-process async loop, shared by every `async def` route handler
# for the app's whole lifetime — still gets the same connection-pooling
# benefit the old singleton gave it, since its cache entry is looked up (not
# rebuilt) on every subsequent call. No call site — present or future — has
# to know event loops (or threads) exist.
#
# PROVIDER SWAP (ADR 0030): the same loop affinity holds for the Anthropic SDK —
# `AsyncAnthropic` wraps its own `httpx.AsyncClient` — so the mechanism lives
# in `_LoopSafeProviderMixin` and both concrete models (`_LoopSafeGoogleModel`,
# `_LoopSafeAnthropicModel`) inherit it. Each subclass names only how to build
# a fresh provider; `AnthropicModel.client`, like `GoogleModel.client`, is a
# plain read of `self._provider.client`, so the one property override covers
# every inherited request path on both.
class _LoopSafeProviderMixin:
    """`.client` resolves the provider bound to the CURRENTLY RUNNING event
    loop at every access, instead of caching one on `self`. See the
    module-level comment above for why (#354/#436, and the fix-round-1
    correction to this class's first version, which cached a shared
    `self._provider` pointer and raced under concurrent requests).

    Mix in BEFORE the concrete pydantic-ai model so this `client` property
    wins the MRO, and call `_init_loop_safety()` after the model's own
    `__init__` (whose `provider=` becomes the fixed template)."""

    _provider: Any

    def _new_loop_provider(self) -> Any:  # pragma: no cover - abstract
        raise NotImplementedError

    def _init_loop_safety(self) -> None:
        self._loop_providers: "weakref.WeakKeyDictionary[Any, Any]" = (
            weakref.WeakKeyDictionary()
        )
        self._loop_providers_lock = threading.Lock()

    def _provider_for_current_loop(self) -> Any:
        """The provider bound to whichever event loop is running RIGHT NOW,
        creating one on first use. Deliberately never cached anywhere on
        `self` — every caller (`client`, `__aenter__`, `__aexit__`) calls
        this at the exact point of use, so the result can never go stale by
        the time it's read. Caching it into an instance attribute between
        "resolve" and "use" is exactly the fix-round-1 bug this replaces."""
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            # No running loop — a plain sync caller inspecting `.client`
            # outside any asyncio context (e.g. a test). Nothing can race
            # this: with no loop, there is no concurrent request in flight
            # to collide with. The fixed template is a safe, deterministic
            # fallback.
            return self._provider
        with self._loop_providers_lock:
            provider = self._loop_providers.get(loop)
            if provider is None:
                provider = self._new_loop_provider()
                self._loop_providers[loop] = provider
            return provider

    @property
    def client(self):
        return self._provider_for_current_loop().client

    async def __aenter__(self):
        provider = self._provider_for_current_loop()
        await provider.__aenter__()
        return self

    async def __aexit__(self, exc_type, exc_val, exc_tb):
        provider = self._provider_for_current_loop()
        await provider.__aexit__(exc_type, exc_val, exc_tb)


# ── #119: retries, timeouts, circuit breaker, cross-provider fallback ──────
#
# Every real model (`provider_model` builds only `_LoopSafe*` instances, and
# `model_for` only calls it in real mode) carries `_ResilientModelMixin`, so
# the agents, the per-request fast/smart overrides and the health probe all
# get it with no call-site change, and function mode never meets it. The
# primitives (classification, backoff, breaker, flag read) live in
# `agents/_resilience.py`; this mixin wires them around pydantic-ai's
# `request` / `request_stream`.
#
# Why a mixin and not pydantic-ai's FallbackModel/WrapperModel: every real
# model stays the concrete `AnthropicModel`/`GoogleModel` it was (callers and
# tests check `isinstance`, read `.settings`, `.client`), and with the flag off
# the request that reaches the SDK is byte-for-byte the pre-#119 request plus
# a `timeout`.
#
# What makes the fallback correct: a request handed to the FALLBACK must be
# prepared by the fallback's profile, not ours — Claude's preparation resolves
# native JSON output and drops the output tools, which Gemini cannot run
# alongside function tools (and Gemini's forces a `tool_choice` Claude 5.x
# refuses). The agent graph hands `request`/`request_stream` UNPREPARED
# parameters (each concrete model prepares inside its own `request`; logfire's
# `instrument_pydantic_ai()` is a capability that passes the unprepared
# request context to the handler too — only `pydantic_ai.direct` wraps in
# InstrumentedModel, which prepares first, and nothing here uses it), so the
# fallback gets them as they came. `test_llm_resilience.py::test_the_fallback_
# gets_its_own_preparation_not_claudes` pins this, instrumented and not. The
# agent DOES merge `self.settings` (Anthropic effort/max_tokens, or Gemini's
# flashcard settings) into every request's settings, so the fallback gets
# them stripped back off (`_resilience.settings_without`) and adds its own
# bottom layer in its own `request`.


class _ResilientModelMixin:
    """Retries + timeouts + breaker (+ flag-gated fallback) around a real
    model's `request`/`request_stream`. Mix in FIRST; call
    `_init_resilience()` after the model's own `__init__`."""

    settings: Any
    model_name: str
    _res_task: AgentTask | None

    def _init_resilience(
        self, *, provider: str, task: AgentTask | None, allow_fallback: bool
    ) -> None:
        self._res_provider = provider
        self._res_task = task
        # The health probe has no task, so no fallback: it must report the
        # real provider, not a stand-in.
        self._res_allow_fallback = allow_fallback and task is not None
        # Only a task's PRIMARY model checks the per-user budget: a fallback
        # model is the same run, and the health probe is no student's work —
        # exactly the models allowed a fallback, so one expression for both.
        self._res_budgeted = self._res_allow_fallback
        self._res_fallback: Any = None
        self._res_fallback_built = False
        self._res_fallback_lock = threading.Lock()

    def _with_timeout(self, model_settings):
        """Add this slot's HTTP timeout unless the agent or run set one
        (`agents/ocr_vision.py` pins its own)."""
        if model_settings and "timeout" in model_settings:
            return model_settings
        seconds = timeout_for(self._res_task)
        if self._res_provider == "anthropic":
            timeout: Any = httpx.Timeout(seconds, connect=_CONNECT_TIMEOUT_S)
        else:
            timeout = seconds  # GoogleModel accepts only a number
        return {**(model_settings or {}), "timeout": timeout}

    def _site(self, model_settings=None) -> _resilience.CallSite:
        # A Gemini Flex request (A23, background check-item drafting) feeds its
        # own breaker: its expected throttling must not fail the standard tier.
        tier = (model_settings or {}).get("service_tier")
        flex = self._res_provider == "google" and tier == "flex"
        return _resilience.CallSite(
            self._res_provider, self.model_name, self._res_task, tier="flex" if flex else None
        )

    # -- fallback ---------------------------------------------------------

    def _fallback_model(self) -> Any:
        with self._res_fallback_lock:
            if not self._res_fallback_built:
                self._res_fallback_built = True
                try:
                    self._res_fallback = _build_fallback_model(self._res_task, self.model_name)
                except Exception:
                    _logger.error(
                        "llm fallback for task=%s could not be built; none will be used",
                        self._res_task, exc_info=True,
                    )
            return self._res_fallback

    async def _fallback_for(self, exc: BaseException) -> Any:
        """The model to retry on, or None (not eligible / flag off / none)."""
        if not self._res_allow_fallback or not _resilience.fallback_eligible(exc):
            return None
        if not await _resilience.fallback_enabled():
            return None
        fallback = self._fallback_model()
        if fallback is not None:
            _logger.warning(
                "llm fallback: task=%s %s/%s -> %s after %s",
                self._res_task, self._res_provider, self.model_name,
                fallback.model_name, _resilience.describe(exc),
            )
        return fallback

    def _fallback_settings(self, model_settings):
        return _resilience.settings_without(model_settings, self.settings)

    async def _check_budget(self, messages) -> None:
        """#119: refuse a run's FIRST request for a student past today's
        AI spend budget (`services/llm_budget.py`; flag `llm_budget`)."""
        if self._res_budgeted:
            from services import llm_budget

            await llm_budget.check_before_request(messages)

    # -- requests ---------------------------------------------------------

    async def request(self, messages, model_settings, model_request_parameters):
        await self._check_budget(messages)
        send = super().request  # type: ignore[misc]
        single = _resilience.single_attempt(model_settings)
        model_settings = _resilience.without_single_attempt(model_settings)
        settings = self._with_timeout(model_settings)
        try:
            return await _resilience.call_with_retries(
                self._site(model_settings),
                lambda: send(messages, settings, model_request_parameters),
                deadline_s=deadline_for(self._res_task, model_settings) + _DEADLINE_SLACK_S,
                attempts=1 if single else _resilience.RETRY_ATTEMPTS,
            )
        except Exception as exc:
            fallback = None if single else await self._fallback_for(exc)
            if fallback is None:
                raise
            try:
                return await fallback.request(
                    fallback.prepare_messages(messages),
                    self._fallback_settings(model_settings),
                    model_request_parameters,
                )
            except Exception as fb_exc:  # noqa: BLE001 - the primary LLM error is what the caller gets; any fallback failure is logged
                _logger.warning(
                    "llm fallback failed too: task=%s %s (%s); raising the primary error",
                    self._res_task, fallback.model_name, _resilience.describe(fb_exc),
                )
                raise exc from None

    @asynccontextmanager
    async def request_stream(
        self, messages, model_settings, model_request_parameters, run_context=None
    ):
        await self._check_budget(messages)
        open_stream = super().request_stream  # type: ignore[misc]
        single = _resilience.single_attempt(model_settings)
        model_settings = _resilience.without_single_attempt(model_settings)
        settings = self._with_timeout(model_settings)
        async with AsyncExitStack() as stack:

            async def _open():
                # Retried only while OPENING (up to the first chunk): once a
                # chunk has reached the caller a retry would duplicate text.
                return await stack.enter_async_context(
                    open_stream(messages, settings, model_request_parameters, run_context)
                )

            try:
                # Streams get no total deadline — only time-to-first-chunk
                # here, and the HTTP read timeout between chunks after it.
                stream = await _resilience.call_with_retries(
                    self._site(model_settings), _open, deadline_s=deadline_for(self._res_task, model_settings),
                    attempts=1 if single else _resilience.RETRY_ATTEMPTS,
                )
            except Exception as exc:
                fallback = None if single else await self._fallback_for(exc)
                if fallback is None:
                    raise
                try:
                    stream = await stack.enter_async_context(
                        fallback.request_stream(
                            fallback.prepare_messages(messages),
                            self._fallback_settings(model_settings),
                            model_request_parameters,
                            run_context,
                        )
                    )
                except Exception as fb_exc:  # noqa: BLE001 - the primary LLM error is what the caller gets; any fallback failure is logged
                    _logger.warning(
                        "llm fallback failed too: task=%s %s (%s); raising the primary error",
                        self._res_task, fallback.model_name, _resilience.describe(fb_exc),
                    )
                    raise exc from None
            # A failure AFTER the first chunk is neither retried (it would
            # duplicate text) nor seen here: pydantic-ai consumes the stream
            # from another task, so it surfaces to the caller, not into this
            # context. The breaker learns from stream OPENS only.
            yield stream


def _build_fallback_model(task: AgentTask | None, primary_name: str) -> Any:
    """The fallback for `task` (None when it has none). It is resilient
    itself — retries, timeouts and its own provider's breaker — but never
    falls back again. Module-level so tests can substitute a stand-in."""
    if task is None:
        return None
    name = fallback_model_name_for(task, primary_name)
    if not name:
        return None
    return provider_model(name, task=task, fallback=False)


class _LoopSafeGoogleModel(_ResilientModelMixin, _LoopSafeProviderMixin, GoogleModel):
    """A `GoogleModel` with a per-event-loop provider (see the mixin) and
    #119's resilience (see `_ResilientModelMixin`)."""

    def __init__(
        self,
        model_name: str,
        *,
        settings: GoogleModelSettings | None = None,
        task: AgentTask | None = None,
        fallback: bool = True,
    ) -> None:
        # `provider=` here becomes a fixed TEMPLATE (see module comment) —
        # constructed once, never reassigned, read only for loop-independent
        # metadata. It must NEVER be read for `.client` — that's what the
        # mixin's property override is for.
        super().__init__(model_name, provider=_new_provider(), settings=settings)
        self._init_loop_safety()
        self._init_resilience(provider="google", task=task, allow_fallback=fallback)

    def _new_loop_provider(self) -> GoogleProvider:
        # Module-level lookup at call time, so a test that patches
        # `_providers._new_provider` after construction still takes effect.
        return _new_provider()


class _LoopSafeAnthropicModel(_ResilientModelMixin, _LoopSafeProviderMixin, AnthropicModel):
    """An `AnthropicModel` with a per-event-loop provider (see the mixin),
    the Claude 5.x profile from `_anthropic_profile`, and #119's resilience
    (see `_ResilientModelMixin`)."""

    def __init__(
        self,
        model_name: str,
        *,
        settings: AnthropicModelSettings | None = None,
        task: AgentTask | None = None,
        fallback: bool = True,
    ) -> None:
        super().__init__(
            model_name,
            provider=_new_anthropic_provider(),
            profile=_anthropic_profile(model_name),
            settings=settings,
        )
        self._init_loop_safety()
        self._init_resilience(provider="anthropic", task=task, allow_fallback=fallback)

    def _new_loop_provider(self) -> AnthropicProvider:
        return _new_anthropic_provider()

    # The key guard rides the two request paths (`.run` and the SSE tutor's
    # streamed run). This is not the loop-safety story above, which still
    # needs no `request` override; see `_require_anthropic_key`.
    async def request(self, messages, model_settings, model_request_parameters):
        _require_anthropic_key(self.model_name)
        return await super().request(messages, model_settings, model_request_parameters)

    @asynccontextmanager
    async def request_stream(
        self, messages, model_settings, model_request_parameters, run_context=None
    ):
        _require_anthropic_key(self.model_name)
        async with super().request_stream(
            messages, model_settings, model_request_parameters, run_context
        ) as response:
            yield response

    def prepare_request(self, model_settings, model_request_parameters):
        # Resolve the 'auto' output mode to the profile default BEFORE
        # AnthropicModel.prepare_request runs. pydantic-ai 1.107 only marks a
        # native output schema strict (→ `additionalProperties: false`,
        # unsupported constraints moved into descriptions) when the mode is
        # ALREADY 'native' on entry; a profile-default 'native' is resolved
        # later, in the base class, so the schema went out non-strict and
        # Claude 400'd every structured call ("additionalProperties must be
        # explicitly set to false"). Explicit `NativeOutput(...)` never hit
        # this, which is why upstream only exercises it through our profile.
        return super().prepare_request(
            model_settings,
            model_request_parameters.with_default_output_mode(
                self.profile.default_structured_output_mode
            ),
        )


# ── Test seam: SAPLING_MODEL_MODE (#391) ───────────────────────────────────
#
# `model_for` is the single construction point for every agent's model, so it
# is the only place a deterministic model can be swapped in without stubbing
# whole agent objects (which leaves the real prompt/tool/output wiring
# untested). Modes:
#
#   real     — the slot's provider model (Anthropic or Google, by model name).
#              The production default; an unset/empty var is real, so nothing
#              about the deployed path or the hermetic unit lane changes.
#   function — pydantic-ai FunctionModel, driven by a per-task handler a test
#              registers via `register_function_handler`. Scripted tool calls
#              run through the REAL tool registration, arg-schema validation,
#              and retry loop.
#   cassette — record/replay from tests/evals. Reserved here (issue #391 scope)
#              but not yet built; raises rather than silently falling through.
#
# Why this sits ABOVE the transport guard (#379): a FunctionModel never builds a
# provider request, so a function-mode run touches neither patched transport
# (google-genai's `BaseApiClient`, anthropic's `AsyncAPIClient`/`SyncAPIClient`)
# and needs no hermetic-guard exemption. If a change ever makes
# function mode reach the transport, `test_function_mode_rides_above_transport_
# guard` fails — that is the design invariant, not an accident.

# task -> handler(messages, info) -> ModelResponse. Consulted ONLY in function
# mode (off by default), so it can never affect production or the default lane.
FunctionModelHandler = Callable[
    ["list[ModelMessage]", "AgentInfo"], "ModelResponse"
]
_FUNCTION_HANDLERS: dict[str, FunctionModelHandler] = {}

# Streamed-replay pacing (#356). 0 = off: text parts replay as one whole
# delta each, exactly the pre-pacing behavior. When a handlers module opts
# in (set_function_stream_delay_ms), _stream_dispatch re-chunks text into
# _FUNCTION_STREAM_CHUNK_CHARS-sized deltas with this delay between them, so
# browser journeys have a real mid-stream window to act in (Stop a turn,
# switch sessions). Only the streamed lane paces; the JSON lane and the
# joined stream text stay byte-identical to the handler's constant.
_FUNCTION_STREAM_DELAY_MS = 0.0
_FUNCTION_STREAM_CHUNK_CHARS = 24


def set_function_stream_delay_ms(ms: float) -> None:
    """Opt the function-mode STREAMED replay into pacing (see the comment on
    _FUNCTION_STREAM_DELAY_MS above). Called by boot-time handler modules
    (agents/function_handlers_e2e.py) rather than wired to another lane env
    var; `clear_function_handlers()` resets it so in-process tests always
    start unpaced."""
    global _FUNCTION_STREAM_DELAY_MS
    _FUNCTION_STREAM_DELAY_MS = max(0.0, float(ms))


def function_stream_delay_ms() -> float:
    """Public read of the streamed-replay pacing knob (tests pin it)."""
    return _FUNCTION_STREAM_DELAY_MS


class UnregisteredHandlerError(LookupError):
    """Raised by the function-mode dispatch when a task has no registered
    handler (see `_function_model_for`). A dedicated subclass — rather than a
    bare `LookupError` — lets callers that need to distinguish "seam is
    misconfigured for this task" from any other `LookupError`-family bug
    (a stray `KeyError`/`IndexError` deep in agent/response handling) catch
    precisely this one instead of the whole builtin hierarchy (#446 PR
    review: routes/graph.py used to catch bare `LookupError`, which silently
    downgraded unrelated KeyError/IndexError bugs to a 502 instead of letting
    them surface as the generic 500). Keeping `LookupError` as the base class
    preserves any existing code that already catches the builtin type."""


# ── Mode immutability (#771) ───────────────────────────────────────────────
#
# Agents capture their model at IMPORT (`Agent(model=model_for(task))`), while
# the gates (`model_mode()`: RAG embeddings, the index sweeper, PostHog,
# events, decisions, the tutor/quiz stream paths) are asked per call. If
# SAPLING_MODEL_MODE changed at runtime the two would disagree — agents still
# on FunctionModel while the embed gate went real, or the reverse. So the
# app's lifespan calls `freeze_model_mode()` FIRST, before anything starts:
# from then on every reader gets the boot value, and a later env change is
# ignored (with one warning). Before the freeze — scripts, the unit lane,
# which drives the mode per test via setenv — the env is read per call,
# exactly as before; the seam's semantics do not change, only when they
# can change.
_logger = logging.getLogger(__name__)
_FROZEN_MODE: str | None = None
#: The mode the first `model_for` call saw — i.e. what the import-time agents
#: were built under. The freeze compares against it.
_BUILT_UNDER: str | None = None
_drift_warned = False


def _env_model_mode() -> str:
    """SAPLING_MODEL_MODE as the environment says it now. Unset/blank → 'real'.
    Normalized for stray case/whitespace so a CI or shell-exported value
    isn't brittle."""
    return (os.getenv("SAPLING_MODEL_MODE") or "real").strip().lower()


def _model_mode() -> str:
    """The active model mode: the boot value once frozen, else the env."""
    global _drift_warned
    frozen = _FROZEN_MODE
    if frozen is None:
        return _env_model_mode()
    if not _drift_warned and _env_model_mode() != frozen:
        _drift_warned = True
        _logger.warning(
            "SAPLING_MODEL_MODE changed to %r after boot; ignored — this process "
            "stays in %r mode (frozen at startup, #771). Restart to change it.",
            _env_model_mode(), frozen,
        )
    return frozen


def freeze_model_mode() -> str:
    """Latch the model mode for the life of this process (main.py's lifespan,
    before anything starts). Idempotent; returns the frozen mode. Logs an
    error if the import-time agents were built under a different mode — that
    process is already split-brained and should be restarted."""
    global _FROZEN_MODE
    if _FROZEN_MODE is None:
        _FROZEN_MODE = _env_model_mode()
        if _BUILT_UNDER is not None and _BUILT_UNDER != _FROZEN_MODE:
            _logger.error(
                "agents were built under SAPLING_MODEL_MODE=%r but the process "
                "boots in %r; the env changed between import and startup",
                _BUILT_UNDER, _FROZEN_MODE,
            )
    return _FROZEN_MODE


def _unfreeze_model_mode_for_tests() -> None:
    """Test-only: drop the latch so the next test's env is read again."""
    global _FROZEN_MODE, _drift_warned
    _FROZEN_MODE = None
    _drift_warned = False


def model_mode() -> str:
    """Public read of the active SAPLING_MODEL_MODE, for call sites outside
    `agents/` that need to gate on the same seam but don't want a `Model`.

    `_model_mode` stays private to this module for `model_for`'s internal
    dispatch. This is the one sanctioned way a non-agent module reaches the
    seam: `services/rag_service.py` builds a raw `google.genai.Client` for
    embeddings (predating #391), so it gates on `model_mode() == "real"`
    rather than importing the private name across a package boundary (#439).
    Callers of rag_service — `routes/documents.py`'s indexing among them —
    inherit that gate rather than repeating it (#628).
    """
    return _model_mode()


def register_function_handler(task: AgentTask, handler: FunctionModelHandler) -> None:
    """Register the FunctionModel handler for a task (function mode only).

    The handler has pydantic-ai's FunctionModel signature: it receives the
    request messages and an `AgentInfo` (carrying the agent's registered tools
    and output tools) and returns a `ModelResponse`. Tests use this to script
    tool calls / final output for a specific agent.
    """
    _FUNCTION_HANDLERS[task] = handler


def clear_function_handlers() -> None:
    """Drop all registered handlers and reset the streamed-replay pacing
    knob. Tests call this around each case so process-global registrations
    (and a handlers module's pacing opt-in) never leak between them."""
    global _FUNCTION_STREAM_DELAY_MS
    _FUNCTION_HANDLERS.clear()
    _FUNCTION_STREAM_DELAY_MS = 0.0


# ── Boot-time handler registration for out-of-process runs (#392) ──────────
#
# `register_function_handler` covers in-process tests, but the E2E browser lane
# boots the backend as a separate uvicorn process (`SAPLING_MODEL_MODE=function
# make e2e-up`) where no pytest fixture can reach the registry. ADR 0019
# anticipated this: full-journey lanes "must set SAPLING_MODEL_MODE=function at
# process start ... then register per-task handlers". SAPLING_FUNCTION_HANDLERS
# names a module (e.g. `agents.function_handlers_e2e`) whose import registers
# handlers. It is consulted lazily, once, and ONLY on a dispatch miss — so the
# normal (hermetic) pytest lane, which registers explicitly and does not set
# the var, is unchanged, and a test that forgot to register a handler still
# gets the loud LookupError. (The seam's own tests DO set the var, resetting
# the latch around each case.)

_ENV_HANDLERS_LOADED = False


def _load_env_handlers_module() -> None:
    """Import the SAPLING_FUNCTION_HANDLERS module (once per process).

    A bad module path raises ImportError loudly at EVERY dispatch, not just
    the first — a broken E2E boot must fail the run, never silently fall
    through to LookupError with the wrong story. That is why the latch is
    set only after a successful import (or when there is nothing to load):
    latching before the import would permanently cache the failure as
    "loaded" and downgrade every later dispatch to the generic LookupError.
    """
    global _ENV_HANDLERS_LOADED
    if _ENV_HANDLERS_LOADED:
        return
    module = (os.getenv("SAPLING_FUNCTION_HANDLERS") or "").strip()
    if module:
        importlib.import_module(module)  # raises before the latch on failure
    _ENV_HANDLERS_LOADED = True


def _function_model_for(task: AgentTask) -> "Model":
    """Build a FunctionModel that dispatches to the task's registered handler at
    run time. The lookup is deferred to the call (not capture time) so a handler
    registered after the agent was imported still takes effect."""
    import json

    from pydantic_ai.models.function import DeltaThinkingPart, DeltaToolCall, FunctionModel

    def _resolve_handler() -> FunctionModelHandler:
        handler = _FUNCTION_HANDLERS.get(task)
        if handler is None:
            # Out-of-process runs (E2E uvicorn) register via the env-named
            # module; loaded lazily on the first miss, no-op when unset.
            _load_env_handlers_module()
            handler = _FUNCTION_HANDLERS.get(task)
        if handler is None:
            raise UnregisteredHandlerError(
                f"SAPLING_MODEL_MODE=function but no handler is registered for "
                f"task {task!r}. Call agents._providers.register_function_handler("
                f"{task!r}, ...) before running the agent (or point "
                f"SAPLING_FUNCTION_HANDLERS at a module that does)."
            )
        return handler

    def _dispatch(messages, info):
        return _resolve_handler()(messages, info)

    async def _stream_dispatch(messages, info):
        # Streamed runs (`agent.run_stream_events`, the SSE tutor routes) reuse
        # the SAME registered handler rather than a parallel stream registry:
        # the handler's ModelResponse is replayed as a stream — each text part
        # as one delta, each thinking part as a DeltaThinkingPart, each tool
        # call as a DeltaToolCall — so a task's handler
        # constants stay byte-identical between the JSON and streamed lanes
        # (spec assertions compare against the same E2E_* constants either way).
        #
        # Pacing (#356): when set_function_stream_delay_ms opted this process
        # in, text is re-chunked into small deltas with a sleep between them —
        # a real mid-stream window for browser journeys. The delay is read
        # AFTER _resolve_handler(), which is what imports a boot-time handlers
        # module that sets the knob, so the very first paced stream paces.
        response = _resolve_handler()(messages, info)
        delay_s = _FUNCTION_STREAM_DELAY_MS / 1000.0
        emitted_text = False
        for index, part in enumerate(response.parts):
            kind = getattr(part, "part_kind", "")
            if kind == "text":
                # `part_kind` is the dispatch (a handler may yield any part
                # pydantic-ai knows); the cast is what tells pyright which
                # member of the ModelResponsePart union this branch holds.
                text = cast("TextPart", part)
                if not text.content:
                    continue
                if delay_s > 0:
                    chunks = [
                        text.content[i : i + _FUNCTION_STREAM_CHUNK_CHARS]
                        for i in range(0, len(text.content), _FUNCTION_STREAM_CHUNK_CHARS)
                    ]
                else:
                    chunks = [text.content]
                for chunk in chunks:
                    if emitted_text and delay_s > 0:
                        await asyncio.sleep(delay_s)
                    emitted_text = True
                    yield chunk
            elif kind == "thinking":
                # The activity trail's reasoning (services/tutor_activity.py):
                # one delta, then (paced) a pause, so it takes visible time.
                yield {index: DeltaThinkingPart(content=getattr(part, "content", None))}
                if delay_s > 0:
                    await asyncio.sleep(delay_s)
            elif kind == "tool-call":
                call = cast("ToolCallPart", part)
                args = call.args
                json_args = args if isinstance(args, str) else json.dumps(args or {})
                yield {
                    index: DeltaToolCall(
                        name=call.tool_name,
                        json_args=json_args,
                        tool_call_id=call.tool_call_id,
                    )
                }

    return FunctionModel(
        _dispatch, stream_function=_stream_dispatch, model_name=f"function:{task}"
    )


ProviderName = Literal["anthropic", "google"]


def _bare_model_name(name: str) -> str:
    """Drop an optional `provider:` qualifier (`anthropic:claude-haiku-5-5`)."""
    return name.rsplit(":", 1)[-1].strip()


def provider_for_model(name: str) -> ProviderName:
    """Which provider serves a model name: `claude-*` → anthropic,
    `gemini-*` → google. Anything else is a config error and raises — a typo'd
    SAPLING_MODEL_* must fail loudly, not silently route to some default."""
    bare = _bare_model_name(name)
    if bare.startswith("claude-"):
        return "anthropic"
    if bare.startswith("gemini-"):
        return "google"
    raise ValueError(
        f"cannot infer the provider for model {name!r}: expected a 'claude-*' "
        f"(Anthropic) or 'gemini-*' (Google) model name."
    )


def api_key_env_for_model(name: str) -> str:
    """The env var holding the key `name`'s provider needs — for callers that
    check a key is configured before a billable call (the OCR vision backend,
    the offline benchmarks, the opt-in live tests). One rule, here."""
    return "ANTHROPIC_API_KEY" if provider_for_model(name) == "anthropic" else "GEMINI_API_KEY"


def model_name_for(task: AgentTask) -> str:
    """The model *name* configured for a task, without building a Model.

    The ADR-0008 resolution rule in one place: per-task
    SAPLING_MODEL_<TASK_UPPER> override first, else the per-task default.
    `model_for` uses it in real mode; callers that need the name as data (the
    OCR cache key keys on it, because a different model transcribes a scan
    differently) use it directly rather than reaching for a parallel env knob.

    Deliberately does NOT dispatch on SAPLING_MODEL_MODE: this is a total,
    never-raising read of configuration, safe to call on paths (cache keys)
    where a config-mode error must not become a request failure.
    """
    return os.getenv(f"SAPLING_MODEL_{task.upper()}") or _DEFAULTS[task]


#: The Claude request ceiling every claude-* slot carries (thinking included);
#: public so a per-run setting that must REPLACE a Gemini-sized cap can restate it.
ANTHROPIC_MAX_TOKENS = _ANTHROPIC_MAX_TOKENS


def slot_provider(task: AgentTask) -> ProviderName:
    """The provider a slot resolves to now (its SAPLING_MODEL_* override, else its
    default). A config read like `model_name_for`; it never builds a Model."""
    return provider_for_model(model_name_for(task))


def settings_for_slot(task: AgentTask, *, google: Any, anthropic: Any) -> Any:
    """Agent- or run-level settings shaped for the provider `task` serves on.

    The knobs do not translate (see the per-task settings above): a Gemini
    thinking BUDGET is a 400 on Claude 5.x, the Gemini Flex `service_tier` is
    not an Anthropic tier, and a Gemini-sized `max_tokens` truncates a Claude
    reply, whose adaptive thinking counts against it. A slot that sets any of
    these states both shapes here, so flipping its model between providers is
    a configuration change, not a code change. Either shape may be None."""
    return anthropic if slot_provider(task) == "anthropic" else google


def provider_model(
    name: str, *, task: AgentTask | None = None, fallback: bool = True
) -> "Model":
    """A real, loop-safe model for a bare model name, on the provider the name
    implies, carrying `task`'s per-provider default settings when given, and
    #119's retries/timeouts/breaker — plus, for a `task`, the flag-gated
    cross-provider fallback unless `fallback=False` (a fallback model itself).

    Bypasses the per-task `_DEFAULTS`/env-override resolution `model_for`
    does — it is the per-request override path (the tutor/quiz fast/smart
    preference, the health probe) — and, like those callers always did,
    does NOT consult SAPLING_MODEL_MODE: callers gate on `model_mode()`
    first (#391/#392).
    """
    bare = _bare_model_name(name)
    if provider_for_model(bare) == "anthropic":
        return _LoopSafeAnthropicModel(
            bare, settings=_anthropic_settings_for(task), task=task, fallback=fallback
        )
    return _LoopSafeGoogleModel(
        bare, settings=_google_settings_for(task), task=task, fallback=fallback
    )


#: Room for every slot's model plus the per-request fast/smart overrides; an
#: evicted model is only rebuilt on its next call (a memory bound, not policy).
_SHARED_MODELS_MAX = 64


@functools.lru_cache(maxsize=_SHARED_MODELS_MAX)
def override_model(name: str, task: AgentTask) -> "Model":
    """`provider_model(name, task=task)`, built once per process and shared.

    Every real model a caller gets comes from here: the per-request fast/smart
    override (routes/learn.py, routes/quiz.py) and `model_for` (#866 Z17).
    The browser sends a pref on EVERY tutor turn, and the loop tutor's tier,
    the grader's second opinion and the quiz's item checks resolve their slot
    per RUN; a fresh model each time meant fresh provider httpx pools (a TLS
    handshake per turn) that were never closed. Safe to share for the same
    reason the import-time agents always shared theirs: the loop-safe mixin
    resolves a per-event-loop provider at every `.client` read, and nothing
    mutates a built Model. Deterministic in (name, task) — the env read happens
    in the caller — and `clear_override_model_cache()` is the invalidation
    hook (#98).
    """
    return provider_model(name, task=task)


def clear_override_model_cache() -> None:
    override_model.cache_clear()


def unevaluated_reason(task: str, model: str) -> str | None:
    """Why `model` on evidence slot `task` is outside its evaluated set
    (PENDING_CLAUDE_EVAL or NOT_EVALUATED), or None — evaluated, or not an
    evidence slot. A pending slot on any claude-* model is unevaluated even if
    its set ever named one: it leaves the pending set when its eval passes."""
    if task not in EVALUATED_MODELS:
        return None
    # The membership check above is the proof: callers pass any string.
    slot = cast(AgentTask, task)
    bare = _bare_model_name(model)
    try:
        anthropic = provider_for_model(bare) == "anthropic"
    except ValueError:
        anthropic = False  # an unknown name is outside every set
    if slot in LOOP_SLOTS_PENDING_CLAUDE_EVAL and anthropic:
        return PENDING_CLAUDE_EVAL
    return None if bare in EVALUATED_MODELS[slot] else NOT_EVALUATED


def _emit_system_event(event_type: str, payload: dict) -> None:
    """One category-`system` event (a fact about this process, never a
    student's activity). Imported here, at call time: this module is below
    every service. Never raises."""
    try:
        from services.events_service import SYSTEM_CATEGORY, log_event

        log_event(event_type, category=SYSTEM_CATEGORY, payload=payload)
    except Exception:  # pragma: no cover - log_event itself never raises  # noqa: BLE001
        _logger.debug("%s not emitted", event_type, exc_info=True)


def note_slot_model(task: str, model: str) -> str | None:
    """The A128 guard where a slot's model is resolved: when evidence slot
    `task` runs `model` outside its evaluated set, ONE WARNING and ONE
    `system.unevaluated_slot` event per process per (slot, model). Returns
    the reason (or None). Warn only — never blocks, never raises."""
    try:
        reason = unevaluated_reason(task, model)
        if reason is None:
            return None
        bare = _bare_model_name(model)
        with _slot_guard_lock:
            if (task, bare) in _slot_warned:
                return reason
            _slot_warned.add((task, bare))
        _logger.warning(
            "evidence slot %r runs %r, outside its evaluated models %s (%s; spec §13 "
            "A128). Its quality gates were not recorded on this model — run the "
            "slot's evals (A111 (d)) before relying on its evidence.",
            # a reason was returned, so `task` is one of EVALUATED_MODELS' slots
            task, bare, sorted(EVALUATED_MODELS[cast(AgentTask, task)]), reason,
        )
        _emit_system_event(
            "system.unevaluated_slot", {"slot": task, "model": bare, "reason": reason}
        )
        return reason
    except Exception:  # noqa: BLE001 - the A128 evidence-slot guard never fails a slot resolution
        _logger.debug("evidence-slot guard failed for %r", task, exc_info=True)
        return None


def unevaluated_slots() -> list[dict]:
    """Every evidence slot whose configured model (its SAPLING_MODEL_* override,
    else its default) is outside its evaluated set now: [{slot, model, reason}].
    A configuration read; it never builds a Model."""
    out = []
    for task in EVIDENCE_SLOTS:
        model = _bare_model_name(model_name_for(task))
        reason = unevaluated_reason(task, model)
        if reason is not None:
            out.append({"slot": task, "model": model, "reason": reason})
    return out


def slot_independence_violations() -> list[dict]:
    """The INDEPENDENT_SLOTS pairs that resolve to the SAME model now:
    [{slot, model, independent_of, rule}]."""
    out = []
    for task, other, rule in INDEPENDENT_SLOTS:
        model = _bare_model_name(model_name_for(task))
        if model == _bare_model_name(model_name_for(other)):
            out.append({"slot": task, "model": model, "independent_of": other, "rule": rule})
    return out


def slot_warnings() -> list[dict]:
    """The active A128 warnings, for the admin learning-loop panel: each
    unevaluated evidence slot (`kind: "unevaluated"`) and each independence
    violation (`kind: "not_independent"`). [] outside real model mode, where
    no configured model runs (the FunctionModel seam stands in for all)."""
    if model_mode() != "real":
        return []
    return [{"kind": "unevaluated", **w} for w in unevaluated_slots()] + [
        {"kind": "not_independent", **v} for v in slot_independence_violations()
    ]


def check_slot_guards() -> list[dict]:
    """The boot check (main.py's lifespan, real mode only): every evidence
    slot's resolved model through `note_slot_model`, then every independence
    violation — an ERROR and one `system.slot_not_independent` event per
    process each. Warn only (spec §13 A128): grading runs on, and the A22
    rules it weakens are the admin panel's to show. Never raises; returns the
    active warnings."""
    if model_mode() != "real":
        return []
    try:
        for task in EVIDENCE_SLOTS:
            note_slot_model(task, model_name_for(task))
        for v in slot_independence_violations():
            key = (v["slot"], v["model"], v["independent_of"])
            with _slot_guard_lock:
                if key in _independence_warned:
                    continue
                _independence_warned.add(key)
            _logger.error(
                "slot %r resolves to %r, the same model as %r: its verdicts are not "
                "independent (spec §13 %s; %s). Point SAPLING_MODEL_%s at another model.",
                v["slot"], v["model"], v["independent_of"], v["rule"],
                "the grader's second opinion runs on a different model" if v["rule"] == "A22"
                else "the key solve must not run on the drafter's model",
                v["slot"].upper(),
            )
            _emit_system_event(
                "system.slot_not_independent",
                {"slot": v["slot"], "model": v["model"], "independent_of": v["independent_of"]},
            )
        return slot_warnings()
    except Exception:  # noqa: BLE001 - a boot-time guard that cannot run reports nothing rather than refusing boot
        _logger.warning("the evidence-slot guard could not run at boot", exc_info=True)
        return []


def reset_slot_guard_for_tests(*, after_boot: bool = False) -> None:
    """Test-only: forget which slots were already warned about. With
    `after_boot`, start from the state production reaches once the lifespan's
    `check_slot_guards()` has run: every evidence slot whose DEFAULT is
    unevaluated (the loop slots pending their Claude eval) is already warned,
    so only a slot a test flips to another unevaluated model warns again."""
    with _slot_guard_lock:
        _slot_warned.clear()
        _independence_warned.clear()
        if after_boot:
            for task in EVIDENCE_SLOTS:
                bare = _bare_model_name(_DEFAULTS[task])
                if unevaluated_reason(task, bare) is not None:
                    _slot_warned.add((task, bare))


def model_for(task: AgentTask) -> "Model":
    """Return the configured model for a given pipeline task.

    Dispatches on SAPLING_MODEL_MODE (default 'real'). In real mode, reads the
    per-task SAPLING_MODEL_<TASK_UPPER> override first (ADR 0008), else the
    per-task default, and returns a loop-safe Anthropic or Google model
    (#354/#436 — see `_LoopSafeProviderMixin`) for whichever provider that
    name implies (ADR 0030), so the caller never has to think about which
    event loop it ends up running on. In function mode, returns a
    FunctionModel (see the seam notes above). An evidence slot resolved to a
    model outside its evaluated set is reported once (`note_slot_model`, A128).

    A real model is built ONCE per (resolved name, task) and shared
    (`override_model`, #866 Z17): the import-time agents and every per-run
    caller (the loop tutor's tier, the grader's second opinion, the quiz's
    item checks) reuse its per-loop provider pools instead of opening a new
    TLS connection, and leaking its pools, on every run. An env flip resolves
    another name, so another model.
    """
    global _BUILT_UNDER
    mode = _model_mode()
    if _BUILT_UNDER is None:
        _BUILT_UNDER = mode
    if mode == "real":
        name = model_name_for(task)
        note_slot_model(task, name)
        return override_model(name, task)
    if mode == "function":
        return _function_model_for(task)
    if mode == "cassette":
        raise NotImplementedError(
            "SAPLING_MODEL_MODE=cassette (record/replay from tests/evals) is "
            "reserved by #391 but not yet implemented; use 'function' for "
            "deterministic agent tests or 'real' for live calls."
        )
    raise ValueError(
        f"unknown SAPLING_MODEL_MODE={mode!r}; expected one of 'real', "
        f"'function', 'cassette'. An unrecognized mode is a config error, not a "
        f"silent fall-through to real (which would bill a live provider)."
    )
