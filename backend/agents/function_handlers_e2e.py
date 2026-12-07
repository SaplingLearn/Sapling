"""Deterministic FunctionModel handlers for the E2E browser lane (#392).

Importing this module registers per-task handlers on the #391 seam. It is
loaded ONLY when the backend boots with both

    SAPLING_MODEL_MODE=function
    SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e

(see `_providers._load_env_handlers_module`). Production and the normal
(hermetic) pytest lane never import it: the env vars are unset there, and
pytest registers its own scripted handlers explicitly per test. The seam's
own tests (`tests/test_e2e_function_handlers.py`) are the one exception —
they set the vars deliberately to exercise this module.

Design constraints for every handler in this file:

- **Fixed output.** Replies are constants the Playwright specs assert on
  verbatim (rendered in the UI and decrypted out of the database). Echoing
  request content back would couple the constant to route-side prompt
  assembly (RAG prefixes, constraint suffixes) — keep it fixed.
- **No tool calls.** Scripted tool calls belong in the pytest seam tests
  (`tests/test_model_mode_seam.py`), where the side effects are spied. A
  browser journey wants zero model-driven writes beyond what the route
  itself persists, so `graph_update` / `mastery_changes` stay empty.

Journeys for other tasks (quiz, notes, documents) should append their
handlers here rather than growing parallel modules.
"""

from __future__ import annotations

import json
import re

from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart

from agents._decision_fixtures import DECISION_ANSWERS
from agents._providers import (
    FunctionModelHandler,
    register_function_handler,
    set_function_stream_delay_ms,
)
from agents.study_guide import BLOCK_REWRITE_MARKER

# Streamed-replay pacing (#356): re-chunk streamed text into small deltas with
# 150ms between them, giving the mid-stream journeys (Stop a turn, switch
# sessions while streaming — frontend/e2e/streaming.spec.ts) a real window to
# act in. Import-time is the right moment: this module only loads in the E2E
# lane, and the seam reads the knob after resolving the handler, so even the
# first stream paces. Replies are unchanged byte-for-byte — pacing only slices
# HOW the same constant streams. The seam tests' clear_function_handlers()
# resets the knob, so in-process pytest runs stay unpaced.
set_function_stream_delay_ms(150)

# Asserted verbatim by frontend/e2e/tutor.spec.ts (rendered reply + decrypted
# messages.content readback). Keep the two literals in sync.
E2E_TUTOR_REPLY = (
    "[e2e-function-model] Deterministic tutor reply: every recursive function "
    "needs a base case so it can stop calling itself."
)

# Slow lane for mid-stream journeys (#356). A tutor message carrying the
# trigger substring streams this LONG reply instead — ~1000 chars ≈ 40+ paced
# chunks ≈ a 6-second window to press Stop or switch sessions inside.
# Asserted verbatim by frontend/e2e/streaming.spec.ts (including the final
# sentence as the completion sentinel). Keep the literals in sync.
E2E_SLOW_STREAM_TRIGGER = "E2E_SLOW_STREAM"
E2E_TUTOR_SLOW_REPLY = (
    "[e2e-function-model] Deterministic SLOW tutor reply for mid-stream "
    "journeys. Recursion solves a problem by reducing it to a smaller copy "
    "of itself, and every recursive function needs two ingredients: a base "
    "case that stops the descent, and a recursive step that makes real "
    "progress toward that base case on every call. Picture the call stack "
    "as a tower of postponed promises: each frame waits for the smaller "
    "problem beneath it to resolve before it can finish its own work. When "
    "the base case finally answers, the tower unwinds in reverse order and "
    "every waiting frame completes with the value it was promised. If the "
    "recursive step ever fails to shrink the problem, the tower grows "
    "without bound until the runtime refuses to add another frame and the "
    "program crashes with a stack overflow. That is the whole discipline in "
    "one sentence: shrink toward a base case you are certain to reach. This "
    "is the final sentence of the slow deterministic reply."
)


def _last_user_prompt_text(messages) -> str:
    """The most recent user-prompt text in a pydantic-ai message history.

    Used only for trigger sniffing, so it is deliberately tolerant: content
    may be a plain string or a sequence mixing strings with binary parts
    (pydantic-ai allows both); non-string members are ignored."""
    for message in reversed(messages):
        for part in reversed(getattr(message, "parts", None) or []):
            if getattr(part, "part_kind", "") != "user-prompt":
                continue
            content = getattr(part, "content", "")
            if isinstance(content, str):
                return content
            try:
                return " ".join(c for c in content if isinstance(c, str))
            except TypeError:
                return ""
    return ""


