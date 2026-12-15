"""learning/turn_math.py — math markup in the loop tutor's turn (spec §13 A174).

Pure: no LLM, no I/O. The tutor writes LaTeX on every turn, so (1) a closed
`$…$` / `$$…$$` span is atomic for the sentence splitter, the streamed prefix
and the leak cut, and (2) the LaTeX backslashes the JSON parse ate are put
back. The JSON cases below go through `json.loads`, so what is repaired is
what a real parse produced.
"""

from __future__ import annotations

import json

import pytest

from learning.turn_math import (
    MATH_FILLER,
    MathSpans,
    mask_math,
    math_spans,
    repair_escapes,
    unrendered_math,
)

# ── math spans ───────────────────────────────────────────────────────────────


def _closed(text: str) -> list[str]:
    return [text[a:b] for a, b in math_spans(text).closed]


def test_inline_and_display_spans_are_found_with_their_delimiters():
    text = "Take $x^2$ and $$\\frac{1}{2}$$ now."
    assert _closed(text) == ["$x^2$", "$$\\frac{1}{2}$$"]
    assert math_spans(text).open_at is None
    assert math_spans("no math here") == MathSpans([], None)
    assert math_spans("") == MathSpans([], None)


def test_a_backslash_dollar_is_a_currency_dollar_and_opens_nothing():
    assert _closed("It costs \\$5 and \\$6 today.") == []
    assert math_spans("It costs \\$5 and \\$6 today.").open_at is None
    # an escaped backslash before the dollar leaves the dollar a delimiter
    assert _closed("a \\\\$x$ b") == ["$x$"]
    # after the escaped dollar the span still opens
    assert _closed("\\$5 for $x$") == ["$x$"]


def test_a_closer_is_the_next_run_of_the_same_length():
    # like the frontend (remark-math): a `$` inside a `$$` block is content
    assert _closed("$$a $ b$$ c") == ["$$a $ b$$"]
    assert _closed("$a$$b$") == ["$a$$b$"]  # "$$" never closes "$": it is content
    assert math_spans("$a$$b").open_at == 0


def test_an_open_delimiter_is_reported_and_ends_the_scan():
    text = "A. Then $\\frac{1}{"
    spans = math_spans(text)
    assert spans.closed == [] and spans.open_at == text.index("$")
    text = "Take $x$ then $$\n\\begin{aligned}"
    spans = math_spans(text)
    assert _closed(text) == ["$x$"] and spans.open_at == text.index("$$")


def test_an_inline_dollar_whose_paragraph_ends_is_a_literal_dollar():
    # a lone currency dollar never swallows the paragraphs after it
    text = "It costs $5 today.\n\nThen $x^2$ grows."
    assert _closed(text) == ["$x^2$"]
    assert math_spans(text).open_at is None
    # a display block may hold a blank line
    block = "$$\na\n\nb\n$$"
    assert _closed(block) == [block]


def test_mask_math_keeps_offsets_and_hides_what_is_inside():
    text = "So $f(x) = 2.$ Then $$a.\n\nb!$$ ends. Open $c."
    masked = mask_math(text)
    assert len(masked) == len(text)
    assert masked.startswith("So " + MATH_FILLER * len("$f(x) = 2.$") + " Then ")
    assert "2." not in masked and "b!" not in masked
    assert masked.endswith(" ends. Open $c."), "an open span is not masked: it is not math yet"
    assert mask_math("plain") == "plain"


# ── JSON-eaten LaTeX backslashes ─────────────────────────────────────────────


def _parsed(body_json: str) -> str:
    """What the JSON parse makes of a string the model wrote `body_json` into."""
    return json.loads('{"body": "' + body_json + '"}')["body"]


@pytest.mark.parametrize(
    "written, want",
    [
        # the model wrote ONE backslash inside the JSON string; JSON ate it
        (r"Half is $\frac{1}{2}$.", r"Half is $\frac{1}{2}$."),  # FORM FEED + rac
        (r"Angle $\beta$ here.", r"Angle $\beta$ here."),  # BACKSPACE + eta
        (r"Then $\text{if } x > 0$.", r"Then $\text{if } x > 0$."),  # TAB + ext
        (r"So $(a + b\right)$.", r"So $(a + b\right)$."),  # CR + ight
        (r"Here $x \neq 0$.", r"Here $x \neq 0$."),  # LF + eq
        (r"Mix $2 \times 3 \to \theta \rho \nabla f$.", r"Mix $2 \times 3 \to \theta \rho \nabla f$."),
        (r"$$E = h\nu$$", r"$$E = h\nu$$"),
        (r"$a \ne b$ and $x \ni y$", r"$a \ne b$ and $x \ni y$"),
        # FORM FEED and BACKSPACE are never prose: repaired outside math too
        (r"Use \frac{1}{2} and \binom{n}{k}.", r"Use \frac{1}{2} and \binom{n}{k}."),
    ],
)
def test_a_backslash_written_once_is_put_back(written, want):
    parsed = _parsed(written)
    assert parsed != want, "the JSON parse really ate it"
    assert any(c in parsed for c in "\x08\x0c\t\r\n")
    assert repair_escapes(parsed) == want
    assert repair_escapes(want) == want, "idempotent"


