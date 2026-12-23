"""The final-answer rule of the answer-leak detector (spec §13 A34; the
strict notations of A38's fix round m7; the inflections of PKG-07 review
round 3; the rendered views' bounds and mixed numbers of A173). Pure.

learning/leak.py's module docstring states the rule; this module holds the
answer's token run and canonical value, the values a text writes in other
notations (number words, fractions, percentages, mixed numbers), and the
token runs matched up to inflection.
"""

from __future__ import annotations

import math
import os
import re
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from typing import NamedTuple

from learning import _number_words as nw
from learning import params
from learning.checks import (
    AnswerToken,
    _stated_value,
    answer_run,
    answer_tokens,
    find_runs,
    number_value,
    written_value,
)

#: the n-gram rule's tokens: ASCII alphanumeric runs
_TOKEN = re.compile(r"[A-Za-z0-9]+")
# PKG-04's canonical_answer is "one number as plain decimal text" (float()-
# parseable at write time). A sign and an e-notation exponent are not part of
# the matched mantissa (group 1): "-3" matches a "3", "6.022e23" a "6.022";
# the whole match, unsigned, is the magnitude a number written in any
# notation is compared with.
_CANONICAL = re.compile(
    r"[-+]?((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?"
)


class _Answer(NamedTuple):
    run: tuple[str, ...]  # the final answer as answer-token values
    canonical: str | None  # the canonical_answer's mantissa, when it is a number
    magnitude: Decimal | None  # the canonical_answer's full value, unsigned


def _canonical_value(canonical_answer: str | None) -> tuple[str | None, Decimal | None]:
    if canonical_answer is None:
        return None, None
    m = _CANONICAL.fullmatch(str(canonical_answer).strip())
    if not m:
        return None, None
    try:
        magnitude = abs(Decimal(m.group(0).replace(",", "")))
    except InvalidOperation:
        magnitude = None
    return number_value(m.group(1)), magnitude


def _answer(final_answer: str | None, canonical_answer: str | None) -> _Answer:
    if not isinstance(final_answer, str):
        raise ValueError("final_answer is required (A34): pass the item's decrypted final_answer")
    run = answer_run(final_answer)
    if not run:
        raise ValueError(f"final_answer {final_answer!r} holds no answer token (A34)")
    return _Answer(run, *_canonical_value(canonical_answer))


def _answer_hits(toks: list[AnswerToken], answer: _Answer) -> list[tuple[int, int]]:
    """The spans of every final-answer run in `toks` and, for a numeric item,
    of every number with the canonical mantissa, of every number whose written
    value (its exponent included, spanned too) is the canonical value, and of
    every number that is that value without its exponent."""
    values = [t.value for t in toks]
    k = len(answer.run)
    hits = [(toks[i].start, toks[i + k - 1].end) for i in find_runs(values, answer.run)]
    if answer.canonical is not None:
        hits += [(t.start, t.end) for t in toks if t.number and t.value == answer.canonical]
    if answer.magnitude is not None:
        for i, t in enumerate(toks):
            if not t.number:
                continue
            value, last = written_value(values, i)
            if value == answer.magnitude:
                hits.append((t.start, toks[last].end))
            elif Decimal(t.value) == answer.magnitude:
                # The bare number counts too, whatever exponent follows it (as
                # the mantissa rule does): a text that drops the exponent
                # still states the value.
                hits.append((t.start, t.end))
    return hits


# ── strict mode: a numeric answer's value in other notations (A38 fix round, m7) ──

_WORD = re.compile(r"[A-Za-z]+")
_WORD_GAP = re.compile(r"[\s-]{1,4}")
_LATEX_FRACTION = re.compile(
    r"\\[dt]?frac\s{0,4}\{\s{0,4}(?P<num>[0-9]{1,12}(?:\.[0-9]{1,12})?)\s{0,4}\}"
    r"\s{0,4}\{\s{0,4}(?P<den>[0-9]{1,12}(?:\.[0-9]{1,12})?)\s{0,4}\}"
)


class _Numeric(NamedTuple):
    value: Fraction  # the answer's magnitude
    percent: bool  # the final answer is itself a percentage


