"""Each model slot's request timeout. Read through `_providers.timeout_for`."""
from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from agents._providers import AgentTask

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
    "document_notes": 180.0,
    "document_notes_chat": 180.0,
    # Streamed in the SSE routes: the read (inter-chunk) bound.
    "chat_tutor": 180.0,
    # Latency-sensitive, short output.
    "decision": 60.0,
    # Read before a chat turn's reply: a short choice, never a long wait.
    "artifact_request": 60.0,
}