@pytest.mark.parametrize(
    "written",
    [
        r"Half is $\\frac{1}{2}$ and $x \\neq \\beta$.",  # doubled, as the prompt asks
        r"Row $$\\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix}$$ done.",
        r"A \\$5 fee.",
    ],
)
def test_a_doubled_backslash_is_left_alone(written):
    parsed = _parsed(written)
    assert repair_escapes(parsed) == parsed


def test_a_real_newline_in_prose_stays_a_newline():
    for prose in (
        "First line.\nequal parts follow.",  # "nequal" is no control word
        "First line.\nu is the variable.",  # "nu" IS one — but this is not math
        "One.\n\ni.e. the next paragraph.",
        "Tab\there and CR\rthere.",
        # an unescaped currency pair reads as a span, but "n" + "not" spells no control word
        "It costs $5.\nnot $6.",
    ):
        assert repair_escapes(prose) == prose, prose
    # inside an OPEN span nothing is rewritten yet: the span may never close
    assert repair_escapes("So $x \neq") == "So $x \neq"


def test_letters_that_complete_no_control_word_are_left_alone():
    # LF + "ew" inside math: "\new" is not a LaTeX control word
    assert repair_escapes("$a\new b$") == "$a\new b$"
    # the WHOLE letter run must be the word: "\tone" is not "\to" + "ne"
    assert repair_escapes("$a\tone$") == "$a\tone$"
    assert repair_escapes("$a\to b$") == "$a\\to b$"


def test_a_display_block_laid_out_over_lines_keeps_lines_that_start_with_e_u_or_i():
    """A line of a display block may begin with e, u or i; a newline before it
    is a line break there, not an eaten `\\ne`, `\\nu`, `\\ni`."""
    fenced = "$$\nu = 3\n$$"
    assert repair_escapes(fenced) == fenced
    derivation = "$$\n\\begin{aligned}\nu &= 1 \\\\\ne &= 2 \\\\\ni &= 3\n\\end{aligned}\n$$"
    assert repair_escapes(derivation) == derivation
    # a backslash that survived shows the writer doubled: its newline is real
    assert repair_escapes("$$\\frac{a}{b} = 1,\nu = 2$$") == "$$\\frac{a}{b} = 1,\nu = 2$$"
    # one line, nothing else in it: that newline was `\nu`
    assert repair_escapes("$$E = h\nu$$") == "$$E = h\\nu$$"
    # anything else eaten in the block shows the writer did not double
    assert repair_escapes("$$\x0crac{h}{2} \nu\n$$") == "$$\\frac{h}{2} \\nu\n$$"
    assert repair_escapes("$$a \neq b,\nu = 1\n$$") == "$$a \\neq b,\\nu = 1\n$$"
    # inline math holds no line break: always the control word
    assert repair_escapes("$h\nu$") == "$h\\nu$"


def test_repair_is_stable_while_the_text_streams():
    """Every prefix of a parsed field repairs to a prefix-compatible text:
    FORM FEED / BACKSPACE on sight, the rest only once its span has closed."""
    parsed = _parsed(r"Half $\frac{1}{2}$, so $x \neq \beta$ and $2 \times 3$.\nNext line.")
    final = repair_escapes(parsed)
    assert final == "Half $\\frac{1}{2}$, so $x \\neq \\beta$ and $2 \\times 3$.\nNext line."
    for n in range(len(parsed) + 1):
        part = repair_escapes(parsed[:n])
        spans = math_spans(part)
        settled = part if spans.open_at is None else part[: spans.open_at]
        assert final.startswith(settled), (n, part)


# ── what the frontend would not typeset ──────────────────────────────────────


def test_unrendered_math_names_what_would_not_typeset():
    assert unrendered_math("Take $\\frac{1}{2}$ of \\$5.\n\n$$\nx^{2}\n$$") == []
    assert unrendered_math("plain words, x^2 even") == []
    assert unrendered_math("") == []
    assert unrendered_math("Use \\(x\\) here.") == ["delimiter"]
    assert unrendered_math("Use \\[x\\] here.") == ["delimiter"]
    assert unrendered_math("Rows $$a \\\\[2pt] b$$ here.") == [], "a row gap is no delimiter"
    assert unrendered_math("Half is \\frac{1}{2}.") == ["macro_outside_math"]
    assert unrendered_math("Open $\\frac{1}{2} never closes.") == ["macro_outside_math"]
    assert unrendered_math("Eaten $\x0crac{1}{2}$.") == ["control_char"]
    assert unrendered_math("Eaten\ttab.") == ["control_char"]
