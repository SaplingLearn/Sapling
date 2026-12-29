"""Served mode of the answer-leak detector (PKG-07 fix round 2, N1/n2; PKG-14,
spec §13 A101; the views of A173). Pure.

What served mode reads off a text before any item's rules are applied: the
answer position, the provenance of a copy of `given` (`GivenText`), and the
emitted text prepared once per scan for every item and every view
(`ServedText`, `served_text`). learning/leak.py's module docstring states the
rules; leak.py re-exports the public names.
"""

from __future__ import annotations

import math
import re
from bisect import bisect_right
from fractions import Fraction
from typing import NamedTuple

from learning import leak_views as lv
from learning import params
from learning.checks import AnswerToken, answer_tokens
from learning.leak_answer import _TOKEN, _lemma_index, _memoised, _number_word_values
from learning.leak_option import (
    _ARROW,
    _CLAUSE_BREAK,
    _CLOSING,
    _COPULA,
    _NOT_ALNUM_BEFORE,
    _OPENING,
    _SEPARATORS,
    _STRONG_KEYWORDS,
    _WEAK_KEYWORDS,
    _option_folded,
)
from learning.leak_spellings import without_word_hyphens
from learning.tex_plain import read_as_math


# ── served mode (PKG-07 fix round 2, N1/n2) ─────────────────────────────────

# Answer position, read on the text before a hit: an answer/result/equals
# construction or an option keyword (a copula allowed after it), a bare copula,
# or "=", ":" or an arrow — then separators and opening markup, then the hit.
_ANSWER_LEAD = re.compile(
    rf"(?:(?i:{_NOT_ALNUM_BEFORE}(?:answers?|results?|equals?|{_WEAK_KEYWORDS}|{_STRONG_KEYWORDS})"
    rf"(?:{_COPULA})?)|(?i:{_COPULA})|[=:]|{_ARROW}){_SEPARATORS}{_OPENING}$"
)
# Or the hit is a clause on its own: a clause start before it (the text's
# start or clause punctuation), a clause break after it.
_CLAUSE_OPEN = re.compile(rf"(?:^|[.;:!?\n—–])\s{{0,4}}{_OPENING}$")
_CLAUSE_CLOSE = re.compile(rf"{_CLOSING}{_CLAUSE_BREAK}")
# Or the text names the hit the answer right after it: "<hit> as the (final)
# answer", "<hit> as your result" (PKG-10 fix round 4, spec §13 A77) — the same
# answer/result keywords as _ANSWER_LEAD, read after the hit.
_ANSWER_AFTER = re.compile(
    rf"{_CLOSING}\s+(?i:as)\s+(?:[\w'-]+\s+){{0,3}}?(?i:answers?|results?)\b"
)
_POSITION_WINDOW = params.LEAK_POSITION_WINDOW_CHARS


def _answer_position(text: str, start: int, end: int) -> bool:
    """The hit at text[start:end] is where an answer goes (served mode)."""
    before = text[max(0, start - _POSITION_WINDOW) : start]
    if _ANSWER_LEAD.search(before) or _ANSWER_AFTER.match(text, end):
        return True
    clause_start = (
        _CLAUSE_OPEN.search(before)
        if start > _POSITION_WINDOW
        else re.search(rf"(?:(?<![\s\S])|[.;:!?\n—–])\s{{0,4}}{_OPENING}$", before)
    )
    return bool(clause_start and _CLAUSE_CLOSE.match(text, end))


_NEXT_WORD = re.compile(r"[\s\-]{1,4}([A-Za-z]{3,})")


def _quantifies_given(text: str, end: int, given_words: set[str]) -> bool:
    """A number word right before a word the given text holds — the item's own
    object ("two nonzero terms" for "how many nonzero terms …") — states the
    count the item asks for (final round)."""
    m = _NEXT_WORD.match(text, end)
    return bool(m and m.group(1).lower() in given_words)


