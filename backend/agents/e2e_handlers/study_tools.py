"""The E2E flashcard handler and the notetaker agent actions (F5a).
"""

from __future__ import annotations

from pydantic_ai.messages import (
    ModelResponse,
    TextPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _structured_output

# ── Flashcards ──────────────────────────────────────────────────────────────
#
# ONE agent (agents/flashcard.py, task "flashcard", output `Flashcards`: a list
# of {front, back}) serves every flashcard model call, all of them request-path
# (the route awaits the agent and answers with its cards):
#   POST /api/flashcards/generate         (stores the cards; the Flashcards page
#                                          calls it on arriving with `start=1`)
#   POST /api/flashcards/import/generate  (cards for review)
#   POST /api/flashcards/import/cleanup   (the "cleaned" deck)
#   POST /api/flashcards/import/cloze     (cloze cards)
#   POST /api/flashcards/import/parse     with source `ocr` (cards off a photo)
# Unregistered, function mode's dispatch raised UnregisteredHandlerError and
# each of those answered 502.
#
# Fixed output, like every handler here: the same three cards whatever was
# asked for (the requested count, the topic and the task are ignored), so a
# journey asserts these strings and a deck's size is always 3 per model call.
# Backend contract test: tests/test_e2e_function_handlers.py. Keep in sync.

E2E_FLASHCARDS = [
    {
        "front": "[e2e-function-model] What must every recursive function have?",
        "back": "A base case that stops the recursion.",
    },
    {
        "front": "[e2e-function-model] What does the recursive step do?",
        "back": "It calls the function on a smaller version of the same problem.",
    },
    {
        "front": "[e2e-function-model] What happens without a base case?",
        "back": "The calls never stop, and the call stack overflows.",
    },
]

register_function_handler("flashcard", _structured_output({"cards": E2E_FLASHCARDS}))


# ── Notetaker agent actions (F5a) ───────────────────────────────────────────
#
# routes/notes.py runs three request-path notetaker actions the browser awaits
# and renders:
#   POST /api/notes/{id}/summarize        → note_summary  (structured)
#   POST /api/notes/{id}/extract-concepts → note_concepts (structured)
#   POST /api/notes/{id}/chat             → note_chat      (plain text)
# None were registered here before, so function mode's dispatch raised
# UnregisteredHandlerError and each route 500'd. All three are request-path
# (the route awaits the agent and returns its output to the user), never a
# post-response BackgroundTask, so registering them is correct — the same
# reason concept_describe above is registered but quiz_context is not.
#
# note_summary/note_concepts have structured `output_type`s (NoteSummary /
# NoteConcepts), so each emits its fixed payload through the agent's OUTPUT
# tool via `_structured_output` — validated by the real output schema.
# note_chat returns plain `str`, so it emits a text ModelResponse like
# `_chat_tutor_handler`. note_chat carries function tools (read_active_note,
# search_course_materials, apply_graph_update), but the scripted text reply
# invokes none of them, holding this module's no-tool-calls / zero
# model-driven-writes constraint.

# NoteSummary.summary — a faithful 2–4 sentence Markdown summary.
E2E_NOTE_SUMMARY = (
    "[e2e-function-model] Deterministic note summary: the note captures "
    "recursion as a function that calls itself on a smaller subproblem, and "
    "flags the base case as the student's open question."
)
# NoteConcepts.concepts — Title-Case names (0–15) merged into the graph.
E2E_NOTE_CONCEPTS = ["Recursion", "Base Case"]
# note_chat plain-text reply, rendered in the notetaker's sidecar chat panel.
E2E_NOTE_CHAT_REPLY = (
    "[e2e-function-model] Deterministic note-chat reply: your note's base "
    "case is what stops the recursion from calling itself forever."
)


def _note_chat_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=E2E_NOTE_CHAT_REPLY)])


register_function_handler(
    "note_summary", _structured_output({"summary": E2E_NOTE_SUMMARY})
)
register_function_handler(
    "note_concepts", _structured_output({"concepts": E2E_NOTE_CONCEPTS})
)
register_function_handler("note_chat", _note_chat_handler)
