"""The one reading of a stated final answer (spec §13 A34).

`answer_tokens` turns an answer into a run of comparable tokens;
validate_draft checks a draft's final_answer with it and learning/leak.py
matches the stored final_answer in tutor text with it. It must not import
learning.leak: the upload path validates drafts and must not load the dark
PKG-06 layer. Pure. Split out of learning/checks.py, which re-exports every
name here.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from typing import NamedTuple

# ── answer normalisation (A34) ─────────────────────────────────────────────
#
# A final answer is compared as a run of tokens: a number (ASCII digits, a
# thousands-separated "1,250" whole, a decimal part, a bare ".5") by its value,
# a word (any letters) casefolded, or one math symbol. Before tokenizing,
# "**" is "^", a superscript run is "^" and its characters ("x²" = "x^2",
# "10⁻³" = "10^-3"), a multiplication sign (* × · ⋅ ∙ ∗) is juxtaposition,
# a minus sign or en dash is "-", and any other non-ASCII character is NFKC-
# folded. Whitespace, brackets and sentence punctuation are no token, so
# "6 x ^ 2", "6*x**2", "6x²" and "(6x^2)." are all 6 x ^ 2.

_SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ"
_FROM_SUPERSCRIPT = str.maketrans(_SUPERSCRIPTS, "0123456789+-=()ni")
_POWER = "**"
_EXPONENT = "^"
_TIMES = frozenset("*×·⋅∙∗")
_MINUS = frozenset("\u2212\u2012\u2013")  # minus sign, figure dash, en dash
_JUXTAPOSE = " "
_ANSWER_TOKEN = re.compile(
    r"([0-9]{1,3}(?:,[0-9]{3})+(?![0-9])(?:\.[0-9]+)?|[0-9]+(?:\.[0-9]+)?|\.[0-9]+)"
    r"|([^\W\d_]+)"
    r"|([-+=<>/^%±≤≥≠≈√∑∏∫∂∞→←⇒⇔÷])"
)


class AnswerToken(NamedTuple):
    value: str  # a number's canonical spelling, a casefolded word, or one symbol
    start: int  # span in the ORIGINAL text (a rewrite keeps its source span)
    end: int
    number: bool


def number_value(text: str) -> str:
    """A number's canonical spelling: no separators, leading or trailing zeros
    ("01,250.0" -> "1250", ".50" -> "0.5")."""
    whole, _, frac = text.replace(",", "").partition(".")
    whole, frac = whole.lstrip("0") or "0", frac.rstrip("0")
    return f"{whole}.{frac}" if frac else whole


def _fold(ch: str) -> str:
    piece = ch if ch.isascii() else unicodedata.normalize("NFKC", ch)
    return "".join(_JUXTAPOSE if c in _TIMES else "-" if c in _MINUS else c for c in piece)


def _normalised(text: str) -> tuple[str, list[tuple[int, int]]]:
    """`text` rewritten as above, with the original span of each character. A
    superscript run is one unit: every character it becomes (its "^" too)
    spans the whole run, so a stripper never masks part of it (the rest would
    start a new run and read as a new "^")."""
    out: list[str] = []
    spans: list[tuple[int, int]] = []
    i = 0
    while i < len(text):
        end = i
        while end < len(text) and text[end] in _SUPERSCRIPTS:
            end += 1
        if end > i:
            piece = _EXPONENT + text[i:end].translate(_FROM_SUPERSCRIPT)
        elif text.startswith(_POWER, i):
            piece, end = _EXPONENT, i + len(_POWER)
        else:
            piece, end = _fold(text[i]), i + 1
        out.append(piece)
        spans.extend([(i, end)] * len(piece))
        i = end
    return "".join(out), spans


def answer_tokens(text: str | None) -> list[AnswerToken]:
    """The A34 tokens of `text`, each with its span in `text`."""
    norm, spans = _normalised(text or "")
    tokens = []
    for m in _ANSWER_TOKEN.finditer(norm):
        number, word, symbol = m.groups()
        if number is not None:
            value = number_value(number)
        elif word is not None:
            value = word.casefold()
        else:
            value = symbol
        tokens.append(
            AnswerToken(value, spans[m.start()][0], spans[m.end() - 1][1], number is not None)
        )
    return tokens


def answer_run(text: str | None) -> tuple[str, ...]:
    return tuple(t.value for t in answer_tokens(text))


def find_runs(values: Sequence[str], run: Sequence[str]) -> list[int]:
    """Every index at which `run` occurs in `values` as consecutive tokens; []
    for an empty run."""
    run = tuple(run)
    if not run:
        return []
    k = len(run)
    return [
        i
        for i in range(len(values) - k + 1)
        if values[i] == run[0] and tuple(values[i : i + k]) == run
    ]


def contains_run(values: Sequence[str], run: Sequence[str]) -> bool:
    return bool(find_runs(values, run))


def answer_in(text: str | None, answer: str | None) -> bool:
    """Whether `answer` occurs in `text` as a whole run of answer tokens (an
    answer with no token occurs nowhere)."""
    return contains_run(answer_run(text), answer_run(answer))


def states_final_answer(item) -> bool:
    """A34: whether the item states a final answer — what a leak check needs
    (a legacy row's is None). The served-text scan reads every posed item that
    states one, a held item included (learning/served_scan.py)."""
    return bool(answer_run(getattr(item, "final_answer", None)))
