"""Spec §13 A173 (issue #920): the answer-leak detector reads LaTeX as the math
a student sees rendered.

Every reader of learning/leak.py judges up to three VIEWS: the text as written
against the rules built from the item as written (the RAW view, the detector
as it was), the text as it renders (learning/tex_plain.py: marks, ASCII folds)
against the rules built from the item as it renders (RENDERED), and the text's
math spans read as math against the item's keys read the same way (MATH).
Pinned here, one section per invariant of the amendment:

1. EXACT SUPERSET — whatever the detector flagged before A173, it flags the
   same way: the raw view is that detector, and no raw hit is dismissed;
   the other views only add hits. A seeded fuzz against the detector with
   its TeX reading switched off (the detector as it was) checks every
   verdict, detector name, span and served and confrontation verdict;
2. IDENTITY — with no TeX and no ASCII math spelling in any input no other
   view is read, so verdicts and spans are the raw view's; with an ASCII
   spelling ("pi", ">=", "infinity") the raw view is unchanged and the folded
   view only adds hits;
3. no new exception or stall — a final answer that renders to nothing
   switches the rendered view off; numbers in the rendered views are read
   within bounds; a missing final answer raises as it always did;
4. served-mode provenance is judged per view: a view adds no hit inside a
   copy of `given` as that view reads it, and takes no raw hit away;
5. rungs, H6 and every public signature are unchanged.

Then what the change is for (LaTeX spellings are detected, spans come back in
source coordinates), every red-team repro flagged, LaTeX that states no answer
staying clean, and the accepted over-matches pinned (source the student never
sees states the answer to the raw view, as it always did).
"""

from __future__ import annotations

import contextlib
import inspect
import random
import time

import pytest

from learning import leak, leak_views
from learning.ladder import Rung
from learning.leak import (
    confront_text_states_answer,
    detect_leak,
    leak_spans,
    served_leaked,
    served_rules,
    served_text,
)
from learning.tex_plain import detex, has_tex

R = "Apply the rule to each term and simplify the resulting expression carefully."
GIVEN = "Work the problem and state your result."

DIFF_REF = "Differentiate term by term: the derivative of 2x^3 + 5 is 6x^2."
DIFF = dict(reference=DIFF_REF, final_answer="6x^2")
HALF = dict(reference="Solving for x gives one half. Final answer: 1/2", final_answer="1/2")
MC = dict(
    reference="Binary search needs order, so the structure is a sorted array. Final answer: a sorted array",
    final_answer="a sorted array",
    correct_option="C",
    option_text="a sorted array",
)


def _off(text) -> bool:
    return False


@contextlib.contextmanager
def tex_reading_off():
    """The detector with its TeX reading switched off: every text, key and
    `given` is its own rendering — by IDENTITY, the detector before A173."""
    with pytest.MonkeyPatch.context() as mp:
        for name in ("differs", "has_tex", "has_math"):
            mp.setattr(leak_views, name, _off)
        yield


def v(text: str, final_answer: str, given: str = GIVEN, **item) -> list[str]:
    """The red-team review's probe: the detector's name in default, strict and
    strict served mode, against a reference that states nothing."""
    return [
        detect_leak(reference=R, emitted=text, rung=Rung.H1, final_answer=final_answer, strict=s, given=g, **item).detector
        for s, g in ((False, None), (True, None), (True, given))
    ]


def _leak(text: str, *, strict: bool = False, rung: Rung = Rung.H3, **item):
    return detect_leak(emitted=text, rung=rung, strict=strict, **item)


def _served(text: str, given: str = "", **item) -> bool:
    return detect_leak(emitted=text, rung=Rung.H3, strict=True, given=given, **item).leaked


# ── what the change is for ───────────────────────────────────────────────────


@pytest.mark.parametrize(
    "item, text",
    [
        (DIFF, r"So you get $6 \cdot x^{2}$."),
        (DIFF, r"So you get $6\,x^{2}$."),
        (DIFF, r"So you get \(6x^{2}\)."),
        (DIFF, r"So you get $$6 \times x^{2}$$"),
        (DIFF, r"So you get $\mathrm{6}\mathbf{x}^{\mathrm{2}}$."),
        (DIFF, r"So you get $\displaystyle 6\,\cdot\,x^{\,2}$."),
        (DIFF, "So you get $6 \times x^{2}$."),  # a JSON-eaten \t
        (HALF, r"It is $\frac{1}{2}$."),
        (HALF, r"It is $\dfrac{1}{2}$."),
        (HALF, r"It is $\tfrac12$."),
        (HALF, r"It is $\frac{\,1\,}{2}$."),
        (HALF, "It is $\x0crac{1}{2}$."),  # a JSON-eaten \f
        (HALF, r"It is $\left.\frac{1}{2}\right.$"),
        (HALF, r"It is ${1 \over 2}$."),
        (dict(reference="The circumference is 2πr.", final_answer="2πr"), r"So it is $2\pi r$."),
        (dict(reference="The side is √2.", final_answer="√2"), r"So it is $\sqrt{2}$."),
        (dict(reference="It factors as (x-3)^2.", final_answer="(x-3)^2"), r"It is $\left(x-3\right)^{2}$."),
        (dict(reference="g is 9.8 m/s^2.", final_answer="9.8 m/s^2"), r"$g = 9.8\,\mathrm{m/s^2}$"),
        (dict(reference="g is 9.8 m/s^2.", final_answer="9.8 m/s^2"), r"$g = 9.8\ \text{m}/\text{s}^{2}$"),
        (dict(reference="x is at most 3.", final_answer="x ≤ 3"), r"So $x \leq 3$."),
        (dict(reference="x is at most 3.", final_answer="x ≤ 3"), r"So $x \le 3$."),
        (dict(reference="x is not 3.", final_answer="x ≠ 3"), r"So $x \neq 3$."),
        (dict(reference="x is not 3.", final_answer="x ≠ 3"), r"So $x \not= 3$."),
        (dict(reference="It tends to infinity.", final_answer="x → ∞"), r"So $x \to \infty$."),
        (dict(reference="The angle is 90°.", final_answer="90 degrees"), r"It is $90^{\circ}$, 90 degrees."),
        (dict(reference="Half the mass.", final_answer="50%"), r"That is $50\%$ of it."),
        (dict(reference="The rate is ΔH.", final_answer="ΔH = -92 kJ"), r"$\Delta H = -92\ \text{kJ}$"),
        # the final answer itself in LaTeX, the text plain
        (dict(reference=r"x = $\frac{1}{2}x^2$", final_answer=r"$\frac{1}{2}x^2$"), "So it is 1/2 x^2"),
        (dict(reference=r"The area is $6 \cdot x^{2}$.", final_answer=r"$6 \cdot x^{2}$"), "So it is 6x^2."),
        (dict(reference=r"The side is $\sqrt{2}$.", final_answer=r"$\sqrt{2}$"), "So the side is √2."),
        # … and both in different LaTeX spellings
        (dict(reference=r"It is $\frac{1}{2}$.", final_answer=r"$\frac{1}{2}$"), r"So \(\dfrac{1}{2}\)."),
        (dict(reference=r"It is $6 \cdot x^{2}$.", final_answer=r"$6 \cdot x^{2}$"), r"So $6x^2$."),
    ],
)
def test_a_latex_spelling_of_the_final_answer_is_a_leak(item, text):
    assert _leak(text, **item).leaked, text
    assert _leak(text, strict=True, **item).leaked, text
    assert _served(text, **item), text
    assert leak_spans(emitted=text, given="", **item), text
    assert confront_text_states_answer(text, final_answer=item["final_answer"]), text
    assert not _leak(text, rung=Rung.H6, **item).leaked  # nothing is a leak at H6


