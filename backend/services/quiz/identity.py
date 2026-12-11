"""Moved to services/quiz_v2/shared/identity.py (quiz-v2 plan Phase 2 step 0).

Quiz v2 keys its repetition guard and per-item statistics on the same hash,
and Phase 4 deletes this package, so the definition had to move out from
under it. Every name is re-exported here unchanged — ``question_hash``,
``wire_question_hash``, ``normalize_text`` and ``QUESTION_HASH_LEN`` — so
the old import path and the ``services.quiz_identity`` shim both still work.

Reached through the package __init__, not services.quiz_v2.shared.identity:
a domain imports another domain only through its exports (.importlinter).
"""
from __future__ import annotations

from services.quiz_v2 import (  # noqa: F401  (re-export, quiz-v2 step 0)
    QUESTION_HASH_LEN,
    normalize_text,
    question_hash,
    wire_question_hash,
)

__all__ = ["QUESTION_HASH_LEN", "normalize_text", "question_hash", "wire_question_hash"]
