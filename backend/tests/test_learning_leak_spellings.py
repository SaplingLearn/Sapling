"""Issue #920: the final answer in another plain spelling
(learning/leak_spellings.py; the Unicode folds of learning/tex_plain.py).

A false hit withholds a tutor turn the student should have had, so most of
this file is what the rules must leave alone.
"""

from __future__ import annotations

import time
from types import SimpleNamespace

import pytest

from learning import leak_views, stem_match
from learning.checks import answer_run, stated_value
from learning.ladder import Rung
from learning.leak import confront_text_states_answer, detect_leak, leak_spans
from learning.served_scan import ScanSet
from learning.tex_plain import detex, folds

R = "Apply the rule to each term and simplify the resulting expression carefully."


def _default(text, final, canonical=None):
    return detect_leak(reference=R, emitted=text, rung=Rung.H3, final_answer=final, canonical_answer=canonical).leaked


def _served(text, final, canonical=None, given=""):
    return detect_leak(
        reference=R, emitted=text, rung=Rung.H3, final_answer=final, canonical_answer=canonical, strict=True, given=given
    ).leaked


def _item(final, canonical=None):
    return SimpleNamespace(
        question_hash="q", reference_answer=R, final_answer=final, canonical_answer=canonical, correct_option=None, options=None
    )


STATED = [
    ("It is ½.", "1/2", None),
    ("It is ¹⁄₂.", "1/2", None),
    ("It is 1/2.", "½", None),
    ("It is $½$.", "1/2", None),
    ("It is $\\frac{1}{2}$.", "½", None),
    ("It is 2½.", "2 1/2", None),
    ("So ¾x remains.", "3/4 x", None),
    ("So it is x¹⁄₂.", "x^1/2", None),
    ("So it is xᵃ⁺ᵇ.", "x^(a+b)", None),
    ("It is a second order reaction.", "second-order reaction", None),
    ("It is a second-order reaction.", "second order reaction", None),
    ("Use a divide and conquer, top down approach.", "top-down approach", None),
    ("So the answer is non negative.", "non-negative", None),
    ("So it is 10³ m.", "1000 m", "1000"),
    ("So it is $10^{-3}$ m.", "0.001 m", "0.001"),
    ("So it is three x cubed plus two.", "3x^3 + 2", None),
    ("So it is twenty-five x squared.", "25x^2", None),
    ("It is 9.8 meters per second per second.", "9.8 m/s^2", None),
    ("It is $9.8\\,\\mathrm{m\\,s^{-2}}$.", "9.8 m/s^2", None),
    ("It is 9.8 m s⁻².", "g = 9.8 m/s^2", None),
    ("It is 4.18 joules per gram kelvin.", "4.18 J g^-1 K^-1", None),
    ("It is 3 × 10⁸ m s^-1.", "3e8 m/s", None),
    ("It is 12 square metres.", "12 m^2", None),
    ("About 6.022 × 10²³ per mole.", "6.022e23", None),
]


@pytest.mark.parametrize("text, final, canonical", STATED)
def test_another_plain_spelling_states_the_answer_in_every_reader(text, final, canonical):
    assert _default(text, final, canonical)
    assert _served(text, final, canonical)
    assert confront_text_states_answer(text, final_answer=final, canonical_answer=canonical)
    spans = leak_spans(emitted=text, reference=R, final_answer=final, canonical_answer=canonical, given="")
    assert spans and all(0 <= a < b <= len(text) for a, b in spans)
    # nothing is a leak at H6
    assert not detect_leak(reference=R, emitted=text, rung=Rung.H6, final_answer=final, canonical_answer=canonical).leaked


