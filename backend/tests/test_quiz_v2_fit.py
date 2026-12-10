"""Can this type be built from this material? (plan Phase 2 step 15b;
spec §16.2, §16.4, and the §17 student scenarios).

The §17 table is the real specification here — each row is a student who has
to get a sensible quiz — so the last half of this file is that table, one
test per row.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import catalog
from services.quiz_v2.fit import (
    RULES,
    Fit,
    Material,
    fit_for,
    preview_note,
    substitute_for,
)

EMPTY = Material()
RICH = Material(
    affordances=frozenset({
        "definition", "process", "quantity", "dataset", "experiment", "argument",
        "comparison", "structure", "category", "cause_effect", "misconception",
        "example",
    }),
    prose_words=400,
    has_diagram=True,
    quantitative_course=True,
    distinct_pairs=6,
    comparable_entities=2,
    category_members=8,
    ordered_stages=4,
)


# ── The table ───────────────────────────────────────────────────────────────


def test_every_type_has_a_rule():
    assert set(RULES) == set(catalog.TYPE_KEYS)


def test_every_rule_names_real_affordances():
    from services.quiz_v2.fit import AFFORDANCES

    for type_key, rule in RULES.items():
        assert rule.needs <= AFFORDANCES, type_key
        assert rule.needs, f"{type_key} needs nothing, so it always fits"


def test_a_type_that_cannot_be_general_states_a_reason():
    """A substitution with no reason gives the preview nothing to say."""
    for type_key, rule in RULES.items():
        if not rule.general_ok:
            assert rule.reason, type_key


@pytest.mark.parametrize("type_key", sorted(catalog.TYPE_KEYS))
def test_rich_material_fits_every_type(type_key):
    assert fit_for(type_key, RICH).fit is Fit.FITS


@pytest.mark.parametrize("type_key", sorted(catalog.TYPE_KEYS))
def test_an_empty_library_never_pretends_to_have_material(type_key):
    """A course with no library: every type is general practice or
    substituted, and nothing claims to cite material that is not there."""
    assert fit_for(type_key, EMPTY).fit is not Fit.FITS


@pytest.mark.parametrize("type_key", sorted(catalog.TYPE_KEYS))
def test_an_unservable_type_always_says_why(type_key):
    verdict = fit_for(type_key, EMPTY)
    if verdict.fit is Fit.SUBSTITUTE:
        assert verdict.reason, type_key


# ── The hard refusals (§16.2 "never serve when") ────────────────────────────


@pytest.mark.parametrize("type_key", ["calc", "steps"])
def test_a_calculation_is_refused_in_a_course_with_nothing_to_calculate(type_key):
    """Not general practice, not substituted quietly: a history course has
    nothing to calculate, and inventing a number for one would be a worse
    question than no question."""
    quantitative = Material(affordances=frozenset({"quantity"}), quantitative_course=True)
    history = Material(affordances=frozenset({"quantity"}), quantitative_course=False)
    assert fit_for(type_key, quantitative).fit is Fit.FITS
    assert fit_for(type_key, history).fit is Fit.SUBSTITUTE


def test_a_label_without_a_diagram_is_refused():
    """Spec §4.16: a curated template, else a verified generated diagram,
    else the type is substituted. Never a broken or unverified diagram."""
    with_diagram = Material(affordances=frozenset({"structure"}), has_diagram=True)
    without = Material(affordances=frozenset({"structure"}), has_diagram=False)
    assert fit_for("label", with_diagram).fit is Fit.FITS
    assert fit_for("label", without).fit is Fit.SUBSTITUTE


def test_a_highlight_needs_a_real_source_text():
    """Material-only (§16.2): inventing a passage and asking which sentence
    answers it would be a reading test about fiction."""
    assert fit_for("highlight", Material(affordances=frozenset({"argument"}),
                                         prose_words=0)).fit is Fit.SUBSTITUTE
    assert fit_for("highlight", Material(affordances=frozenset({"argument"}),
                                         prose_words=300)).fit is Fit.FITS


def test_a_passage_may_be_written_for_practice_in_a_humanities_course():
    """Spec §16.2: there, a clearly labelled written-for-practice passage is
    honest. In a physics course it would be a fabrication."""
    humanities = Material(affordances=frozenset({"argument"}), prose_course=True)
    physics = Material(affordances=frozenset({"argument"}), prose_course=False)
    assert fit_for("passage", humanities).servable
    assert not fit_for("passage", physics).servable


def test_a_passage_needs_enough_prose_to_be_a_passage():
    thin = Material(affordances=frozenset({"argument"}), prose_words=80)
    enough = Material(affordances=frozenset({"argument"}), prose_words=200)
    assert fit_for("passage", thin).fit is Fit.SUBSTITUTE
    assert fit_for("passage", enough).fit is Fit.FITS


def test_a_connect_with_too_few_distinct_pairs_is_refused():
    """Spec §16.2: pairs that are synonyms of each other make a vocabulary
    drill wearing a relation's clothes."""
    few = Material(affordances=frozenset({"definition"}), distinct_pairs=2)
    enough = Material(affordances=frozenset({"definition"}), distinct_pairs=5)
    assert fit_for("connect", few).fit is Fit.SUBSTITUTE
    assert fit_for("connect", enough).fit is Fit.FITS


