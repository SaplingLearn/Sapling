"""The one tool registry /mcp serves (services/mcp/server.py lists and calls
it). A tool is a :class:`ToolSpec`: its name, what Claude is told, its
argument model (validated before the body runs; unknown keys refused) and
its body, a thin wrapper over the service function the web app's route uses.

Which tools exist is decided in ``catalog`` (and pinned by
tests/test_mcp_tools.py::test_the_registered_tools_are_exactly_the_allowed_set):
nothing that answers quizzes or flashcards, moves mastery, writes evidence,
grades or scores, deletes, touches check items or shared rows, or shares
anything into course RAG.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ConfigDict

from services.mcp.tokens import Principal


class Args(BaseModel):
    """Every tool's arguments: unknown keys are refused, so an argument a
    tool does not take (a user id, a provenance field) can never ride in."""

    model_config = ConfigDict(extra="forbid")


class NoArgs(Args):
    pass


#: A body, ``(principal, args) -> dict``: sync (run in a worker thread) or
#: async (awaited on the loop; it hops every sync PostgREST call off the loop
#: itself). ``args`` is an instance of the spec's own ``args`` model.
Body = Callable[[Principal, Any], Any]


@dataclass(frozen=True)
class ToolSpec:
    name: str
    title: str
    description: str
    args: type[BaseModel]
    run: Body
    read_only: bool = True


TOOLS: dict[str, ToolSpec] = {}


def register(spec: ToolSpec) -> ToolSpec:
    if spec.name in TOOLS:
        raise ValueError(f"MCP tool {spec.name!r} registered twice")
    TOOLS[spec.name] = spec
    return spec