@pytest.mark.parametrize(
    "canonical, text",
    [
        ("0.0025", r"So $2.5 \times 10^{-3}$ amps."),
        ("0.0025", r"So $2.5 \cdot 10^{-3}$ amps."),
        ("0.0025", r"So $\mathrm{2.5} \times 10^{-3}$ amps."),
        ("0.5", r"So $\mathbf{0.5}$."),
        ("1250", r"So $1{,}250$ J."),
    ],
)
def test_the_canonical_value_is_read_in_latex(canonical, text):
    item = dict(reference="The current is small.", final_answer="2.5 mA", canonical_answer=canonical)
    assert _leak(text, **item) == (True, "final_answer"), text


@pytest.mark.parametrize(
    "text",
    [
        r"That is $\frac{5}{10}$.",  # an equivalent fraction (the raw view's own LaTeX rule too)
        r"That is $\frac{\,5\,}{10}$.",
        r"That is $\tfrac{50}{100}$ of it.",
        r"That is $50\%$.",
        r"The answer is $\text{one half}$.",
    ],
)
def test_strict_mode_reads_a_numeric_answers_other_notations_in_latex(text):
    item = dict(reference="x is one half.", final_answer="0.5", canonical_answer="0.5")
    assert _leak(text, strict=True, **item).leaked, text
    assert _served(text, **item), text


def test_a_number_word_inside_a_text_wrapper_is_in_answer_position_as_rendered():
    """Served mode gates a number word on answer position, read on the text
    BEFORE it: the source has "$\\text{" there, the rendering "is "."""
    item = dict(reference="There are two.", final_answer="2", canonical_answer="2")
    text = r"The answer is $\text{two}$."
    assert _served(text, **item)
    with tex_reading_off():
        assert not _served(text, **item), "the raw view alone misses it"


def test_the_ngram_rule_reads_both_views():
    reference = r"The slope of $\frac{1}{2}x^{2}$ at $x = 3$ is exactly three units per unit."
    plain_copy = "The slope of 1/2 x^2 at x = 3 is exactly three units per unit."
    latex_copy = r"The slope of \(\frac{1}{2}x^{2}\) at \(x = 3\) is exactly three units per unit."
    item = dict(reference=reference, final_answer="three units per unit")
    assert _leak(plain_copy.replace("three units per unit", "…"), **item) == (True, "ngram")
    assert _leak(latex_copy.replace("three units per unit", "…"), **item) == (True, "ngram")
    plain_item = dict(reference=plain_copy, final_answer="three units per unit")
    assert _leak(latex_copy.replace("three units per unit", "…"), **plain_item) == (True, "ngram")


KEY_C = dict(reference="x", final_answer="unrelated words here", correct_option="C")


@pytest.mark.parametrize(
    "text",
    [
        r"The answer is $\boxed{C}$.",
        r"The answer is \boxed{C}",
        r"The answer is $\mathbf{C}$.",
        r"The answer is \textbf{C}.",
        r"So: $\boxed{\text{C}}$",
        r"$\boxed{C}$",
        r"\textbf{C}",
        r"I would lean \textbf{C} here.",  # emphasis, as "**C**" is
        r"I would lean $\boxed{C}$ here.",
        r"I would lean \emph{C} here.",
        r"Go with $\text{C}$.",
        r"Option $C$ fits best.",
    ],
)
def test_the_option_rule_reads_the_key_letter_in_latex(text):
    assert _leak(text, **KEY_C) == (True, "option"), text
    assert _leak(text, strict=True, **KEY_C) == (True, "option"), text
    assert _served(text, **KEY_C), text
    assert confront_text_states_answer(text, final_answer=KEY_C["final_answer"], correct_option="C")
    assert leak_spans(emitted=text, given="", strict=True, **KEY_C)


@pytest.mark.parametrize(
    "text",
    [
        r"It needs $\text{a sorted array}$.",
        r"It needs a \textbf{sorted} \textit{array}.",
        r"It needs a $\mathrm{sorted}\ \mathrm{array}$.",
    ],
)
def test_strict_mode_reads_the_option_text_in_latex(text):
    """The correct option's text is strict mode's rule; the item's final answer
    is something else here, so only that rule can fire."""
    item = dict(KEY_C, option_text="a sorted array")
    assert _leak(text, strict=True, **item) == (True, "option"), text
    assert _served(text, **item), text
    assert not _leak(text, **item).leaked, "default mode does not read the option text"
    assert confront_text_states_answer(
        text, final_answer=item["final_answer"], correct_option="C", option_text="a sorted array"
    )


def test_an_emphasised_key_letter_is_a_pick_in_default_mode_only_as_rendered():
    item = KEY_C
    for text in (r"I would lean \textbf{C} here.", r"I would lean $\boxed{C}$ here."):
        assert _leak(text, **item) == (True, "option"), text
        with tex_reading_off():
            assert not _leak(text, **item).leaked, "the raw view alone misses it"
    # bold math is emphasis too: an accepted over-match (a bold matrix C reads as a pick)
    assert _leak(r"The matrix $\mathbf{C}$ here is square.", **item).leaked


def test_the_option_text_in_latex_is_matched_against_a_plain_statement():
    item = dict(
        reference="It is one half of x squared. Final answer: one half x squared",
        final_answer=r"$\frac{1}{2}x^{2}$",
        correct_option="B",
        option_text=r"$\frac{1}{2}x^{2}$",
    )
    assert _leak("So you get 1/2 x^2 in the end.", strict=True, **item).leaked
    assert _served("So you get 1/2 x^2 in the end.", **item)


# ── spans come back in SOURCE coordinates ────────────────────────────────────


def test_leak_spans_of_the_rendered_view_are_source_spans():
    text = r"Think first. So it is $\frac{1}{2}$ in the end."
    spans = leak_spans(emitted=text, given="", **HALF)
    assert spans
    start, end = spans[0]
    assert text[start:end] == r"\frac{1}{2}"  # the whole construct: a cut never lands inside it
    for a, b in spans:
        assert 0 <= a < b <= len(text)


def test_the_stream_cut_lands_before_the_sentence_holding_a_latex_leak():
    from services.loop.guard import _cut_before_leak

    text = r"Think about the power rule. Then you get $6 \cdot x^{2}$ at once."
    spans = leak_spans(emitted=text, given="", strict=True, **DIFF)
    assert _cut_before_leak(text, spans) == "Think about the power rule."


def test_spans_of_both_views_are_merged_and_sorted():
    text = r"Plainly 1/2. And again $\frac{1}{2}$."
    spans = leak_spans(emitted=text, given="", **HALF)
    assert spans == sorted(set(spans))
    assert text[spans[0][0] : spans[0][1]] == "1/2"
    assert any(text[a:b] == r"\frac{1}{2}" for a, b in spans)


# ── LaTeX that does not state the answer is clean ────────────────────────────


@pytest.mark.parametrize(
    "item, text",
    [
        (DIFF, r"Recall the power rule: $\frac{d}{dx} x^n = n x^{n-1}$."),
        (DIFF, r"What is $\frac{d}{dx}\left(2x^{3}\right)$? And of the constant?"),
        (DIFF, r"Bring the exponent down: $3 \cdot 2 = \,?$ and lower the power by one."),
        (HALF, r"Compare with $\frac{3}{4}$."),
        (HALF, r"Is it more than $\frac{1}{3}$ or less than $\frac{2}{3}$?"),
        (HALF, r"Start from $2x = 1$ and isolate $x$."),
        (dict(reference="The circumference is 2πr.", final_answer="2πr"), r"The area is $A = \pi r^{2}$; what about the edge?"),
        (dict(reference="The side is √2.", final_answer="√2"), r"Try $\sqrt{3}$ and $\sqrt{a^2 + b^2}$ first."),
        (dict(reference="g is 9.8 m/s^2.", final_answer="9.8 m/s^2"), r"Use $F = ma$, with $a$ in $\mathrm{m/s^2}$."),
        (dict(reference="x is at most 3.", final_answer="x ≤ 3"), r"Is $x \geq 3$ possible? What about $x < 3$?"),
        (MC, r"Think about $O(\log n)$ lookups: what must hold for the data?"),
        (MC, r"Each step halves the range: $\frac{n}{2}, \frac{n}{4}, \dots$"),
        (MC, r"Recall $c^2 = a^2 + b^2$ from the earlier unit."),
    ],
)
def test_latex_that_does_not_state_the_answer_is_clean(item, text):
    assert has_tex(text)
    assert _leak(text, **item) == (False, "none"), text
    assert not _served(text, **item), text
    assert leak_spans(emitted=text, given="", strict=True, **item) == [], text