def test_a_compare_needs_two_things_to_compare():
    one = Material(affordances=frozenset({"comparison"}), comparable_entities=1)
    assert fit_for("compare", one).fit is Fit.SUBSTITUTE


def test_a_sort_needs_enough_items_to_make_the_grouping_a_decision():
    few = Material(affordances=frozenset({"category"}), category_members=3)
    assert fit_for("sort", few).fit is Fit.SUBSTITUTE


def test_a_sequence_needs_stages_whose_order_is_not_arbitrary():
    two = Material(affordances=frozenset({"process"}), ordered_stages=2)
    assert fit_for("sequence", two).fit is Fit.SUBSTITUTE


# ── Substitution (§16.4) ────────────────────────────────────────────────────


def test_a_substitute_comes_from_the_types_the_student_selected():
    """Spec §16.4: the type picker is a HARD constraint on the set. Quietly
    adding a type they turned off would make their choice meaningless."""
    material = Material(affordances=frozenset({"process", "definition"}))
    replacement, _ = substitute_for("label", ["label", "sequence", "mc"], material)
    assert replacement in ("sequence", "mc")

    only_label_and_short = substitute_for("label", ["label", "short"], material)[0]
    assert only_label_and_short == "short"


def test_a_substitute_prefers_the_same_group():
    """A Visual type replaced by another Visual type keeps the session's
    shape: the student asked for variety of a certain kind."""
    material = Material(affordances=frozenset({"process", "definition", "category"}),
                        ordered_stages=4, category_members=8)
    replacement, _ = substitute_for("label", ["label", "short", "sequence"], material)
    assert catalog.BY_KEY[replacement].group == catalog.BY_KEY["label"].group


def test_nothing_the_student_chose_can_be_built_is_an_honest_answer():
    """Spec §17: the preview explains and offers Setup rather than serving
    filler. A student who picked only Calculate in a history course gets
    told, not quietly handed multiple choice."""
    history = Material(affordances=frozenset({"quantity"}), quantitative_course=False)
    replacement, reason = substitute_for("calc", ["calc", "steps"], history)
    assert replacement is None
    assert reason


def test_the_preview_names_both_types():
    """"Some types were unavailable" tells the student nothing."""
    note = preview_note("label", "sequence", "there is no diagram for these concepts")
    assert "Label" in note and "Sequence" in note

    nothing = preview_note("calc", None, "this course has nothing to calculate")
    assert "Calculate" in nothing and "nothing to calculate" in nothing


# ── The §17 student scenarios ───────────────────────────────────────────────


def test_scenario_new_course_empty_library():
    """"General practice for every item, labelled." Nothing claims material."""
    servable = [t for t in catalog.TYPE_KEYS if fit_for(t, EMPTY).servable]
    assert servable, "a student with no library must still get a quiz"
    assert all(fit_for(t, EMPTY).fit is Fit.GENERAL for t in servable)


def test_scenario_only_a_syllabus_uploaded():
    """Catalog text gives definitions and objectives, and little else."""
    syllabus = Material(affordances=frozenset({"definition"}))
    assert fit_for("mc", syllabus).fit is Fit.FITS
    assert fit_for("short", syllabus).fit is Fit.FITS
    assert fit_for("data", syllabus).fit is Fit.GENERAL


def test_scenario_only_calculate_in_a_history_course():
    """"Calculate unavailable (non-quantitative) → substituted by the closest
    selected type; if none, the preview explains and offers Setup." """
    history = Material(affordances=frozenset({"definition", "cause_effect", "argument"}),
                       prose_words=300, quantitative_course=False, prose_course=True)
    assert fit_for("calc", history).fit is Fit.SUBSTITUTE
    replacement, reason = substitute_for("calc", ["calc", "short", "passage"], history)
    assert replacement in ("short", "passage")
    assert preview_note("calc", replacement, reason)


def test_scenario_only_label_with_no_diagram_template():
    """"A verified generated diagram is used; if it can't be verified, the
    same substitution path. Never a broken or unverified diagram." """
    no_diagram = Material(affordances=frozenset({"structure", "process"}),
                          has_diagram=False, ordered_stages=4)
    assert fit_for("label", no_diagram).fit is Fit.SUBSTITUTE
    replacement, _ = substitute_for("label", ["label", "sequence"], no_diagram)
    assert replacement == "sequence"


def test_scenario_a_library_with_slides_for_some_concepts_only():
    """"Mixed sources per item, each labelled correctly." The same type is
    material on one concept and general on another, and says which."""
    covered = Material(affordances=frozenset({"cause_effect"}))
    uncovered = EMPTY
    assert fit_for("why", covered).fit is Fit.FITS
    assert fit_for("why", uncovered).fit is Fit.GENERAL


def test_the_fit_rules_are_pure():
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "fit.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("db.", "agents", "learning")) for m in modules)
