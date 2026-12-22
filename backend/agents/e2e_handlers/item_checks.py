"""The E2E checks on a drafted item: the alignment check (spec §13 A119), the key
check (A124) and the quiz's item gates on slot `quiz_check` (A145).
"""

from __future__ import annotations

import json
import re

from pydantic_ai.messages import (
    ModelResponse,
    TextPart,
    ToolCallPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text
from agents.e2e_handlers.check_items import E2E_CHECK_ITEM_FINAL_ANSWER
from agents.e2e_handlers.quiz import (
    _E2E_WRITTEN_STEM_RE,
    E2E_KIT_SORT_ANSWER,
    E2E_KIT_SORT_MARKER,
    E2E_WRITTEN_ANSWERS,
)
from agents.e2e_handlers.quiz_v2 import E2E_QUIZ_V2_MARKER

# ── Check-item alignment check (spec §13 A119) ────────────────────────────
#
# Request-path in function mode like the drafting above: every drafting call's
# valid drafts go through the check_items_verify agent before they are stored,
# and an unavailable check drops them (fail closed) — so the lane needs a
# handler or no item would ever be stored. It keeps every E2E item exactly as
# drafted: every CRITERION line of every ITEM block is asked, and the concept
# each item tests is the one its question names in its
# `[e2e-function-model][<concept>]` marker (E2E_CHECK_ITEM_PROMPT_TEMPLATE) —
# the concept it was drafted for, one of the upload's E2E_DOC_CONCEPTS. An item
# without the marker tests "none" (the handler cannot tell, so it says so).
# Content-driven only in that way; ids come off the message's `ITEM <id>` /
# `CRITERION <id>:` lines (agents/check_items_verify.py::build_verify_prompt).
# Emits through the OUTPUT tool → the real schema validates. Contract:
# tests/test_e2e_function_handlers.py. Keep in sync.

E2E_VERIFY_WHY = "[e2e-function-model] The question asks for this."
E2E_VERIFY_ASKS = "[e2e-function-model] What the question asks."
_ITEM_HEAD_RE = re.compile(r"^ITEM (\S+)$", re.M)
_CRITERION_RE = re.compile(r"^CRITERION (\S+):", re.M)
_E2E_CONCEPT_RE = re.compile(r"\[e2e-function-model\]\[([^\]\n]+)\]")
#: The concept list a verify prompt opens with ("- Meiosis").
_CONCEPT_LINE_RE = re.compile(r"^- (.+)$", re.M)


# Spec §13 A141: the multi-concept alignment check rides this slot with its own
# schema (`components` rows), told apart by it: every criterion asked, and every
# `COMPONENT <id>:` of an item carrying the `[e2e-function-model][...]` marker
# needed (an item without it: none needed, so it is rejected — the handler
# cannot tell).
_COMPONENT_RE = re.compile(r"^COMPONENT (\S+):", re.M)


#: How a drawn `label` question opens (drawing.py::generated_payload), on the
#: QUESTION line of its ITEM block.
_E2E_DRAWN_LABEL_QUESTION = "QUESTION: Label the parts of {name}."


def _drawn_label_concept(block: str, listed: list[str]) -> str | None:
    """The listed concept a drawn `label` question names, if it names one."""
    return next(
        (name for name in listed
         if _E2E_DRAWN_LABEL_QUESTION.format(name=name) in block),
        None,
    )


def _verify_handler(messages, info) -> ModelResponse:
    text, tool = _last_user_prompt_text(messages), info.output_tools[0]
    combining = "components" in (tool.parameters_json_schema or {}).get("properties", {})
    heads = list(_ITEM_HEAD_RE.finditer(text))
    listed = [name.strip() for name in _CONCEPT_LINE_RE.findall(text) if name.strip()]
    criteria, concepts, components = [], [], []
    for n, head in enumerate(heads):
        block = text[head.end() : heads[n + 1].start() if n + 1 < len(heads) else len(text)]
        item = head.group(1)
        criteria += [
            {"item": item, "criterion": cid, "why": E2E_VERIFY_WHY, "asked": True}
            for cid in _CRITERION_RE.findall(block)
        ]
        marked = _E2E_CONCEPT_RE.search(block)
        # A119's answer: which listed concept this item tests.
        #
        # A loop check item carries `[e2e-function-model][Concept]`, and
        # the marker names it. Without one the handler answers "none" and
        # the check rejects the item — it never GUESSES a concept, which
        # `test_e2e_alignment_handler_answers_none_for_an_unmarked_item`
        # pins.
        #
        # A quiz v2 item is the documented exception (see the quiz gates
        # section below): its marker carries no concept, and it "tests the
        # quizzed concept, the FIRST name the check lists ... so a plain
        # quiz under the gates is served". Without this it answered
        # "none", every question came back MISALIGNED, and a generated
        # session could never reach three items — every quiz v2 run in
        # function mode ended QUIZ_V2_NOT_ENOUGH_ITEMS.
        quizzed = E2E_QUIZ_V2_MARKER in block and not marked
        # A drawn `label` question is the one quiz v2 item with no marker:
        # its prompt is composed in code from the concept's own name
        # (services/quiz_v2/drawing.py::generated_payload), so the concept it
        # tests is the listed one it names. Read as unmarked it answered
        # "none", the gate dropped it as MISALIGNED, and no scripted session
        # ever served a label question.
        drawn = None if marked or quizzed else _drawn_label_concept(block, listed)
        concepts.append({
            "item": item,
            "asks": E2E_VERIFY_ASKS,
            "concept": (
                marked.group(1) if marked
                else (listed[0] if quizzed and listed else drawn or "none")
            ),
        })
        components += [
            {"item": item, "component": kid, "why": E2E_VERIFY_WHY, "required": bool(marked)}
            for kid in _COMPONENT_RE.findall(block)
        ]
    if combining:
        args = {"criteria": criteria, "components": components}
    else:
        args = {"criteria": criteria, "concepts": concepts}
    return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args=args)])


