"""Spec §13 A173: learning/tex_spans.py — where a text's math spans are, paired
as remark-math (the chat's renderer) pairs them. The rendered and math views
of the leak detector read through it; they only ADD hits to the raw reading
(learning/leak.py, VIEWS), so a misread here is at most a miss of an added
view, never a lost hit.
"""

from __future__ import annotations

import time

import pytest

from learning.tex_spans import math_spans


def _spans(text: str) -> list[tuple[str, bool]]:
    """Each span as (its content, closed)."""
    return [(text[s.start : s.end], s.closed) for s in math_spans(text)]


@pytest.mark.parametrize(
    "text, expected",
    [
        ("So $x$ and $y$.", [("x", True), ("y", True)]),
        ("So $$x$$ here.", [("x", True)]),
        ("$a$$b$", [("a$$b", True)]),  # a run closes only a run of its own length
        # the lone "$$" opens a span to the end (the frontend reads it as text)
        (r"$P$\frac{3}{4}$$\dfrac{1}{2}$", [("P", True), (r"\dfrac{1}{2}$", False)]),
        (r"It costs \$5, so $x$.", [("x", True)]),  # an escaped dollar opens nothing
        (r"$a\$b$ c$", [("a\\", True), (" c", True)]),  # inside math "\$" closes
        ("It costs $5.\n\nThen pay $6.", [("6.", False)]),  # never across a blank line
        ("It costs $5.\n\nSo $x$.", [("x", True)]),
        ("So $x\ny$ here.", [("x\ny", True)]),  # a soft line break is no paragraph
        ("Open $x + y", [("x + y", False)]),  # open to the end of the last paragraph
        (r"So \(x\) and \[y\].", [("x", True), ("y", True)]),
        ("", []),
    ],
)
def test_math_spans_pair_as_remark_math_does(text, expected):
    assert _spans(text) == expected


@pytest.mark.parametrize("blank", ["\r\r", "\r\n\r\n", "\n\r\n", "\r \r", "\n\t\n"])
def test_a_carriage_return_ends_a_line_as_a_newline_does(blank):
    """A lone "\\r" or "\\r\\n" ends a line, so two of them are a blank line:
    the third review's lost paragraph break."""
    assert _spans(f"It costs $5.{blank}So $x$.") == [("x", True)]


@pytest.mark.parametrize("eol", ["\n", "\r\n", "\r"])
def test_one_line_ending_is_no_blank_line(eol):
    """A CRLF is one line ending: "$P\\r\\nV=nRT$" is one span, as with LF."""
    assert _spans(f"$P{eol}V=nRT$") == [(f"P{eol}V=nRT", True)]


def test_a_crlf_span_reaches_the_math_view():
    from learning.leak import detect_leak
    from learning.ladder import Rung

    text = "So $P\r\nV=nRT$ here."
    assert detect_leak(reference="The ideal gas law.", emitted=text, rung=Rung.H1, final_answer="PV=nRT").leaked


@pytest.mark.parametrize(
    "text",
    [
        "$" * 200_000,
        "$x$ " * 50_000,
        "a $ b " * 40_000,
        "$$" + "x " * 100_000,
        "\\(" * 100_000,
        "$x$\n\n" * 40_000,
        "$x$\r\r" * 40_000,
        "$a\n" * 50_000,
    ],
    ids=["dollars", "pairs", "unpaired", "open-display", "tex-openers", "paragraphs", "cr-paragraphs", "lines"],
)
def test_math_spans_stay_linear(text):
    started = time.perf_counter()
    math_spans(text)
    assert time.perf_counter() - started < 3.0
