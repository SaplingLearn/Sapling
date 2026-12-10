"""Did the student write this, or copy it off the screen?
(plan Phase 2 step 11b; spec §5.2, §19.4 Q9, §21.1 "Q9 copy check").

The §21.1 list is the shape of this file: a homoglyph, zero-width and
re-punctuated paste of the stem, the passage and the hint text are all
caught; a paraphrase and a shared opening phrase are not; a copied correct
answer counts as assisted; and text the student never saw can never be
"copied".
"""
from __future__ import annotations

import pytest

from learning import params
from services.quiz_v2 import types
from services.quiz_v2.grading import copy_check
from tests.quiz_v2_fixtures import ITEMS

PASSAGE_SENTENCE = (
    "Before that separation, the homologues pair along their length and "
    "exchange segments at structures called chiasmata."
)


def short_payload(**over):
    payload, _ = ITEMS["short"]["payload"], None
    return types.parse_payload("short", {**payload, **over})


# ── What counts as shown ────────────────────────────────────────────────────


def test_the_prompt_and_the_stem_are_on_the_screen():
    payload = types.parse_payload("scenario", ITEMS["scenario"]["payload"])
    shown = copy_check.shown_texts(payload)
    assert ITEMS["scenario"]["payload"]["prompt"] in shown
    assert ITEMS["scenario"]["payload"]["stem"] in shown


def test_a_passages_sentences_are_all_on_the_screen():
    payload = types.parse_payload("passage", ITEMS["passage"]["payload"])
    shown = copy_check.shown_texts(payload)
    assert PASSAGE_SENTENCE in shown
    assert len(shown) >= len(ITEMS["passage"]["payload"]["sentences"])


def test_a_group_stem_is_on_the_screen_for_every_member():
    """Spec §4.0: the stem is shown above every member of a shared scenario,
    so quoting it from the third member is the same as from the first."""
    payload = types.parse_payload("short", {
        **ITEMS["short"]["payload"],
        "group": {"id": "g1", "stem": "A lab treats cells with Drug X for six hours.",
                  "position": 2, "of": 3},
    })
    assert "A lab treats cells with Drug X for six hours." in copy_check.shown_texts(payload)


def test_the_callers_extra_texts_are_on_the_screen():
    """Hint 2 points at a passage, and a student can open a study-guide
    section mid-item. The payload cannot know about either."""
    payload = short_payload()
    shown = copy_check.shown_texts(payload, extra=[PASSAGE_SENTENCE])
    assert PASSAGE_SENTENCE in shown


def test_the_model_answer_is_never_on_the_screen():
    """The difference between "you copied this" and "you knew this". An
    answer matching the model answer is a student who knew it, and calling
    that copied would punish exactly the people the system is for."""
    payload = types.parse_payload("explain", ITEMS["explain"]["payload"])
    model_answer = ITEMS["explain"]["key"]["model_answer"]
    assert model_answer not in copy_check.shown_texts(payload)
    assert not copy_check.is_copied(model_answer, copy_check.shown_texts(payload))


# ── What counts as copying ──────────────────────────────────────────────────


def test_a_verbatim_run_of_the_passage_is_copied():
    assert copy_check.is_copied(PASSAGE_SENTENCE, [PASSAGE_SENTENCE])


def test_a_run_inside_a_longer_answer_is_still_copied():
    answer = (
        "I think that before that separation, the homologues pair along their "
        "length and exchange segments at structures called chiasmata, which is why."
    )
    assert copy_check.is_copied(answer, [PASSAGE_SENTENCE])


