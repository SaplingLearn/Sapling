"""Moved to services/quiz_v2/shared/repetition.py (quiz-v2 plan Phase 2 step 0).

This path is an ALIAS of that module, not a copy, so imports and
``patch("services.quiz.repetition.<name>")`` both land on the real one — the
same shape the #118 flat shims use, and what the E6 tests patch through.
``services/quiz_repetition.py`` aliases this path, so it resolves to the
same object too. New code imports services.quiz_v2.
"""
import sys

from services.quiz_v2.shared import repetition

sys.modules[__name__] = repetition