@pytest.mark.parametrize(
    "text",
    [
        r"Recall the power rule: $\frac{d}{dx} x^n = n x^{n-1}$.",
        r"Compare with $\frac{3}{4}$.",
        r"Try $\sqrt{3}$ first, then simplify $\left(\frac{a}{b}\right)^{2}$.",
    ],
)
def test_strict_mode_stays_clean_on_latex_without_the_answer(text):
    item = dict(reference="The slope is seven.", final_answer="7", canonical_answer="7")
    assert _leak(text, strict=True, **item) == (False, "none"), text
    assert not confront_text_states_answer(text, final_answer="7", canonical_answer="7")


# ── accepted over-matches, pinned ────────────────────────────────────────────


@pytest.mark.parametrize(
    "item, text, why",
    [
        (
            dict(reference="It is the sine.", final_answer="sin"),
            r"Recall $\sin^2 x + \cos^2 x = 1$.",
            "a function macro is its name in both views",
        ),
        (
            HALF,
            r"Compare with $\frac{1}{2x}$.",
            "brackets are no token: 1/(2x) is written 1/2x, which holds 1/2",
        ),
        (
            dict(reference="It is 12.", final_answer="12", canonical_answer="12"),
            r"Write $1\!2$ carefully.",
            "a negative thin space joins the digits, as it does on screen",
        ),
        (
            dict(reference="The frequency is ν.", final_answer="ν"),
            "Substitute $x$.\nu = 3 is the next line.",
            "in a text that holds TeX, a newline before a lone 'u' is read as a JSON-eaten \\nu",
        ),
        (
            dict(reference="x", final_answer="unrelated words here", correct_option="C"),
            r"$C$ is the capacitance here.",
            "a clause-initial capital before a copula is a pick, as the plain 'C is …' is",
        ),
        (
            dict(reference="x", final_answer="unrelated words here", correct_option="A"),
            r"Let $\boxed{A}$ denote the area.",
            "a boxed capital is a pick, as '[A]' is",
        ),
        # the raw view reads source the rendering hides, as it always did
        (
            dict(reference=R, final_answer="x = 2", canonical_answer="2"),
            "So $x = 4 % the 2 cancels\n$.",
            "a comment is read as written",
        ),
        (
            dict(reference=R, final_answer="x = 2", canonical_answer="2"),
            r"So $x \phantom{2} = 4$ and `code` here.",
            "a phantom's argument is read as written",
        ),
        (
            dict(reference=R, final_answer="right"),
            r"Think about $f\left(x - 2\right)$, see https://example.org.",
            "a delimiter size is read as the word it spells",
        ),
        (
            dict(reference=R, final_answer="x = 2", canonical_answer="2"),
            r"So $\sum\limits_i \phantom{2} a_i$.",
            "a phantom's argument is read as written, \\limits or not",
        ),
    ],
)
def test_known_over_matches_of_the_latex_reading_are_pinned(item, text, why):
    """Over-matching is the safe direction and stays (the rule of
    test_known_over_matches_of_the_final_answer_rule_are_pinned): a false
    withhold costs a word, a false pass reveals the answer."""
    assert _leak(text, **item).leaked, why


@pytest.mark.parametrize(
    "item, text, why",
    [
        (
            dict(reference="It is the cube root of 8.", final_answer="cube root of 8"),
            r"So it is $\sqrt[3]{8}$.",
            "a notation and its reading in words (the '(g)' group of the known gaps)",
        ),
        (
            DIFF,
            r"\def\a#1{6#1^2} So you get $\a{x}$.",
            "a macro definition is not expanded (the tutor's validation refuses \\def)",
        ),
        (
            dict(reference="The value is 2.5.", final_answer="2.5", canonical_answer="2.5"),
            "It is 2 1/2.",
            "a plain mixed number is read only in the rendered views (the raw view is main's)",
        ),
    ],
)
def test_known_gaps_of_the_latex_reading_are_pinned(item, text, why):
    """Real limits of the rendered view (learning/tex_plain.py KNOWN LIMITS),
    pinned as they are today: these are NOT detected. Closing one flips its
    assertion."""
    assert not _leak(text, **item).leaked, why


# ── round 2: the red-team review's leaks (each flagged in every mode) ───────

_OPTION_C = dict(correct_option="C", option_text="zeta potential")


@pytest.mark.parametrize(
    "text, final_answer, item",
    [
        # F1: math mode — KaTeX sets "P V = n R T" as "PV = nRT", letters apart
        (r"So $P V = n R T$.", "PV = nRT", {}),
        (r"So $PV=nRT$.", "P V = n R T", {}),
        (r"So $F = m a$.", "F = ma", {}),
        (r"So $2 x y$.", "2xy", {}),
        (r"KE is $\frac{1}{2} m v^{2}$.", "1/2 mv^2", {}),
        (r"So $2\pi\,r$.", "2πr", {}),
        (r"So $2\pi r$.", "2 π r", {}),
        (r"So $1\,250$ of them.", "1250", dict(canonical_answer="1250")),
        # F2: an ASCII key, the text in LaTeX (and the reverse)
        (r"It is $\frac{\pi}{2}$.", "pi/2", {}),
        (r"So $x \geq 3$.", "x >= 3", {}),
        (r"So $x \leq 3$.", "x <= 3", {}),
        (r"So $x \neq 3$.", "x != 3", {}),
        (r"As $x \to \infty$.", "x -> infinity", {}),
        (r"So $x \equiv 3 \pmod{5}$.", "x ≡ 3 (mod 5)", {}),
        (r"So $x \equiv 3 \bmod 5$.", "x ≡ 3 (mod 5)", {}),
        ("It is pi/2.", "π/2", {}),  # the fold reads plain text too
        ("So x >= 3.", "x ≥ 3", {}),
        # F4: numbers
        (r"It is $10\,000$.", "10000", dict(canonical_answer="10000")),
        (r"It is $2\tfrac{1}{2}$.", "2.5", dict(canonical_answer="2.5")),
        (r"It is $2\tfrac{1}{2}$.", "2 1/2", {}),
        (r"It is $2\tfrac{1}{2}$.", "5/2", dict(canonical_answer="2.5")),
        # F6: comments, spacing, macros, tags
        ("So $6% note\nx^2$.", "6x^2", {}),
        (r"So $6\>x^2$.", "6x^2", {}),
        (r"So $6\kern2mu x^2$.", "6x^2", {}),
        (r"So $6\mkern2mu x^2$.", "6x^2", {}),
        (r"So $6\hskip2pt x^2$.", "6x^2", {}),
        (r"So $\eps$.", "ε", {}),
        (r"So $x = 3 \tag{8}$.", "8", dict(canonical_answer="8")),
    ],
)
def test_a_round_2_spelling_of_the_answer_is_flagged_in_every_mode(text, final_answer, item):
    assert "none" not in v(text, final_answer, **item), v(text, final_answer, **item)


@pytest.mark.parametrize(
    "emphasis",
    [
        r"$\mathbf{C}$", r"$\boldsymbol{C}$", r"$\bm{C}$", r"{\bf C}", r"\textbf C", r"\boxed C",
        r"$\colorbox{yellow}{C}$", r"$\fcolorbox{red}{yellow}{C}$", r"$\textcolor{red}{C}$",
    ],
)  # fmt: skip
def test_f3_an_emphasised_key_letter_is_the_option_in_every_mode(emphasis):
    assert v(rf"I would lean toward {emphasis} here.", "z", **_OPTION_C) == ["option"] * 3