ORDINARY = [
    # fractions and number words
    ("One half of the class got this right; look at the first step again.", "1/2", None),
    ("There are two ways to do this. Pick one.", "1/2", None),
    ("Step 1 of 2: write what you know.", "1/2", None),
    ("Compare ¼ with ¾ first.", "1/2", None),
    ("Is it more than ⅓?", "1/2", None),
    ("There are two ways to do this, in three steps.", "6x^2", None),
    ("Take six squares of paper.", "6x^2", None),
    ("What do you get for x squared times three?", "6x^2", None),
    ("Is it twenty-five x squared?", "5x^2", None),
    ("Is it sixty x squared?", "6x^2", None),
    # word hyphens
    ("The first order of business is to list what you know.", "first-order", None),
    ("First, order the terms by degree.", "first-order", None),
    ("Visit them in order to see the pattern.", "in-order", None),
    ("The first order term cancels.", "first-order reaction", None),
    ("Is the sum positive or negative?", "non-negative", None),
    ("Multiply x y together.", "x-y", None),
    ("What is $xy$ here?", "x-y", None),
    ("What is PV nRT for?", "PV-nRT", None),
    ("What is the total cost?", "total - cost", None),
    # powers of ten
    ("Try 5 × 10^3 instead.", "1000 m", "1000"),
    ("Try 5 x 10^3 instead.", "1000 m", "1000"),
    ("Try $5 \\times 10^{3}$ instead.", "1000 m", "1000"),
    ("Try a × 10^3 with your own a.", "1000 m", "1000"),
    ("Divide: 1/10^3.", "1000 m", "1000"),
    ("Is it 10^4?", "1000 m", "1000"),
    ("Is it 10^-3?", "1000 m", "1000"),
    ("Take 100 people.", "10^2", None),
    ("Avogadro's number has 23 zeros or so, about 6 x 10^23.", "6.022e23", None),
    # units
    ("Acceleration is in metres per second squared.", "9.8 m/s^2", None),
    ("It moves at 9.8 metres per second.", "9.8 m/s^2", None),
    ("The ball fell 9.8 m. Per second, how far is that?", "9.8 m/s", None),
    ("It took 9.8 s, squared that is more.", "9.8 s^2", None),
    ("It travels 5 m in a second.", "5 m/s", None),
    ("Wait 5 seconds.", "5 s^2", None),
    ("Use 3.2 m s^-2 for the moon.", "9.8 m/s^2", None),
    ("Is it 9.8 m/s^20 here?", "9.8 m s^-1", None),
    ("Is it 9.8 m/s^x here?", "9.8 m s^-1", None),
    # one part of a longer expression
    ("Compare 6.022 x 10^23 with your expression.", "6.022e23 + x", None),
    ("Try 5(10^3) instead.", "1000 m", "1000"),
    ("Try (10^3)5 instead.", "1000 m", "1000"),
]


@pytest.mark.parametrize("text, final, canonical", ORDINARY)
def test_ordinary_teaching_text_is_not_flagged(text, final, canonical):
    assert not _default(text, final, canonical), text
    assert not _served(text, final, canonical), text


@pytest.mark.parametrize(
    "text, final",
    [
        ("Read only the first line of the file.", "read-only"),
        ("To solve it, first order your terms by degree.", "first-order"),
        ("This well known result helps here.", "well-known"),
    ],
)
def test_two_ordinary_words_are_no_help_on_an_open_item(text, final):
    """A served hit is recorded as help and costs the student credit, so two
    words that only look like the compound count where an answer goes. The
    guard on the item in hand still withholds them."""
    assert not _served(text, final)
    assert ScanSet.build([_item(final)], given="").stated(text) == []
    assert _default(text, final)
    stated = f"The answer is {final.replace('-', ' ')}."
    assert _served(stated, final) and _default(stated, final)


def test_a_huge_spoken_number_neither_raises_nor_matches():
    text = "six x squared, " + "one hundred " * 2_300 + "x squared"
    assert _default(text, "6x^2") and _served(text, "6x^2")
    assert not _default("one hundred " * 2_300 + "x squared", "6x^2")


def test_a_respelled_copy_of_the_prompt_is_no_leak():
    """Served mode's provenance reads word hyphens out on both sides."""
    given = "Is a first-order reaction faster than a zero-order one here?"
    copied = "Is a first order reaction faster than a zero order one here? Think about it."
    assert not _served(copied, "first-order reaction", given=given)
    assert not _served(copied + " Think about $x$.", "first-order reaction", given=given)
    assert _served("So: first order reaction.", "first-order reaction", given=given)
    assert _served(copied, "first-order reaction", given="Which order is it?")


