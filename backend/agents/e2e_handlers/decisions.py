"""The E2E decision handlers: the learning loop's decision seam (PKG-05b) and the
typed decision seam the tutor router reads (#640, ADR 0027).
"""

from __future__ import annotations

import re

from pydantic_ai.messages import (
    ModelResponse,
    ToolCallPart,
)

from agents._decision_fixtures import DECISION_ANSWERS
from agents._providers import register_function_handler
from agents.e2e_handlers._common import _last_user_prompt_text, _structured_output

# ── Learning loop decision seam (PKG-05b) ───────────────────────────────────
#
# Content-driven in exactly one way (like the grader handler): E2E_DECISION_YES_TOKEN in
# the prompt → "yes" / the first listed OPTION key; else "no" / "none". The run's output
# type is read off info.output_tools[0], so the REAL schema validates. Keep in sync with
# tests/test_learning_decisions.py and tests/test_e2e_function_handlers.py.
E2E_DECISION_YES_TOKEN = "E2E_DECISION_YES"
E2E_DECISION_CONFIDENCE = 0.9
_OPTION_KEY_RE = re.compile(r"^OPTION (\S+):", re.M)


def _decision_handler(messages, info) -> ModelResponse:
    text, tool = _last_user_prompt_text(messages), info.output_tools[0]
    hit = E2E_DECISION_YES_TOKEN in text
    if "choice" in (tool.parameters_json_schema or {}).get("properties", {}):
        keys = _OPTION_KEY_RE.findall(text)
        args = {
            "choice": keys[0] if hit and keys else "none",
            "confidence": E2E_DECISION_CONFIDENCE,
        }
    else:
        args = {"answer": "yes" if hit else "no", "confidence": E2E_DECISION_CONFIDENCE}
    return ModelResponse(parts=[ToolCallPart(tool_name=tool.name, args=args)])


register_function_handler("learning_decision", _decision_handler)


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
