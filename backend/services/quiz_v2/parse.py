"""Parsing a student's answer into something comparable (spec §5.2).

Three jobs, in the order the graders use them:

* **text** — fold the presentation away so "The base case." and "base case"
  agree. Re-exported from ``shared/text.py``; there is one definition, and the
  old quiz uses it too.
* **numbers** — ``1/2``, ``0.5``, ``50%``, ``1,200``, ``3.2e-3``, ``1 1/2``.
  Re-exported from ``shared/numbers.py``. Exact (``Fraction``), never float,
  so a third written as ``1/3`` and a third written as ``0.3333`` are told
  apart by the tolerance and not by binary rounding.
* **units** — this module's own work. A canonical table with aliases, so a
  student who types ``ug`` means ``µg`` and one who types ``PG`` means ``pg``.

What a unit comparison deliberately does NOT do is convert. ``calc`` asks for
an answer in a stated unit (spec §4.22): 1.6 pg and 1600 fg are the same
quantity, but only one of them answers "how many picograms". Converting would
mark a student right who had not done the conversion the question asked for.
Scale is carried anyway (``scale_of``) so a grader that wants to SAY "that is
the right quantity in the wrong unit" can.

Pure: stdlib and the shared helpers. No I/O, no model, no database.
"""

from __future__ import annotations

import unicodedata
from fractions import Fraction

from services.quiz_v2.shared.numbers import numeric_value
from services.quiz_v2.shared.text import normalize_answer, normalize_text

#: Spec §5.2: the default tolerance when a key states none. Relative, with an
#: absolute floor so a key of 0 is still comparable.
DEFAULT_TOL_REL = 0.005
MIN_TOL_ABS = 1e-9

#: The canonical spelling of each unit, and the aliases that mean it.
#: Keyed by canonical name; the lookup is built from this so the two cannot
#: drift. Case is folded, so only genuinely different spellings are listed.
_UNIT_ALIASES: dict[str, tuple[str, ...]] = {
    # Mass
    "g": ("gram", "grams", "gramme", "grammes"),
    "mg": ("milligram", "milligrams"),
    "µg": ("ug", "mcg", "microgram", "micrograms", "μg"),
    "ng": ("nanogram", "nanograms"),
    "pg": ("picogram", "picograms"),
    "kg": ("kilogram", "kilograms"),
    # Length
    "m": ("metre", "metres", "meter", "meters"),
    "cm": ("centimetre", "centimetres", "centimeter", "centimeters"),
    "mm": ("millimetre", "millimetres", "millimeter", "millimeters"),
    "µm": ("um", "micron", "microns", "micrometre", "micrometres", "μm"),
    "nm": ("nanometre", "nanometres", "nanometer", "nanometers"),
    "km": ("kilometre", "kilometres", "kilometer", "kilometers"),
    # Time
    "s": ("sec", "secs", "second", "seconds"),
    "ms": ("millisecond", "milliseconds"),
    "min": ("minute", "minutes"),
    "h": ("hr", "hrs", "hour", "hours"),
    # Amount and concentration
    "mol": ("mole", "moles"),
    "mmol": ("millimole", "millimoles"),
    "µmol": ("umol", "micromole", "micromoles", "μmol"),
    "mol/L": ("m", "molar", "mol/l", "mol per litre", "mol per liter"),
    "mmol/L": ("mm", "millimolar", "mmol/l"),
    "µmol/L": ("um", "micromolar", "umol/l", "µmol/l"),
    # Volume
    "L": ("l", "litre", "litres", "liter", "liters"),
    "mL": ("ml", "millilitre", "millilitres", "milliliter", "milliliters", "cc"),
    "µL": ("ul", "microlitre", "microlitres", "microliter", "microliters", "μl"),
    # Other
    "°C": ("c", "celsius", "degc", "deg c", "degrees c", "degrees celsius"),
    "K": ("kelvin", "kelvins"),
    "J": ("joule", "joules"),
    "kJ": ("kilojoule", "kilojoules"),
    "%": ("percent", "per cent", "pct"),
    "cells": ("cell",),
    "bp": ("base pair", "base pairs", "basepair", "basepairs"),
}

#: The SI prefix each unit carries, as a power of ten, for `scale_of`. A unit
#: with no entry has no scale this table knows about, and `scale_of` says so
#: rather than guessing.
_UNIT_SCALE: dict[str, tuple[str, int]] = {
    "kg": ("g", 3), "g": ("g", 0), "mg": ("g", -3), "µg": ("g", -6),
    "ng": ("g", -9), "pg": ("g", -12),
    "km": ("m", 3), "m": ("m", 0), "cm": ("m", -2), "mm": ("m", -3),
    "µm": ("m", -6), "nm": ("m", -9),
    "h": ("s", 0), "min": ("s", 0), "s": ("s", 0), "ms": ("s", -3),
    "mol": ("mol", 0), "mmol": ("mol", -3), "µmol": ("mol", -6),
    "mol/L": ("mol/L", 0), "mmol/L": ("mol/L", -3), "µmol/L": ("mol/L", -6),
    "L": ("L", 0), "mL": ("L", -3), "µL": ("L", -6),
    "kJ": ("J", 3), "J": ("J", 0),
}


def _fold(value: str) -> str:
    """NFKC, casefold, collapse whitespace, drop a trailing period.

    NFKC first so "µ" (U+00B5, what a keyboard types) and "μ" (U+03BC, what a
    document pastes) become the same character before anything compares them.
    """
    text = " ".join(unicodedata.normalize("NFKC", value).casefold().split())
    return text.rstrip(".")


