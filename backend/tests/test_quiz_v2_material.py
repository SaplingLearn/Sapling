"""What the planner is told about a concept's material (spec §16.2, §6.3).

Five types — label, highlight, calc, steps and passage — are refused outright
unless the concept's `Material` says the course can carry them. For a long
time nothing computed one: every `ConceptNeed` was built with the empty
default, so no session could contain any of the five, whatever the student's
library held and whatever they ticked in the picker.

These tests are about the read that fills it in. They hold three things: a
concept whose material supports a type can be planned as that type, a concept
with nothing behind it still cannot (and the preview says so), and a library
that cannot be reached plans the same quiz an empty one does instead of
failing the session.
"""
from __future__ import annotations

import pytest

from services.quiz.grounding import CourseMaterial
from services.quiz_v2 import wire
from services.quiz_v2.catalog import BY_KEY
from services.quiz_v2.fit import MIN_PASSAGE_WORDS, Fit, Material, fit_for
from services.quiz_v2.planner import plan_session
from services.quiz_v2.profiles import material_for_concept
from tests.quiz_v2_fixtures import CONCEPT

USER = "u1"
COURSE = "c1"
NODE = CONCEPT["id"]
NAME = CONCEPT["name"]

#: The types `fit.py::_never` refuses on an empty `Material`.
FIVE = ("label", "highlight", "calc", "steps", "passage")

#: Comfortably past the 150 words a passage or a highlight needs.
PROSE = " ".join(["Homologous chromosomes pair and then separate."] * 40)


def row(kind: str, **kw) -> dict:
    """One stored affordance, as `chunk_profiles.affordances` holds it."""
    base = {"kind": kind, "concept_ids": [NODE], "section": None,
            "locator": None, "level": "core"}
    base.update(kw)
    return base


#: The one affordance that makes each of the five buildable (§16.2).
SUPPORT = {
    "label": "structure",
    "highlight": "process",
    "calc": "quantity",
    "steps": "quantity",
    "passage": "argument",
}


@pytest.fixture
def graph(monkeypatch):
    """A student's graph, set per test, with nothing known about any node."""
    def install(*names: str) -> list[str]:
        nodes = [
            {"id": f"n{i}" if i else NODE, "concept_name": name, "course_id": COURSE}
            for i, name in enumerate(names)
        ]
        monkeypatch.setattr("services.graph_service.get_graph",
                            lambda user_id: {"nodes": nodes})
        return [n["id"] for n in nodes]

    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {})
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    return install


@pytest.fixture
def library(monkeypatch):
    """The student's course material, as the two reads behind it answer.

    Returns the list of reads made, so a test can count them.
    """
    reads: list[tuple] = []

    def install(chunks: dict[str, str] | None = None,
                profiles: dict[str, list[dict]] | None = None,
                *, failed: bool = False) -> list[tuple]:
        def course_material(course_id, query, *, user_id=None, **_kw):
            reads.append(("material", course_id, query, user_id))
            return CourseMaterial(
                passages=tuple({"id": chunk_id, "text": text}
                               for chunk_id, text in (chunks or {}).items()),
                retrieval_failed=failed,
            )

        def profiles_for(chunk_ids):
            reads.append(("profiles", tuple(chunk_ids)))
            return {c: p for c, p in (profiles or {}).items() if c in chunk_ids}

        monkeypatch.setattr("services.quiz.grounding._course_material",
                            course_material)
        monkeypatch.setattr("services.quiz_v2.profiles.profiles_for", profiles_for)
        return reads

    return install


def types_in(plan) -> set[str]:
    return {item.type_key for item in plan.items}


# ── the five types become plannable ─────────────────────────────────────────


@pytest.mark.parametrize("type_key", FIVE)
def test_a_concept_whose_material_supports_a_type_can_be_planned_as_it(
        type_key, graph, library):
    graph(NAME)
    library({"ck-1": PROSE}, {"ck-1": [row(SUPPORT[type_key])]})

    needs, _course = wire._concept_needs(USER, COURSE, [NODE], with_material=True)
    plan = plan_session(needs, preset="custom", selected_types=[type_key])

    assert fit_for(type_key, needs[0].material).fit is Fit.FITS
    assert plan.items, "the type the student picked produced no questions"
    assert types_in(plan) == {type_key}


