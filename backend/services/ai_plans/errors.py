"""
backend/services/ai_plans/errors.py

Domain errors the AI-plans package raises instead of ``HTTPException`` (no
``fastapi`` in a domain package, #118). ``routes/admin_llm.py`` and
``routes/profile.py`` map each class to its status; ``detail`` is the
client-facing message.
"""
from __future__ import annotations


class AiPlanError(Exception):
    def __init__(self, detail: str):
        super().__init__(detail)
        self.detail = detail


class UnknownUser(AiPlanError):
    """404: no account has this id."""


class UnknownTier(AiPlanError):
    """404: the tier slug is not free / plus / pro."""


class InvalidPlan(AiPlanError):
    """422: a value the tables' CHECK constraints would refuse."""


class SpendUnavailable(AiPlanError):
    """503: the spend read failed. Never answered with made-up zeros."""
