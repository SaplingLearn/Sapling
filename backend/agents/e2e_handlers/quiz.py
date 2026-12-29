"""The E2E quiz handler (#393): the fixed three-question quiz, the written
questions and the planned-question variant.
"""

from __future__ import annotations

import json
import re

from pydantic_ai.messages import (
    ModelResponse,
    ToolCallPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers.check_items import E2E_CHECK_ITEM_FINAL_ANSWER, E2E_CHECK_ITEM_OPTIONS

# ── Quiz (#393) ────────────────────────────────────────────────────────────
#
# Fixed three-question quiz. The correct options sit at indexes 1, 2, 0;
# routes/quiz.py assigns wire labels in options order, so the correct labels
# are B, C, A. frontend/e2e/quiz.spec.ts clicks exactly that sequence and
# backend/tests/test_e2e_function_handlers.py pins it — KEEP ALL THREE IN
# SYNC (E2E_QUIZ_CORRECT_LABELS is that contract, exported like the
# other E2E_* constants). The count deliberately ignores the requested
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

E2E_QUIZ_CORRECT_LABELS = ("B", "C", "A")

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
    for n, label in zip((1, 2, 3), E2E_QUIZ_CORRECT_LABELS, strict=True)
]


# The written-answer fixture (frontend/e2e/quiz-written.spec.ts, a11y.spec.ts's
# "quiz: a written answer"): a numeric or symbolic quiz is all that kind; a
# mixed one cycles short_answer, numeric, symbolic by question number. Served
# by the plain quiz handler AND the planned one (a planned quiz with FORMAT
# numeric, symbolic or mixed), so the journeys see it whichever path runs. Its
# keys are E2E_WRITTEN_ANSWERS, and the A145 blind solve (`_e2e_solution`)
# answers each with its own key, so the gate keeps it.
E2E_WRITTEN_KINDS = ("short_answer", "numeric", "symbolic")
E2E_WRITTEN_ANSWERS = {"short_answer": "base case", "numeric": "0.5", "symbolic": "2x+2"}
E2E_WRITTEN_ACCEPTED = "termination condition"  # short_answer's accepted alternative
_E2E_WRITTEN_STEM_RE = re.compile(r"E2E written question \d+: enter the (short_answer|numeric|symbolic) fixture answer\.")


def _e2e_written_kind(question_format: str, n: int) -> str:
    return E2E_WRITTEN_KINDS[(n - 1) % len(E2E_WRITTEN_KINDS)] if question_format == "mixed" else question_format


def _e2e_written_question(n: int, kind: str) -> dict:
    return {
        "question": f"E2E written question {n}: enter the {kind} fixture answer.",
        "type": kind,
        "options": [],
        "correct_answer": E2E_WRITTEN_ANSWERS[kind],
        "accepted_answers": [E2E_WRITTEN_ACCEPTED] if kind == "short_answer" else [],
        "explanation": "Scripted written-answer fixture.",
    }


