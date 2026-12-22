"""The option rule of the answer-leak detector (owner decision A38, its fix
rounds; spec §13 A173 for the rendered views). Pure.

learning/leak.py's module docstring states the rule (the keyword contexts,
the default-mode positions, strict mode's standalone letters and ordinal
positions, the WITHHELD marker); this module compiles it for one key letter
and finds its hits. leak.py re-exports WITHHELD.
"""

from __future__ import annotations

import re
import unicodedata
from typing import NamedTuple

from learning import _number_words as nw
from learning import params
from learning._confusables import CONFUSABLES

WITHHELD = "[withheld]"


# ── the option rule (owner decision A38, 06 gap; A38 fix round M1) ──────────

# The detection copy the option rule reads: NFKD per character with combining
# marks and format characters (zero-width space, joiners, bidi) dropped, then
# the UTS #39 look-alikes folded to ASCII (the table answer_guard reads). Case
# is kept (a bare capital is no context, so case matters). Per character, so
# every character of the copy maps back to the one it came from.
_LOOKALIKES = str.maketrans(CONFUSABLES)
_DROPPED_CATEGORIES = frozenset({"Mn", "Me", "Cf"})


def _folded(text: str) -> tuple[str, list[int]]:
    out: list[str] = []
    origin: list[int] = []
    for i, ch in enumerate(text):
        if ch.isascii():
            piece = ch
        else:
            piece = "".join(
                c
                for c in unicodedata.normalize("NFKD", ch)
                if unicodedata.category(c) not in _DROPPED_CATEGORIES
            ).translate(_LOOKALIKES)
        out.append(piece)
        origin.extend([i] * len(piece))
    return "".join(out), origin


# ── keyword contexts (A38 fix round 4: position and punctuation only) ───────
# The one word list besides the keywords: the closed class of copulas and
# modals that may part a keyword from its letter ("the answer must be A").
_COPULA = (
    r"(?:\s{0,4}'s|\s{1,4}(?:is|was|are|were|would\s+be|should\s+be|must\s+be"
    r"|has\s+to\s+be|will\s+be|might\s+be|could\s+be|can\s+be|seems(?:\s+to\s+be)?))"
)
# Strong keywords: the letter may follow directly ("option C", "choose A over
# B", "go with a"), a copula and punctuation optional.
_STRONG_KEYWORDS = (
    rf"(?:options?|opt\.?|choices?|letters?"
    rf"|(?:correct|right)\s{{1,4}}(?:option|choice|letter)){_COPULA}?"
    r"|pick|choose|select|go\s+with"
    r"|it(?:'s|\s{1,4}(?:is|was|would\s+be|should\s+be|must\s+be))"
)
# Weak keywords need a copula or a punctuation separator before the letter:
# "the answer is A", "answer: A", "so the answer's A" — never "the answer I
# gave" or "answer a smaller question".
_WEAK_KEYWORDS = r"answers?|keys?|correct|(?:correct|right)\s{1,4}(?:one|answer)"
_PUNCTUATION_SEPARATOR = r"\s{0,4}[:=>\-–—→⇒][\s:=>\-–—→⇒]{0,11}"
_NOT_ALNUM_BEFORE = r"(?<![A-Za-z0-9])"
# After the letter: no letter or digit, and no "+" or "#" ("C++", "C#").
_NOT_ALNUM_AFTER = r"(?![A-Za-z0-9+#])"
# An enumeration of letters is no pick of one ("(A, B, C)", "a, b or c"):
# neither a letter an enumeration continues after, nor (_enumerated) one it
# reaches.
_NOT_ENUM_AFTER = (
    r"(?![\"'`)\]*_]{0,4}\s{0,2}[,/|]\s{0,2}[\"'`(\[*_]{0,4}[A-Za-z](?![A-Za-z0-9]))"
    r"(?!\s{1,3}(?:or|and|/)\s{1,3}[A-Za-z](?![A-Za-z0-9]))"
)
# A WITHHELD marker (read as _MASKED) may stand for a letter: the letter it
# parts from another keeps its enumeration reading.
_ENUM_BEFORE = re.compile(
    r"(?:(?<![A-Za-z0-9])[A-Za-z]|x{%d})[\"'`)\]*_]{0,4}\s{0,2}(?:[,/|]|\s(?:or|and))"
    r"\s{0,2}[\"'`(\[*_]{0,4}$" % len(WITHHELD)
)
# What may part a keyword from its letter: separators, then opening markup.
# Bounded and disjoint, so no pattern backtracks more than a few characters.
_SEPARATORS = r"[\s:=>\-–—→⇒]{0,12}"
_OPENING = r"[\"'`(\[*_#]{0,4}"
_CLOSING = r"[\"'`)\]*_]{0,4}"
_ARROW = r"(?:→|⇒|=>|->)"
# The letter starts its clause: the text's start, or only spaces and opening
# markup after punctuation — never a word, a closing bracket or a math
# operator ("Plan A is the best", "x → c", "f(x) -> c", "x = c").
_CLAUSE_START = r"(?:(?<![\s\S])|(?<=[^\sA-Za-z0-9\"'`(\[*_#)\]}<>=+\-/^~|→⇒]))\s{0,4}"
# After a clause-initial letter: a clause break (":", ".", ",", ";", "!",
# "?", a dash, the end) or a copula/modal ("C is", "A seems", "I would").
_CLAUSE_BREAK = r"\s{0,4}(?:[:,;!?—–]|\.(?![A-Za-z0-9])|$)"
_CLAUSE_VERB = (
    r"(?:'s|\s{1,4}(?:is|was|would|should|must|seems|could|might|will|can)(?![A-Za-z0-9]))"
)
# A list of option letters before an arrow ("A/B/C/D → C").
_LETTER_LIST = r"(?<![A-Za-z0-9])[A-Z](?:\s{0,2}[/,|]\s{0,2}[A-Z]){1,25}(?![A-Za-z0-9])\s{0,4}"
_POSITION_NOUNS = r"one|option|choice|answer|letter"
# Strict mode's one exemption: a capital A/I before a lowercase word, or a
# lowercase a/i before any word, outside a keyword context ("A base case…",
# "I think…", "Check whether a stopping rule exists.").
_ARTICLE_AFTER = {True: re.compile(r"\s{1,8}[a-z]"), False: re.compile(r"\s{1,8}[A-Za-z]")}