def _chat_tutor_handler(messages, info) -> ModelResponse:
    if E2E_SLOW_STREAM_TRIGGER in _last_user_prompt_text(messages):
        return ModelResponse(parts=[TextPart(content=E2E_TUTOR_SLOW_REPLY)])
    return ModelResponse(parts=[TextPart(content=E2E_TUTOR_REPLY)])


register_function_handler("chat_tutor", _chat_tutor_handler)


# ── Quiz (#393) ────────────────────────────────────────────────────────────
#
# Fixed three-question quiz. The correct options sit at indexes 1, 2, 0;
# routes/quiz.py assigns wire labels in options order, so the correct labels
# are B, C, A. frontend/e2e/quiz.spec.ts clicks exactly that sequence and
# backend/tests/test_e2e_function_handlers.py pins it — KEEP ALL THREE IN
# SYNC (E2E_QUIZ_CORRECT_LABELS is that contract, exported like
# E2E_TUTOR_REPLY above). The count deliberately ignores the requested
# num_questions: the route stores whatever the agent returns, and a fixed
# count keeps the journey's mastery math (3 correct × +0.03 = +0.09)
# byte-stable across runs. The `concept` field is fixed too (the route
# derives mastery from the DB node it looked up, never from this field).
#
# The single ToolCallPart below is the agent's OUTPUT tool (the structured
# Quiz result) — not a function tool, so the no-tool-calls constraint above
# holds. `quiz_context` stays deliberately unregistered: submit_quiz updates
# it in a BackgroundTask wrapped in `except Exception: pass`, so an
# unscripted handler fails fast with no post-response DB write racing the
# next test's truncate + re-seed.
#
# A quiz over several concepts (spec 8.7, services/quiz/multi.py) gets the
# same three questions, each tagged with a requested concept in turn: the
# first, the second, then the third (or the first again when only two were
# asked for). The ids are read back off the `- concept_node_id=<id>: '<name>'`
# lines `multi.routing_clause` writes, so every tag is one the route accepts.
# With concepts A and B that is A, B, A: answering all three correctly moves A
# by 2 × +0.03 and B by 1 × +0.03.

E2E_QUIZ_CORRECT_LABELS = ("B", "C", "A")

_TARGET_CONCEPT_LINE = re.compile(r"^- concept_node_id=(\S+?): '", re.MULTILINE)

_E2E_QUIZ_QUESTIONS = [
    {
        "question": f"E2E deterministic question {n}: which option is marked correct?",
        "type": "multiple_choice",
        "difficulty": "medium",
        "options": [f"Q{n} option A", f"Q{n} option B", f"Q{n} option C", f"Q{n} option D"],
        "correct_answer": f"Q{n} option {label}",
        "explanation": f"Scripted E2E fixture: option {label} is the marked answer for question {n}.",
        "concept": "Recursion",
    }
    for n, label in zip((1, 2, 3), E2E_QUIZ_CORRECT_LABELS)
]


def _quiz_handler(messages, info) -> ModelResponse:
    prompt = "\n".join(
        part.content for message in messages for part in message.parts
        if getattr(part, "part_kind", None) == "user-prompt" and isinstance(part.content, str)
    )
    requested = re.search(r"question_format: (short_answer|numeric|symbolic|mixed)\.", prompt)
    questions = _E2E_QUIZ_QUESTIONS
    if requested:
        formats = ["short_answer", "numeric", "symbolic"] if requested[1] == "mixed" else [requested[1]] * 3
        answers = {"short_answer": "base case", "numeric": "0.5", "symbolic": "2x+2"}
        questions = [{
            "question": f"E2E written question {n}: enter the {kind} fixture answer.",
            "type": kind, "difficulty": "medium", "options": [],
            "correct_answer": answers[kind],
            "accepted_answers": ["termination condition"] if kind == "short_answer" else [],
            "explanation": "Scripted written-answer fixture.", "concept": "Recursion",
        } for n, kind in enumerate(formats, 1)]
    concept_ids = _TARGET_CONCEPT_LINE.findall(prompt)
    if concept_ids:
        questions = [
            {**question, "concept_node_id": concept_ids[i % len(concept_ids)]}
            for i, question in enumerate(questions)
        ]
    return ModelResponse(
        parts=[
            ToolCallPart(
                tool_name=info.output_tools[0].name,
                args={"questions": questions},
            )
        ]
    )


