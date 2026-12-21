"""Helpers every E2E handler module shares: the last user prompt's text and the
structured-output handler factory.
"""

from __future__ import annotations

from pydantic_ai.messages import (
    ModelResponse,
    ToolCallPart,
)

from agents._providers import FunctionModelHandler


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


def _structured_output(args: dict) -> FunctionModelHandler:
    """Handler emitting `args` through the agent's registered output tool, so
    the REAL output schema validates the payload before the agent returns."""

    def handler(messages, info) -> ModelResponse:
        return ModelResponse(
            parts=[ToolCallPart(tool_name=info.output_tools[0].name, args=args)]
        )

    return handler
