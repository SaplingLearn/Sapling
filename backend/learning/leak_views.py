"""The views the answer-leak detector judges a text in (spec §13 A173, #920). Pure.

learning/leak.py matches plain-text tokens. A tutor that writes rendered math
(KaTeX, `$…$`) spells an answer in source the student never sees, so leak.py
judges every text in up to three VIEWS (its module docstring, VIEWS) and this
module says how each view reads a text and a key:

    seen(text) -> str            the RENDERED reading: learning/tex_plain.py's
                                 rewrite with `marks` and `fold` (an
                                 emphasised capital keeps its emphasis, ASCII
                                 spellings of math are symbols)
    math_seen(text) -> str       the MATH reading of a text that holds its own
                                 math spans (a reference, a prompt)
    math_key(text) -> str        the MATH reading of a key (a final answer, an
                                 option's text): its own spans read as math;
                                 a key with none read AS IF it stood in one
                                 only when it looks like math
    looks_like_math(text)        the predicate behind that
    text_views(text) -> TextViews the emitted text's renderings, computed once
    views_of(text)               the same, none for a text that is its own
                                 rendering

Stdlib and learning.tex_plain only, no I/O. The views only ADD hits: nothing
here takes away a hit of the source view (leak.py, VIEWS).

LOOKS LIKE MATH. A key that holds no math span is read letters-apart only when
it holds a digit or a math symbol (`_MATH_SYMBOLS`: "= + - * / ^ < > ≤ ≥ ≠ √ π
∞ → …") AND every run of letters in it is at most `_MATH_LETTER_RUN` letters
long. "PV = nRT", "F = ma", "2xy", "1/2 mv^2", "2πr", "x ≥ 3", "9.8 m/s^2",
"ΔH = -92 kJ", "x ≡ 3 (mod 5)" do; "mitochondrion", "linear time", "first
order reaction", "an", "is", "O(n log n)", "90 degrees", "2 moles" do not. A
plain word is never read letters-apart, so "$a_n$" ("a", "n") and "$i s$"
("i", "s") can never state the key "an" or "is" in the math view; a word key
is matched there only where the text sets it as a word (outside a span, in
"\\text{…}").
"""

from __future__ import annotations

import re
from typing import NamedTuple

from learning.tex_plain import Detexed, detex, folds, has_math, has_tex, read_as_math

#: the symbols that make a key with no math span look like math (with a digit)
_MATH_SYMBOLS = frozenset("=+-*/^<>≤≥≠≈√∛∜π∞→←⇒⇔↔±∓÷×·∑∏∫∂≡∝∼%!|′")
#: the longest letter run a key read as math may hold: "mod", "sin", "kJ"
_MATH_LETTER_RUN = 3
_LETTER_RUN = re.compile(r"[^\W\d_]+")


def seen(text: str | None) -> str:
    """`text` as rendered: the rendered view's reading of it."""
    return detex(text or "", marks=True, fold=True).text


def math_seen(text: str | None) -> str:
    """`text` read in the math view: its math spans as math, the rest as rendered."""
    return detex(text or "", marks=True, math=True, fold=True).text


def looks_like_math(text: str | None) -> bool:
    """A plain key reads as math (module docstring, LOOKS LIKE MATH)."""
    text = text or ""
    if not any(ch.isdigit() or ch in _MATH_SYMBOLS for ch in text):
        return False
    return all(len(run) <= _MATH_LETTER_RUN for run in _LETTER_RUN.findall(text))


def math_key(text: str | None) -> str:
    """A key (final answer, option text) read in the math view: its own math
    spans as math; with none, as if it stood in one when it looks like math
    (tex_plain.read_as_math: an operator name such as "sin" stays one word,
    as the emitted text's "\\sin" does), else as rendered."""
    if has_math(text):
        return math_seen(text)
    rendered = seen(text)
    return read_as_math(rendered) if looks_like_math(rendered) else rendered


def differs(text: str | None) -> bool:
    """The rendered reading of `text` may differ from `text` (it holds TeX or
    an ASCII spelling the fold rewrites): False guarantees `seen(text) == text`."""
    return has_tex(text) or folds(text)


class TextViews(NamedTuple):
    """An emitted text's renderings, computed once per text (the served scan
    slices one long text's renderings into windows)."""

    seen: Detexed | None  # the rendered view; None when it is the text itself
    math: Detexed | None  # the math view; None when the text opens no math span


def text_views(text: str) -> TextViews:
    rendered = detex(text, marks=True, fold=True) if differs(text) else None
    math = detex(text, marks=True, math=True, fold=True) if has_math(text) else None
    return TextViews(rendered, math)


_NO_VIEWS = TextViews(None, None)


def views_of(text: str) -> TextViews:
    """The renderings of an emitted text (none for a text that is its own)."""
    return text_views(text) if differs(text) else _NO_VIEWS