register_function_handler("quiz", _quiz_handler)


# ── Document upload pipeline (#387) ─────────────────────────────────────────
#
# The SSE /api/documents/upload journey runs: classifier → (summary ∥
# concepts) → graph merge → persist. The classifier is scripted as a
# NON-syllabus category so syllabus extraction never runs and no assignment
# side effects fire. `course_summary` covers the post-roll
# update_course_context task so it completes through the real agent instead
# of its template fallback.
#
# These agents have structured `output_type`s, so each handler emits its
# fixed payload through the agent's OUTPUT tool (`info.output_tools[0]`) —
# the same channel a Gemini structured response uses, validated by the real
# output schema. That stays within this module's no-tool-calls constraint:
# no *function* tools are invoked and the model drives zero writes; the
# route itself performs the graph merge and persistence.

E2E_DOC_CATEGORY = "lecture_notes"
# #630: the handler must answer the shareability field too. Lecture notes are
# the course's material, so this keeps the lane's uploads SHARED — which is what
# the pre-#630 lane did, so no spec assertion moves. (Nothing is actually
# indexed in function mode: embedding is disabled below the seam per #439.)
E2E_DOC_SHAREABILITY = "course_material"
E2E_DOC_HEADLINE = "Deterministic E2E lecture notes on gradient descent."
# Asserted (as a substring, rendered + decrypted-readback) by
# frontend/e2e/upload.spec.ts. Keep the literals in sync.
E2E_DOC_ABSTRACT = (
    "These lecture notes introduce gradient descent as an iterative "
    "optimization procedure. They define the loss surface, derive the "
    "parameter update rule, and discuss how the learning rate governs "
    "convergence. The treatment is deterministic fixture content for the "
    "E2E upload journey."
)
E2E_DOC_KEY_POINTS = [
    "Gradient descent iteratively steps against the gradient of the loss.",
    "The learning rate controls the size of each update step.",
    "Convergence behavior depends on the shape of the loss surface.",
]
E2E_DOC_CONCEPTS = [
    ("Gradient Descent", "Iterative optimization that steps against the loss gradient.", 0.9),
    ("Learning Rate", "Step-size hyperparameter governing each descent update.", 0.7),
]


def _structured_output(args: dict) -> FunctionModelHandler:
    """Handler emitting `args` through the agent's registered output tool, so
    the REAL output schema validates the payload before the agent returns."""

    def handler(messages, info) -> ModelResponse:
        return ModelResponse(
            parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=args)]
        )

    return handler


register_function_handler(
    "classifier",
    _structured_output({
        "category": E2E_DOC_CATEGORY,
        "is_syllabus": False,
        "confidence": 0.95,
        "shareability": E2E_DOC_SHAREABILITY,
        "rationale": "Scripted E2E classification: narrative notes, no schedule.",
    }),
)
register_function_handler(
    "summary",
    _structured_output({
        "headline": E2E_DOC_HEADLINE,
        "abstract": E2E_DOC_ABSTRACT,
        "key_points": E2E_DOC_KEY_POINTS,
    }),
)
register_function_handler(
    "concepts",
    _structured_output({
        "concepts": [
            {"name": name, "description": desc, "importance": imp}
            for name, desc, imp in E2E_DOC_CONCEPTS
        ],
    }),
)
register_function_handler(
    "course_summary",
    _structured_output({
        "summary": (
            "Scripted E2E course summary: the class is progressing "
            "steadily; review the struggling concepts listed above."
        ),
    }),
)


# ── Concept description (#446) ──────────────────────────────────────────────
#
# `POST /api/graph/{user}/concept-description` (routes/graph.py) runs
# concept_describe_agent, a tool-less agent with a structured
# `ConceptDescription` output (a single `description` field — see
# agents/concept_describe.py). Request-path, not a post-response
# BackgroundTask, so registering it is safe (unlike `quiz_context`, which
# stays deliberately unregistered — see the quiz section above).

# Asserted verbatim by frontend/e2e/tutor.spec.ts (rendered concept-blurb
# text). Keep the two literals in sync.
E2E_CONCEPT_DESCRIPTION = (
    "[e2e-function-model] Deterministic concept blurb: recursion is when a "
    "function calls itself on a smaller version of the same problem."
)

register_function_handler(
    "concept_describe",
    _structured_output({"description": E2E_CONCEPT_DESCRIPTION}),
)