# The rendered views read numbers the raw view never met (a "\\frac" of a
# 5000-digit numerator, a "10^{3000000}" exponent): there a number is compared
# by value only up to these bounds, and by its spelling past them, so no view
# raises or stalls where the raw view does not (spec §13 A173, F5).
_MAX_VALUE_DIGITS = 64
_MAX_EXPONENT = 1000


def _numeric(final_answer: str, answer: _Answer, *, bounded: bool = False) -> _Numeric | None:
    """The numeric answer strict mode compares against: the canonical_answer's
    magnitude, else the value the final answer states; None for a free answer
    (and, `bounded`, for a stated value past 10^±_MAX_EXPONENT)."""
    toks = answer_tokens(final_answer)
    percent = any(t.value in ("%", "percent") for t in toks)
    if answer.magnitude is not None:
        return _Numeric(Fraction(answer.magnitude), percent)
    if bounded and any(t.number and len(t.value) > _MAX_VALUE_DIGITS for t in toks):
        return None
    try:
        stated = _stated_value(toks)
    except (ArithmeticError, ValueError):
        return None
    if stated is None or (bounded and stated and abs(stated.adjusted()) > _MAX_EXPONENT):
        return None
    return _Numeric(abs(Fraction(stated)), percent)


class _Word(NamedTuple):
    text: str  # lowercased
    start: int
    end: int


def _integer_phrase(words: list[_Word], i: int, text: str) -> tuple[int, int]:
    """(index after, value) of the number-word phrase starting at words[i]
    ("seven", "twenty-five", "one hundred and five"); index i when none."""
    total = current = 0
    j = i
    last = ""  # "unit" | "tens" | "scale"
    while j < len(words):
        w = words[j].text
        if j > i and not _WORD_GAP.fullmatch(text[words[j - 1].end : words[j].start]):
            break
        if w == "and" and last == "scale" and j + 1 < len(words):
            nxt = words[j + 1].text
            if nxt in nw.UNITS or nxt in nw.TENS:
                j += 1
                continue
            break
        if w in nw.UNITS and last in ("", "tens", "scale"):
            if last == "tens" and nw.UNITS[w] >= nw.TEN:
                break
            current += nw.UNITS[w]
            last = "unit"
        elif w in nw.TENS and last in ("", "scale"):
            current += nw.TENS[w]
            last = "tens"
        elif w in nw.SCALES and last in ("unit", "tens"):
            scale = nw.SCALES[w]
            if scale == nw.HUNDRED:
                current *= nw.HUNDRED
            else:
                total += current * scale
                current = 0
            last = "scale"
        else:
            break
        j += 1
    return j, total + current


def _number_word_values(text: str) -> list[tuple[Fraction, int, int]]:
    """Every number written in words in `text`, with its span: integers,
    fractions ("one half", "a quarter", "three quarters", a bare "half") and
    percentages ("fifty percent" is 0.5; its integer 50 counts too)."""
    words = [_Word(m.group().lower(), m.start(), m.end()) for m in _WORD.finditer(text)]
    out: list[tuple[Fraction, int, int]] = []

    def next_is(k: int, table) -> bool:
        """words[k] exists, is in `table`, and only a word gap parts it from words[k-1]."""
        return (
            k < len(words)
            and words[k].text in table
            and bool(_WORD_GAP.fullmatch(text[words[k - 1].end : words[k].start]))
        )

    i = 0
    while i < len(words):
        word = words[i]
        j, value = _integer_phrase(words, i, text)
        if j == i:
            if word.text in ("a", "an") and next_is(i + 1, nw.DENOMINATORS):
                denominator = words[i + 1]
                out.append(
                    (Fraction(1, nw.DENOMINATORS[denominator.text]), word.start, denominator.end)
                )
                i += 1
            elif word.text in nw.HALF_WORDS:
                out.append((Fraction(1, nw.DENOMINATORS[word.text]), word.start, word.end))
            i += 1
            continue
        if next_is(j, nw.DENOMINATORS):
            denominator = words[j]
            out.append(
                (Fraction(value, nw.DENOMINATORS[denominator.text]), word.start, denominator.end)
            )
            i = j + 1
            continue
        out.append((Fraction(value), word.start, words[j - 1].end))
        if next_is(j, nw.PERCENT_WORDS):
            out.append((Fraction(value, nw.PERCENT), word.start, words[j].end))
        i = j
    return out


