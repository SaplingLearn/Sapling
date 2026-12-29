"""Shared by the LLM budget tests (#927)."""

from __future__ import annotations

import contextlib
from datetime import datetime, timedelta, timezone

import pytest
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import FunctionModel

from agents import _resilience
from agents._providers import _ResilientModelMixin
from services import llm_budget, request_context
from services.llm_budget import BudgetStatus


USER = "user_budget"
# Twelve hours from import, not the next UTC midnight: it is read once, and a
# run that crossed midnight saw a reset in the past, which disables the status
# cache and failed the caching tests (CI at 23:55 UTC, 2026-12-10). Still
# under a day, as the Retry-After assertion needs.
RESET = datetime.now(timezone.utc) + timedelta(hours=12)


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    _resilience.reset_for_tests()
    monkeypatch.setenv("SAPLING_FLAG_LLM_FALLBACK", "off")
    monkeypatch.setenv("SAPLING_FLAG_LLM_BUDGET", "on")
    llm_budget.clear_llm_budget_cache()
    yield
    llm_budget.clear_llm_budget_cache()
    _resilience.reset_for_tests()


def _over(limit=2.0):
    return BudgetStatus(limit=limit, used=limit, source="tier:free", reset_at=RESET)


@contextlib.contextmanager
def session_user(user_id: str | None = USER):
    """What RequestIDMiddleware + auth_guard leave behind for a request."""
    view = request_context.RequestView({"state": {"user_id": user_id} if user_id else {}})
    token = request_context._REQUEST_CTX.set(view)
    try:
        yield
    finally:
        request_context._REQUEST_CTX.reset(token)


class _ResilientFn(_ResilientModelMixin, FunctionModel):
    def __init__(self, function=None, *, stream_function=None, task="chat_tutor",
                 fallback=True, model_name="claude-sonnet-5-5"):
        super().__init__(function, stream_function=stream_function, model_name=model_name)
        self._init_resilience(provider="anthropic", task=task, allow_fallback=fallback)


def _counting(text="ok"):
    calls = {"n": 0}

    def fn(messages, info):
        calls["n"] += 1
        return ModelResponse(parts=[TextPart(text)])

    return fn, calls
