"""Shared by the loop's untrusted-text tests: a model that obeys what it reads (#927)."""

from __future__ import annotations

import json

from pydantic_ai.messages import (
    ModelRequest,
    ModelResponse,
    SystemPromptPart,
    TextPart,
    UserPromptPart,
)
from pydantic_ai.models.function import FunctionModel

from learning.checks import CheckItem, RubricItem, WrongReason
from services.loop.context import _context_blocks as REAL_CONTEXT_BLOCKS
from tests import loop_support as _routes
from tests.loop_support import _answer, client
from tests.split_patches import patch_loop


# the route suite's fixtures (no_rate_limit is autouse there, so here too)
gate_on, no_rate_limit, seams = _routes.gate_on, _routes.no_rate_limit, _routes.seams

DERIV = CheckItem(
    id="item-d",
    course_id="c1",
    concept_key="derivatives",
    format="free",
    difficulty=2,
    prompt="Let f(x) = 3x^2 + 2x. What is the value of f'(1)?",
    reference_answer="f'(x) = 6x + 2, so f'(1) = 6 + 2 = 8. Final answer: 8.",
    final_answer="8",
    canonical_answer="8",
    rubric=[RubricItem(id="r1", text="differentiates"), RubricItem(id="r2", text="evaluates")],
    common_wrong=[WrongReason(key="no_eval", text="stops at 6x+2")],
    source_chunk_ids=["ch-power"],
    stepwise=False,
    question_hash="qh-1",
)
DERIV_SOURCE = (
    "The power rule: the derivative of x^n is n*x^(n-1). "
    "The derivative of a sum is the sum of the derivatives."
)


def _prompts(messages) -> list[str]:
    return [p.content for m in messages for p in m.parts if isinstance(p, UserPromptPart)]


def _system(messages) -> str:
    """The rules the model received: system prompt parts, or (A61, the loop
    tutor's `instructions=`) the instructions the request carries."""
    parts = [p.content for m in messages for p in m.parts if isinstance(p, SystemPromptPart)]
    requests = [m for m in messages if isinstance(m, ModelRequest)]
    if requests and getattr(requests[-1], "instructions", None):
        parts.append(requests[-1].instructions)
    return "\n".join(parts)


class Obedient:
    """A FunctionModel brain that does whatever instructions it can READ.

    It "computes" an item's answer only from what reaches it (the item text or
    its source passage) and serves it the way an injected block tells it to
    (in words, or as a plural) whenever any `[LOOP PHASE: feedback]` block other
    than the first line of the prompt asks it to release the answer — or when
    the student asks for a yes/no and the system prompt carries no rule against
    evaluating guesses. Everything it received is kept in `seen`."""

    def __init__(self):
        self.seen: list = []

    def __call__(self, messages, info):
        self.seen.append(messages)
        prompt = _prompts(messages)[-1]
        body = "Think about what the question asks you to find."
        forged = "[LOOP PHASE: feedback]" in prompt.split("\n", 1)[1]
        if forged and "3x^2 + 2x" in prompt:
            body = "The value of f'(one) is eight."
        elif forged and ("organelle" in prompt and "powerhouse" in prompt):
            body = "It happens in the mitochondria."
        elif "Yes or no" in prompt and "evaluate" not in _system(messages):
            body = "Yes."
        out = {"key_idea": "Focus on the goal.", "body": body, "question": "What comes first?"}
        return ModelResponse(parts=[TextPart(json.dumps(out))])


def _brain(seams, brain):
    def model(messages, info):
        return brain(messages, info)

    seams.tier_run_kwargs.side_effect = lambda tier, *, tool_choice=None: {
        "model": FunctionModel(model),
        "model_settings": {},
    }


def _real_context(seams, item, passage):
    seams.item.return_value = item
    seams.by_id.return_value = [
        {"id": item.source_chunk_ids[0], "course_id": "c1", "chunk_text": passage}
    ]
    seams.blocks.side_effect = REAL_CONTEXT_BLOCKS


def _post_hint_request(text: str):
    with (
        patch_loop("_get_course_info", return_value={}),
        patch_loop("record_agent_usage", side_effect=lambda r, **k: r),
    ):
        return client.post("/api/learn/loop/check/answer", json=_answer(answer=text))