@pytest.mark.parametrize("type_key", FIVE)
def test_without_the_material_read_the_same_concept_cannot(type_key, graph, library):
    """The default is the old behaviour, so Setup and Quick reviews — which
    plan nothing — do not pay for a retrieval they would throw away."""
    graph(NAME)
    reads = library({"ck-1": PROSE}, {"ck-1": [row(SUPPORT[type_key])]})

    needs, _course = wire._concept_needs(USER, COURSE, [NODE])

    assert needs[0].material == Material()
    assert reads == []
    assert not plan_session(needs, preset="custom", selected_types=[type_key]).items


@pytest.mark.parametrize("type_key", FIVE)
def test_a_concept_with_no_material_still_cannot_and_the_preview_says_so(
        type_key, graph, library):
    """§16.4: the type is swapped for one the student also chose, and named.
    Quietly serving something else would make the type picker a lie."""
    graph(NAME)
    library()

    needs, _course = wire._concept_needs(USER, COURSE, [NODE], with_material=True)
    plan = plan_session(needs, preset="custom", selected_types=[type_key, "mc"])

    assert needs[0].material == Material()
    assert types_in(plan) == {"mc"}
    assert any(note.startswith(BY_KEY[type_key].name) for note in plan.notes), plan.notes


def test_material_about_another_concept_does_not_make_this_one_buildable(
        graph, library):
    """A course whose other lectures are full of source text does not make a
    passage about THIS concept honest."""
    graph(NAME, "Photosynthesis")
    library({"ck-1": PROSE}, {"ck-1": [row("argument", concept_ids=["n1"])]})

    needs, _course = wire._concept_needs(
        USER, COURSE, [NODE, "n1"], with_material=True)
    by_id = {need.node_id: need.material for need in needs}

    assert fit_for("passage", by_id["n1"]).fit is Fit.FITS
    assert not fit_for("passage", by_id[NODE]).servable


# ── a library that cannot be read ───────────────────────────────────────────


def test_a_retrieval_that_raises_leaves_the_empty_material(graph, monkeypatch):
    graph(NAME)

    def broken(*_a, **_kw):
        raise RuntimeError("the index is unreachable")

    monkeypatch.setattr("services.quiz.grounding._course_material", broken)

    needs, course = wire._concept_needs(USER, COURSE, [NODE], with_material=True)

    assert [need.node_id for need in needs] == [NODE]
    assert needs[0].material == Material()
    assert course == COURSE


def test_a_retrieval_that_reports_failure_leaves_the_empty_material(graph, library):
    """"We could not look" is not "there is nothing there", but the planner's
    answer to both is the same: plan the quiz an empty library gets. The name
    here matches a curated diagram, so an empty `Material` is a real claim:
    nothing was assumed on the strength of a read that did not happen."""
    graph("The heart")
    library(failed=True)

    needs, _course = wire._concept_needs(USER, COURSE, [NODE], with_material=True)

    assert needs[0].material == Material()


def test_a_failed_read_plans_the_same_quiz_as_an_empty_library(graph, library):
    graph(NAME)
    library(failed=True)
    needs, _course = wire._concept_needs(USER, COURSE, [NODE], with_material=True)

    plan = plan_session(needs, preset="custom", selected_types=["calc", "mc"])

    assert types_in(plan) == {"mc"}


# ── what the read costs ─────────────────────────────────────────────────────


def test_the_library_is_read_once_for_the_session_not_once_per_concept(
        graph, library):
    """A deep session plans twenty concepts. Twenty retrievals before the
    first status event would be twenty embedding calls the student waits
    through, on top of the twenty the grounding step makes anyway."""
    ids = graph(NAME, "Mitosis", "Photosynthesis")
    reads = library({"ck-1": PROSE, "ck-2": PROSE},
                    {"ck-1": [row("quantity")]})

    needs, _course = wire._concept_needs(USER, COURSE, ids, with_material=True)

    assert len(needs) == 3
    assert [read[0] for read in reads] == ["material", "profiles"]
    _kind, course_id, query, reader = reads[0]
    assert course_id == COURSE
    assert reader == USER, "the read must name its reader (#629)"
    assert all(name in query for name in (NAME, "Mitosis", "Photosynthesis"))
    assert reads[1] == ("profiles", ("ck-1", "ck-2"))


def test_a_course_with_no_chunks_reads_no_profiles(graph, library):
    graph(NAME)
    reads = library()

    wire._concept_needs(USER, COURSE, [NODE], with_material=True)

    assert [read[0] for read in reads] == ["material"]