# ── Concept scan (#151b) ────────────────────────────────────────────────────
#
# routes/documents.py's POST /doc/{id}/scan-concepts and
# /course/{id}/scan-concepts run concept_scan_agent — tool-less, structured
# `NewConcepts` output (names only, max 15 — see agents/concept_scan.py).
# Request-path: the route drives the agent via run_agent_sync and performs
# the graph write itself, so registering it is correct (the concept_describe
# reasoning; quiz_context stays deliberately unregistered — see the quiz
# section above). Unregistered, function mode's dispatch raised
# UnregisteredHandlerError, which the route's best-effort degrade (#151b)
# masked as an empty scan — hiding real scan coverage from the browser lane.
#
# Constants continue the upload fixture's gradient-descent theme so a scan
# after the scripted upload reads coherently in the UI. Backend contract
# test: tests/test_e2e_function_handlers.py. Keep them in sync.

E2E_SCAN_NEW_CONCEPTS = ["Momentum Optimization", "Convex Loss Surfaces"]

register_function_handler(
    "concept_scan",
    _structured_output({"concepts": E2E_SCAN_NEW_CONCEPTS}),
)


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


# ── Typed decision seam / tutor router (#640, ADR 0027) ─────────────────────
#
# services/decisions.py runs the `decision` agent on the FunctionModel whenever
# SAPLING_MODEL_MODE=function and the `decision_router` flag is on (any on
# variant runs the `function` backend there; scripts/e2e-up.sh switches the
# flag on for the lane), and the observe-only tutor router
# (services/tutor_router.py) calls it once per student chat turn. Request-path (scheduled from the chat routes on the
# request's own loop, not a post-response BackgroundTask), so it is registered
# — unregistered, every tutor turn would log a handled
# UnregisteredHandlerError and emit an all-defaults decision.
#
# Fixed answers for the router's five keys, every one ABOVE the default
# confidence floor so the lane exercises the "answer applied" path rather than
# the defaults path. They are deliberately the answers the router's safe
# defaults would give anyway (retrieve, no rewrite, not graded, not an
# injection) plus a complexity — and nothing acts on them (observe-only), so
# no journey's visible behaviour depends on them. Emitted through the agent's
# OUTPUT tool, validated by the real DecisionOutput schema. Pinned by
# tests/test_e2e_function_handlers.py; keep in sync.

# The constant lives in the side-effect-free agents/_decision_fixtures.py so
# the showcase module can register the SAME answers without importing this one.
# The E2E_* alias is kept on purpose: this module's constants are the names
# specs and tests/test_e2e_function_handlers.py pin (the "byte-match to an
# E2E_* constant" tell in CLAUDE.md).
E2E_DECISION_ANSWERS = DECISION_ANSWERS

register_function_handler(
    "decision", _structured_output({"answers": E2E_DECISION_ANSWERS})
)


def _topic_checklist_handler(messages, info) -> ModelResponse:
    # Fixed course-fixture topics, with evidence IDs taken from the request so
    # the production reference validator is exercised rather than bypassed.
    payload = json.loads(_last_user_prompt_text(messages))
    topics = []
    for name in ("Recursion", "Variables and Types"):
        source = next((s for s in payload["sources"] if s["text"] == name), None)
        if source:
            topics.append({"name": name, "description": f"Study {name.lower()} using your course materials.",
                           "importance": 0.9, "source_ids": [source["id"]]})
    return _structured_output({"topics": topics})(messages, info)


register_function_handler("topic_checklist", _topic_checklist_handler)


# ── Study guide (redesign) ──────────────────────────────────────────────────
#
# services/study_guides runs three agents on the one `study_guide` task, all on
# the request path (the generate stream and the block regenerate route), so
# one handler answers all three:
#   study_guide_outline_agent (structured) -> E2E_STUDY_GUIDE_OUTLINE
#   study_guide_section_agent (text)       -> E2E_STUDY_GUIDE_SECTION_TEXT
#   study_guide_block_agent   (text)       -> a block of the type it was given
# The two text agents are told apart by BLOCK_REWRITE_MARKER, which only the
# block agent's user message carries. The block to rewrite follows it.
#
# The outline's concepts are graph nodes the rich seed gives rich-user-active
# in CS101 (db/seed_local_rich.py), one struggling, one learning and one
# mastered, so the reader's weighting and its collapsed mastered section both
# show. Every section gets the same body: the server assigns the item ids, so
# they still differ per section. The body parses with no rejected block
# (tests/test_e2e_function_handlers.py pins that), so generation never calls
# the block agent; the check's correct option is "b". No `mistakes` block (it
# has to cite quiz history the lane's student may not have) and no `chart`.

