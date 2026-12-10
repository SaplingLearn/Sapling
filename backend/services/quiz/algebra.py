"""Moved to services/quiz_v2/shared/algebra.py (quiz-v2 plan Phase 2 step 0).

This path is an ALIAS of that module, not a copy, so imports and
``patch("services.quiz.algebra.<name>")`` both land on the real one — the
same shape the #118 flat shims use. ``services/quiz_algebra.py`` aliases
this path, so it resolves to the same object too. New code imports
services.quiz_v2.
"""
import sys

from services.quiz_v2.shared import algebra

sys.modules[__name__] = algebra