@pytest.mark.parametrize(
    "disguise",
    [
        # Re-punctuated.
        "Before that separation the homologues pair along their length and "
        "exchange segments at structures called chiasmata",
        # Homoglyphs: Cyrillic о and е.
        "Befоre that separation, the hоmоlоgues pair along their "
        "length and exchange segments at structures called chiasmata.",
        # Zero-width joiners sprinkled through.
        "Before​ that​ separation, the​ homologues​ pair​ along "
        "their​ length​ and​ exchange​ segments.",
        # Inflected: the loop's lemma-run match sees through it.
        "Before that separation, the homologue pairs along their lengths and "
        "exchanges segments at structures called chiasmata.",
    ],
)
def test_a_disguised_paste_is_still_copied(disguise):
    """§21.1: homoglyph, zero-width and re-punctuated pastes are all caught —
    by the loop's own detection fold, not by a rule written here."""
    assert copy_check.is_copied(disguise, [PASSAGE_SENTENCE])


def test_a_genuine_paraphrase_is_not_copied():
    """The whole point of the run length: saying it in your own words is the
    thing we are asking for, and flagging it would be worse than useless."""
    paraphrase = (
        "The chromosomes line up with their partners first and swap pieces "
        "where they touch."
    )
    assert not copy_check.is_copied(paraphrase, [PASSAGE_SENTENCE])


def test_a_shared_opening_phrase_is_not_copied():
    """Students start sentences the way the question does. A couple of words
    in common is not a quote."""
    assert not copy_check.is_copied(
        "Before that, the chromosomes find each other.", [PASSAGE_SENTENCE]
    )


def test_an_answer_shorter_than_the_run_length_can_never_be_copied():
    """A student answering "chiasmata" has not plagiarised the word
    chiasmata."""
    assert not copy_check.is_copied("chiasmata", [PASSAGE_SENTENCE])
    assert not copy_check.is_copied("at the chiasmata", [PASSAGE_SENTENCE])


def test_an_empty_answer_is_not_copied():
    assert not copy_check.is_copied("", [PASSAGE_SENTENCE])
    assert not copy_check.is_copied("   ", [PASSAGE_SENTENCE])


def test_nothing_on_the_screen_means_nothing_to_copy():
    assert not copy_check.is_copied(PASSAGE_SENTENCE, [])


# ── Which types can be copied at all ────────────────────────────────────────


def test_only_the_written_types_are_checked():
    """A picked option is not a quote, and running the check over a `sort`
    would flag a student for dragging a chip whose label came from the
    prompt."""
    assert "short" in copy_check.WRITTEN_TYPES
    assert "explain" in copy_check.WRITTEN_TYPES
    assert "mc" not in copy_check.WRITTEN_TYPES
    assert "sort" not in copy_check.WRITTEN_TYPES
    assert "sequence" not in copy_check.WRITTEN_TYPES


def test_a_pick_type_is_never_copied_whatever_was_typed():
    payload = types.parse_payload("mc", ITEMS["mc"]["payload"])
    assert not copy_check.copied_answer("mc", PASSAGE_SENTENCE, payload)


def test_a_written_type_quoting_its_own_prompt_is_copied():
    payload = short_payload(prompt=PASSAGE_SENTENCE[:200])
    assert copy_check.copied_answer("short", PASSAGE_SENTENCE[:200], payload)


def test_a_written_type_answering_in_its_own_words_is_not():
    payload = short_payload()
    assert not copy_check.copied_answer(
        "short", "Crossing over and independent assortment.", payload
    )


# ── No new number ───────────────────────────────────────────────────────────


def test_the_run_length_is_the_loops_own_constant():
    """Spec §19.4 Q9: no new tuned threshold. If the loop's provenance rule
    is retuned, this retunes with it."""
    assert copy_check.MIN_RUN_TOKENS is params.LEAK_PROVENANCE_MIN_TOKENS


def test_the_check_is_pure_and_runs_no_model():
    import ast
    import pathlib

    source = (pathlib.Path(__file__).resolve().parents[1] / "services" / "quiz_v2"
              / "grading" / "copy_check.py").read_text(encoding="utf-8")
    modules = {
        node.module for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.ImportFrom) and node.module
    }
    assert not any(m.startswith(("agents", "db.", "services.")) for m in modules)