def test_the_course_is_the_concepts_own_when_the_link_carried_none(graph, library):
    """"Quiz this concept" arrives with no course id. The material read has
    to use the one the node knows, or it retrieves from nothing."""
    graph(NAME)
    reads = library({"ck-1": PROSE}, {"ck-1": [row("quantity")]})

    needs, course = wire._concept_needs(USER, None, [NODE], with_material=True)

    assert course == COURSE
    assert reads[0][1] == COURSE
    assert needs[0].material.quantitative_course


# ── how a `Material` is read off the profiles ───────────────────────────────


def test_a_quantity_anywhere_in_what_was_read_makes_the_course_quantitative():
    """§6.3: quantitative is a fact about the COURSE, "detected from chunks".
    A concept whose own chunks hold no numbers can still be asked a general
    calculation in a course that plainly has them."""
    material = material_for_concept(
        {"ck-1": [row("quantity", concept_ids=["another"])]}, {"ck-1": PROSE},
        NODE, NAME)

    assert material.quantitative_course
    assert "quantity" not in material.affordances
    assert fit_for("calc", material).fit is Fit.GENERAL
    assert fit_for("steps", material).fit is Fit.GENERAL


def test_a_course_with_no_quantities_is_not_quantitative():
    material = material_for_concept(
        {"ck-1": [row("definition"), row("argument")]}, {"ck-1": PROSE}, NODE, NAME)

    assert not material.quantitative_course
    assert not fit_for("calc", material).servable


def test_a_curated_diagram_needs_no_library():
    """§16.2: `label` is general-ok on a curated template. A person drew the
    heart; nothing in the student's library is needed to label it."""
    material = material_for_concept({}, {}, NODE, "The heart")

    assert material.has_diagram
    assert fit_for("label", material).fit is Fit.GENERAL


def test_named_parts_in_the_material_are_something_to_draw():
    """§4.16 step 2: with no template, a diagram is drawn only for a concept
    with visual structure — and drawn means checked, by the drawing stage,
    which substitutes the type when the check fails."""
    material = material_for_concept(
        {"ck-1": [row("structure")]}, {"ck-1": "Spindle, centromere, chromatid."},
        NODE, NAME)

    assert material.has_diagram
    assert fit_for("label", material).fit is Fit.FITS


def test_no_template_and_no_named_parts_is_no_diagram():
    material = material_for_concept(
        {"ck-1": [row("definition")]}, {"ck-1": PROSE}, NODE, NAME)

    assert not material.has_diagram
    assert not fit_for("label", material).servable


def test_prose_is_counted_only_where_the_source_text_is():
    """A long page of definitions is not a passage. The words that count are
    the ones in chunks the profiler said hold an argument or a process about
    this concept; the short one here is all there is."""
    material = material_for_concept(
        {"ck-1": [row("definition")], "ck-2": [row("argument")]},
        {"ck-1": PROSE, "ck-2": "Crossing over raises variation."},
        NODE, NAME)

    assert material.prose_words == 4
    assert not fit_for("passage", material).servable
    assert not fit_for("highlight", material).servable


def test_enough_source_text_is_enough_for_both_prose_types():
    material = material_for_concept(
        {"ck-1": [row("argument")]}, {"ck-1": PROSE}, NODE, NAME)

    assert material.prose_words >= MIN_PASSAGE_WORDS
    assert fit_for("passage", material).fit is Fit.FITS
    assert fit_for("highlight", material).fit is Fit.FITS


def test_a_profile_with_no_text_behind_it_counts_no_words():
    """The chunk was profiled and then could not be read back. Its affordance
    is still a fact about the course; its words are not there to quote."""
    material = material_for_concept({"ck-1": [row("argument")]}, {}, NODE, NAME)

    assert material.affordances == frozenset({"argument"})
    assert material.prose_words == 0


def test_what_nothing_measured_stays_unknown():
    """The pair, entity, member and stage counts are refusals when they are
    small and silence when they are zero. Nothing stored counts them, so they
    stay zero rather than being guessed into a refusal."""
    material = material_for_concept(
        {"ck-1": [row("comparison"), row("category"), row("process")]},
        {"ck-1": PROSE}, NODE, NAME)

    assert (material.distinct_pairs, material.comparable_entities,
            material.category_members, material.ordered_stages) == (0, 0, 0, 0)
    assert not material.prose_course
