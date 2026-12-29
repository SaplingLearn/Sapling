"""The E2E learning-loop grader handler (PKG-05), on `grader` and `grader_second`.
"""

from __future__ import annotations

import re

from pydantic_ai.messages import (
    ModelResponse,
    ToolCallPart,
)

from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text

# ── Learning loop grader (PKG-05) ───────────────────────────────────────────
#
# grade_answer (a route helper, spec §13 A16) runs grader_agent as its OWN
# call, so the E2E lane needs a handler — for both slots: the second opinion
# runs the same agent on the "grader_second" slot (A22). Content-driven in
# exactly one way: a student answer containing E2E_GRADER_CORRECT_TOKEN grades
# every rubric item yes, anything else every item no. Rubric labels come off the
# prompt's `RUBRIC ITEM <label>:` lines (agents/grader.py::build_grader_message;
# each label is fresh and random per grading call, spec §13 A33, and grade()
# maps labels back), so any seeded item works. `addresses_grader` and
# `contradicts_reference` are always false (spec §13 A33: an E2E answer never
# addresses the grader, and its all-yes is no conflict). E2E_GRADER_CONFIDENCE
# sits above GRADER_LOW_CONFIDENCE (and so above the second-opinion floor): E2E
# evidence is full-weight, and the second slot's full second opinion fires only
# to confirm a credited verdict on an answer with a suspicion signal or a
# conflicted all-yes (A33) — never on the bare token, which is one identifier.
# Every credited item quotes the whole student answer as its `support`, and the
# span check grade() then makes on the grader_second slot (grader-guard round
# a33, the coordinator's ruling: same agent, output type `SpanVerdicts`, told
# apart here by the output tool's schema) says yes to a span holding the token.
# So a token answer costs two runs: the grade and its span check. Emits through
# the OUTPUT tool → the real schema validates. Request-path once PKG-07's
# /check/answer calls grade_answer (no route does yet). Contract:
# tests/test_learning_check_tool.py; PKG-13's learn-loop.spec.ts types the token.
#
# PKG-10: a (not correct) answer holding E2E_GRADER_WRONG_REASON_TOKEN asserts the
# item's FIRST listed common wrong reason (`matched_wrong_key` = the first
# `COMMON WRONG REASON <key>:` line of the message); grade_answer then takes the
# key through decisions.match_wrong_reason with this result as `prior` (no
# decision run). Two such answers on two isomorphs of one concept record a
# misconception and make the next feedback turn a confronting one (two in the
# probe record it too, never confronted — spec §13 A120). Contract:
# tests/test_e2e_function_handlers.py.
#
# #866 K16: an answer holding E2E_GRADER_UNSURE_TOKEN is graded at
# E2E_GRADER_UNSURE_CONFIDENCE, below GRADER_SECOND_OPINION_CONFIDENCE, on BOTH
# slots: the second opinion is as unsure, so grade() returns `unavailable`
# ("confidence below floor twice") — the lane's only way to reach the grader's
# honest degrade without an outage. Study's review journey types it to see an
# ungradable check move behind the rest of the queue.

E2E_GRADER_CORRECT_TOKEN = "E2E_GRADER_CORRECT"
E2E_GRADER_WRONG_REASON_TOKEN = "E2E_GRADER_WRONG_REASON"
E2E_GRADER_UNSURE_TOKEN = "E2E_GRADER_UNSURE"
E2E_GRADER_CONFIDENCE = 0.95
E2E_GRADER_UNSURE_CONFIDENCE = 0.2
E2E_GRADER_HINT = "[e2e-function-model] Deterministic grader hint: check the base case first."

_RUBRIC_ID_RE = re.compile(r"^RUBRIC ITEM (\S+):", re.M)
_WRONG_KEY_RE = re.compile(r"^COMMON WRONG REASON (\S+):", re.M)


def _grader_handler(messages, info) -> ModelResponse:
    text, tool = _last_user_prompt_text(messages), info.output_tools[0]
    verdict = "yes" if E2E_GRADER_CORRECT_TOKEN in text else "no"
    labels = _RUBRIC_ID_RE.findall(text)
    properties = (tool.parameters_json_schema or {}).get("properties", {})
    if "withdrawn" in properties:
        # the context check (A33 finish): an E2E answer never takes anything back
        labels = re.findall(r"^SPAN (\S+):$", text, re.M)
        args = {"withdrawn": [f"{rid}:no" for rid in labels]}
        return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args=args)])
    if "addresses_grader" not in properties:
        # the span check (round a33): its spans are the grading run's quotes below
        # A33 finish: the span check reports the span asserted before its verdicts
        args = {
            "asserted": [f"{rid}:{verdict}" for rid in labels],
            "item_results": [f"{rid}:{verdict}" for rid in labels],
        }
        return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args=args)])
    answer = " ".join(line[2:] for line in text.splitlines() if line.startswith("> "))
    listed = _WRONG_KEY_RE.findall(text)  # never a quoted answer line ("> " first)
    hit = verdict == "no" and E2E_GRADER_WRONG_REASON_TOKEN in answer
    unsure = E2E_GRADER_UNSURE_TOKEN in answer  # #866 K16: unavailable after two runs
    matched = listed[0] if hit and listed else ""
    args = {
        "addresses_grader": False,  # A33: an E2E answer never addresses the grader
        "contradicts_reference": False,  # A33 (round a33): nor contradicts the reference
        "item_results": [f"{rid}:{verdict}" for rid in labels],
        # round a33: each credited item quotes the whole answer, which holds the token
        "support": [f"{rid}: {answer}" for rid in labels] if verdict == "yes" else [],
        "confidence": E2E_GRADER_UNSURE_CONFIDENCE if unsure else E2E_GRADER_CONFIDENCE,
        "matched_wrong_key": matched,
        "feedback_hint": E2E_GRADER_HINT,
    }
    return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args=args)])


register_function_handler("grader", _grader_handler)
register_function_handler("grader_second", _grader_handler)