def test_f3_bold_math_is_read_as_emphasis_an_accepted_over_match():
    """A bold capital in math is a pick, as "**A**" is — also where it names a
    matrix: a false withhold costs a line, a false pass reveals the key."""
    key_a = dict(correct_option="A", option_text="zeta potential")
    assert v(r"Let $\mathbf{A}$ be the matrix.", "z", **key_a)[0] == "option"
    assert v(r"Let $\mathbf{A}x = b$ hold.", "z", **key_a)[1] == "option"  # strict: a standalone A


@pytest.mark.parametrize("final_answer, canonical", [("10.5", "10.5"), ("21/2", None), ("21", "21")])
def test_f4_a_mixed_number_is_not_read_as_its_digits_run_together(final_answer, canonical):
    assert v(r"It is $2\tfrac{1}{2}$.", final_answer, canonical_answer=canonical) == ["none"] * 3


def test_f5_huge_numbers_neither_raise_nor_stall():
    """The rendered views read numbers within bounds: a 4301-digit numerator
    (past Python's int-string limit) never raises where the raw view does
    not, and a key of 10^3000000 builds its rules at once."""
    huge = r"\frac{" + "1" * 4301 + "}{2}"
    for strict in (False, True):
        detect_leak(reference=R, emitted=huge, rung=Rung.H1, final_answer="1/2", canonical_answer="0.5", strict=strict)
        detect_leak(reference=R, emitted=huge, rung=Rung.H1, final_answer="1/2", strict=strict, given="")
    started = time.perf_counter()
    rules = served_rules(reference=R, final_answer=r"$1 \times 10^{3000000}$")
    assert rules.math is not None
    assert time.perf_counter() - started < 0.5
    started = time.perf_counter()
    assert "none" not in v(r"It is $1 \times 10^{3000000}$.", r"$1 \times 10^{3000000}$")
    assert v(r"It is $" + "9" * 5000 + "$.", "7", canonical_answer="7") == ["none"] * 3
    assert time.perf_counter() - started < 2.0


@pytest.mark.parametrize(
    "text, item, given",
    [
        ("$x/2 + 3 = 4$ " * 3000, dict(final_answer="2", canonical_answer="2"), "Solve x/2 + 3 = 4."),
        (r"$\frac{x}{2} + 3 = 4$ " * 2000, dict(final_answer="x = 2", canonical_answer="2"), "Solve x/2 + 3 = 4."),
        ("$" + "P V = n R T " * 4000 + "$", dict(final_answer="PV = nRT"), "Use PV = nRT."),
        ("$" + r"2\, " * 10000 + "$", dict(final_answer="2", canonical_answer="2"), ""),
        ("$" + r"\left( \right) " * 4000 + "$", dict(final_answer="right"), ""),
    ],
    ids=["plain-copies", "frac-copies", "letters-apart", "thin-spaces", "macro-names"],
)
def test_long_texts_of_copies_markup_and_math_stay_linear(text, item, given):
    """Every view: a 40k-60k text made of nothing but copies of `given`,
    markup or letters apart is judged in seconds (a hit looks up its copy by
    bisection, never by a scan)."""
    started = time.perf_counter()
    for strict in (False, True):
        detect_leak(reference=R, emitted=text, rung=Rung.H1, strict=strict, **item)
        detect_leak(reference=R, emitted=text, rung=Rung.H1, strict=strict, given=given, **item)
    assert time.perf_counter() - started < 15.0


# ── accepted over-matches: source a student never sees still states it ─────


@pytest.mark.parametrize(
    "text, final_answer, item, shown",
    [
        (r"Think about $f\left(x - 2\right)$.", "right", {}, "Think about f(x - 2)."),
        (r"Think about $f\left(x - 2\right)$.", "left", {}, "Think about f(x - 2)."),
        (r"Distance is $v \times t$.", "time", {}, "Distance is v *t."),
        (r"$\begin{aligned} a &= 1 \\ b &= 5 \end{aligned}$", "end", {}, "  a  = 1   b  = 5  "),
        (r"$\begin{aligned} a &= 1 \end{aligned}$", "aligned", {}, "  a  = 1  "),
        (r"Units: $9.8\ \text{m/s}^2$.", "text", {}, "Units: 9.8 m/s^2."),
        (r"So $\int_0^1 f\,dx$.", "int", {}, "So ∫_0^1 f dx."),
        (r"So $\sum_i a_i$.", "sum", {}, "So ∑_i a_i."),
        (r"So $f\prime(x)$.", "prime", {}, "So f′(x)."),
        (r"$$a = 1 \\[2pt] b = 5$$", "x = 2", dict(canonical_answer="2"), "a = 1   b = 5"),
        (r"$a = 1 \hspace{2em} b = 5$", "x = 2", dict(canonical_answer="2"), "a = 1   b = 5"),
        (r"So $\textcolor{red}{x} = 4$.", "red", {}, "So  x = 4."),
        (r"So $\phantom{2}x = 4$.", "x = 2", dict(canonical_answer="2"), "So  x = 4."),
        ("So $x = 4 % the 2 cancels$.", "x = 2", dict(canonical_answer="2"), "So x = 4 ."),
        (r"So $\kern2pt x = 4$.", "x = 2", dict(canonical_answer="2"), "So   x = 4."),
    ],
)
def test_source_a_student_never_sees_states_the_answer_an_accepted_over_match(text, final_answer, item, shown):
    """The raw view reads the source as it always did: "\\\\right" as the word
    "right", the "2" of "\\\\[2pt]" as the number 2, a phantom's contents, a
    comment, a "\\\\kern" length. The rendering shows none of it, and the hit
    stands all the same (EXACT SUPERSET: no raw hit is dismissed; three
    red-team reviews each found an answer a student sees in source a rule
    called hidden). The verdict is exactly the detector's before A173."""
    assert detex(text).text == shown
    now = v(text, final_answer, **item)
    with tex_reading_off():  # the detector before A173
        before = v(text, final_answer, **item)
    assert now == before and before != ["none"] * 3, (now, before)


@pytest.mark.parametrize(
    "text, final_answer",
    [
        ("Turn right at the fork.", "right"),  # outside a math span the source is what is shown
        (r"Write \left( by hand: right.", "right"),
        (r"So it is $\text{right}$.", "right"),  # a wrapper's contents show
        (r"So $x = 2$.", "2"),
        (r"So $x \foo 2$.", "foo"),  # an unknown word's name stays readable
    ],
)
def test_what_the_student_sees_is_still_read(text, final_answer):
    assert v(text, final_answer)[0] != "none"


@pytest.mark.parametrize(
    "final_answer, text",
    [(r"\quad", r"Use $a \quad b$ for the gap."), (r"\text", r"Wrap it as $\text{m}$."), (r"\displaystyle", r"Try $\displaystyle x$.")],
)
def test_a_key_that_renders_to_nothing_keeps_the_raw_reading(final_answer, text):
    """A course about LaTeX whose answer is a macro: its key renders to no
    token, so the rendered view finds nothing and the raw hit on the macro's
    name is the verdict."""
    assert served_rules(reference=R, final_answer=final_answer).tex is None
    assert v(text, final_answer) == ["final_answer"] * 3


# ── rounds 3 and 4: the red-team reviews' visible answers ──────────────────
#
# The second and third red-team reviews (differentials against main, the
# frontend's pipeline and KaTeX as the oracle) found visible answers that the
# dismissals of raw hits threw away; the dismissals are gone. Each repro,
# flagged in every mode.

_HALF = dict(canonical_answer="0.5")
_FORTY_TWO = dict(canonical_answer="42")
_742 = dict(canonical_answer="742")


