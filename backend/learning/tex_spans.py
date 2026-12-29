"""Where a text's math spans are (spec §13 A173). Pure, stdlib only.

    math_spans(text) -> list[MathSpan]

The ONE reading of a text's math spans, which learning/tex_plain.py's
rendered and math views read. It follows remark-math, which the chat renders
with (MarkdownChat.tsx), as far as a plain reading of the text can:

- a run of dollars opens a span; the next run of the SAME length closes it,
  escaped or not (inside math a backslash does not escape a dollar); before
  the opener, "\\$" is an escaped literal dollar and opens nothing;
- "\\(" … "\\)" and "\\[" … "\\]" are spans too (the frontend rewrites them to
  dollars; the tutor's turn is canonicalised to dollars before it is scanned);
- a span never crosses a paragraph (a blank line; "\\r\\n" and a lone "\\r"
  end a line as "\\n" does). An opener whose paragraph ends before a closer
  is a literal character, and the scan goes on after it; an opener with no
  closer in the LAST paragraph is an OPEN span to the end of the text (a
  streamed text may still close it).

Markdown's other constructs (code, tables, lists, links, HTML) are not read:
a span this reading finds that the frontend does not set is read as math by
the views that ADD hits to the leak detector's reading of the source, never
in place of it (learning/leak.py, VIEWS), so a misread costs at most a miss
of an added view or an over-match.
"""

from __future__ import annotations

import re
from bisect import bisect_left, bisect_right
from typing import NamedTuple


class MathSpan(NamedTuple):
    start: int  # the content's start
    end: int  # the content's end (the text's end for an open span)
    closed: bool
    opener: tuple[int, int]  # the opening delimiter's source range
    closer: tuple[int, int] | None  # the closing delimiter's, None when open


_TOKEN = re.compile(r"\\[\s\S]|\$+")
_DOLLARS = re.compile(r"\$+")
#: a blank line: two line endings with blanks between; a CRLF is ONE ending
#: (a lone "\\r" never matches the "\\r" of a CRLF)
_BLANK_LINE = re.compile(r"(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n)")
_TEX_CLOSERS = {"\\(": "\\)", "\\[": "\\]"}


def _paragraph_ends(text: str) -> list[int]:
    """Where each blank line starts: a span never reaches past one."""
    return [m.start() for m in _BLANK_LINE.finditer(text)] + [len(text)]


def math_spans(text: str) -> list[MathSpan]:
    """The math spans of `text` (module docstring). Linear:
    every closer is found by bisection in an index built once."""
    text = text or ""
    tokens = [(m.start(), m.end(), m.group()) for m in _TOKEN.finditer(text)]
    starts = [t[0] for t in tokens]
    runs: dict[int, list[tuple[int, int]]] = {}  # dollar runs by size, escaped or not
    for m in _DOLLARS.finditer(text):
        runs.setdefault(m.end() - m.start(), []).append(m.span())
    closers: dict[str, list[tuple[int, int]]] = {}
    for start, end, token in tokens:
        if token in ("\\)", "\\]"):
            closers.setdefault(token, []).append((start, end))
    ends = _paragraph_ends(text)
    spans: list[MathSpan] = []
    k = 0
    while k < len(tokens):
        start, end, token = tokens[k]
        if token[0] == "$":
            candidates = runs.get(len(token), [])
        elif token in _TEX_CLOSERS:
            candidates = closers.get(_TEX_CLOSERS[token], [])
        else:
            k += 1  # an escaped character
            continue
        paragraph_end = ends[bisect_right(ends, start)]  # a token never starts a blank line
        n = bisect_left(candidates, (end,))
        if n < len(candidates) and candidates[n][0] < paragraph_end:
            close = candidates[n]
            spans.append(MathSpan(end, close[0], True, (start, end), close))
            k = bisect_left(starts, close[1])
        elif paragraph_end == len(text):
            spans.append(MathSpan(end, len(text), False, (start, end), None))
            break
        else:
            k += 1  # the paragraph ended first: a literal opener
    return spans
