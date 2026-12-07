"""Graph Mode's usage events (spec 8.8).

Counts and enums only: a payload never carries a concept's name, a
question's text or an id. Each goes through ``events_service.log_event``
(which also feeds the PostHog mirror), and that call never raises and never
blocks, so these are safe on the event loop.
"""

from __future__ import annotations

from typing import Literal

from services import events_service

ActionKind = Literal["route", "trace", "what_if", "plan", "lasso"]


def record_action(user_id: str, kind: ActionKind, count: int) -> None:
    """A map tool answered: ``count`` is the concepts in the answer (a
    route's stops, a trace's chain, what a what-if opens, plan items added)."""
    events_service.log_event(
        "graph_mode.action",
        category="usage",
        user_id=user_id,
        payload={"kind": kind, "count": count},
    )


def record_clov_asked(user_id: str, kind: str, count: int) -> None:
    """The student typed a question to Clov over ``count`` concepts."""
    events_service.log_event(
        "graph_mode.clov_asked",
        category="usage",
        user_id=user_id,
        payload={"kind": kind, "count": count},
    )
