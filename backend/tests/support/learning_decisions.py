"""Shared by the learning-decision grader tests (#927)."""

from __future__ import annotations

from pydantic_ai.messages import ModelResponse, ToolCallPart
from pydantic_ai.models.function import FunctionModel


QUESTION = "Why does every recursive function need a base case?"
REFERENCE = "The base case stops the recursion; without it the stack grows until overflow."

WRONG = {
    "w_loop": "confuses recursion with a loop",
    "w_speed": "says the base case is only for speed",
}


def _scripted(outputs: list[dict]):
    """FunctionModel emitting each dict in turn through the run's output tool."""
    calls = {"n": 0, "prompts": []}

    def handler(messages, info):
        calls["prompts"].append(messages[-1].parts[-1].content)
        payload = outputs[min(calls["n"], len(outputs) - 1)]
        calls["n"] += 1
        return ModelResponse(
            parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=payload)]
        )

    return FunctionModel(handler), calls