register_function_handler("check_items_verify", _verify_handler)


# ── Check-item key check (spec §13 A124) ──────────────────────────────────
#
# Request-path in function mode like the alignment check above: every drafting
# call's valid drafts are solved blind on the check_items_solve slot before
# they are stored, and an unavailable check drops them (fail closed) — so the
# lane needs a handler or no item would ever be stored. One handler serves both
# agents on the slot, told apart by the output tool's schema (the grader
# handler's way): the solve (`solutions`) and the free-text key match
# (`matches`).
# - The solve agrees with every E2E item's key, so every item the check_items
#   handler drafts is stored VERIFIED (canonical_verified): an mc_reason item's
#   answer is the letter of the OPTION line whose text is
#   E2E_CHECK_ITEM_FINAL_ANSWER (the letters are code's, keyed by the stack's
#   ENCRYPTION_KEY, so the handler reads them off the message); a short-answer
#   item carrying the `[e2e-function-model][<concept>]` marker answers
#   E2E_CHECK_ITEM_FINAL_ANSWER, the same token run as its key, so code settles
#   it and no match call is made. Anything else — no such option, no marker, a
#   number to compute — the handler cannot tell, so it says unsolvable (the item
#   is then held), never a guess.
# - The match says two answers agree only when they are the same text
#   (whitespace and case aside).
# Ids come off the message's `ITEM <id>` / `OPTION <letter>:` lines
# (agents/check_items_solve.py::build_solve_prompt,
# agents/check_items_key_match.py::build_match_prompt). Emits through the OUTPUT
# tool → the real schema validates. Contract: tests/test_e2e_function_handlers.py.
# Keep in sync.

E2E_SOLVE_BASIS = "[e2e-function-model] Read off the passages."
E2E_MATCH_WHY = "[e2e-function-model] Compared the two answers."
_OPTION_LINE_RE = re.compile(r"^OPTION (\S+): (.*)$", re.M)
_ANSWER_LINE_RE = re.compile(r"^ANSWER: (.*)$", re.M)
_MATCH_LINE_RE = re.compile(r"^(FIRST|SECOND) ANSWER: (.*)$", re.M)