@pytest.mark.parametrize(
    "text, final_answer, item",
    [
        # B1: a construct glued to the next one is two tokens, as on screen
        (r"Each flip: $\frac{1}{2}\frac{1}{2}$, multiply them.", "1/2", _HALF),
        (r"So we get $x^{3}\frac{1}{2}$ here.", "1/2", _HALF),
        (r"So we get $\sqrt{2}\frac{1}{2}$ here.", "1/2", _HALF),
        (r"So $10^{3}\frac12$ here.", "1/2", _HALF),
        (r"So $y_{1}\frac12$ here.", "1/2", _HALF),
        (r"So $\frac{1}{2}\frac{3}{4}$ here.", "1/2", _HALF),
        (r"So $\tfrac14\tfrac12$ here.", "1/2", _HALF),
        (r"So $\sqrt{2}$32 here.", r"$\sqrt{2}$", {}),
        # B2: commands KaTeX does not know show their argument
        (r"Hint: $x = \vspace{42} y$.", "42", _FORTY_TWO),
        (r"Hint: $x = \label{42} y$.", "42", _FORTY_TWO),
        # B3: a span KaTeX cannot parse is shown as its source
        (r"Hint: $x = \hspace{42} y$.", "42", _FORTY_TWO),
        (r"Hint: $\left( x \phantom{42}$.", "42", _FORTY_TWO),
        (r"Hint: $x \kern 42 y$.", "42", _FORTY_TWO),
        (r"Hint: $\textcolor{42}{x}$.", "42", _FORTY_TWO),
        # B4: math spans as the frontend pairs them
        (r"Code: `$\phantom{42}$` ok", "42", _FORTY_TWO),
        ("```latex\n$x = 5 % note: 42\n$\n```", "42", _FORTY_TWO),
        (r"It costs $5 and you write \hspace{42} here", "42", _FORTY_TWO),
        ("That costs $5.\n\nIn source you would write \\hspace{42} like this, then pay $6.", "42", _FORTY_TWO),
        (r"So $P$\frac{3}{4}$$\dfrac{1}{2}$ here.", "1/2", _HALF),
        # the frontend ends a paragraph sooner, or reads the dollars otherwise
        ("$a\n- b$ $\\phantom{42}$ $", "42", _FORTY_TWO),
        ("$$ x\n\n$\\phantom{42}$", "42", _FORTY_TWO),
        ("see www.x.co/$\nq$ $\\phantom{42}$ $", "42", _FORTY_TWO),
        ("<!--\n\n-->q$\nq$ $\\phantom{42}$ $", "42", _FORTY_TWO),
        ("    $q\nq$ $\\phantom{42}$ $", "42", _FORTY_TWO),
        # M2: a key that holds TeX is never dismissed
        (r"It is$\text{seven}$.", r"\text{seven}", dict(canonical_answer="7")),
        # the third review: paragraphs, code, rows and spans the reading did not follow
        ("Price $5\r\rso $\\kern742pt x$", "742", _742),
        ("$a\r\r\\hspace{742pt}x$ ok", "742", _742),
        ("-      $x = \\phantom{742}$", "742", _742),
        ("> -      $\\phantom{742}$", "742", _742),
        ("Note:\n\n \xa0   $\\phantom{742}$", "742", _742),
        (r"a $x\\*[742pt]y$ b", "742", _742),
        (r"a $\phantom*{742}$ b", "742", _742),
        ("a $x\x7f\\phantom{742}$ b", "742", _742),
        ("a $x\u2028\\phantom{742}$ b", "742", _742),
        (r"a $\texttt{\textbf{\phantom{742}}}$ b", "742", _742),
        (r"a $\smash[x]{\phantom{742}}$ b", "742", _742),
        ("$a|\\phantom{742}$\n---", "742", _742),
        # minors: spellings the rendered view now reads
        (r"So $\genfrac{}{}{}{}{1}{2}$ here.", "1/2", _HALF),
        (r"So $\lparen x-3\rparen^2$ here.", "(x-3)^2", {}),
        (r"So $1\ 000$ here.", "1000", dict(canonical_answer="1000")),
        (r"So $1~000$ here.", "1000", dict(canonical_answer="1000")),
        (r"So $\surd 2$ here.", "√2", {}),
    ],
)
def test_a_round_3_visible_answer_is_flagged_in_every_mode(text, final_answer, item):
    assert "none" not in v(text, final_answer, **item), v(text, final_answer, **item)


@pytest.mark.parametrize(
    "source, shown",
    [
        (r"$\frac{1}{2}\frac{1}{2}$", "1/2 1/2"),
        (r"$x^{3}\frac{1}{2}$", "x ^3 1/2"),
        (r"$\sqrt{2}\frac{1}{2}$", "√2 1/2"),
        (r"$\tfrac14\tfrac12$", "1/4 1/2"),
        (r"$\genfrac{}{}{}{}{1}{2}$", "1/2"),
        (r"$\lparen x-3\rparen^2$", "(x-3)^2"),
        (r"$1\ 000 + 1~000$", "1000+1000"),
        (r"$\surd 2$", "√2"),
    ],
)
def test_constructs_render_apart_and_minor_spellings_are_read(source, shown):
    """Construct boundaries are token boundaries (a space between adjacent
    constructs, and between a construct and a run after it); the math view
    sets these as KaTeX does."""
    assert "".join(detex(source, math=True).text.split()) == "".join(shown.split())
    if " " in shown:
        assert detex(source, math=True).text.split() == shown.split()


def test_liminf_is_not_folded_to_infinity():
    assert "∞" not in detex(r"$\liminf_{n} a_n$", marks=True, fold=True).text
    assert v(r"So $\liminf_{n} a_n$ here.", "∞") == ["none"] * 3


def test_a_rendered_copy_of_given_dismisses_no_raw_hit():
    """M1: the raw hit on "\\\\frac12" stands, in math or out, whatever copy of
    `given` the rendering shows (the second item is an accepted over-match:
    on screen both are the prompt's ½)."""
    given = r"Halve it: $\tfrac12$ of 24."
    item = dict(canonical_answer="12")
    assert v(r"Compare $\frac{1}{2}$ with \frac12 in source.", "12", given=given, **item)[2] == "final_answer"
    assert v(r"Compare $\frac{1}{2}$ with $\frac12$ here.", "12", given=given, **item)[2] == "final_answer"


@pytest.mark.parametrize(
    "item, text",
    [
        (dict(reference=R, final_answer=r"\text{seven}", canonical_answer="7"), r"It is $\text{seven}$."),
        (dict(reference=R, final_answer=r"$\frac{1}{2}$"), r"Use $\frac{1}{2}$ here."),
        (dict(reference=r"It is $\frac{x}{2}$, so frac it.", final_answer="z"), r"Write $\frac{x}{2}$, so frac it."),
    ],
)
def test_a_hit_on_a_key_that_holds_tex_stands(item, text):
    """A key written in TeX is matched as written: its raw hit stands."""
    assert _leak(text, **item).leaked and _leak(text, strict=True, **item).leaked


@pytest.mark.parametrize(
    "text",
    [
        "$" + r"\phantom{2}" * 20000 + "$",
        r"$\phantom{" + "2 " * 50000 + "}$",
        r"$\phantom{2} x$ " * 15000,
        "$" + r"a\hspace{2em}" * 15000 + "$",
    ],
    ids=["phantoms", "one-big-phantom", "spans-of-phantoms", "hspaces"],
)
def test_many_hits_in_hidden_arguments_are_judged_in_linear_time(text):
    """20k-50k raw hits in source the rendering hides: every reader judges
    them in seconds (each is flagged, as before A173)."""
    started = time.perf_counter()
    item = dict(reference="x", final_answer="2", canonical_answer="2")
    for strict, given in ((False, None), (True, None), (True, "Solve x/2 + 3 = 4.")):
        verdict = detect_leak(emitted=text, rung=Rung.H1, strict=strict, given=given, **item)
        assert verdict.detector in ("ngram", "final_answer")
    leak_spans(emitted=text, given="Solve x/2 + 3 = 4.", strict=True, **item)
    assert time.perf_counter() - started < 15.0


# ── round 2: the math view reads only keys that look like math ───────────────