@pytest.mark.parametrize("text, final, canonical", STATED)
def test_a_streamed_answer_split_anywhere_is_caught(text, final, canonical):
    """The text arrives in two pieces, cut at every character, after enough
    prose that the second scan starts from a window."""
    lead = "Look at what each part of the question gives you before you start. " * 30
    scan = ScanSet.build([_item(final, canonical)], given="")
    assert scan.stated(lead) == []
    whole = lead + text
    for cut in range(len(lead), len(whole)):
        start = scan.window_start(whole, cut)
        assert start > 0
        assert scan.stated(whole, start=start) == ["q"], whole[len(lead) : cut]


def test_the_shared_tokenizer_and_its_other_readers_are_unchanged():
    """The spellings are the leak detector's alone: item_keys (stated_value) and
    the stem match read the A34 tokens, whose spelling is pinned here."""
    assert answer_run("first-order") == ("first", "-", "order")
    assert answer_run("9.8 m s^-2") == ("9.8", "m", "s", "^", "-", "2")
    assert stated_value("1/2") == stated_value("0.5")
    stem = SimpleNamespace(question_hash="s", prompt="Is a first-order reaction faster than a zero-order one at low concentration?")
    stems = stem_match.StemSet.build([stem])
    assert stems.quoted(stem.prompt) == ["s"]
    assert stems.quoted("What is a first order reaction?") == []


@pytest.mark.parametrize(
    "source, expected",
    [
        ("2½ cups", "2 1/2 cups"),
        ("½½", "1/2 1/2"),
        ("½2", "1/2 2"),
        ("2¹⁄₂", "2 1/2"),
        ("x²⁄₃", "x^2/3"),
        ("1⁄2 and 1∕2", "1/2 and 1/2"),
        ("⅟5", "1/5"),
        ("x²", "x²"),  # the tokenizer reads it already
        ("1º and Acme™", "1º and Acme™"),  # an ordinal mark and a trade mark are no exponents
    ],
)
def test_the_fold_writes_unicode_math_as_the_tokenizer_reads_it(source, expected):
    out = detex(source, fold=True)
    assert out.text == expected
    assert folds(source) is (expected != source) is leak_views.differs(source)
    assert len(out.spans) == len(out.text)
    assert all(0 <= a < b <= len(source) for a, b in out.spans)
    assert detex(source).text == source  # `fold` is the leak detector's option


@pytest.mark.parametrize(
    "text",
    [
        "½" * 10_000,
        "²" * 10_000,
        "ᵃ" * 10_000,
        "¹⁄" * 5_000,
        "e" + "\u0301" * 10_000,
        "well-known " * 2_000,
        "first-order-" * 2_000,
        "nine squared metres per second " * 1_000,
        "9.8 m s^-1 " * 2_000,
        "10^3 " * 4_000,
        "2 x 10^3 " * 3_000,
    ],
    ids=["halves", "squares", "letters", "stacked", "accents", "hyphens", "chain", "spoken", "units", "powers", "scientific"],
)
def test_long_texts_stay_linear(text):
    started = time.perf_counter()
    for final, canonical in (("first-order kinetics", None), ("7x^2", None), ("7 m/s^2", None), ("7e23", None), ("1e5 m", "1e5")):
        _default(text, final, canonical)
        _served(text, final, canonical, given="Is a first-order reaction 9.8 m s^-1 here?")
    assert time.perf_counter() - started < 10.0


def test_a_huge_exponent_neither_raises_nor_stalls():
    for text in ("10^" + "9" * 5000, "7 x 10^" + "9" * 5000, "m^" + "9" * 5000, "7 m^" + "9" * 5000):
        for final, canonical in (("1000 m", "1000"), ("7e23", None), ("7 m^2", None)):
            assert not _default(text, final, canonical)
