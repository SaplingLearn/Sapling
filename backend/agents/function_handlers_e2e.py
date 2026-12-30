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

This module is a facade: the handlers live in `agents/e2e_handlers/`, one module
per feature, and every name they define is importable from here.
"""

# ruff: noqa: E402, F401  (re-exports, after the fresh-import loop below)
from __future__ import annotations

import sys

from agents._providers import set_function_stream_delay_ms

# Importing a handler module is what registers its handlers, and the seam's
# tests drop this module from `sys.modules` and import it again to register
# them afresh. So each import of the facade runs every handler module again.
for _module in (
    "_common", "quiz", "documents", "document_notes", "study_tools", "check_items", "item_checks", "grader",
    "decisions", "loop_tutor", "topic_checklist", "study_guide", "artifacts", "quiz_v2",
):
    sys.modules.pop(f"agents.e2e_handlers.{_module}", None)

# Streamed-replay pacing (#356): re-chunk streamed text into small deltas with
# 150ms between them, giving the mid-stream journeys (Stop a turn, switch
# sessions while streaming — frontend/e2e/streaming.spec.ts) a real window to
# act in. Import-time is the right moment: this module only loads in the E2E
# lane, and the seam reads the knob after resolving the handler, so even the
# first stream paces. Replies are unchanged byte-for-byte — pacing only slices
# HOW the same constant streams. The seam tests' clear_function_handlers()
# resets the knob, so in-process pytest runs stay unpaced.
set_function_stream_delay_ms(150)

from agents.e2e_handlers._common import (
    _last_user_prompt_text,
    _structured_output,
)
from agents.e2e_handlers.quiz import (
    E2E_KIT_SORT_ANSWER,
    E2E_KIT_SORT_EXPLANATION,
    E2E_KIT_SORT_INTERACTION,
    E2E_KIT_SORT_MARKER,
    E2E_KIT_SORT_STEM,
    E2E_PLANNED_EXPLANATION,
    E2E_PLANNED_STEM,
    E2E_PLANNED_WRITTEN_STEM,
    E2E_QUIZ_CORRECT_LABELS,
    E2E_WRITTEN_ACCEPTED,
    E2E_WRITTEN_ANSWERS,
    E2E_WRITTEN_KINDS,
    _E2E_QUIZ_QUESTIONS,
    _E2E_WRITTEN_STEM_RE,
    _PLANNED_CONCEPT_RE,
    _PLANNED_FORMAT_RE,
    _PLANNED_KIT_RE,
    _PLANNED_SLOT_RE,
    _e2e_planned,
    _e2e_written_kind,
    _e2e_written_question,
    _quiz_handler,
)
from agents.e2e_handlers.document_notes import (
    E2E_DOCUMENT_NOTES,
    E2E_DOCUMENT_NOTES_EDIT,
    E2E_DOCUMENT_NOTES_QUIZ,
    E2E_DOCUMENT_NOTES_REPLY,
)
from agents.e2e_handlers.documents import (
    E2E_CONCEPT_DESCRIPTION,
    E2E_DOC_ABSTRACT,
    E2E_DOC_CATEGORY,
    E2E_DOC_CONCEPTS,
    E2E_DOC_HEADLINE,
    E2E_DOC_KEY_POINTS,
    E2E_DOC_PREREQUISITES,
    E2E_DOC_SHAREABILITY,
    E2E_DOC_STUDENT_RATIONALE,
    E2E_DOC_STUDENT_SHAREABILITY,
    E2E_SCAN_NEW_CONCEPTS,
    _E2E_CLASSIFICATION,
    _classifier_handler,
    _student_authored,
)
from agents.e2e_handlers.study_tools import (
    E2E_FLASHCARDS,
    E2E_NOTE_CHAT_REPLY,
    E2E_NOTE_CONCEPTS,
    E2E_NOTE_SUMMARY,
    _note_chat_handler,
)
from agents.e2e_handlers.check_items import (
    E2E_CHECK_ITEMS,
    E2E_CHECK_ITEM_FINAL_ANSWER,
    E2E_CHECK_ITEM_MC_WRONG_KEYS,
    E2E_CHECK_ITEM_MC_WRONG_TEXTS,
    E2E_CHECK_ITEM_OPTIONS,
    E2E_CHECK_ITEM_PROMPT_TEMPLATE,
    E2E_CHECK_ITEM_REFERENCE,
    E2E_CHECK_ITEM_RUBRIC,
    E2E_CHECK_ITEM_SURFACES,
    E2E_CHECK_ITEM_WRONG_KEY,
    E2E_CHECK_ITEM_WRONG_TEXT,
    _COMBINATIONS_HEADER,
    _DERIVED_FIELDS,
    _LIST_LINE_RE,
    _VARIED_DRAFT,
    _check_items_handler,
    _combination_labels,
    _e2e_check_item,
    _e2e_varied,
)
from agents.e2e_handlers.item_checks import (
    E2E_MATCH_WHY,
    E2E_SOLVE_BASIS,
    E2E_VERIFY_ASKS,
    E2E_VERIFY_WHY,
    _ANSWER_LINE_RE,
    _COMPONENT_RE,
    _CONCEPT_LINE_RE,
    _CRITERION_RE,
    _DIAGRAM_SLOT_RE,
    _E2E_CONCEPT_RE,
    _E2E_DRAWN_LABEL_QUESTION,
    _ITEM_HEAD_RE,
    _MATCH_LINE_RE,
    _OPTION_LINE_RE,
    _diagram_slot_ids,
    _drawn_label_concept,
    _e2e_match,
    _e2e_solution,
    _quiz_check_handler,
    _quiz_v2_diagram_solve_handler,
    _solve_handler,
    _verify_handler,
)
from agents.e2e_handlers.grader import (
    E2E_GRADER_CONFIDENCE,
    E2E_GRADER_CORRECT_TOKEN,
    E2E_GRADER_HINT,
    E2E_GRADER_UNSURE_CONFIDENCE,
    E2E_GRADER_UNSURE_TOKEN,
    E2E_GRADER_WRONG_REASON_TOKEN,
    _RUBRIC_ID_RE,
    _WRONG_KEY_RE,
    _grader_handler,
)
from agents.e2e_handlers.decisions import (
    E2E_DECISION_CONFIDENCE,
    E2E_DECISION_YES_TOKEN,
    _OPTION_KEY_RE,
    _decision_handler,
)
from agents.e2e_handlers.loop_tutor import (
    E2E_ACTIVITY_QUERY,
    E2E_ACTIVITY_THINKING,
    E2E_ACTIVITY_TOKEN,
    E2E_ACTIVITY_TOOL,
    E2E_ATTACHED_BODY,
    E2E_ATTACHED_PATTERN,
    E2E_CLOSE_IF_THEN,
    E2E_CLOSE_MISCONCEPTIONS,
    E2E_CLOSE_SELF_EVAL,
    E2E_CLOSE_SUMMARY,
    E2E_LOOP_ANSWER_CHECK_PATTERN,
    E2E_LOOP_ANSWER_LEAD,
    E2E_LOOP_ANSWER_REPLY,
    E2E_LOOP_ANSWER_TURN,
    E2E_LOOP_CHAT_ANSWER_TOKEN,
    E2E_LOOP_CHECK_POSING_REPLY,
    E2E_LOOP_FEEDBACK_BODY,
    E2E_LOOP_FEEDBACK_QUESTION,
    E2E_LOOP_FEEDBACK_REPLY,
    E2E_LOOP_FEEDBACK_TURN,
    E2E_LOOP_FINAL_ANSWER,
    E2E_LOOP_HINT_BODY,
    E2E_LOOP_HINT_QUESTION,
    E2E_LOOP_HINT_REPLY,
    E2E_LOOP_HINT_TURN,
    E2E_LOOP_NOT_AN_ANSWER_TURN,
    E2E_LOOP_PHASE_PATTERNS,
    E2E_LOOP_PLAN_OPENER,
    E2E_LOOP_PREQUESTION_ANSWER,
    E2E_LOOP_PREQUESTION_PATTERN,
    E2E_LOOP_PREQUESTION_REPLY,
    E2E_LOOP_PREQUESTION_TURN,
    E2E_LOOP_PROBE_OPENER,
    E2E_LOOP_PROBE_PROMPT,
    E2E_LOOP_REFERENCE,
    E2E_LOOP_SELF_EXPLAIN_ACK_BODY,
    E2E_LOOP_SELF_EXPLAIN_ACK_PATTERN,
    E2E_LOOP_TUTOR_REPLY,
    E2E_LOOP_TUTOR_TURN,
    _activity_request,
    _loop_tutor_handler,
    _slot,
    _tool_returned_this_run,
)
from agents.e2e_handlers.topic_checklist import (
    _topic_checklist_handler,
)
from agents.e2e_handlers.study_guide import (
    E2E_STUDY_GUIDE_BLOCK_TEXT,
    E2E_STUDY_GUIDE_OUTLINE,
    E2E_STUDY_GUIDE_SECTION_TEXT,
    _E2E_BLOCK_TYPE,
    _E2E_STUDY_GUIDE_BLOCKS,
    _fenced,
    _rewritten_block,
    _study_guide_handler,
)
from agents.e2e_handlers.artifacts import (
    E2E_ARTIFACT_TRIGGERS,
    E2E_ARTIFACT_VAGUE,
    E2E_ARTIFACT_VAGUE_CHOICES,
    E2E_TUTOR_ARTIFACTS,
    _E2E_ARTIFACT_KIND,
    _artifact_request_handler,
    _e2e_artifact_ask,
    _tutor_artifact_handler,
)
from agents.e2e_handlers.quiz_v2 import (
    E2E_QUIZ_V2_AFFORDANCES,
    E2E_QUIZ_V2_BLUEPRINT,
    E2E_QUIZ_V2_DIAGRAM,
    E2E_QUIZ_V2_DIAGRAM_LABELS,
    E2E_QUIZ_V2_DIALOGUE_REPLY,
    E2E_QUIZ_V2_DRAWN,
    E2E_QUIZ_V2_FALLBACK_TYPE,
    E2E_QUIZ_V2_MARKER,
    E2E_QUIZ_V2_MEMBRANE,
    E2E_QUIZ_V2_MEMBRANE_LABELS,
    E2E_QUIZ_V2_RELEVANCE,
    E2E_QUIZ_V2_TITLE,
    _QUIZ_V2_PASSAGE_COUNT,
    _QUIZ_V2_PLAIN_COLUMNS,
    _QUIZ_V2_SLOT,
    _lipid,
    _quiz_v2_blueprint_handler,
    _quiz_v2_diagram_handler,
    _quiz_v2_diagram_parts,
    _quiz_v2_dialogue_handler,
    _quiz_v2_drawn,
    _quiz_v2_fixtures,
    _quiz_v2_item,
    _quiz_v2_plain_diagram,
    _quiz_v2_profile_handler,
    _quiz_v2_relevance_handler,
    _quiz_v2_title_handler,
    _quiz_v2_variant_fixtures,
    _quiz_v2_write_handler,
    quiz_v2_prompt,
)