def _quiz_handler(messages, info) -> ModelResponse:
    prompt = "\n".join(
        part.content for message in messages for part in message.parts
        if getattr(part, "part_kind", None) == "user-prompt" and isinstance(part.content, str)
    )
    tool = info.output_tools[0]
    if "PlannedQuestion" in ((tool.parameters_json_schema or {}).get("$defs") or {}):
        # Spec §13 A144: the planned agent (agents/quiz_planned.py) rides this
        # slot with its own schema, told apart by it.
        return ModelResponse(
            parts=[ToolCallPart(tool_name=tool.name, args=_e2e_planned(prompt))]
        )
    requested = re.search(r"question_format: (short_answer|numeric|symbolic|mixed)\.", prompt)
    questions = _E2E_QUIZ_QUESTIONS
    if requested:
        questions = [
            {**_e2e_written_question(n, _e2e_written_kind(requested[1], n)),
             "difficulty": "medium", "concept": "Recursion"}
            for n in (1, 2, 3)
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


# ── Planned quiz questions (spec §13 A144, flag `quiz_planned_questions`) ──
#
# The planned agent rides the quiz slot (above, told apart by its schema). One
# item per `QUESTION <n>:` line of the message, so the count follows the plan.
# A multiple-choice item's correct option is E2E_CHECK_ITEM_FINAL_ANSWER, at
# the position E2E_QUIZ_CORRECT_LABELS gives slot n (B, C, A, B, ...), and its
# stem carries the `[e2e-function-model][<CONCEPT>]` marker: so the quiz
# checks' handlers (quiz_check, below) find the concept the item tests and
# solve it to its key, and every planned E2E item is VERIFIED. Its three
# distractors are E2E check items' own (E2E_CHECK_ITEM_OPTIONS[1:]), each
# tagged with its misconception key when the message lists that key; a
# QUESTION line's TARGET no distractor carries yet goes on the first untagged
# distractor (the seeded loop course's key, `wrong_token`, is no E2E option's,
# so a target on it tags the first distractor — the one a journey picks). A
# written item of FORMAT short_answer answers E2E_CHECK_ITEM_FINAL_ANSWER too,
# so the solve agrees with it in code. FORMAT numeric, symbolic or mixed is the
# written-answer fixture above (`_e2e_written_question`, the plain handler's):
# the planned path runs for every quiz, and those formats are the ones the
# written journeys ask for (a model on FORMAT mixed picks its own variety).
# Opt-in `KIT: sort` (first written slot only): the quiz's `kit_slot` names
# that slot and its `kit` is E2E_KIT_SORT_INTERACTION as a JSON string (the kit
# rides the quiz, not the question: agents/quiz_planned.py::PlannedQuiz), the
# item answers E2E_KIT_SORT_ANSWER, and its stem carries `[e2e-kit-sort]` so the
# quiz_check solve agrees. Without KIT the args are `{"questions": ...}` alone.
# Contract: tests/test_e2e_function_handlers.py. Keep in sync.

E2E_PLANNED_STEM = "E2E planned question {n} [e2e-function-model][{concept}]: what does the learning rate control?"
E2E_PLANNED_WRITTEN_STEM = (
    "E2E planned written question {n} [e2e-function-model][{concept}]: name what the learning "
    "rate controls."
)
E2E_PLANNED_EXPLANATION = "Scripted planned fixture: the learning rate sets the size of each update step."
# W7 kit Sort fixture — opt-in via `KIT: sort` in the planned write prompt.
# First written slot only; quiz_check solve returns E2E_KIT_SORT_ANSWER when the
# stem carries `[e2e-kit-sort]`. See docs/learning-loop/w7-generation-emit.md.
E2E_KIT_SORT_MARKER = "[e2e-kit-sort]"
E2E_KIT_SORT_ANSWER = "Prokaryote=ecoli;Eukaryote=yeast"
E2E_KIT_SORT_INTERACTION = {
    "kind": "sort",
    "buckets": ["Prokaryote", "Eukaryote"],
    "items": [
        {"id": "ecoli", "label": "E. coli"},
        {"id": "yeast", "label": "Yeast"},
    ],
}
E2E_KIT_SORT_STEM = (
    "E2E planned Sort question {n} [e2e-function-model][{concept}] " + E2E_KIT_SORT_MARKER
    + ": sort each organism into its domain."
)
E2E_KIT_SORT_EXPLANATION = "Scripted Sort fixture: E. coli is prokaryote; yeast is eukaryote."
_PLANNED_SLOT_RE = re.compile(r"^QUESTION (\d+): difficulty (\w+)\.(?: TARGET: ([a-z0-9_]+))?", re.M)
_PLANNED_CONCEPT_RE = re.compile(r"^CONCEPT: (.+)$", re.M)
_PLANNED_FORMAT_RE = re.compile(r"^FORMAT: (\w+)$", re.M)
_PLANNED_KIT_RE = re.compile(r"^KIT: (sort)\s*$", re.M)


def _e2e_planned(prompt: str) -> dict:
    concept_m = _PLANNED_CONCEPT_RE.search(prompt)
    concept = concept_m.group(1).strip() if concept_m else "Recursion"
    fmt_m = _PLANNED_FORMAT_RE.search(prompt)
    fmt = fmt_m.group(1) if fmt_m else "multiple_choice"
    kit_m = _PLANNED_KIT_RE.search(prompt)
    kit = kit_m.group(1) if kit_m else None
    listed = set(re.findall(r"^- ([a-z0-9_]+): ", prompt, re.M))
    distractors = E2E_CHECK_ITEM_OPTIONS[1:]
    items = []
    kit_args: dict = {}
    for slot_text, _difficulty, target in _PLANNED_SLOT_RE.findall(prompt):
        n = int(slot_text)
        if fmt in ("numeric", "symbolic", "mixed"):
            items.append({"slot": n, **_e2e_written_question(n, _e2e_written_kind(fmt, n)),
                          "option_misconceptions": []})
            continue
        written = fmt == "short_answer"
        if written:
            if kit == "sort" and not kit_args:
                kit_args = {"kit_slot": n, "kit": json.dumps(E2E_KIT_SORT_INTERACTION)}
                items.append({
                    "slot": n,
                    "question": E2E_KIT_SORT_STEM.format(n=n, concept=concept),
                    "type": "short_answer",
                    "options": [],
                    "option_misconceptions": [],
                    "accepted_answers": [E2E_KIT_SORT_ANSWER],
                    "correct_answer": E2E_KIT_SORT_ANSWER,
                    "explanation": E2E_KIT_SORT_EXPLANATION,
                })
                continue
            items.append({
                "slot": n,
                "question": E2E_PLANNED_WRITTEN_STEM.format(n=n, concept=concept),
                "type": "short_answer",
                "options": [],
                "option_misconceptions": [],
                "accepted_answers": [],
                "correct_answer": E2E_CHECK_ITEM_FINAL_ANSWER,
                "explanation": E2E_PLANNED_EXPLANATION,
            })
            continue
        correct_at = "ABCD".index(E2E_QUIZ_CORRECT_LABELS[(n - 1) % len(E2E_QUIZ_CORRECT_LABELS)])
        options = [d["text"] for d in distractors]
        tags = [d["misconception_key"] if d["misconception_key"] in listed else "" for d in distractors]
        if target and target not in tags and "" in tags:
            tags[tags.index("")] = target
        options.insert(correct_at, E2E_CHECK_ITEM_FINAL_ANSWER)
        tags.insert(correct_at, "")
        items.append({
            "slot": n,
            "question": E2E_PLANNED_STEM.format(n=n, concept=concept),
            "type": "multiple_choice",
            "options": options,
            "option_misconceptions": tags,
            "accepted_answers": [],
            "correct_answer": E2E_CHECK_ITEM_FINAL_ANSWER,
            "explanation": E2E_PLANNED_EXPLANATION,
        })
    return {"questions": items, **kit_args}