def _given_grams(given: str) -> set[tuple[str, ...]]:
    """The LEAK_PROVENANCE_MIN_TOKENS-grams of `given`'s answer tokens."""
    return _token_grams(answer_tokens(given))


def _token_grams(toks: list[AnswerToken]) -> set[tuple[str, ...]]:
    n = params.LEAK_PROVENANCE_MIN_TOKENS
    theirs = [t.value for t in toks]
    return {tuple(theirs[i : i + n]) for i in range(len(theirs) - n + 1)}


def _copied_runs(
    text: str, given: str, *, toks: list[AnswerToken] | None = None, grams=None
) -> list[tuple[int, int]]:
    """The spans of `text` it copied verbatim from `given`: unions of runs of
    LEAK_PROVENANCE_MIN_TOKENS consecutive answer tokens that `given` also
    holds consecutively (numbers compared by value). `toks` / `grams`: the
    text's answer tokens and `_given_grams(given)`, when the caller has them."""
    n = params.LEAK_PROVENANCE_MIN_TOKENS
    toks = answer_tokens(text) if toks is None else toks
    grams = _given_grams(given) if grams is None else grams
    values = [t.value for t in toks]
    runs: list[tuple[int, int]] = []
    for i in range(len(toks) - n + 1):
        if tuple(values[i : i + n]) in grams:
            a, b = toks[i].start, toks[i + n - 1].end
            if runs and a <= runs[-1][1]:
                runs[-1] = (runs[-1][0], max(runs[-1][1], b))
            else:
                runs.append((a, b))
    return runs


def _inside_copy(span: tuple[int, int], runs: list[tuple[int, int]]) -> bool:
    """The hit lies inside a copied run that reaches past it. `runs` are
    sorted and apart (`_copied_runs` joins overlapping ones), so only the last
    run starting at or before the hit can hold it (a bisect, not a scan: a
    long text of copies has as many runs as hits)."""
    a, b = span
    k = bisect_right(runs, (a, math.inf)) - 1
    if k < 0:
        return False
    ra, rb = runs[k]
    return ra <= a and b <= rb and (ra < a or b < rb)


class GivenText(NamedTuple):
    """What served mode reads off the text the model was GIVEN (`given`),
    computed once and shared by every scan of a turn (PKG-14, spec §13 A101)."""

    grams: set[tuple[str, ...]]  # `_given_grams(given)`: the provenance rule
    words: set[str]  # its 3+-letter words: `_quantifies_given`
    # The same two read off `given` as rendered — what the rendered view's
    # provenance is judged against; None when `given` is its own rendering
    # (no TeX, no ASCII spelling the fold rewrites: that view reads the fields above).
    tex: GivenText | None = None
    # The math view's provenance (A173): the grams of `given` read in the math
    # view — its spans as math — and of the whole of it read as math (a plain
    # prompt's "PV = nRT" is "P V =n R T" there). None: not built.
    math: GivenText | None = None
    # `grams` with the word hyphens of `given` left out (#920): a copy of the
    # prompt's "first-order reaction" spelled "first order reaction" is still a
    # copy. None: the same as `grams`.
    spaced: set[tuple[str, ...]] | None = None


def _given_view(given: str) -> GivenText:
    toks = answer_tokens(given)
    spaced = without_word_hyphens(given, toks)
    return GivenText(
        _token_grams(toks),
        {w.lower() for w in re.findall(r"[A-Za-z]{3,}", given)},
        spaced=None if spaced is toks else _token_grams(spaced),
    )


def given_text(given: str) -> GivenText:
    raw = _given_view(given)
    tex = _given_view(lv.seen(given)) if lv.differs(given) else None
    rendered = lv.seen(given) if tex is not None else given
    as_math = lv.math_seen(given) if lv.has_math(given) else rendered
    readings = [(t, answer_tokens(t)) for t in (as_math, read_as_math(rendered))]
    grams = set().union(*(_token_grams(toks) for _, toks in readings))
    spaced = set().union(*(_token_grams(without_word_hyphens(t, toks)) for t, toks in readings))
    math = GivenText(grams, (tex or raw).words, spaced=spaced)
    return raw._replace(tex=tex, math=math)