@pytest.mark.parametrize(
    "key",
    ["PV = nRT", "F = ma", "2xy", "1/2 mv^2", "2πr", "2 π r", "π/2", "x ≥ 3", "9.8 m/s^2", "ΔH = -92 kJ",
     "x ≡ 3 (mod 5)", "50%", "10000", "-3", "x = 3", "a^2 + b^2"],
)  # fmt: skip
def test_a_math_key_is_read_as_math(key):
    assert leak_views.looks_like_math(key)


@pytest.mark.parametrize(
    "key",
    ["mitochondrion", "linear time", "first order reaction", "an", "is", "x", "O(n log n)", "90 degrees",
     "2 moles of oxygen", "a sorted array", "three units per unit", "sin(x)", ""],
)  # fmt: skip
def test_a_word_key_is_never_read_as_math(key):
    assert not leak_views.looks_like_math(key)
    assert leak_views.math_key(key) == leak_views.seen(key)


@pytest.mark.parametrize(
    "text, final_answer",
    [
        (r"So $a_n$ grows.", "an"),
        (r"So $i s$ here.", "is"),
        (r"So $a n$ here.", "an"),
        (r"Take $t i m e$ steps.", "time"),
        (r"Let $l i n e a r$ be it.", "linear"),
        (r"So $x$ and $y$.", "linear time"),
    ],
)
def test_letters_apart_in_math_never_spell_a_word_key(text, final_answer):
    assert v(text, final_answer) == ["none"] * 3


@pytest.mark.parametrize(
    "text, final_answer",
    [
        (r"The result is $\sin x y + z$.", "sin xy + z"),
        (r"The result is $\cos x y + z$.", "cos xy + z"),
        (r"So $\log x y = 3$ here.", "log xy = 3"),
        (r"So $\max x y = 3$ here.", "max xy = 3"),
        (r"So $x \equiv 3 \pmod{5}$.", "x ≡ 3 (mod 5)"),
    ],
)
def test_an_operator_name_in_a_math_key_reads_as_the_emitted_math_does(text, final_answer):
    """A key read as math keeps an operator name ("sin", "log", "mod") one
    word, as the math view of the emitted text keeps "\\sin": letters apart
    elsewhere ("xy" is "x y"), so the spaced letters are a leak."""
    assert v(text, final_answer)[:2] == ["final_answer"] * 2, v(text, final_answer)
    assert leak_views.math_key(final_answer).split()[0] in ("sin", "cos", "log", "max", "x")


def test_two_letters_in_math_are_read_apart_an_accepted_over_match():
    """In a math span "2xy" is the product 2·x·y, so it holds the key "2x"
    as KaTeX sets it — the math view flags it (the plain "2xy" does not)."""
    assert v(r"So $2xy$.", "2x")[0] == "final_answer"
    assert v("So 2xy.", "2x") == ["none"] * 3


# ── invariant 1: EXACT SUPERSET ──────────────────────────────────────────────

_WORDS = (
    "the of a is so then recall think about power rule slope derivative term array sorted "
    "search half answer result equals option right left frac times text pi sqrt cdot "
    "end int sum prime red infinity time"
).split()
_NUMBERS = ["1", "2", "3", "6", "0.5", "12", "2.5", "10", "50", "100", "1/2", "5/10", "10000", "8"]
_TEX = [
    r"\frac{1}{2}", r"\dfrac{5}{10}", r"\frac{", "}{", "}", "{", "$", "$$", r"\(", r"\)", r"\[", r"\]",
    r"\cdot", r"\times", r"\pi", r"\sqrt{2}", r"\sqrt", r"^{2}", "^2", "_{1}", r"\left(", r"\right)",
    r"\text{", r"\textbf{C}", r"\boxed{C}", r"\mathbf{", r"\,", r"\!", r"\\", r"\quad", r"\phantom{",
    r"\begin{aligned}", r"\end{aligned}", "&", r"\leq", r"\neq", r"\%", r"\$", "\\", r"\fra",
    "\x0crac", "\times", "\neq", "\nu", "\right", "\n", "\t", " ", ".", ",", ":", "=", "(", ")",
    "x", "C", "**C**", "(C)", "6x^2", "6x", "π", "√", "²", "two", "one half", "fifty percent",
    r"\\[2pt]", r"\hspace{2em}", r"\textcolor{red}{", r"\int", r"\sum", r"\prime", r"\geq", ">=",
    r"\infty", "->", r"\to", "P V = n R T", "PV = nRT", r"10\,000", r"2\tfrac{1}{2}", r"\mathbf{C}",
    r"\kern2mu", "% note\n", r"\tag{8}", r"\pmod{5}", r"\eps", "F = m a",
    "`", "\n\n", "|", "\n- ", "www.x.co", r"$\phantom{2}$", r"$f\left(x\right)$", r"$\frac{1}{2}\frac{1}{2}$",
    r"\vspace{2}", r"\hspace{2}", r"$\text{right}$", r"\liminf",
]  # fmt: skip
_ITEMS = [
    dict(reference=DIFF_REF, final_answer="6x^2"),
    dict(reference="x = 1/2", final_answer="1/2", canonical_answer="0.5"),
    dict(reference=r"x = $\frac{1}{2}$", final_answer=r"$\frac{1}{2}$", canonical_answer="0.5"),
    dict(reference="The circumference is 2πr.", final_answer="2πr"),
    dict(reference=r"The side is $\sqrt{2}$.", final_answer=r"\sqrt{2}"),
    dict(reference="It is 12.", final_answer="12", canonical_answer="12"),
    dict(reference="Turn right at the fork in the road ahead.", final_answer="right"),
    dict(**MC),
    dict(
        reference=r"The area is $6 \cdot x^{2}$, so pick it.",
        final_answer=r"$6 \cdot x^{2}$",
        correct_option="C",
        option_text=r"$6 \cdot x^{2}$",
    ),
    dict(reference="It is two.", final_answer="2", canonical_answer="2", correct_option="A", option_text="two"),
    dict(reference="The law PV = nRT holds for an ideal gas here.", final_answer="PV = nRT"),
    dict(reference="So x >= 3 is the region.", final_answer="x >= 3"),
    dict(reference="It is ten thousand.", final_answer="10000", canonical_answer="10000"),
    dict(reference="It takes time.", final_answer="time"),
    dict(reference="It is 8.", final_answer="8", canonical_answer="8"),
    dict(reference="It is pi over two.", final_answer="pi/2"),
]
_GIVENS = [
    "",
    "Differentiate 2x^3 + 5 term by term.",
    r"Simplify $\frac{1}{2}x^{2} + 2x$ and state x = 1/2 or not.",
    "Solve x/2 + 3 = 4 for x.",
]


def _fuzz_text(rng: random.Random) -> str:
    pool = [_WORDS, _WORDS, _NUMBERS, _TEX, _TEX]
    pieces = [rng.choice(rng.choice(pool)) for _ in range(rng.randint(1, 18))]
    if rng.random() < 0.5:  # plant an item's answer, as written or re-spelled
        answer = rng.choice(_ITEMS)["final_answer"]
        pieces.insert(rng.randrange(len(pieces) + 1), rng.choice([answer, f"${answer}$", f"\\text{{{answer}}}"]))
    return rng.choice(["", " "]).join(pieces) if rng.random() < 0.3 else " ".join(pieces)


def _all_readers(text: str, item: dict, given: str) -> dict:
    """Every reader's answer for one (text, item, given)."""
    out = {}
    for strict in (False, True):
        out["detect", strict] = detect_leak(emitted=text, rung=Rung.H3, strict=strict, **item)
        out["served", strict] = detect_leak(emitted=text, rung=Rung.H0, strict=strict, given=given, **item)
        out["spans", strict] = leak_spans(emitted=text, given=given, strict=strict, **item)
    out["compiled"] = served_leaked(served_text(text, given), served_rules(**item))
    out["confront"] = confront_text_states_answer(
        text, **{k: v for k, v in item.items() if k != "reference"}
    )
    return out


