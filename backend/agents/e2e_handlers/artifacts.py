"""The E2E handlers for the Tutor's lesson artifacts (spec §13 A154) and for the
chooser that reads a chat message asking for one.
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

# ── The Tutor's lesson artifacts (§13 A154) ─────────────────────────────────
#
# ONE text agent (agents/tutor_artifact.py, task "tutor_artifact") writes every
# artifact the artifacts pane makes (POST /api/learn/artifacts, request path).
# It answers with one JSON object of the kind's shape; the kind is read off the
# task line ("TASK: make A WORKED EXAMPLE..."), so each kind gets its own fixed
# artifact, valid against models/tutor_artifact.py. Backend contract test:
# tests/test_e2e_function_handlers.py. Keep in sync.

E2E_TUTOR_ARTIFACTS: dict[str, dict] = {
    "example": {
        "title": "[e2e-function-model] Summing a list recursively",
        "problem": "Find sum([2, 3, 4]) with a recursive function.",
        "steps": [
            {"title": "Base case", "math": "sum([]) = 0", "why": "An empty list adds up to nothing."},
            {"title": "Recursive step", "math": "sum([2, 3, 4]) = 2 + sum([3, 4])", "why": "Take the first item off and sum the rest."},
            {"title": "Unwind", "math": "2 + (3 + (4 + 0)) = 9", "why": "Each call returns to the one that made it."},
        ],
        "result": "sum([2, 3, 4]) returns 9.",
    },
    "trace": {
        "title": "[e2e-function-model] fact(2), step by step",
        "code": "def fact(n):\n    if n == 0:\n        return 1\n    return n * fact(n - 1)",
        "steps": [
            {"line": 0, "frames": [{"call": "fact(2)", "state": "running"}], "caption": "fact(2) starts."},
            {"line": 3, "frames": [{"call": "fact(2)", "state": "waiting"}, {"call": "fact(1)", "state": "running"}], "caption": "fact(2) waits on fact(1)."},
            {"line": 2, "frames": [{"call": "fact(2)", "state": "waiting"}, {"call": "fact(1)", "state": "waiting"}, {"call": "fact(0)", "state": "returned", "value": "1"}], "caption": "fact(0) is the base case and returns 1."},
        ],
        "tags": {"1": "base case", "3": "recursive step"},
    },
    "diagram": {
        "title": "[e2e-function-model] Finding 7: array against linked list",
        "tracks": [
            {"label": "Array", "steps": [{"cells": [{"label": "3"}, {"label": "7"}], "caption": "Index 1 is one jump."}]},
            {"label": "Linked list", "steps": [
                {"cells": [{"label": "3"}, {"label": "7"}], "caption": "Start at the head."},
                {"cells": [{"label": "3"}, {"label": "7"}, {"label": "9"}], "caption": "Append 9 after 7."},
            ]},
        ],
        "table_title": "What each one costs",
        "columns": ["Array", "Linked list"],
        "rows": [{"label": "Read by index", "cells": ["O(1)", "O(n)"], "emphasis": True},
                 {"label": "Insert at front", "cells": ["O(n)", "O(1)"]}],
    },
    "sheet": {
        "title": "[e2e-function-model] Recursion cheat sheet",
        "takeaways": ["Every recursive function needs a base case.", "Each call works on a smaller input."],
        "columns": [], "rows": [],
        "traps": [{"title": "No base case", "fix": "Write the base case first, then the step."}],
        "traps_source": "general",
        "template": {
            "title": "Recursive function",
            "code": "def f(n):\n    if n == 0:\n        return base\n    return combine(n, f(n - 1))",
            "tags": {"1": "base case", "3": "recursive step"},
        },
    },
}

_E2E_ARTIFACT_KIND = {
    "A WORKED EXAMPLE": "example", "A STEP-THROUGH": "trace", "A DIAGRAM": "diagram", "A CHEAT SHEET": "sheet",
}


def _tutor_artifact_handler(messages, info) -> ModelResponse:
    task = _last_user_prompt_text(messages)
    kind = next((k for marker, k in _E2E_ARTIFACT_KIND.items() if f"TASK: make {marker}" in task), "example")
    return ModelResponse(parts=[TextPart(content=json.dumps(E2E_TUTOR_ARTIFACTS[kind]))])


register_function_handler("tutor_artifact", _tutor_artifact_handler)


# ── Artifacts asked for in a chat (docs/design/tutor-artifacts-in-chat.md) ────
#
# The chooser (agents/artifact_request.py, task "artifact_request") reads ONE
# student message. In function mode it answers by fixed trigger phrases in that
# message (never the task text, which names every component), checked in this
# order; the topic is the words after the last " on " / " about " / " for ",
# without trailing punctuation ("" when there are none). The component is then
# made by its real maker, which in this lane is the tutor_artifact / flashcard
# handler above. Journeys type e.g. "Make me a cheat sheet on Gradient Descent".
# Backend contract test: tests/test_e2e_function_handlers.py. Keep in sync.

E2E_ARTIFACT_TRIGGERS: tuple[tuple[str, str], ...] = (
    ("cheat sheet", "sheet"),
    ("flashcard", "flashcards"),
    ("worked example", "example"),
    ("walk me through", "trace"),
    ("step-through", "trace"),
    ("diagram", "diagram"),
    ("quiz me", "practice"),
    ("study guide", "guide"),
)
#: A message asking for "something" (no kind): the chooser offers these.
E2E_ARTIFACT_VAGUE = "make me something"
E2E_ARTIFACT_VAGUE_CHOICES = ["sheet", "flashcards", "example"]


def _e2e_artifact_ask(message: str) -> dict:
    text = message.lower()
    kind = next((k for phrase, k in E2E_ARTIFACT_TRIGGERS if phrase in text), None)
    found = re.search(r".*\b(?:on|about|for)\s+(.+)$", message.strip(), re.IGNORECASE | re.DOTALL)
    topic = found.group(1).strip().rstrip(".!?").strip() if found else ""
    if kind is not None:
        return {"asks": True, "kind": kind, "topic": topic, "choices": []}
    if E2E_ARTIFACT_VAGUE in text:
        return {"asks": True, "kind": None, "topic": topic, "choices": E2E_ARTIFACT_VAGUE_CHOICES}
    return {"asks": False, "kind": None, "topic": "", "choices": []}


def _artifact_request_handler(messages, info) -> ModelResponse:
    from agents.artifact_request import student_message

    args = _e2e_artifact_ask(student_message(_last_user_prompt_text(messages)))
    return ModelResponse(parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=args)])


register_function_handler("artifact_request", _artifact_request_handler)
