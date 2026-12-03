"""Helpers quiz v2 and the old quiz both use (plan Phase 2 step 0).

These are the pieces of ``services/quiz/`` that outlive it: Phase 4 deletes the
old quiz package, and anything it shares with v2 has to have moved out first or
the delete takes working code with it. Nothing here imports ``services.quiz``,
so the dependency only ever points this way.

Each module is pure unless its docstring says otherwise.
"""

from __future__ import annotations

from services.quiz_v2.shared.algebra import equivalent_algebra, parse_algebra
from services.quiz_v2.shared.identity import (
    QUESTION_HASH_LEN,
    question_hash,
    wire_question_hash,
)
from services.quiz_v2.shared.numbers import numeric_value
from services.quiz_v2.shared.repetition import (
    RECENT_QUESTION_LIMIT,
    RecentQuestion,
    recent_question_identities,
)
from services.quiz_v2.shared.text import WRAPPING, normalize_answer, normalize_text

__all__ = [
    "QUESTION_HASH_LEN",
    "RECENT_QUESTION_LIMIT",
    "RecentQuestion",
    "WRAPPING",
    "equivalent_algebra",
    "normalize_answer",
    "normalize_text",
    "numeric_value",
    "parse_algebra",
    "question_hash",
    "recent_question_identities",
    "wire_question_hash",
]
