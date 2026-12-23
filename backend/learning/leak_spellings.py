"""The final answer in another plain spelling (issue #920). Pure.

learning/leak_answer.py matches a final answer token by token, so an answer
the text spells otherwise passes it. This module reads five such spellings.
Each is a closed rule that asks for the WHOLE answer in that spelling: a false
hit withholds a tutor turn the student should have had.

- WORD HYPHEN: "first order reaction" states "first-order reaction", and the
  reverse. A hyphen counts as one only right between two words of at least
  _HYPHEN_SHORT letters, one of them of _HYPHEN_LONG: "x-y", "PV-nRT" and
  "in-order" keep theirs, so a difference is never read as a product and "in
  order to" states nothing. An answer that ENDS in such a compound is not
  stated by its spaced words before "of" or "to" ("first order of business").
- SPOKEN POWER: "six x squared" states "6x^2". Read only for an answer that
  holds a square or a cube, in a text that says "squared" or "cubed"; number
  words count nowhere else.
- UNITS: "9.8 m s^-2" and "9.8 metres per second squared" state "9.8 m/s^2":
  the same number, then units of the closed table (learning/_unit_words.py)
  with the same exponents. Only for an answer that is one number and a
  COMPOUND unit (a quotient, a power or a product); "5 s" is not read as "5
  seconds".
- SCIENTIFIC NOTATION: "6.022 x 10^23" states "6.022e23" for an answer with no
  canonical value: both sides must write an exponent.
- POWER OF TEN: a bare "10^3" states the canonical value 1000. Not one that
  scales, divides or is raised by something else ("5 × 10^3", "1/10^3").

No hit of the first three runs across the end of a clause. They only ADD hits, in every view leak.py reads. A word-hyphen hit inside a
longer copy of `given` (compared without word hyphens too) is no leak, as in
served mode's own provenance rule; leak.py applies it.
"""

from __future__ import annotations

import re
from decimal import Decimal
from typing import NamedTuple

from learning._unit_words import CUBED, MAX_FACTORS, POWER_WORDS, PREFIX_POWERS, SQUARED, UNITS
from learning.checks import AnswerToken, answer_tokens, find_runs, written_value
from learning.leak_answer import (
    _MAX_VALUE_DIGITS,
    _WORD,
    _integer_phrase,
    _lemma_index,
    _lemma_run_hits,
    _memoised,
    _Word,
)

Span = tuple[int, int]

_HYPHEN_SHORT = 3
_HYPHEN_LONG = 4
_NOT_COMPOUND_BEFORE = frozenset({"of", "to"})
_RELATIONS = frozenset({"=", "≈"})
_TIMES_WORDS = frozenset({"x", "times", "cdot", "ast"})
_TIMES_SIGN = re.compile(r"[*×·⋅∙∗]")
_BINDS = frozenset({"/", "^"})
#: what makes the number before it one part of a longer expression
_OPERATORS = _BINDS | {"+", "-", "*", "="}
_MAX_EXPONENT_DIGITS = 4
_SPOKEN_POWER = re.compile(r"\b(?:squared|cubed)\b", re.IGNORECASE)
_SPOKEN_SIGNS = {"plus": "+", "minus": "-", "equals": "="}
#: the end of a clause: no respelled answer runs across one ("First, order the
#: terms", "It fell 9.8 m. Per second, …"); a LaTeX "\," or "N.m" is none
_CLAUSE_END = re.compile(r"[.,;:!?](?=\s)|\n")

#: a unit's factors with their exponents, the ones that cancel left out
Units = frozenset[tuple[str, int]]


class SpacedKey(NamedTuple):
    """An answer (or option text) without its word hyphens."""

    run: tuple[str, ...]
    compound: bool  # it had one
    ends: bool  # … between its last two words


class SpelledKey(NamedTuple):
    """What the other spellings of one final answer are compared with."""

    spaced: SpacedKey
    spoken: tuple[str, ...] | None
    quantity: tuple[Decimal, Units] | None
    scientific: Decimal | None
    power: tuple[str, str] | None  # the exponent of ten's sign and digits