E2E_STUDY_GUIDE_OUTLINE = {
    "title": "Recursion and what it builds on",
    "deck": "Three sections written from your own course material.",
    "takeaways": [
        "Every recursive function needs a base case so it can stop calling itself.",
        "Control flow decides which statement runs next.",
        "A variable is a name bound to a value of one type.",
    ],
    "sections": [
        {
            "title": "Recursion",
            "concept": "Recursion",
            "one_line": "A recursive function solves a problem by calling itself on a smaller copy of it.",
            "keep_id": None,
        },
        {
            "title": "Control flow",
            "concept": "Control Flow",
            "one_line": "Conditions and loops decide which statement runs next.",
            "keep_id": None,
        },
        {
            "title": "Variables and types",
            "concept": "Variables and Types",
            "one_line": "A variable is a name bound to a value, and the value has a type.",
            "keep_id": None,
        },
    ],
}

_E2E_STUDY_GUIDE_BLOCKS = {
    "formula": {
        "type": "formula",
        "name": "Factorial, defined recursively",
        "latex": "n! = n \\cdot (n-1)!",
        "spoken": "n factorial equals n times the factorial of n minus one.",
        "source": "S1",
    },
    "worked_example": {
        "type": "worked_example",
        "title": "Trace factorial(3)",
        "problem": (
            "factorial(n) returns 1 when n is 1, and n times factorial(n - 1) "
            "otherwise. Trace factorial(3)."
        ),
        "steps": [
            {
                "title": "Go down to the base case",
                "math": "factorial(3) -> factorial(2) -> factorial(1)",
                "why": "Each call waits on a smaller one until the input is 1.",
            },
            {
                "title": "Answer the base case",
                "math": "factorial(1) = 1",
                "why": "The base case returns without another call.",
            },
            {
                "title": "Multiply back up",
                "math": "2 times 1 = 2, then 3 times 2 = 6",
                "why": "Each waiting call finishes with the value it was waiting for.",
            },
        ],
    },
    "comparison": {
        "type": "comparison",
        "title": "Recursion and loops",
        "columns": ["Recursion", "Loop"],
        "rows": [
            {
                "label": "Repeats by",
                "cells": ["Calling itself", "Running its body again"],
                "emphasis": False,
            },
            {
                "label": "Stops when",
                "cells": ["The base case is reached", "The condition turns false"],
                "emphasis": True,
            },
        ],
    },
    "key_terms": {
        "type": "key_terms",
        "title": "New in this section",
        "terms": [
            {"term": "Base case", "definition": "The input a recursive function answers directly."},
            {"term": "Recursive step", "definition": "The call a function makes to itself on a smaller input."},
            {"term": "Call stack", "definition": "The calls that are still waiting on a smaller call."},
        ],
    },
    "concept_map": {
        "type": "concept_map",
        "title": "How these ideas build",
        "nodes": [
            {"concept": "Variables and Types", "step": "Foundations"},
            {"concept": "Control Flow", "step": "Next"},
            {"concept": "Recursion", "step": "Then"},
        ],
    },
    "check": {
        "type": "check",
        "question": (
            "factorial(n) returns 1 when n is 1, and n times factorial(n - 1) "
            "otherwise. What does factorial(3) return?"
        ),
        "options": [
            {"id": "a", "text": "3"},
            {"id": "b", "text": "6"},
            {"id": "c", "text": "9"},
        ],
        "correct_id": "b",
        "explain_correct": "factorial(3) is 3 times factorial(2), which is 2 times factorial(1), which is 1. That makes 6.",
        "explain_incorrect": "Write one line per call until you reach the base case, then multiply back up.",
        "concept": "Recursion",
    },
}


def _fenced(block: dict) -> str:
    return f"```block\n{json.dumps(block)}\n```"


E2E_STUDY_GUIDE_SECTION_TEXT = "\n\n".join([
    "A recursive function solves a problem by calling itself on a smaller copy "
    "of the same problem. Every one needs a **base case**: an input it answers "
    "directly, without another call [S1].",
    "The **recursive step** is the other half. It has to move the input toward "
    "the base case on every call, or the calls never stop.",
    ">> A recursive function calls itself on a smaller input until it reaches "
    "a base case it can answer directly.",
    _fenced(_E2E_STUDY_GUIDE_BLOCKS["formula"]),
    _fenced(_E2E_STUDY_GUIDE_BLOCKS["worked_example"]),
    "On an exam you are usually asked to trace the calls, not to define "
    "recursion. Write one line per call and stop at the base case.",
    _fenced(_E2E_STUDY_GUIDE_BLOCKS["comparison"]),
    _fenced(_E2E_STUDY_GUIDE_BLOCKS["key_terms"]),
    _fenced(_E2E_STUDY_GUIDE_BLOCKS["concept_map"]),
    _fenced(_E2E_STUDY_GUIDE_BLOCKS["check"]),
])