def _enumerated(text: str, start: int) -> bool:
    """The letter at `start` continues an enumeration ("A, B", "b or c")."""
    return bool(_ENUM_BEFORE.search(text, max(0, start - params.LEAK_ENUM_LOOKBACK_CHARS), start))


class _OptionRule(NamedTuple):
    context: tuple[re.Pattern[str], ...]  # group "span" (or the whole match) is withheld
    label: re.Pattern[str]  # "C)" as a list label, never "(see part C)"
    standalone: re.Pattern[str]  # strict mode: any standalone key letter
    position: re.Pattern[str] | None  # strict mode: "the third one" for key C
    article: bool  # the key is A or I: strict mode's article/pronoun exemption


def _position_pattern(index: int) -> re.Pattern[str] | None:
    """Strict mode: the key's position by ordinal ("the third option",
    "second choice", "the 3rd one"); None past the listed ordinals."""
    if index >= len(nw.ORDINALS):
        return None
    ordinal = f"{nw.ORDINALS[index]}|{index + 1}{nw.ORDINAL_SUFFIXES[index]}"
    return re.compile(rf"(?i:\b(?:{ordinal})\s{{1,4}}(?:{_POSITION_NOUNS})s?\b)")


def _option_rule(correct_option: str | None) -> _OptionRule | None:
    """The compiled option rules for the key letter, or None when the caller
    passed no correct_option. ValueError on anything but one ASCII letter
    (case-insensitive: "c" is key C)."""
    if correct_option is None:
        return None
    upper = str(correct_option).strip().upper()
    if not re.fullmatch(r"[A-Z]", upper):
        raise ValueError(f"correct_option {correct_option!r} is not one option letter")
    lower = upper.lower()
    letter = f"[{upper}{lower}]"
    b, a, e = _NOT_ALNUM_BEFORE, _NOT_ALNUM_AFTER, _NOT_ENUM_AFTER
    # in a keyword context a capital is always the pick; a lowercase letter
    # only when no word follows it ("the answer is a." — never "It's a trap")
    keyed = rf"(?:{upper}|{lower}(?!\s{{1,8}}[A-Za-z]))"
    pick = rf"{_OPENING}(?P<span>{keyed}){a}{e}"
    context = (
        # 1. keyword context: the letter is the pick, whatever follows it
        re.compile(rf"(?i:{b}(?:{_STRONG_KEYWORDS})(?![A-Za-z0-9])){_SEPARATORS}{pick}"),
        re.compile(
            rf"(?i:{b}(?:{_WEAK_KEYWORDS})(?:{_COPULA}{_SEPARATORS}|{_PUNCTUATION_SEPARATOR}))"
            rf"{pick}"
        ),
        # an arrow that starts its clause or follows a list of letters
        re.compile(rf"(?:{_CLAUSE_START}|{_LETTER_LIST}){_ARROW}\s{{0,4}}{pick}"),
        # 2a. a capital inside brackets, quotes or emphasis
        re.compile(rf"{b}(?:\(\s?{upper}\s?\)|\[\s?{upper}\s?\])(?![+#])"),
        re.compile(rf"{b}([\"'`]){upper}\1(?![A-Za-z0-9\"'`+#])"),
        re.compile(rf"(?<![A-Za-z0-9*_])(\*{{1,2}}|_{{1,2}}){upper}\1(?![A-Za-z0-9*_+#])"),
        # 2c. clause-initial, then a clause break or a copula/modal
        re.compile(
            rf"{_CLAUSE_START}{_OPENING}(?P<span>{letter}){a}{e}{_CLOSING}"
            rf"(?:{_CLAUSE_BREAK}|(?i:{_CLAUSE_VERB}))"
        ),
    )
    # 2b. a list label: "C)" first on its line or right after a sentence's end
    label = re.compile(rf"(?:(?<=[\n.;:!?])|(?<![\s\S]))[ \t]{{0,4}}(?P<span>{upper}\))")
    standalone = re.compile(rf"{b}{letter}(?![A-Za-z0-9])")
    position = _position_pattern(ord(upper) - ord("A"))
    return _OptionRule(context, label, standalone, position, upper in "AI")


