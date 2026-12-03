"""Text normalisation shared by the old quiz and quiz v2 (spec §5.2).

Moved here from ``services/quiz/grading.py`` and ``services/quiz/identity.py``
so Phase 4 can delete ``services/quiz/`` without taking the normalisers with
it (plan Phase 2 step 0). Both old modules now import these names, so there is
exactly one definition of each and no behaviour changed in the move.

Pure: stdlib only, no I/O, no model, no database.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any

# Sentence punctuation and quotes a student (or the model's key) wraps an
# answer in. Deliberately not every punctuation character: "C#" and "C++" must
# not collapse to "C", and "n!" must not collapse to "n".
WRAPPING = ".,;:?\"'“”‘’`"

_LEADING_ARTICLE = re.compile(r"^(?:a|an|the)\s+(?=\S)")


def normalize_answer(value: str) -> str:
    """Fold case, whitespace, wrapping punctuation and one leading article.

    Applied to BOTH sides, so "The base case." and "base case" agree. Still an
    exact comparison afterwards: no substring or fuzzy matching.
    """
    text = " ".join(unicodedata.normalize("NFKC", value).casefold().split())
    text = text.strip(WRAPPING + " ")
    text = _LEADING_ARTICLE.sub("", text)
    return text.strip(WRAPPING + " ")


def normalize_text(value: Any) -> str:
    """Collapse a stem or option to its identity-bearing form.

    `str.split()` with no argument splits on arbitrary runs of whitespace
    (including tabs and newlines), so this folds re-wrapped text to the same
    string. `casefold` rather than `lower` — it is the correct fold for
    non-ASCII text, which concept names genuinely contain.

    Weaker than `normalize_answer` on purpose: identity must not be changed by
    dropping punctuation, because two items that differ only in punctuation are
    two items.
    """
    if value is None:
        return ""
    return " ".join(str(value).split()).casefold()


__all__ = ["WRAPPING", "normalize_answer", "normalize_text"]
