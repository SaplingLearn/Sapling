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
LensKey = Literal["ready", "exam", "bridges"]


def record_opened(user_id: str, concepts: int, courses: int) -> None:
    """Graph Mode was opened, on a map of this size."""
    events_service.log_event(
        "graph_mode.opened",
        category="usage",
        user_id=user_id,
        payload={"concepts": concepts, "courses": courses},
    )


def record_lens(user_id: str, lens: LensKey) -> None:
    """The student picked a lens."""
    events_service.log_event(
        "graph_mode.lens",
        category="usage",
        user_id=user_id,
        payload={"lens": lens},
    )


def record_action(user_id: str, kind: ActionKind, count: int) -> None:
    """A map tool answered: ``count`` is the concepts in the answer (a
    route's stops, a trace's chain, what a what-if opens, plan items added,
    the concepts a lasso circled for one quiz)."""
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