def _number_word_hits(
    text: str, numeric: _Numeric | None, values: list[tuple[Fraction, int, int]] | None = None
) -> list[tuple[int, int]]:
    """Strict mode: the spans where `text` writes the numeric answer's value in
    words (`values`: `_number_word_values(text)`, when the caller has it)."""
    if numeric is None:
        return []
    if values is None:
        values = _number_word_values(text)
    return [(a, b) for value, a, b in values if value == numeric.value]


def _too_long(token: AnswerToken) -> bool:
    return token.number and len(token.value) > _MAX_VALUE_DIGITS


def _mixed_values(text: str, toks: list[AnswerToken]) -> list[tuple[Fraction, int, int]]:
    """Every mixed number "W N/D" in `text` with its value and span (KaTeX
    shows "2\\tfrac{1}{2}" as 2½, which tex_plain writes "2 1/2"): whole
    numbers within the bounds, a proper fraction, only whitespace between the
    whole part and the fraction, and no "^" or "/" on either side."""
    out = []
    for i in range(len(toks) - 3):
        whole, top, slash, bottom = toks[i : i + 4]
        if slash.value != "/" or not all(
            t.number and t.value.isdigit() and not _too_long(t) for t in (whole, top, bottom)
        ):
            continue
        if not text[whole.end : top.start].isspace():
            continue
        if (i and toks[i - 1].value in ("^", "/")) or (i + 4 < len(toks) and toks[i + 4].value in ("^", "/")):
            continue
        numerator, denominator = int(top.value), int(bottom.value)
        if 0 < numerator < denominator:
            out.append((int(whole.value) + Fraction(numerator, denominator), whole.start, bottom.end))
    return out


def _mixed_hits(
    text: str, toks: list[AnswerToken], target: Fraction | None, memo: dict | None = None
) -> list[tuple[int, int]]:
    """The rendered views: the spans where `text` writes `target` as a mixed
    number (`memo`: a prepared text's cache of its values)."""
    if target is None:
        return []
    values = _memoised(memo, "mixed", lambda: _mixed_values(text, toks))
    return [(a, b) for value, a, b in values if value == target]


def _memoised(memo: dict | None, key, build):
    """`build()`, kept in `memo` (a prepared text's cache) when there is one."""
    if memo is None:
        return build()
    if key not in memo:
        memo[key] = build()
    return memo[key]


def _written_values(text: str, toks: list[AnswerToken], bounded: bool) -> list[tuple[Fraction, int, int]]:
    """Strict mode: every value `text` writes as a LaTeX fraction, a
    percentage or a fraction a/b, with its span. `bounded` (the rendered
    views): a number past _MAX_VALUE_DIGITS digits keeps its place but is read
    as no number."""
    if bounded:
        toks = [t._replace(value="#", number=False) if _too_long(t) else t for t in toks]
    out = []
    for m in _LATEX_FRACTION.finditer(text):
        denominator = Fraction(m.group("den"))
        if denominator:
            out.append((Fraction(m.group("num")) / denominator, *m.span()))
    for t, nxt in zip(toks, toks[1:], strict=False):
        if t.number and nxt.value in ("%", "percent"):
            out.append((Fraction(t.value) / nw.PERCENT, t.start, nxt.end))
    rest = toks[1:]
    for t, slash, den in zip(toks, rest, rest[1:], strict=False):
        if t.number and slash.value == "/" and den.number and Fraction(den.value):
            out.append((Fraction(t.value) / Fraction(den.value), t.start, den.end))
    return out


def _number_values(toks: list[AnswerToken], bounded: bool) -> list[tuple[Fraction, int, int]]:
    """Every number of `toks` with its value (a percentage answer's plain form)."""
    return [
        (Fraction(t.value), t.start, t.end) for t in toks if t.number and not (bounded and _too_long(t))
    ]