# ── word hyphens ────────────────────────────────────────────────────────────


def _word_hyphen(text: str, before: AnswerToken, t: AnswerToken, after: AnswerToken) -> bool:
    if t.value != "-" or text[t.start] != "-" or before.end != t.start or t.end != after.start:
        return False
    if not (before.value.isalpha() and after.value.isalpha()):
        return False
    sizes = (len(before.value), len(after.value))
    return min(sizes) >= _HYPHEN_SHORT and max(sizes) >= _HYPHEN_LONG


def without_word_hyphens(text: str, toks: list[AnswerToken]) -> list[AnswerToken]:
    """`toks` less the hyphens inside compound words (`toks` itself with none)."""
    dropped = {
        i for i in range(1, len(toks) - 1) if toks[i].value == "-" and _word_hyphen(text, *toks[i - 1 : i + 2])
    }
    return [t for i, t in enumerate(toks) if i not in dropped] if dropped else toks


def spaced_key(text: str | None) -> SpacedKey:
    text = text or ""
    toks = answer_tokens(text)
    spaced = without_word_hyphens(text, toks)
    ends = len(toks) > len(spaced) and _word_hyphen_before_last(text, toks)
    return SpacedKey(tuple(t.value for t in spaced), len(spaced) != len(toks), ends)


def _word_hyphen_before_last(text: str, toks: list[AnswerToken]) -> bool:
    return _word_hyphen(text, *toks[-3:])


def _run_spans(toks: list[AnswerToken], run: tuple[str, ...]) -> list[Span]:
    k = len(run)
    return [(toks[i].start, toks[i + k - 1].end) for i in find_runs([t.value for t in toks], run)]


def _within_a_clause(text: str, hits: list[Span]) -> list[Span]:
    return [(a, b) for a, b in hits if not _CLAUSE_END.search(text, a, b)]


def spaced_hits(
    text: str, toks: list[AnswerToken], key: SpacedKey, *, strict: bool, memo: dict | None = None
) -> list[Span]:
    """The spans where `text` writes the key with another choice of word
    hyphens (strict: up to inflection)."""
    if len(key.run) <= 1:
        return []
    spaced = _memoised(memo, "spaced", lambda: without_word_hyphens(text, toks))
    if not key.compound and len(spaced) == len(toks):
        return []  # nothing to read otherwise: the exact rule has the answer
    if strict:
        index = _memoised(memo, "spaced index", lambda: _lemma_index(spaced))
        hits = _lemma_run_hits(spaced, key.run, index)
    else:
        hits = _run_spans(spaced, key.run)
    hits = _within_a_clause(text, hits)
    if not (key.ends and hits):
        return hits
    following = {t.end: after.value for t, after in zip(spaced, spaced[1:], strict=False)}
    return [(a, b) for a, b in hits if following.get(b) not in _NOT_COMPOUND_BEFORE]


# ── spoken powers ───────────────────────────────────────────────────────────


def _spoken_key(run: tuple[str, ...]) -> tuple[str, ...] | None:
    powers = {SQUARED, CUBED}
    held = any(run[i] == "^" and run[i + 1] in powers for i in range(1, len(run) - 1))
    return run if held else None


def _spoken_tokens(text: str, toks: list[AnswerToken]) -> list[AnswerToken]:
    """`toks` with "squared", number words and "plus" as the symbols they say;
    [] for a text that says no power."""
    if not _SPOKEN_POWER.search(text):
        return []
    words = [_Word(m.group().lower(), m.start(), m.end()) for m in _WORD.finditer(text)]
    numbers: dict[int, tuple[int, str]] = {}  # start → (end, value)
    i = 0
    while i < len(words):
        j, value = _integer_phrase(words, i, text)
        if j > i and value < 10**_MAX_VALUE_DIGITS:  # str() of a huge int raises
            numbers[words[i].start] = (words[j - 1].end, str(value))
        i = max(j, i + 1)
    out: list[AnswerToken] = []
    past = 0
    for t in toks:
        if t.start < past:
            continue  # inside a number phrase already read
        if t.start in numbers:
            past, value = numbers[t.start]
            out.append(AnswerToken(value, t.start, past, True))
        elif t.value in POWER_WORDS and out:
            out.append(AnswerToken("^", t.start, t.end, False))
            out.append(AnswerToken(POWER_WORDS[t.value], t.start, t.end, True))
        elif t.value != "times":  # juxtaposition, as the sign is
            out.append(t._replace(value=_SPOKEN_SIGNS.get(t.value, t.value)))
    return out


