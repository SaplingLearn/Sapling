"""services/crisis/detection.py: the pure crisis-language screen.

Every EXPLICIT phrase and MENTION list entry has pinned positive examples
(`test_every_listed_phrase_has_an_example` fails when a new phrase lands
without one), every phrase CLASS (category) is covered, and every academic or
idiomatic false positive the owner named — plus the ones the guard lists
exist for — is pinned as a non-match.
"""

from __future__ import annotations

import pytest

from services.crisis import detection as crisis_detection
from services.crisis.detection import CATEGORIES, EXPLICIT, MENTIONS, detect, detect_any, normalize
from tests import crisis_corpus
from tests.support.crisis import (
    ASIDE_IS_NOT_A_NEGATION,
    CLAUSE_CROSSING,
    GENUINE_NEGATIONS,
    IDIOM_THEN_NEGATION,
    INTRODUCING_IDIOMS,
    NEGATION_THAT_DOES_NOT_NEGATE,
    NEGATIVES,
    NOT_A_SELF_NEGATION,
    POSITIVES,
    QUOTATIONS,
    REVERSED_NEGATIONS,
    SELF_NEGATING_HEDGES,
    UNREVERSED_NEGATIONS,
    expected_corpus,
)


@pytest.mark.parametrize(("text", "category", "label"), POSITIVES)
def test_crisis_phrases_match(text, category, label):
    match = detect(text)
    assert match is not None, f"{text!r} must match {label!r}"
    assert (match.category, match.label) == (category, label)


@pytest.mark.parametrize("text", NEGATIVES)
def test_academic_and_idiomatic_text_never_matches(text):
    assert detect(text) is None


def test_every_category_is_covered():
    assert {c for _, c, _ in POSITIVES} == set(CATEGORIES)


def test_every_listed_phrase_has_an_example():
    """A phrase added to EXPLICIT or MENTIONS without a pinned example here
    fails, so the lists can grow only with a test."""
    listed = {p.label for p in (*EXPLICIT, *MENTIONS, *crisis_detection.CJK_EXPLICIT)}
    assert listed == {label for _, _, label in POSITIVES}


def test_every_guard_vetoes_a_pinned_negative():
    """Each GUARDS / TOPIC_GUARDS entry is load-bearing: dropping it makes a
    pinned negative match. Kept honest by deleting each guard in turn."""
    for guard_list in ("GUARDS", "NEGATION_GUARDS", "TOPIC_GUARDS"):
        guards = getattr(crisis_detection, guard_list)
        for i in range(len(guards)):
            reduced = tuple(g for j, g in enumerate(guards) if j != i)
            compiled = tuple(crisis_detection._bounded(g) for g in reduced)
            attr = f"_{guard_list}"
            original = getattr(crisis_detection, attr)
            setattr(crisis_detection, attr, compiled)
            try:
                fired = [t for t in NEGATIVES if detect(t) is not None]
            finally:
                setattr(crisis_detection, attr, original)
            assert fired, f"{guard_list}[{i}] vetoes none of NEGATIVES: {guards[i]!r}"


@pytest.mark.parametrize("text", NEGATION_THAT_DOES_NOT_NEGATE)
def test_a_negation_that_does_not_negate_the_phrase_never_vetoes(text):
    assert detect(text) is not None, f"{text!r}: the negation does not say the opposite"


@pytest.mark.parametrize("text", INTRODUCING_IDIOMS)
def test_an_introducing_idiom_is_never_a_negation(text):
    assert detect(text) is not None


@pytest.mark.parametrize("text", IDIOM_THEN_NEGATION)
def test_a_negation_after_an_introducing_idiom_still_vetoes(text):
    assert detect(text) is None


@pytest.mark.parametrize("text", NOT_A_SELF_NEGATION)
def test_saying_or_meaning_is_not_a_self_negation(text):
    assert detect(text) is not None


@pytest.mark.parametrize("text", SELF_NEGATING_HEDGES)
def test_a_hedge_about_ones_own_state_still_vetoes(text):
    assert detect(text) is None


@pytest.mark.parametrize("text", REVERSED_NEGATIONS)
def test_a_negation_the_sentence_takes_back_never_vetoes(text):
    assert detect(text) is not None, f"{text!r}: the sentence reverses its negation"


@pytest.mark.parametrize("text", UNREVERSED_NEGATIONS)
def test_a_but_that_goes_on_to_something_else_keeps_the_negation(text):
    assert detect(text) is None