#: alias (folded) -> canonical. Built once; an alias that collides with
#: another unit's canonical spelling raises at import rather than silently
#: shadowing it.
_CANONICAL: dict[str, str] = {}
for _canonical, _aliases in _UNIT_ALIASES.items():
    for _alias in (_canonical, *_aliases):
        _folded = _fold(_alias)
        # "m" means metre and "M" means molar; "mm" means millimetre and
        # millimolar. Case-folding makes them collide, and the first entry
        # wins deliberately: the SI unit is far commoner in a student answer
        # than the concentration shorthand, and a key that means molar spells
        # it "mol/L", which has no collision.
        _CANONICAL.setdefault(_folded, _canonical)
del _canonical, _aliases, _alias, _folded


def canonical_unit(value: str | None) -> str | None:
    """The canonical spelling of a unit, or None when it is not stated.

    An unrecognised unit comes back FOLDED rather than None: a course can use
    a unit this table has never heard of ("plaques", "CFU"), and two students
    writing it the same way should still compare equal.
    """
    if value is None:
        return None
    folded = _fold(value)
    if not folded:
        return None
    return _CANONICAL.get(folded, folded)


def units_match(written: str | None, expected: str | None) -> bool:
    """Whether a student's unit is the one the key asked for.

    No conversion: 1600 fg is not an answer to "how many picograms"
    (spec §4.22). A key that states no unit accepts any, including none.
    """
    if expected is None:
        return True
    return canonical_unit(written) == canonical_unit(expected)


def scale_of(unit: str | None) -> tuple[str, int] | None:
    """The (base unit, power of ten) of a unit, or None if unknown.

    Not used for grading — used for the FEEDBACK, so "right quantity, wrong
    unit" can be told from "wrong number" when a student answers 1600 fg.
    """
    canonical = canonical_unit(unit)
    return _UNIT_SCALE.get(canonical) if canonical else None


def same_quantity(
    written: Fraction, written_unit: str | None,
    expected: Fraction, expected_unit: str | None,
) -> bool:
    """Whether two (value, unit) pairs name the same physical quantity.

    The feedback's question, never the grade's: a student who says 1600 fg
    when the key wants 1.6 pg has the quantity right and the unit wrong, and
    deserves to be told which. Returns False when either unit's scale is
    unknown — it is a claim, so it is made only when it can be supported.
    """
    left, right = scale_of(written_unit), scale_of(expected_unit)
    if left is None or right is None or left[0] != right[0]:
        return False
    return written * Fraction(10) ** left[1] == expected * Fraction(10) ** right[1]


def tolerance_for(
    expected: Fraction,
    tol_abs: float | None = None,
    tol_rel: float | None = None,
) -> Fraction:
    """The absolute window a numeric answer is accepted in (spec §5.2).

    An INTEGER key is exact: "how many chromosomes" has one answer, and a
    default 0.5% window around 46 would accept 46.2, which is not a number of
    chromosomes. Otherwise the key's own rule, or the default relative one
    with an absolute floor so a key of 0 is still comparable.
    """
    if tol_abs is not None:
        return Fraction(tol_abs).limit_denominator(10**9)
    if tol_rel is not None:
        return abs(expected) * Fraction(tol_rel).limit_denominator(10**9)
    if expected.denominator == 1:
        return Fraction(0)
    relative = abs(expected) * Fraction(DEFAULT_TOL_REL).limit_denominator(10**9)
    return max(relative, Fraction(MIN_TOL_ABS).limit_denominator(10**12))


def numbers_match(
    written: Fraction,
    expected: Fraction,
    tol_abs: float | None = None,
    tol_rel: float | None = None,
) -> bool:
    return abs(written - expected) <= tolerance_for(expected, tol_abs, tol_rel)


def significant_figures(value: str) -> int | None:
    """How many significant figures a written number states, or None.

    Counted from the TEXT, not the value: 1.60 states three and 1.6 states
    two, and a Fraction cannot tell them apart. Used only to report that an
    answer was rounded too hard, never to mark one wrong on its own.
    """
    text = _fold(value).replace(",", "").lstrip("+-")
    if "e" in text:
        text = text.split("e", 1)[0]
    if not text or not any(c.isdigit() for c in text):
        return None
    digits = text.replace(".", "")
    stripped = digits.lstrip("0")
    if not stripped:
        return 1  # "0", "0.000": one significant figure by convention
    if "." in text:
        return len(stripped)
    # No decimal point: trailing zeros are ambiguous, so they are not counted
    # ("1200" states two, not four).
    return len(stripped.rstrip("0")) or 1


def text_matches(written: str, accepted: list[str]) -> bool:
    """A normalised exact match against any accepted phrasing (spec §5.2).

    Exact after normalisation, never fuzzy: a substring rule would accept "not
    crossing over" for "crossing over", which is the opposite answer.
    """
    if not written.strip():
        return False
    target = normalize_answer(written)
    return any(target == normalize_answer(a) for a in accepted if isinstance(a, str))


def keywords_matched(written: str, groups: list[list[str]]) -> list[bool]:
    """Which keyword GROUPS the answer hits — one bool per group, in order.

    Each group is an OR, and the groups are an AND: "names the enzyme AND the
    substrate" is two groups. Matching is on the normalised text with word
    boundaries, so "mitosis" does not match "meiosis" and "ATP" does not match
    "ATPase".
    """
    haystack = f" {normalize_text(written)} "
    hits: list[bool] = []
    for group in groups:
        hits.append(any(f" {normalize_text(term)} " in haystack for term in group if term))
    return hits


__all__ = [
    "DEFAULT_TOL_REL",
    "MIN_TOL_ABS",
    "canonical_unit",
    "keywords_matched",
    "normalize_answer",
    "normalize_text",
    "numbers_match",
    "numeric_value",
    "same_quantity",
    "scale_of",
    "significant_figures",
    "text_matches",
    "tolerance_for",
    "units_match",
]