# ── units ───────────────────────────────────────────────────────────────────


def _exponent_at(toks: list[AnswerToken], i: int) -> tuple[int, int]:
    """The exponent written at toks[i] ("^2", "^-2", "squared"), and the index after it."""
    if i < len(toks) and toks[i].value in POWER_WORDS:
        return int(POWER_WORDS[toks[i].value]), i + 1
    if i >= len(toks) or toks[i].value != "^":
        return 1, i
    negative = i + 1 < len(toks) and toks[i + 1].value == "-"
    j = i + 1 + negative
    if j < len(toks) and toks[j].value.isdigit() and len(toks[j].value) <= _MAX_EXPONENT_DIGITS:
        return (-1 if negative else 1) * int(toks[j].value), j + 1
    return 1, i


def _units_at(toks: list[AnswerToken], i: int) -> list[tuple[Units, int]]:
    """Every unit expression that starts at toks[i], factor by factor: (its
    compound unit, the index after it). After "/" or "per" every factor divides."""
    found: list[tuple[Units, int]] = []
    exponents: dict[str, int] = {}
    side = 1
    for count in range(1, MAX_FACTORS + 1):
        if i < len(toks) and toks[i].value in ("/", "per"):
            side, i = -1, i + 1
        prefix = PREFIX_POWERS.get(toks[i].value) if i < len(toks) else None
        i += prefix is not None
        unit = UNITS.get(toks[i].value) if i < len(toks) else None
        if unit is None:
            break
        exponent, i = _exponent_at(toks, i + 1)
        if i < len(toks) and toks[i].value == "^":
            break  # an exponent this cannot read: not the unit alone
        exponents[unit] = exponents.get(unit, 0) + side * (prefix or exponent)
        if count > 1 or exponents[unit] != 1:
            found.append((frozenset((u, e) for u, e in exponents.items() if e), i))
    return found


def _quantity_key(toks: list[AnswerToken]) -> tuple[Decimal, Units] | None:
    """The value and compound unit of an answer that is exactly one number and
    its unit (after an optional "g ="); None for any other."""
    values = [t.value for t in toks]
    i = max((k + 1 for k, v in enumerate(values) if v in _RELATIONS), default=0)
    if i >= len(toks) or not toks[i].number:
        return None
    value, last = written_value(values, i)
    whole = [units for units, end in _units_at(toks, last + 1) if end == len(toks)]
    return (value, whole[0]) if value is not None and whole and whole[0] else None


def _quantities(text: str, toks: list[AnswerToken]) -> list[tuple[Decimal, Units, int, int]]:
    """Every number `text` writes with a compound unit right after it."""
    values = [t.value for t in toks]
    out = []
    for i, t in enumerate(toks):
        if not t.number:
            continue
        value, last = written_value(values, i)
        if value is None:
            continue
        for units, end in _units_at(toks, last + 1):
            if not _CLAUSE_END.search(text, t.start, toks[end - 1].end):
                out.append((value, units, t.start, toks[end - 1].end))
    return out


# ── powers of ten ───────────────────────────────────────────────────────────


def _scientific_key(toks: list[AnswerToken]) -> Decimal | None:
    """The magnitude of an answer that is one number with an exponent, and
    words at most after it ("6.022e23 per mole")."""
    values = [t.value for t in toks]
    i = 1 if values[:1] == ["-"] else 0
    if i >= len(toks) or not toks[i].number:
        return None
    value, last = written_value(values, i)
    if last == i or not value or any(t.number or t.value in _OPERATORS for t in toks[last + 1 :]):
        return None
    return value