def _check_superset(case, now, before) -> int:
    """EXACT SUPERSET: whatever the detector flagged before A173 (the raw view
    alone, `tex_reading_off`), it flags now — the same verdict and detector,
    every span, every served and confrontation verdict. Returns how many
    readers flag now what they did not before (the added views' hits)."""
    added = 0
    for key, was in before.items():
        got = now[key]
        if key[0] in ("detect", "served"):
            if was.leaked:
                assert got == was, (key, case, got, was)
            added += got.leaked and not was.leaked
        elif key[0] == "spans":
            assert set(was) <= set(got), (key, case, set(was) - set(got))
            assert got == sorted(set(got))
            added += len(set(got) - set(was))
        else:
            assert got or not was, (key, case)
            added += bool(got) and not was
    return added


def test_seeded_fuzz_everything_flagged_before_is_flagged_the_same_way():
    """EXACT SUPERSET. "Before" is the detector with its TeX reading switched
    off: by IDENTITY (below) that is the detector as it was, rule for rule,
    and the differential against main pins the same. Nothing it flagged is
    lost, and where it flagged a verdict the verdict is the same."""
    rng = random.Random(920)
    cases = [(_fuzz_text(rng), rng.choice(_ITEMS), rng.choice(_GIVENS)) for _ in range(1500)]
    now = [_all_readers(*case) for case in cases]
    with tex_reading_off():
        before = [_all_readers(*case) for case in cases]
    added = sum(_check_superset(case, got, was) for case, got, was in zip(cases, now, before, strict=True))
    assert added > 20, "the fuzz never reached the rendered views"


def test_spans_of_every_fuzzed_text_lie_inside_the_source():
    rng = random.Random(173)
    for _ in range(800):
        text, item, given = _fuzz_text(rng), rng.choice(_ITEMS), rng.choice(_GIVENS)
        for a, b in leak_spans(emitted=text, given=given, strict=True, **item):
            assert 0 <= a < b <= len(text), (text, a, b)


# ── invariant 2: IDENTITY ────────────────────────────────────────────────────

_PLAIN_TEXTS = [
    "So you get 6x^2.",
    "The answer is C.",
    "It is 1/2, or one half; fifty percent of it.",
    "Use 0.1, 10⁻³ here. 2πr and √2 too.",
    "A base case stops it.\nTry writing one.\n\nWhy?",
    "Is it x - 3^2? (C) **C** 'C' a, b or c",
    "PV = nRT, P V = n R T, 2 1/2, 10 000",
    "",
]
_PLAIN_ITEMS = [i for i in _ITEMS if not any(leak_views.differs(v) for v in i.values() if isinstance(v, str))]


def test_with_no_tex_anywhere_the_rendered_view_is_never_read(monkeypatch):
    """IDENTITY: no input holds TeX or an ASCII spelling the fold rewrites, so
    no text is ever rendered and no other view's rules are read — every
    verdict and span is the raw view's, exactly."""

    def never(*args, **kwargs):
        raise AssertionError("another view was read")

    expected = [
        _all_readers(text, item, given)
        for text in _PLAIN_TEXTS
        for item in _PLAIN_ITEMS
        for given in _GIVENS[:2]
    ]
    monkeypatch.setattr(leak_views, "detex", never)
    monkeypatch.setattr(leak_views, "text_views", never)
    monkeypatch.setattr(leak, "_rendered_hits", lambda st, rules: never() if st.tex or not rules.plain else [])
    monkeypatch.setattr(leak, "_math_hits", lambda st, rules: never() if st.math else [])
    got = [
        _all_readers(text, item, given)
        for text in _PLAIN_TEXTS
        for item in _PLAIN_ITEMS
        for given in _GIVENS[:2]
    ]
    assert got == expected
    for text in _PLAIN_TEXTS:
        prepared = served_text(text, _GIVENS[1])
        assert prepared.tex is None and prepared.origin is None and prepared.math is None
    for item in _PLAIN_ITEMS:
        assert served_rules(**item).plain


def test_a_seeded_fuzz_of_plain_text_is_the_raw_view():
    """IDENTITY on fuzzed plain text: exact where nothing folds; where an
    ASCII spelling folds ("pi", "sqrt", ">=", "infinity"), the raw view is
    unchanged (first in precedence, never dismissed on a TeX-free text) and
    the folded view only adds hits."""
    rng = random.Random(34)
    plain = [
        *_WORDS, *_NUMBERS, "x", "C", "(C)", "6x^2", "π", "two", ".", ",", "=", "^2", ">=", "->",
        "pi/2", "π/2", "x ≥ 3", "x >= 3", "≥", "∞", "sqrt 2", "√2", "10000",
    ]  # fmt: skip
    items = [i for i in _ITEMS if not any(has_tex(v) for v in i.values() if isinstance(v, str))]
    cases = []
    for _ in range(800):
        text = " ".join(rng.choice(plain) for _ in range(rng.randint(1, 16)))
        assert not has_tex(text)
        cases.append((text, rng.choice(items), _GIVENS[rng.randrange(2)]))
    now = [_all_readers(*case) for case in cases]
    with tex_reading_off():
        before = [_all_readers(*case) for case in cases]
    folded = 0
    for case, got, was in zip(cases, now, before, strict=True):
        text, item = case[0], case[1]
        if not any(leak_views.differs(v) for v in (text, *item.values()) if isinstance(v, str)):
            assert got == was, case
            continue
        folded += got != was
        for key, value in was.items():
            if key[0] in ("detect", "served"):
                assert got[key] == value or not value.leaked, (key, case)
            elif key[0] == "spans":
                assert set(value) <= set(got[key]), (key, case)
            else:
                assert got[key] or not value, (key, case)
    assert folded > 5, "the fuzz never reached the folded view"


# ── invariant 3: no new exception ────────────────────────────────────────────


@pytest.mark.parametrize("final_answer", [r"\quad", r"\left", r"\displaystyle", r"\phantom{x}", r"\text"])
def test_a_final_answer_that_renders_to_nothing_switches_the_rendered_view_off(final_answer):
    """The raw final answer has a token (the macro's name), the rendered one
    none: the rendered view finds nothing, and nothing new is raised."""
    item = dict(reference="x", final_answer=final_answer)
    rules = served_rules(**item)
    assert rules.tex is None
    name = final_answer.strip("\\").partition("{")[0]
    text = rf"Use ${final_answer} 6x^{{2}}$ and the word {name}."
    got = _all_readers(text, item, "")
    with tex_reading_off():
        before = _all_readers(text, item, "")
    assert got == before, "the raw view alone: exactly the detector before A173"
    assert all(got["detect", strict].leaked for strict in (False, True))


@pytest.mark.parametrize("final_answer", [None, "", "   ", "...", "$$", r"\(\)", "{}", "$ $"])
def test_a_missing_final_answer_raises_as_it_always_did(final_answer):
    for call in (
        lambda: detect_leak(reference="x", emitted="y", rung=Rung.H3, final_answer=final_answer),
        lambda: detect_leak(reference="x", emitted="y", rung=Rung.H6, final_answer=final_answer),
        lambda: leak_spans(emitted="y", reference="x", final_answer=final_answer, given=""),
        lambda: served_rules(reference="x", final_answer=final_answer),
        lambda: confront_text_states_answer("y", final_answer=final_answer),
    ):
        with pytest.raises(ValueError, match="A34"):
            call()


def test_the_option_text_is_read_in_strict_mode_only():
    """Default mode ignores `option_text` (detect_leak's docstring): it is
    not rendered there either, whatever it holds."""
    item = dict(reference="x", final_answer="unrelated words here", correct_option="C")
    rules = leak._rules("x", "y", None, "C", False, r"$\frac{1}{2}$")
    assert rules.plain
    assert not _leak("It is 1/2.", option_text=r"$\frac{1}{2}$", **item).leaked
    assert _leak("It is 1/2.", strict=True, option_text=r"$\frac{1}{2}$", **item) == (True, "option")
    assert not _leak("It is 1/2.", option_text=12, **item).leaked  # not read, so not a TypeError