def _numeric_hits(
    text: str,
    toks: list[AnswerToken],
    numeric: _Numeric | None,
    *,
    words: bool = True,
    bounded: bool = False,
    memo: dict | None = None,
) -> list[tuple[int, int]]:
    """Strict mode: the spans where `text` writes the numeric answer's value
    as a number word (unless `words` is False), a LaTeX fraction, a percentage
    or a fraction a/b. `bounded`: see `_written_values`. `memo`: a prepared
    text's cache of the values it writes, shared by every item."""
    if numeric is None:
        return []
    target = numeric.value
    hits = _number_word_hits(text, numeric) if words else []
    written = _memoised(memo, ("written", bounded), lambda: _written_values(text, toks, bounded))
    hits += [(a, b) for value, a, b in written if value == target]
    if numeric.percent:
        numbers = _memoised(memo, ("numbers", bounded), lambda: _number_values(toks, bounded))
        hits += [(a, b) for value, a, b in numbers if value * nw.PERCENT == target]
    return hits


# ── a token run up to inflection (PKG-07 review round 3, C1(c)) ─────────────


def _same_lemma(token: str, answer: str) -> bool:
    """Strict mode (PKG-07 review round 3, C1(c)): `token` states the answer
    token `answer` — equal, or, both alphabetic, one lemma: a shared stem of at
    least LEAK_STEM_MIN_CHARS characters covering at least LEAK_STEM_MIN_SHARE
    of the longer word ("mitochondria"/"mitochondrion", "returns"/"return";
    never "less"/"lesson"). A structural bound on the endings, never a word list;
    numbers and symbols are compared exactly (by value, as answer tokens are)."""
    if token == answer:
        return True
    if not (token.isalpha() and answer.isalpha()):
        return False
    stem = len(os.path.commonprefix((token, answer)))
    longer = max(len(token), len(answer))
    return stem >= max(params.LEAK_STEM_MIN_CHARS, math.ceil(params.LEAK_STEM_MIN_SHARE * longer))


def _lemma_index(toks: list[AnswerToken]) -> dict[str, list[int]]:
    """Where each token value starts ("=" + value) and, for an alphabetic token
    of at least LEAK_STEM_MIN_CHARS, its stem prefix ("~" + the first
    LEAK_STEM_MIN_CHARS characters) — the only places `_same_lemma` can match:
    a non-equal match needs a shared prefix of at least LEAK_STEM_MIN_CHARS
    between two alphabetic words (PKG-14, spec §13 A101: an exact index, not a
    heuristic; `_lemma_run_hits` finds the same spans with or without it)."""
    stem = params.LEAK_STEM_MIN_CHARS
    index: dict[str, list[int]] = {}
    for i, t in enumerate(toks):
        index.setdefault("=" + t.value, []).append(i)
        if t.value.isalpha() and len(t.value) >= stem:
            index.setdefault("~" + t.value[:stem], []).append(i)
    return index


def _lemma_starts(index: dict[str, list[int]], first: str) -> list[int]:
    stem = params.LEAK_STEM_MIN_CHARS
    starts = set(index.get("=" + first, ()))
    if first.isalpha() and len(first) >= stem:
        starts.update(index.get("~" + first[:stem], ()))
    return sorted(starts)


def _lemma_run_hits(
    toks: list[AnswerToken], run: tuple[str, ...], index: dict[str, list[int]] | None = None
) -> list[tuple[int, int]]:
    """The spans where `toks` hold `run` token by token up to inflection
    (`_same_lemma`). `index`: `_lemma_index(toks)`, when the caller has it —
    only the positions where run[0] can match are tried."""
    k = len(run)
    if not k:
        return []
    last = len(toks) - k
    starts = range(last + 1) if index is None else [i for i in _lemma_starts(index, run[0]) if i <= last]
    return [
        (toks[i].start, toks[i + k - 1].end)
        for i in starts
        if all(_same_lemma(toks[i + j].value, run[j]) for j in range(k))
    ]