def _e2e_solution(item: str, block: str) -> dict:
    answer_line = _ANSWER_LINE_RE.search(block)
    wants = answer_line.group(1) if answer_line else ""
    answer = ""
    written = _E2E_WRITTEN_STEM_RE.search(block)
    if written:  # the written-answer fixture: each item solved to its own key
        answer = E2E_WRITTEN_ANSWERS[written.group(1)]
    elif wants.startswith("the letter"):
        answer = next(
            (letter for letter, text in _OPTION_LINE_RE.findall(block)
             if text.strip() == E2E_CHECK_ITEM_FINAL_ANSWER),
            "",
        )
    elif wants == "short" and _E2E_CONCEPT_RE.search(block):
        # W7 kit Sort: stem marker wins over the default written key.
        if E2E_KIT_SORT_MARKER in block:
            answer = E2E_KIT_SORT_ANSWER
        else:
            answer = E2E_CHECK_ITEM_FINAL_ANSWER
    return {"item": item, "basis": E2E_SOLVE_BASIS, "solvable": bool(answer), "answer": answer}


def _e2e_match(item: str, block: str) -> dict:
    said = dict(_MATCH_LINE_RE.findall(block))
    first, second = (" ".join(said.get(k, "").split()).casefold() for k in ("FIRST", "SECOND"))
    return {"item": item, "why": E2E_MATCH_WHY, "same": bool(first) and first == second}


def _solve_handler(messages, info) -> ModelResponse:
    text, tool = _last_user_prompt_text(messages), info.output_tools[0]
    matching = "matches" in (tool.parameters_json_schema or {}).get("properties", {})
    heads = list(_ITEM_HEAD_RE.finditer(text))
    rows = []
    for n, head in enumerate(heads):
        block = text[head.end() : heads[n + 1].start() if n + 1 < len(heads) else len(text)]
        rows.append((_e2e_match if matching else _e2e_solution)(head.group(1), block))
    args = {"matches": rows} if matching else {"solutions": rows}
    return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args=args)])


register_function_handler("check_items_solve", _solve_handler)


# ── The quiz's item gates (spec §13 A145, flag `quiz_item_gates`) ─────────
#
# The A119 concept check, the A124 blind solve and the key match run on
# generated quiz questions on the `quiz_check` slot (the agents above, on
# another model). One handler for the slot, told apart by the output tool's
# schema: `concepts` → the alignment handler, otherwise the solve / match
# handler — the same answers they give check items (a question's concept is
# its `[e2e-function-model][<concept>]` marker; a multiple-choice question is
# solved to the option reading E2E_CHECK_ITEM_FINAL_ANSWER, anything else is
# unsolvable). One difference: a quiz question WITHOUT the marker (the plain
# E2E quiz's) tests the quizzed concept, the FIRST name the check lists
# (services/quiz_learning.py lists it first), so a plain quiz under the gates
# is served — as practice, its key unsolved and ungrounded — never dropped.



def _quiz_v2_diagram_solve_handler(messages, info) -> ModelResponse:
    """§4.16 step 3: place every chip.

    The identity placement — chip i into slot i — which is what
    `quiz_v2_diagram.as_payload` builds the key as, so the E2E lane walks
    the path where a generated diagram VERIFIES. The failing path is unit
    tested; a lane that always refused its own diagram would exercise the
    substitution and never the feature.
    """
    slots = _diagram_slot_ids(_last_user_prompt_text(messages))
    return ModelResponse(parts=[TextPart(content=json.dumps({
        "placements": [
            {"slot_id": slot_id, "chip_index": i}
            for i, slot_id in enumerate(slots)
        ],
        "unreadable": not slots,
    }))])


_DIAGRAM_SLOT_RE = re.compile(r"^    - (\S+) at \(", re.M)


def _diagram_slot_ids(prompt: str) -> list[str]:
    return _DIAGRAM_SLOT_RE.findall(prompt)


def _quiz_check_handler(messages, info) -> ModelResponse:
    properties = (info.output_tools[0].parameters_json_schema or {}).get("properties", {})
    if "placements" in properties:
        return _quiz_v2_diagram_solve_handler(messages, info)
    if "concepts" not in properties:
        return _solve_handler(messages, info)
    response = _verify_handler(messages, info)
    listed = _CONCEPT_LINE_RE.findall(_last_user_prompt_text(messages))
    call = response.parts[0]
    for row in call.args.get("concepts", []):
        if row["concept"] == "none" and listed:
            row["concept"] = listed[0].strip()
    return response


register_function_handler("quiz_check", _quiz_check_handler)