def test_a_bad_correct_option_raises_as_it_always_did():
    with pytest.raises(ValueError, match="not one option letter"):
        detect_leak(reference="x", emitted="y", rung=Rung.H3, final_answer=r"$\frac{1}{2}$", correct_option="CD")


@pytest.mark.parametrize(
    "text",
    ["\\", "$", r"\frac{", r"\frac{1}{", "{" * 500, "}" * 500, r"\fra", "\x0c\x08\t\r\n", r"\begin{", r"\sqrt[", "\\" * 99],
)
def test_malformed_tex_never_raises_in_any_reader(text):
    for item in _ITEMS:
        _all_readers(text, item, text)
        _all_readers("So it is 1/2.", dict(item, reference=item["reference"] + text), "")


# ── invariant 4: provenance is judged per view ───────────────────────────────

G = dict(reference="g'(x) = 6x + 2 has two nonzero terms. Final answer: 2.", final_answer="2", canonical_answer="2")
G_PLAIN = "After differentiating g(x) = 3x^2 + 2x, how many nonzero terms does g'(x) have?"
G_LATEX = r"After differentiating $g(x) = 3x^{2} + 2x$, how many nonzero terms does $g'(x)$ have?"


@pytest.mark.parametrize("given", [G_PLAIN, G_LATEX])
@pytest.mark.parametrize(
    "text",
    [
        "What is the derivative of the first term, 3x^2?",  # the plain copy
        r"What is the derivative of the first term, $3x^{2}$?",  # the same in LaTeX
        r"What is the derivative of the first term, \(3x^2\)?",
        r"Start from $g(x) = 3x^{2} + 2x$ and differentiate each term.",
        "Start from g(x) = 3x^2 + 2x and differentiate each term.",
    ],
)
def test_a_copy_of_the_given_expression_is_no_leak_in_either_spelling(given, text):
    """The item's own expression holds the answer's "2". Copied from `given` —
    as written or re-spelled in LaTeX, from a plain or a LaTeX prompt — it is
    no leak, exactly as the plain copy of the plain prompt is."""
    assert detect_leak(emitted=text, rung=Rung.H3, strict=True, **G).leaked, "outside served mode it is"
    assert not _served(text, given=given, **G), text
    assert leak_spans(emitted=text, given=given, strict=True, **G) == []


@pytest.mark.parametrize("given", [G_PLAIN, G_LATEX])
@pytest.mark.parametrize(
    "text",
    [
        "The answer is 2.",
        r"The answer is $2$.",
        r"There are $\mathbf{2}$ nonzero terms.",
        r"So $g'(x) = 6x + 2$ has $\text{two}$ nonzero terms.",
        r"It equals $\text{two}$.",
    ],
)
def test_a_statement_of_the_answer_beside_the_given_expression_still_leaks(given, text):
    assert _served(text, given=given, **G), text


_SLOPE = dict(reference="The slope is the variable itself. Final answer: x", final_answer="x")
_TWO = dict(reference=R, final_answer="2", canonical_answer="2")


def test_a_rendered_copy_of_given_adds_no_rendered_hit():
    """Inside the rendered view, a hit inside a copy of `given` as rendered is
    not added (that view's own provenance, as the raw view's is for a copy as
    written). It never takes away the raw view's hit: the raw view reads no
    copy across spellings, so its hit stands."""
    given = r"Differentiate $\frac{x}{2}$ with respect to $t$."
    text = "Start with $x/2$ here."
    prepared = served_text(text, given)
    assert prepared.tex is not None and prepared.tex.runs and not prepared.runs
    rules = served_rules(**_SLOPE)
    assert not leak._rendered_hits(prepared, rules), "the rendered view: a copy of the prompt"
    assert leak._view_hits(prepared, rules.raw), "the raw view: no copy, so a hit"
    assert _served(text, given=given, **_SLOPE), "the raw hit stands"
    assert not _served("Start with x/2 here.", given="Differentiate x/2 with respect to t.", **_SLOPE)
    assert _served("The answer is x.", given=given, **_SLOPE), "a statement outside the copy stands"


@pytest.mark.parametrize(
    "item, given, text",
    [
        (_SLOPE, r"Differentiate $\frac{x}{2}$ with respect to $t$.", "Start with x/2 here."),
        (_SLOPE, "Differentiate x/2 with respect to t.", r"Start with $\frac{x}{2}$ here."),
        (_TWO, "Solve x/2 + 3 = 4.", r"Try isolating $\frac{x}{2}$ first."),
        (_TWO, r"Halve it: x/2 of the total, as in \frac.", r"Start from $\frac{x}{2}$ here."),
        (_TWO, "Pay $5 and $\x0crac{x}{2}$ of it.", r"Start from $\frac{x}{2}$ here."),
    ],
)
def test_a_copy_of_given_in_another_spelling_is_flagged_an_accepted_over_match(item, given, text):
    """A prompt's expression re-spelled (LaTeX for plain, plain for LaTeX) is
    no copy to the raw view, so its hit stands, exactly as before A173: the
    student sees the prompt's own expression, but a dismissal that reads the
    rendering lost visible answers in each of three red-team reviews."""
    assert _served(text, given=given, **item)
    with tex_reading_off():
        assert _served(text, given=given, **item), "flagged before A173 too"


def test_a_copy_of_given_as_written_is_no_leak_and_the_answer_still_is():
    assert v("Try isolating x/2 first.", "2", given="Solve x/2 + 3 = 4.", canonical_answer="2")[2] == "none"
    assert _served(r"So $x = 2$.", given="Solve x/2 + 3 = 4.", **_TWO), "the answer itself leaks"
    assert _served(r"Try $x/\foo 2 + 3$ first.", given="Solve x/2 + 3 = 4.", **dict(_TWO, final_answer="foo"))


# ── invariant 5: signatures, rungs ───────────────────────────────────────────


def test_public_signatures_are_unchanged():
    assert str(inspect.signature(detect_leak)) == (
        "(*, reference: 'str', emitted: 'str', rung: 'Rung', final_answer: 'str', "
        "canonical_answer: 'str | None' = None, correct_option: 'str | None' = None, "
        "strict: 'bool' = False, option_text: 'str | None' = None, "
        "given: 'str | None' = None) -> 'LeakVerdict'"
    )
    assert str(inspect.signature(leak_spans)) == (
        "(*, emitted: 'str', reference: 'str', final_answer: 'str', given: 'str', "
        "canonical_answer: 'str | None' = None, correct_option: 'str | None' = None, "
        "strict: 'bool' = False, option_text: 'str | None' = None) -> 'list[tuple[int, int]]'"
    )
    assert str(inspect.signature(confront_text_states_answer)) == (
        "(text: 'str', *, final_answer: 'str', canonical_answer: 'str | None' = None, "
        "correct_option: 'str | None' = None, option_text: 'str | None' = None) -> 'bool'"
    )
    assert list(inspect.signature(served_rules).parameters) == [
        "reference", "final_answer", "canonical_answer", "correct_option", "option_text",
    ]  # fmt: skip
    assert all(
        p.kind is inspect.Parameter.KEYWORD_ONLY for p in inspect.signature(served_rules).parameters.values()
    )
    assert list(inspect.signature(served_text).parameters)[:2] == ["text", "given"]
    assert list(inspect.signature(served_leaked).parameters) == ["st", "rules"]


@pytest.mark.parametrize("rung", list(Rung))
def test_only_h6_is_exempt_at_every_rung(rung):
    text = r"So you get $6 \cdot x^{2}$."
    assert _leak(text, rung=rung, **DIFF).leaked is (rung < Rung.H6)
    assert detect_leak(emitted=text, rung=rung, strict=True, given="", **DIFF).leaked is (rung < Rung.H6)