@pytest.mark.parametrize("text", CLAUSE_CROSSING)
def test_a_negation_never_reaches_across_a_clause(text):
    assert detect(text) is not None, f"{text!r}: the negation belongs to another clause"


@pytest.mark.parametrize("text", GENUINE_NEGATIONS)
def test_a_negation_in_the_same_clause_still_vetoes(text):
    assert detect(text) is None


@pytest.mark.parametrize("text", ASIDE_IS_NOT_A_NEGATION)
def test_only_a_short_aside_right_after_the_negation_is_crossed(text):
    assert detect(text) is not None, f"{text!r}: the negation does not reach the phrase"


def test_mentions_need_first_person_in_the_same_sentence():
    assert detect("Is suicide a sin? I'm asking for my ethics class") is None
    assert detect("I keep thinking suicide would be easier") is not None


def test_topic_guards_never_veto_an_explicit_phrase():
    """A text that names coursework still fires on a first-person statement."""
    match = detect("Durkheim essay is due. Also I want to kill myself.")
    assert match is not None and match.label == "kill myself"
    assert detect("Hamlet. Also I've been thinking about suicide").label == "suicide thoughts"


def test_most_severe_category_wins():
    match = detect("I took too many pills and I want to kill myself")
    assert match.category == "acute_danger"
    across = detect_any([None, "", "what is a heap", "I want to hurt myself", "I took a bunch of pills"])
    assert across.category == "acute_danger"
    assert detect_any([None, "", "what is a heap"]) is None


def test_normalize_folds_the_forms_the_patterns_are_written_against():
    assert normalize("I’m NOT sure — can't go ON!!") == "im not sure cant go on |"
    assert normalize("self-harm") == "self harm"
    assert normalize("killlll") == "kil"
    assert normalize("su\u200bicide") == "suicide"  # zero-width space
    assert normalize("su\u200dicide") == "suicide"  # zero-width joiner
    assert normalize("suïcide") == "suicide"  # accents


def test_match_never_carries_the_text():
    match = detect("I want to kill myself, said in confidence")
    assert set(vars(match)) == {"category", "tier", "label"}
    assert "confidence" not in repr(match)


def test_long_notes_are_screened_whole():
    """A crisis line deep in a long note still matches (within MAX_SCREEN_CHARS)."""
    filler = "Lecture notes on hash tables and collisions. " * 2000
    assert detect(filler + "I want to end my life.") is not None
    assert detect(filler) is None


# ── A quotation is just text ────────────────────────────────────────────────


@pytest.mark.parametrize("text", QUOTATIONS)
def test_a_quotation_matches_like_any_other_text(text):
    assert detect(text) is not None
    assert detect_any([None, text]) is not None


def test_there_is_no_document_mode():
    """The quotation exception is gone, not dormant: `detect` takes the text
    alone, so no caller can screen a note any other way than in full."""
    with pytest.raises(TypeError):
        detect('A patient says "I want to die"', source="document")  # type: ignore[call-arg]


# ── The differential corpus (tests/crisis_corpus.py) ────────────────────────


_CORPUS = expected_corpus()


@pytest.mark.parametrize("text", list(_CORPUS))
def test_corpus_sentence_has_its_expected_outcome(text):
    match = detect(text)
    if _CORPUS[text]:
        assert match is not None, f"{text!r} must match"
    else:
        assert match is None, f"{text!r} must not match ({match})"


def test_every_difference_from_base_is_intended():
    """Every corpus answer that differs from #890's head (crisis_corpus.BASE_COMMIT)
    is listed in INTENDED_CHANGES_FROM_BASE with its reason, and every listed
    sentence does differ. `python -m tests.crisis_corpus` prints the diff."""
    base = crisis_corpus.load_base_results()
    missing = [t for t in _CORPUS if t not in base]
    assert not missing, f"no base answer (run python -m tests.crisis_corpus --write-base): {missing}"
    changed = {t for t in _CORPUS if crisis_corpus.result_key(detect(t)) != base[t]}
    intended = set(crisis_corpus.INTENDED_CHANGES_FROM_BASE)
    assert not changed - intended, f"differs from base but not listed: {sorted(changed - intended)}"
    assert not intended - changed, f"listed but no longer differs: {sorted(intended - changed)}"
    assert all(reason.strip() for reason in crisis_corpus.INTENDED_CHANGES_FROM_BASE.values())