# The rewritten key terms: a title and terms that differ from the section
# body's, so the journey that regenerates the section's key terms sees the
# block change (it asserts this title).
E2E_STUDY_GUIDE_BLOCK_TEXT = _fenced({
    "type": "key_terms",
    "title": "Key terms, rewritten",
    "terms": [
        {"term": "Base case", "definition": "The smallest input, answered without another call."},
        {"term": "Stack overflow", "definition": "What happens when the calls never reach a base case."},
    ],
})

_E2E_BLOCK_TYPE = re.compile(r'"type"\s*:\s*"(\w+)"')


def _rewritten_block(block_type: str | None) -> str:
    """The reply to a rewrite of one block. The route only accepts a block of
    the type it asked for, so every type the section body has gets itself
    back, marked in its title. A check is never regenerated, and the body has
    no chart or mistakes block: those, like a type that cannot be read, get
    the key terms."""
    block = _E2E_STUDY_GUIDE_BLOCKS.get(block_type)
    if block is None or block_type in ("key_terms", "check"):
        return E2E_STUDY_GUIDE_BLOCK_TEXT
    name = "name" if "name" in block else "title"
    return _fenced({**block, name: f"{block[name]}, rewritten"})


def _study_guide_handler(messages, info) -> ModelResponse:
    if info.output_tools:
        # The outline is the task's only structured agent.
        return _structured_output(E2E_STUDY_GUIDE_OUTLINE)(messages, info)
    _, marker, block = _last_user_prompt_text(messages).partition(BLOCK_REWRITE_MARKER)
    if not marker:
        return ModelResponse(parts=[TextPart(content=E2E_STUDY_GUIDE_SECTION_TEXT)])
    # Read as text: a rejected block need not be JSON.
    found = _E2E_BLOCK_TYPE.search(block)
    return ModelResponse(parts=[TextPart(content=_rewritten_block(found and found.group(1)))])


register_function_handler("study_guide", _study_guide_handler)


# ── Graph Mode bridges (build spec 8.5) ─────────────────────────────────────
#
# The `graph.bridges.refresh` job (services/graph_mode/jobs.py) runs
# concept_bridges_agent once per pair of the student's courses: tool-less,
# structured `ConceptBridges` output. It is a queue job, not a post-response
# BackgroundTask of the API: with E2E_WORKER=1 (a live worker, `jobs_queue`
# on) it runs in the worker process, which boots this same module. Left
# unregistered, every refresh there would raise UnregisteredHandlerError and
# be retried until the queue gave up on it.
#
# The answer is fixed in everything but the two names. The caller keeps a pair
# only when both names are EXACTLY concepts of the two courses it sent
# (services/graph_mode/bridges.py::resolve_pairs), so constant names would
# resolve against one seed and no other. The handler therefore takes the first
# concept listed for each course from the request (the same reason the
# topic_checklist handler reads its source ids from it) and pairs them, with a
# constant `why` and `strength`. Pinned by tests/test_e2e_function_handlers.py;
# keep the constants in sync.

E2E_BRIDGE_WHY = (
    "Both are the same idea met in two courses: deterministic E2E bridge."
)
E2E_BRIDGE_STRENGTH = 0.8

_E2E_ENVELOPE_OPEN = "[BEGIN UNTRUSTED CONTENT"


def _concept_bridges_handler(messages, info) -> ModelResponse:
    firsts = []
    for block in _last_user_prompt_text(messages).split(_E2E_ENVELOPE_OPEN)[1:]:
        name = next(
            (line[2:] for line in block.splitlines() if line.startswith("- ")), None
        )
        if name:
            firsts.append(name)
    pairs = []
    if len(firsts) == 2:
        pairs.append({
            "a": firsts[0],
            "b": firsts[1],
            "why": E2E_BRIDGE_WHY,
            "strength": E2E_BRIDGE_STRENGTH,
        })
    return _structured_output({"pairs": pairs})(messages, info)


register_function_handler("concept_bridges", _concept_bridges_handler)
