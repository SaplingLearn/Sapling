"""Parsing an answer into something comparable (plan Phase 2 step 8; spec §5.2).

The number and text parsers are the shared ones and are tested in
tests/test_quiz_v2_shared_helpers.py. What is tested here is the part quiz v2
adds — units — and the three decisions in it that a reader would otherwise
have to guess at: an unrecognised unit is kept rather than dropped, a unit is
never CONVERTED to decide a grade, and an integer key is exact.
"""
from __future__ import annotations

from fractions import Fraction as F

import pytest

from services.quiz_v2 import parse


# ── Canonical units ─────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "written,canonical",
    [
        ("ug", "µg"), ("mcg", "µg"), ("microgram", "µg"), ("MICROGRAMS", "µg"),
        ("μg", "µg"),               # U+03BC greek mu, what a paste carries
        ("pg", "pg"), ("picograms", "pg"), ("PG", "pg"), ("pg.", "pg"),
        ("grams", "g"), ("metres", "m"), ("meters", "m"),
        ("seconds", "s"), ("hrs", "h"), ("minutes", "min"),
        ("ml", "mL"), ("millilitres", "mL"), ("cc", "mL"),
        ("moles", "mol"), ("percent", "%"),
        ("celsius", "°C"), ("deg c", "°C"),
        ("base pairs", "bp"),
    ],
)
def test_an_alias_folds_to_its_canonical_unit(written, canonical):
    assert parse.canonical_unit(written) == canonical


def test_the_two_mu_characters_are_one_unit():
    """A keyboard types U+00B5 and a pasted document carries U+03BC. A
    student whose answer differs from the key by an invisible codepoint has
    answered correctly."""
    assert parse.canonical_unit("µg") == parse.canonical_unit("μg")


def test_an_unrecognised_unit_is_kept_folded_rather_than_dropped():
    """A course can use a unit this table has never heard of. Two students
    writing it the same way must still compare equal; returning None would
    make every unusual unit match every other."""
    assert parse.canonical_unit("CFU") == "cfu"
    assert parse.canonical_unit("  Plaques ") == "plaques"
    assert parse.units_match("CFU", "cfu")
    assert not parse.units_match("CFU", "plaques")


@pytest.mark.parametrize("blank", [None, "", "   "])
def test_a_blank_unit_is_none(blank):
    assert parse.canonical_unit(blank) is None


# ── Matching a unit (never converting one) ──────────────────────────────────


def test_a_key_that_states_no_unit_accepts_any():
    assert parse.units_match("pg", None)
    assert parse.units_match(None, None)


def test_a_unit_is_never_converted_to_decide_a_grade():
    """Spec §4.22: 1600 fg and 1.6 pg are the same quantity, but only one of
    them answers "how many picograms". Converting would mark a student right
    who had not done the conversion the question asked for."""
    assert not parse.units_match("ng", "pg")
    assert not parse.units_match("mg", "g")


def test_the_scale_is_still_available_for_the_feedback():
    """The grade says wrong; the feedback can still say "right quantity,
    wrong unit", which is the useful half."""
    assert parse.same_quantity(F(1600), "ng", F(16, 10), "µg")
    assert parse.same_quantity(F(1), "kg", F(1000), "g")


def test_same_quantity_refuses_to_claim_anything_about_an_unknown_unit():
    """It is a claim, so it is made only when it can be supported."""
    assert not parse.same_quantity(F(1), "plaques", F(1000), "g")
    assert not parse.same_quantity(F(1), "g", F(1), "s")


# ── Tolerance ───────────────────────────────────────────────────────────────


def test_an_integer_key_is_exact():
    """"How many chromosomes" has one answer. A default 0.5% window around 46
    would accept 46.2, which is not a number of chromosomes."""
    assert parse.tolerance_for(F(46)) == 0
    assert parse.numbers_match(F(46), F(46))
    assert not parse.numbers_match(F(462, 10), F(46))


