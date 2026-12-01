"""W8.3: Study Hub's learner-next read (Focus / Quick Reviews).

Returns the three uncapped buckets from ``services.learner_next.learner_next``
so Hub Focus and Quick Reviews share the same FSRS-due / misconception /
ready set as ``GET /api/quiz/plan`` (before that route's per-course cap).

A failed state read → 503.
"""
from __future__ import annotations

import logging

from fastapi import HTTPException

from services import learner_next as ln

logger = logging.getLogger("routes.study")


def get_next(user_id: str, course_id: str | None = None) -> dict:
    """``{due, misconceptions, ready}`` for the Study hub.

    Each entry matches one ``GET /api/quiz/plan`` concept dict. Uncapped —
    Quiz applies ``QUIZ_PLAN_MAX_CONCEPTS`` on its own path.
    """
    try:
        return ln.learner_next(user_id, course_id)
    except Exception as exc:
        logger.warning("study: next unavailable (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=503,
            detail="The study next plan is unavailable right now.",
        ) from exc
