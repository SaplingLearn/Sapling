"""The E2E handlers for the Library's per-document notes: generating them and
asking Clov about them.
"""

from __future__ import annotations

from pydantic_ai.messages import ModelResponse, TextPart

from agents._providers import register_function_handler

# ── The Library's per-document notes (agents/document_notes.py) ─────────────
#
# Both are free-text agents, so they answer with a TextPart rather than an
# output tool. The body is the editor's own block markup, so the lane exercises
# the round-trip (`lib/notes/blocks.ts`) rather than a bare paragraph.
E2E_DOCUMENT_NOTES = (
    "<p>These notes cover how a determinant measures the signed volume a "
    "matrix scales by, and why a zero determinant means no inverse.</p>"
    "<h2>1. What a Determinant Measures</h2>"
    "<p>The determinant of a square matrix is the factor by which it scales "
    "oriented volume.</p>"
    '<div class="blk" data-blk="qa" data-open="0">'
    '<div class="tg-head"><div class="tg-title">Why does a zero determinant '
    "mean no inverse?</div></div>"
    '<div class="tg-body"><p>It collapses volume to zero, so no map can undo '
    "it.</p></div></div>"
    "<h2>Questions to Review</h2>"
    '<ul class="check"><li data-done="0"><span>Compute a 3x3 determinant by '
    "cofactor expansion.</span></li></ul>"
)
E2E_DOCUMENT_NOTES_REPLY = (
    "The determinant is the factor your matrix scales oriented volume by. "
    "When it is zero the map flattens space, so nothing can invert it."
)

#: To "Correct …": a change to a line of `E2E_DOCUMENT_NOTES`, and a line after it.
E2E_DOCUMENT_NOTES_EDIT = (
    "I made the definition exact and added when it is zero.\n"
    "<<<change\n"
    "The determinant of a square matrix is the factor by which it scales oriented volume.\n"
    "===\n"
    "The determinant of a square matrix is the signed factor by which it scales volume.\n"
    ">>>\n"
    "<<<add\n"
    "The determinant of a square matrix is the factor by which it scales oriented volume.\n"
    "===\n"
    "It is zero when the matrix flattens space.\n"
    ">>>"
)
#: To "Quiz me …": a block.
E2E_DOCUMENT_NOTES_QUIZ = (
    "Try this one before you look.\n"
    "<<<question\nWhat does a negative determinant tell you?\n===\nThe map flips orientation.\n>>>"
)


def _document_notes_handler(messages, info) -> ModelResponse:
    return ModelResponse(parts=[TextPart(content=E2E_DOCUMENT_NOTES)])


def _document_notes_chat_handler(messages, info) -> ModelResponse:
    asked = str(messages[-1].parts[-1].content).rsplit("Student: ", 1)[-1]
    if asked.startswith("Correct"):
        return ModelResponse(parts=[TextPart(content=E2E_DOCUMENT_NOTES_EDIT)])
    if asked.startswith("Quiz me"):
        return ModelResponse(parts=[TextPart(content=E2E_DOCUMENT_NOTES_QUIZ)])
    return ModelResponse(parts=[TextPart(content=E2E_DOCUMENT_NOTES_REPLY)])


register_function_handler("document_notes", _document_notes_handler)
register_function_handler("document_notes_chat", _document_notes_chat_handler)