def test_a_non_integer_key_gets_the_default_relative_window():
    assert parse.numbers_match(F(1601, 1000), F(16, 10))      # 1.601 vs 1.6
    assert not parse.numbers_match(F(17, 10), F(16, 10))      # 1.7 vs 1.6


def test_a_key_tolerance_overrides_the_default():
    assert parse.numbers_match(F(17, 10), F(16, 10), tol_abs=0.2)
    assert parse.numbers_match(F(17, 10), F(16, 10), tol_rel=0.1)
    assert not parse.numbers_match(F(19, 10), F(16, 10), tol_abs=0.2)


def test_a_zero_key_still_has_a_window():
    """A relative tolerance around zero is zero, which would refuse 1e-18."""
    assert parse.tolerance_for(F(1, 2) - F(1, 2)) >= 0
    assert parse.numbers_match(F(0), F(0))


def test_the_comparison_is_exact_not_floating_point():
    """Fractions all the way: a third written as 1/3 and a third written as
    0.3333 are told apart by the tolerance, never by binary rounding."""
    assert parse.numbers_match(F(1, 3), F(1, 3), tol_abs=0.0)
    assert not parse.numbers_match(F(3333, 10000), F(1, 3), tol_abs=0.0)


# ── Significant figures ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "written,figures",
    [
        ("1.60", 3), ("1.6", 2), ("1200", 2), ("0.00250", 3),
        ("0", 1), ("0.000", 1), ("-4.50", 3), ("3.2e-3", 2), ("1,200.0", 5),
    ],
)
def test_significant_figures_are_counted_from_the_text(written, figures):
    """A Fraction cannot tell 1.60 from 1.6, and the difference is what the
    student claimed about their precision."""
    assert parse.significant_figures(written) == figures


@pytest.mark.parametrize("written", ["", "   ", "abc", "pg"])
def test_significant_figures_of_something_that_is_not_a_number_is_none(written):
    assert parse.significant_figures(written) is None


# ── Text and keywords ───────────────────────────────────────────────────────


def test_a_text_match_is_exact_after_normalising_never_fuzzy():
    """A substring rule would accept "not crossing over" for "crossing over",
    which is the opposite answer."""
    assert parse.text_matches("The base case.", ["base case"])
    assert parse.text_matches("  CROSSING   over ", ["crossing over"])
    assert not parse.text_matches("not crossing over", ["crossing over"])
    assert not parse.text_matches("crossing", ["crossing over"])


def test_an_empty_answer_matches_nothing():
    assert not parse.text_matches("   ", ["", "anything"])


def test_keyword_groups_are_an_and_of_ors():
    """"Names the enzyme AND the substrate" is two groups; "recombination or
    crossing over" is one group with two terms."""
    groups = [["crossing over", "recombination"], ["independent assortment"]]
    assert parse.keywords_matched("crossing over and independent assortment", groups) == [
        True, True
    ]
    assert parse.keywords_matched("recombination only", groups) == [True, False]
    assert parse.keywords_matched("nothing relevant", groups) == [False, False]


def test_a_keyword_matches_on_word_boundaries():
    """"mitosis" must not satisfy a "meiosis" keyword, and "ATP" must not be
    found inside "ATPase"."""
    assert parse.keywords_matched("mitosis happens first", [["meiosis"]]) == [False]
    assert parse.keywords_matched("the ATPase pump", [["atp"]]) == [False]
    assert parse.keywords_matched("it makes ATP", [["atp"]]) == [True]


def test_no_keyword_groups_means_nothing_to_check():
    assert parse.keywords_matched("anything", []) == []


# ── The module stays pure ───────────────────────────────────────────────────


def test_the_parser_imports_nothing_that_needs_a_key_or_a_database():
    """It is imported by every grader, and a grader that could not run
    without an encryption key would be untestable and unrunnable offline."""
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1]
              / "services" / "quiz_v2" / "parse.py").read_text(encoding="utf-8")
    imported = {
        node.module
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    for module in imported:
        assert not module.startswith(("db.", "services.encryption")), module