class ServedText(NamedTuple):
    """Everything served mode reads off the EMITTED text that does not depend on
    the item — computed once per scanned text and shared by every item's rules
    (PKG-14, spec §13 A101: a scan of N items tokenised the text N times)."""

    text: str
    ascii_spans: list[tuple[int, int]]
    words: list[str]
    toks: list[AnswerToken]
    runs: list[tuple[int, int]]  # spans copied from `given` (provenance)
    number_words: list[tuple[Fraction, int, int]]
    folded: tuple[str, list[int]]
    given_words: set[str]
    lemma_index: dict[str, list[int]]
    ngram_sets: dict[int, set[tuple[str, ...]]]  # n → the text's n-grams (filled on use)
    memo: dict  # the numbers the text writes, by kind (filled on use; `_memoised`)
    # The rendered view (spec §13 A173): the same reading of the text as
    # rendered, against `given` as rendered. None when it is this view over
    # again (the text and `given` are their own renderings).
    tex: ServedText | None = None
    # On a rendered view of a text that held TeX: per character of `text`, its
    # span in the SOURCE the hits are reported in (learning.tex_plain).
    origin: list[tuple[int, int]] | None = None
    # The math view (A173): the text's math spans read as math, against
    # `given` read as math. None when the text opens no math span.
    math: ServedText | None = None
    # What a word-hyphen hit's provenance is judged against (`GivenText.spaced`).
    spaced_grams: set[tuple[str, ...]] = frozenset()  # type: ignore[assignment]


def _view_text(text: str, given: GivenText) -> ServedText:
    """One view of a served text, prepared against one view of `given`."""
    ascii_spans = [(m.start(), m.end()) for m in _TOKEN.finditer(text)]
    toks = answer_tokens(text)
    return ServedText(
        text=text,
        ascii_spans=ascii_spans,
        words=[text[a:b].lower() for a, b in ascii_spans],
        toks=toks,
        runs=_copied_runs(text, "", toks=toks, grams=given.grams),
        number_words=_number_word_values(text),
        folded=_option_folded(text),
        given_words=given.words,
        lemma_index=_lemma_index(toks),
        ngram_sets={},
        memo={},
        spaced_grams=given.grams if given.spaced is None else given.spaced,
    )


def spaced_runs(st: ServedText) -> list[tuple[int, int]]:
    """`st.runs`, word hyphens left out on both sides (#920)."""

    def build() -> list[tuple[int, int]]:
        toks = without_word_hyphens(st.text, st.toks)
        return _copied_runs(st.text, "", toks=toks, grams=st.spaced_grams)

    return _memoised(st.memo, ("spaced runs", id(st.spaced_grams)), build)


def served_text(text: str, given: GivenText | str, *, views: lv.TextViews | None = None) -> ServedText:
    """`text` prepared for served mode, every view. `views`: the text's
    renderings (`leak_views.text_views(text)`), when the caller has them — the
    served scan passes the window of a longer text's renderings; else they are
    read here when the text needs them."""
    if isinstance(given, str):
        given = given_text(given)
    raw = _view_text(text, given)
    if views is None:
        views = lv.views_of(text)
    if views.seen is not None:
        tex = _view_text(views.seen.text, given.tex or given)._replace(origin=views.seen.spans)
    elif given.tex is not None:  # the same text, judged against `given` as rendered
        runs = _copied_runs(text, "", toks=raw.toks, grams=given.tex.grams)
        spaced = given.tex.grams if given.tex.spaced is None else given.tex.spaced
        tex = raw._replace(runs=runs, given_words=given.tex.words, spaced_grams=spaced)
    else:
        tex = None
    math = None
    if views.math is not None:
        math = _view_text(views.math.text, given.math or given)._replace(origin=views.math.spans)
    return raw._replace(tex=tex, math=math)
