"""What a chunk can be asked about (step 12c; spec §16.1, §3.5b).

Two things have to hold for the fit rules to mean anything. The profiler
must not name affordances the passage does not contain — a chunk profiled
as holding a dataset produces a `data` item with nothing to read — and the
reader must treat a missing profile as "no affordances" rather than an
error, because a library-less course is a normal course.
"""
from __future__ import annotations

from agents.quiz_v2_profile import (
    AFFORDANCES,
    LEVELS,
    MAX_AFFORDANCES,
    ChunkProfile,
    ProfiledAffordance,
    chunk_message,
    clip,
    stored_rows,
)
from services.quiz_v2.fit import AFFORDANCES as FIT_AFFORDANCES
from services.quiz_v2.profiles import affordances_for_concept, affordances_of


def affordance(kind: str = "definition", **kw) -> ProfiledAffordance:
    base = {"kind": kind, "concept_ids": ["n1"], "section": None,
            "locator": None, "level": "core"}
    base.update(kw)
    return ProfiledAffordance(**base)


def row(kind: str = "definition", **kw) -> dict:
    base = {"kind": kind, "concept_ids": ["n1"], "section": None,
            "locator": None, "level": "core"}
    base.update(kw)
    return base


# ── the vocabulary is shared with the fit rules ─────────────────────────────


def test_the_profiler_and_the_fit_rules_name_the_same_affordances():
    """They are the two halves of one decision: the profiler says what the
    material has, the fit rules say what each type needs. A name in one and
    not the other is a type that can never fit, silently."""
    assert set(AFFORDANCES) == FIT_AFFORDANCES


def test_the_spec_lists_twelve():
    assert len(AFFORDANCES) == 12


def test_the_levels_are_the_specs():
    assert LEVELS == ("intro", "core", "advanced")


# ── clipping what the model said ────────────────────────────────────────────


def test_a_long_list_is_trimmed_rather_than_retried():
    """Claude's strict JSON cannot hold a maxItems at decode time, so a cap
    in the schema costs output retries instead of trimming (CLAUDE.md)."""
    profile = ChunkProfile(affordances=[affordance(k) for k in AFFORDANCES])
    assert len(clip(profile).affordances) == MAX_AFFORDANCES


def test_the_same_affordance_twice_is_counted_once():
    profile = ChunkProfile(affordances=[affordance("dataset"), affordance("dataset")])
    assert [a.kind for a in clip(profile).affordances] == ["dataset"]


def test_a_concept_id_the_graph_does_not_have_is_dropped():
    """Either a hallucination or a node since deleted; routing a question to
    it would fail later and more confusingly."""
    profile = ChunkProfile(affordances=[affordance(concept_ids=["n1", "ghost"])])
    kept = clip(profile, known_ids=frozenset({"n1"}))
    assert kept.affordances[0].concept_ids == ["n1"]


def test_with_no_known_ids_the_concept_ids_are_left_alone():
    """A course whose graph could not be read must not have every profile
    stripped of its concepts — that would be worse than trusting them."""
    profile = ChunkProfile(affordances=[affordance(concept_ids=["n1"])])
    assert clip(profile).affordances[0].concept_ids == ["n1"]


def test_an_empty_profile_survives_clipping():
    """A title slide has no affordances, and that is a good answer."""
    assert clip(ChunkProfile()).affordances == []


# ── what is stored ──────────────────────────────────────────────────────────


def test_the_stored_shape_is_the_specs():
    stored = stored_rows(ChunkProfile(affordances=[
        affordance("dataset", section="Lecture 7", locator="slide 5", level="core")
    ]))
    assert stored == [{
        "kind": "dataset",
        "concept_ids": ["n1"],
        "section": "Lecture 7",
        "locator": "slide 5",
        "level": "core",
    }]


def test_the_stored_row_holds_no_student_text():
    """Plaintext column: enums, ids and a section name the document itself
    states. The excerpt is the one encrypted field and is not written here."""
    stored = stored_rows(ChunkProfile(affordances=[affordance()]))
    assert set(stored[0]) == {"kind", "concept_ids", "section", "locator", "level"}


# ── the prompt ──────────────────────────────────────────────────────────────


def test_the_concepts_are_given_as_id_and_name_pairs():
    """A model handed only names returns names, and matching those back to
    nodes is the fuzzy step this avoids."""
    message = chunk_message("some text", concepts=[("n1", "Meiosis")])
    assert "n1 — Meiosis" in message


def test_a_course_with_no_graph_is_told_to_leave_the_ids_empty():
    message = chunk_message("some text")
    assert "no mapped concepts" in message
    assert "Leave concept_ids empty" in message


def test_the_passage_is_in_the_message():
    assert "mitochondria" in chunk_message("the mitochondria is the")


# ── reading profiles back ───────────────────────────────────────────────────


def test_the_affordances_of_several_chunks_are_their_union():
    found = affordances_of([[row("definition")], [row("dataset")]])
    assert found == {"definition", "dataset"}


def test_a_malformed_entry_is_skipped_rather_than_coerced():
    """A None in the set would make every `kind in affordances` test behave
    oddly rather than loudly."""
    assert affordances_of([[{"kind": None}, {"no": "kind"}, row("dataset")]]) == {"dataset"}


def test_an_empty_profile_list_has_no_affordances():
    assert affordances_of([]) == frozenset()


# ── scoping to a concept (§16.2's "material") ───────────────────────────────


def test_only_this_concepts_affordances_count():
    """A course whose other lectures are full of datasets does not make a
    `data` item about photosynthesis answerable."""
    profiles = {
        "c1": [row("dataset", concept_ids=["other"])],
        "c2": [row("definition", concept_ids=["n1"])],
    }
    assert affordances_for_concept(profiles, "n1") == {"definition"}


def test_an_unplaced_affordance_counts_for_every_concept_in_the_chunk():
    """The profiler is told to name only concepts it is sure of, so an empty
    list means "I could not place this", not "this is about nothing" —
    dropping it would throw away most of a profile on a thin graph."""
    profiles = {"c1": [row("dataset", concept_ids=[])]}
    assert affordances_for_concept(profiles, "n1") == {"dataset"}


def test_a_focus_section_narrows_it_further():
    profiles = {
        "c1": [row("dataset", section="Lecture 7")],
        "c2": [row("process", section="Lecture 2")],
    }
    assert affordances_for_concept(profiles, "n1", section="Lecture 7") == {"dataset"}


def test_an_affordance_with_no_section_is_not_excluded_by_a_focus():
    """A chunk whose document never stated a section is still this concept's
    material; excluding it would make focusing a section empty most
    libraries."""
    profiles = {"c1": [row("dataset", section=None)]}
    assert affordances_for_concept(profiles, "n1", section="Lecture 7") == {"dataset"}


def test_a_concept_with_no_profiles_has_no_affordances():
    """Which routes it to `general` — a worse quiz, not a failure."""
    assert affordances_for_concept({}, "n1") == frozenset()
