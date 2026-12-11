"""Number parsing shared by the old quiz and quiz v2 (spec §5.2).

Moved here from ``services/quiz/grading.py`` (plan Phase 2 step 0) so Phase 4
can delete ``services/quiz/`` without taking the parser with it. The old module
imports ``numeric_value`` from here, so there is one definition and the move
changed no behaviour.

Pure: stdlib only, no I/O, no model, no database.
"""

from __future__ import annotations

import re
import unicodedata
from fractions import Fraction

_THOUSANDS = re.compile(r"[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?")
_MIXED = re.compile(r"([+-]?)(\d{1,40})\s+(\d{1,40}/\d{1,40})")


def numeric_value(value: str) -> Fraction | None:
    """Parse exact decimal, scientific, fraction, mixed-number (``1 1/2``),
    thousands-separated (``1,000``) or percentage notation.

    Bounded digits/exponents avoid pathological integer allocation. Units and
    algebra are intentionally rejected rather than guessed or executed, and a
    comma is accepted only in strict groups of three (``1,5`` stays ambiguous).
    """
    value = unicodedata.normalize("NFKC", value).strip().replace("−", "-").replace("⁄", "/")
    if len(value) > 128:
        return None
    percent = value.endswith("%")
    if percent:
        value = value[:-1].strip()
    if _THOUSANDS.fullmatch(value):
        value = value.replace(",", "")
    value = re.sub(r"\s*/\s*", "/", value)
    mixed = _MIXED.fullmatch(value)
    if mixed:
        whole = numeric_value(mixed.group(2)) or Fraction(0)
        part = numeric_value(mixed.group(3))
        if part is None:
            return None
        result = whole + part
        result = -result if mixed.group(1) == "-" else result
        return result / 100 if percent else result
    number = r"[+-]?(?:\d{1,40}(?:\.\d{0,40})?|\.\d{1,40})(?:[eE][+-]?\d{1,2})?"
    if not re.fullmatch(rf"{number}(?:/{number})?", value):
        return None
    try:
        parts = value.split("/")
        result = Fraction(parts[0])
        if len(parts) == 2:
            result /= Fraction(parts[1])
        return result / 100 if percent else result
    except (ValueError, ZeroDivisionError, OverflowError):
        return None


__all__ = ["numeric_value"]