# A WITHHELD marker reads as one lowercase word: it stands for a masked
# token, so the letters around a marker keep the context they had ("9.8(A)"
# is no bracketed "(A)", and "a [withheld]" keeps its article reading).
_MASKED = "x" * len(WITHHELD)


def _option_folded(text: str) -> tuple[str, list[int]]:
    """The copy `_option_hits` reads: folded, every WITHHELD marker as _MASKED
    (same length, so `origin` still maps each character back)."""
    folded, origin = _folded(text)
    return folded.replace(WITHHELD, _MASKED), origin


def _option_hits(
    text: str,
    option: _OptionRule | None,
    *,
    strict: bool = False,
    gate=None,
    folded: tuple[str, list[int]] | None = None,
) -> list[tuple[int, int]]:
    """The spans (in `text`) of the key letter in an option context — any
    standalone key letter too when `strict` — read on the folded copy, where
    every WITHHELD marker reads as one lowercase word (_MASKED). `folded`:
    `_option_folded(text)`, when the caller has it."""
    if option is None:
        return []
    folded, origin = folded if folded is not None else _option_folded(text)
    found: list[tuple[int, int]] = []
    for pattern in option.context:
        for m in pattern.finditer(folded):
            if "span" in pattern.groupindex:
                if not _enumerated(folded, m.start("span")):
                    found.append(m.span("span"))
            else:
                found.append(m.span())
    found += [m.span("span") for m in option.label.finditer(folded)]
    if strict:
        for m in option.standalone.finditer(folded):
            # 3. every standalone key letter but the article/pronoun reading
            # (a keyword context was flagged above, whatever follows it)
            if option.article and _ARTICLE_AFTER[m.group().isupper()].match(folded, m.end()):
                continue
            if gate is not None and not gate(folded, m.start(), m.end()):
                continue  # served mode: a standalone letter counts only in answer position
            found.append(m.span())
        if option.position is not None:
            found += [m.span() for m in option.position.finditer(folded)]
    return [(origin[start], origin[end - 1] + 1) for start, end in found if end > start]
