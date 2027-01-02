"""
backend/services/clov/passages.py

The parts of a long document that a question is about. Ranked by the question's
own words, in code: no outside service, and nothing stored for it.
"""
from __future__ import annotations

import math
import re
from collections import Counter

#: About a page of slides, or half a page of prose.
_PART_CHARS = 1_500

#: BM25's usual constants: how fast a repeated word stops counting, and how
#: much a long part is held against it.
_REPEAT = 1.2
_LENGTH = 0.75

_WORD = re.compile(r"[^\W_]+(?:['’][^\W_]+)?")
_COMMON = frozenset(
    "a about all an and any are as at be because been but by can could did do does for from get "
    "give had has have he her his how i if in into is it its just like make many me more most my "
    "no not of on one or our out over please she should show so some such tell than that the "
    "their them then there these they this those to too us very was we were what when where "
    "which who why will with would you your explain mean means document notes note page file "
    "clov main points summarize summary".split()
)


def _stem(word: str) -> str:
    """Enough to meet a plural or a verb's ending."""
    for end in ("ing", "ies", "es", "ed", "s"):
        if word.endswith(end) and len(word) - len(end) >= 4:
            return word[: -len(end)]
    return word


def words(text: str) -> list[str]:
    """The words of a text that say what it is about."""
    found = (w.lower() for w in _WORD.findall(text))
    return [_stem(w) for w in found if w not in _COMMON and (len(w) > 1 or w.isdigit())]


def split(text: str) -> list[str]:
    """The text in parts, cut between paragraphs where there are any."""
    parts: list[str] = []
    held = ""
    for block in re.split(r"(?<=\n)(?=\s*\n)", text):
        while len(block) > _PART_CHARS:
            cut = block.rfind(" ", _PART_CHARS // 2, _PART_CHARS)
            cut = cut if cut > 0 else _PART_CHARS
            if held:
                parts.append(held)
                held = ""
            parts.append(block[:cut])
            block = block[cut:]
        if held and len(held) + len(block) > _PART_CHARS:
            parts.append(held)
            held = ""
        held += block
    return [*parts, held] if held else parts


def _scores(parts: list[str], asked: set[str]) -> list[float]:
    counts = [Counter(words(part)) for part in parts]
    sizes = [sum(c.values()) for c in counts]
    usual = (sum(sizes) / len(sizes)) or 1
    score = [0.0] * len(parts)
    for word in asked:
        holding = sum(1 for c in counts if word in c)
        if not holding:
            continue
        rare = math.log(1 + (len(parts) - holding + 0.5) / (holding + 0.5))
        for i, c in enumerate(counts):
            if n := c[word]:
                score[i] += rare * n * (_REPEAT + 1) / (
                    n + _REPEAT * (1 - _LENGTH + _LENGTH * sizes[i] / usual)
                )
    return score


def best(text: str, question: str, limit: int) -> str | None:
    """At most ``limit`` characters of ``text``: its opening, which says what it
    is, and the parts nearest to the question, in the document's order. None
    when nothing in it uses the question's words."""
    parts = split(text)
    score = _scores(parts, set(words(question)))
    if not any(score):
        return None
    chosen, room = {0}, limit - len(parts[0])
    gap = "\n[...]\n"
    for i in sorted(range(1, len(parts)), key=lambda i: -score[i]):
        if not score[i]:
            break
        if len(parts[i]) + len(gap) <= room:
            chosen.add(i)
            room -= len(parts[i]) + len(gap)
    out, last = [], -1
    for i in sorted(chosen):
        out.append(("" if i == last + 1 else gap) + parts[i])
        last = i
    return "".join(out)[:limit]
