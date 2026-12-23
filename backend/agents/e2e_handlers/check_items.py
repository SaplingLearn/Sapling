"""The E2E check-item drafting handler (learning loop PKG-04), its varied (A140)
and multi-concept (A141) forms included.
"""

from __future__ import annotations

import re

from pydantic_ai.messages import (
    ModelResponse,
    ToolCallPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text
from agents.e2e_handlers.documents import E2E_DOC_CONCEPTS
from learning.params import (
    CHECK_ITEM_DIFFICULTIES,
    CHECK_ITEM_FORMATS,
    CHECK_ITEM_MC_MIN_PER_CONCEPT,
    MULTI_CONCEPT_DIFFICULTY,
)

# ── Check items (learning loop PKG-04) ─────────────────────────────────────
#
# Request-path in function mode: routes/documents.py runs the generator
# synchronously inside the upload when SAPLING_MODEL_MODE=function, since
# post-response handlers stay unregistered by design. Inert when the loop is
# off for the uploader (the kill-switch lane, or their learning_loop flag off);
# the default lane runs it (scripts/e2e-up.sh turns the flag on).
# For each E2E_DOC_CONCEPTS name — the function-mode upload's concepts, so
# each draft's `concept` matches the call's batch — one free and one teachback
# item, and CHECK_ITEM_MC_MIN_PER_CONCEPT mc_reason items (difficulties 1, 2):
# a function-mode pass leaves no concept below the A37 mc_reason floor, so it
# makes no top-up call. The top-up agent rides this same handler (it runs on
# the check_items slot) and keeps only its concept's mc_reason drafts.
# Prompts differ per (concept, format, difficulty) so every question_hash
# differs; the difficulty-1 prompts are the ones PKG-04 shipped.
# Backend contract test: tests/test_e2e_function_handlers.py. Keep in sync.

E2E_CHECK_ITEM_PROMPT_TEMPLATE = (
    "[e2e-function-model][{concept}][{format}] In one sentence, what does the "
    "learning rate control in gradient descent?"
)
E2E_CHECK_ITEM_REFERENCE = (
    "The learning rate controls the size of each parameter update step "
    "taken along the negative gradient."
)
# A34: every item states its final answer, verbatim from its reference (and,
# for mc_reason, the correct option's text) — never in the prompt.
E2E_CHECK_ITEM_FINAL_ANSWER = "The size of each parameter update step"
E2E_CHECK_ITEM_RUBRIC = [
    "Names the step size or update magnitude.",
    "Ties the step to the gradient direction.",
]
E2E_CHECK_ITEM_WRONG_KEY = "rate_is_iteration_count"
E2E_CHECK_ITEM_WRONG_TEXT = "Confuses the learning rate with the number of iterations."
# mc_reason (A22, A37): four option OBJECTS — the correct one first, flagged
# is_correct with no misconception, then three distractors, each stating its
# own misconception (a key and a sentence). The item lists no wrong_keys /
# wrong_texts of its own: code takes its common wrong reasons from the
# distractors (checks.common_wrong), so the stored common_wrong_json is
# E2E_CHECK_ITEM_MC_WRONG_KEYS paired with E2E_CHECK_ITEM_MC_WRONG_TEXTS. No
# letters: code letters the options and places the correct one at a slot keyed
# by the server secret over the question_hash (checks.lettered_options), so the
# stored letter of each concept's item is fixed by its prompt and the stack's
# ENCRYPTION_KEY.
E2E_CHECK_ITEM_MC_WRONG_KEYS = [
    E2E_CHECK_ITEM_WRONG_KEY,
    "rate_is_loss_value",
    "rate_sets_step_direction",
]
E2E_CHECK_ITEM_MC_WRONG_TEXTS = [
    E2E_CHECK_ITEM_WRONG_TEXT,
    "Treats the learning rate as the loss being minimised.",
    "Thinks the learning rate sets the direction of the step.",
]
E2E_CHECK_ITEM_OPTIONS = [
    {"text": E2E_CHECK_ITEM_FINAL_ANSWER, "is_correct": True,
     "misconception_key": None, "misconception_text": None},
    {"text": "The number of iterations to run", "is_correct": False,
     "misconception_key": E2E_CHECK_ITEM_MC_WRONG_KEYS[0],
     "misconception_text": E2E_CHECK_ITEM_MC_WRONG_TEXTS[0]},
    {"text": "The value of the loss", "is_correct": False,
     "misconception_key": E2E_CHECK_ITEM_MC_WRONG_KEYS[1],
     "misconception_text": E2E_CHECK_ITEM_MC_WRONG_TEXTS[1]},
    {"text": "The sign of the gradient", "is_correct": False,
     "misconception_key": E2E_CHECK_ITEM_MC_WRONG_KEYS[2],
     "misconception_text": E2E_CHECK_ITEM_MC_WRONG_TEXTS[2]},
]


def _e2e_check_item(
    concept: str, fmt: str, difficulty: int = CHECK_ITEM_DIFFICULTIES[0]
) -> dict:
    label = fmt if difficulty == CHECK_ITEM_DIFFICULTIES[0] else f"{fmt} {difficulty}"
    item = {
        "concept": concept,
        "format": fmt,
        "difficulty": difficulty,
        "prompt": E2E_CHECK_ITEM_PROMPT_TEMPLATE.format(concept=concept, format=label),
        "reference_answer": E2E_CHECK_ITEM_REFERENCE,
        "final_answer": E2E_CHECK_ITEM_FINAL_ANSWER,
        "rubric": E2E_CHECK_ITEM_RUBRIC,
        "wrong_keys": [E2E_CHECK_ITEM_WRONG_KEY],
        "wrong_texts": [E2E_CHECK_ITEM_WRONG_TEXT],
        "answer_kind": "free",
        "stepwise": False,
        "chunk_ids": [],
    }
    if fmt == "mc_reason":
        # The reference quotes the correct option's text and names no letter.
        item.update({"wrong_keys": [], "wrong_texts": [], "options": E2E_CHECK_ITEM_OPTIONS})
    return item


#: The plain drafter's scripted payload: every E2E_DOC_CONCEPTS concept's items.
E2E_CHECK_ITEMS = [
    item
    for name, _, _ in E2E_DOC_CONCEPTS
    for item in [
        *(_e2e_check_item(name, fmt) for fmt in CHECK_ITEM_FORMATS if fmt != "mc_reason"),
        *(
            _e2e_check_item(name, "mc_reason", level)
            for level in CHECK_ITEM_DIFFICULTIES[:CHECK_ITEM_MC_MIN_PER_CONCEPT]
        ),
    ]
]

# Spec §13 A140 (flag `varied_isomorphs`): the varied drafter and its top-up
# ride this slot with their own schema (VariedCheckItemDraft: answer_kind and
# stepwise left to code, the surface descriptor in), told apart by the output
# tool's $defs. They get the SAME items, each with a surface of its own: the
# n-th item of a concept the n-th of E2E_CHECK_ITEM_SURFACES, so no two items of
# a concept share a representation or a context.
# frontend/e2e/learn-varied-practice.spec.ts reads these. Keep them in sync.
E2E_CHECK_ITEM_SURFACES = [
    ("verbal", "e2e lecture recap"),
    ("applied", "e2e training run"),
    ("numeric", "e2e step sizes"),
    ("visual", "e2e loss curve"),
]
_VARIED_DRAFT = "VariedCheckItemDraft"
_DERIVED_FIELDS = ("answer_kind", "stepwise")


def _e2e_varied(items: list[dict]) -> list[dict]:
    """The items in the varied schema, the n-th of each concept on the n-th surface."""
    seen: dict[str, int] = {}
    out = []
    for item in items:
        n = seen.get(item["concept"], 0)
        seen[item["concept"]] = n + 1
        rep, context = E2E_CHECK_ITEM_SURFACES[n % len(E2E_CHECK_ITEM_SURFACES)]
        varied = {k: v for k, v in item.items() if k not in _DERIVED_FIELDS}
        varied.update(surface_representation=rep, surface_context=context)
        out.append(varied)
    return out


# Spec §13 A141 (flag `multi_concept_items`): the multi-concept drafter rides
# this slot with the plain schema; its message lists the combinations under
# agents/check_items_combo.py::COMBINATIONS_HEADER. Each listed label gets one
# item per format at MULTI_CONCEPT_DIFFICULTY, built like every E2E item with
# the label as its concept — so its question carries the
# `[e2e-function-model][<label>]` marker the alignment and key-check handlers
# read. frontend/e2e/learn-varied-practice.spec.ts reads these. Keep in sync.
_COMBINATIONS_HEADER = "Combinations (write items for each; copy the label exactly into `concept`)."
_LIST_LINE_RE = re.compile(r"^- (.+)$", re.M)


def _combination_labels(text: str) -> list[str]:
    """The labels a multi-concept request lists (none for any other request)."""
    start = text.find(_COMBINATIONS_HEADER)
    if start < 0:
        return []
    section = text[start:].split("\n\n", 1)[0]
    return _LIST_LINE_RE.findall(section)


def _check_items_handler(messages, info) -> ModelResponse:
    """The check_items slot: the plain drafter and the A37 top-up get
    E2E_CHECK_ITEMS exactly as before; the A140 varied drafter and top-up get
    the same items in their schema; the A141 multi-concept drafter gets one
    item per format for each combination it lists."""
    tool = info.output_tools[0]
    defs = (tool.parameters_json_schema or {}).get("$defs", {})
    labels = _combination_labels(_last_user_prompt_text(messages))
    if labels:
        items = [
            _e2e_check_item(label, fmt, MULTI_CONCEPT_DIFFICULTY)
            for label in labels
            for fmt in CHECK_ITEM_FORMATS
        ]
    else:
        items = _e2e_varied(E2E_CHECK_ITEMS) if _VARIED_DRAFT in defs else E2E_CHECK_ITEMS
    return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args={"items": items})])


register_function_handler("check_items", _check_items_handler)