def _scientific_values(toks: list[AnswerToken]) -> list[tuple[Decimal, int, int]]:
    values = [t.value for t in toks]
    out = []
    for i, t in enumerate(toks):
        if t.number:
            value, last = written_value(values, i)
            if value is not None and last > i:
                out.append((value, t.start, toks[last].end))
    return out


def _power_key(magnitude: Decimal | None) -> tuple[str, str] | None:
    if not magnitude:
        return None
    first, *rest = magnitude.as_tuple().digits
    if first != 1 or any(rest):
        return None
    exponent = magnitude.adjusted()
    return ("-" if exponent < 0 else ""), str(abs(exponent))


def _scaled(text: str, toks: list[AnswerToken], i: int, end: int) -> bool:
    """The power of ten at toks[i:end] is a factor, a divisor or an exponent of something."""
    if i:
        before, gap = toks[i - 1], text[toks[i - 1].end : toks[i].start]
        if before.value in _BINDS | _TIMES_WORDS or _TIMES_SIGN.search(gap):
            return True
        if before.number and (not gap.strip() or gap == "("):  # "5(10^3)"
            return True
    if end >= len(toks):
        return False
    after, gap = toks[end], text[toks[end - 1].end : toks[end].start]
    if after.number and gap == ")":  # "(10^3)5"
        return True
    return after.value in _BINDS | _TIMES_WORDS or bool(_TIMES_SIGN.search(gap))


def _bare_powers(text: str, toks: list[AnswerToken]) -> list[tuple[tuple[str, str], int, int]]:
    """Every "10^k" of `text` that stands alone: (sign and digits of k, its span)."""
    out = []
    for i in range(len(toks) - 2):
        if toks[i].value != "10" or toks[i + 1].value != "^":
            continue
        sign = toks[i + 2].value if toks[i + 2].value in ("-", "+") else ""
        j = i + 2 + bool(sign)
        if j < len(toks) and toks[j].value.isdigit() and not _scaled(text, toks, i, j + 1):
            out.append((("-" if sign == "-" else "", toks[j].value), toks[i].start, toks[j].end))
    return out


# ── the key and its hits ────────────────────────────────────────────────────


def spelled_key(final_answer: str, magnitude: Decimal | None) -> SpelledKey:
    """`magnitude`: the canonical_answer's full value, unsigned (None: no
    numeric canonical value)."""
    toks = answer_tokens(final_answer)
    return SpelledKey(
        spaced=spaced_key(final_answer),
        spoken=_spoken_key(tuple(t.value for t in toks)),
        quantity=_quantity_key(toks),
        scientific=_scientific_key(toks) if magnitude is None else None,
        power=_power_key(magnitude),
    )


def spelled_hits(text: str, toks: list[AnswerToken], key: SpelledKey, memo: dict | None = None) -> list[Span]:
    """The spans where `text` states the answer in one of the spellings above,
    word hyphens apart (`spaced_hits`). `memo`: a prepared text's cache."""
    hits: list[Span] = []
    if key.spoken is not None:
        said = _memoised(memo, "spoken", lambda: _spoken_tokens(text, toks))
        hits += _within_a_clause(text, _run_spans(said, key.spoken))
    if key.quantity is not None:
        quantities = _memoised(memo, "quantities", lambda: _quantities(text, toks))
        hits += [(a, b) for value, units, a, b in quantities if (value, units) == key.quantity]
    if key.scientific is not None:
        written = _memoised(memo, "scientific", lambda: _scientific_values(toks))
        hits += [(a, b) for value, a, b in written if value == key.scientific]
    if key.power is not None:
        powers = _memoised(memo, "powers", lambda: _bare_powers(text, toks))
        hits += [(a, b) for power, a, b in powers if power == key.power]
    return hits
