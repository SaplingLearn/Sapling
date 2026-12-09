"""The curated diagram registry (§4.16 step 1).

Two things to hold. The matching has to be NARROW — a wrong diagram is
worse than a written question, because a student cannot argue with a
picture. And a template is what is KNOWN about a diagram (its parts), never
something served: it holds no artwork, so every concept it names is drawn
by the drawing stage (`test_quiz_v2_drawing.py`).
"""
from __future__ import annotations

import dataclasses

import pytest

from services.quiz_v2 import profiles
from services.quiz_v2.diagram_templates import (
    BY_ID,
    MAX_SLOTS,
    MIN_SLOTS,
    TEMPLATES,
    match,
)
from services.quiz_v2.shared.text import normalize_text

# ── the registry is well formed ─────────────────────────────────────────────


def test_the_spec_asks_for_about_twenty_to_start():
    assert len(TEMPLATES) == 20


def test_every_template_has_a_unique_id():
    assert len(BY_ID) == len(TEMPLATES)


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_every_template_lists_a_servable_number_of_parts(template):
    """The drawer is told to label these, one slot each, and a diagram
    serves between three and eight slots."""
    assert MIN_SLOTS <= template.slot_count <= MAX_SLOTS
    assert template.slot_count == len(template.parts)


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_no_template_lists_a_part_twice(template):
    """Two slots with one name is a diagram the check refuses
    (`diagrams.check`): a chip answers one slot."""
    names = [normalize_text(part) for part in template.parts]
    assert all(names) and len(set(names)) == len(names)


def test_a_template_holds_no_geometry_and_no_artwork():
    """What made the empty box: slot coordinates with nothing drawn under
    them. A template that grows positions again can be served again."""
    assert {f.name for f in dataclasses.fields(TEMPLATES[0])} == {
        "id", "name", "tags", "parts"}


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_a_template_concept_can_be_planned_with_no_course_material(template):
    """§4.16: the curated list is what is known about the diagram, so a
    concept it names may be given a `label` slot on a course with nothing
    indexed. The drawing stage then draws it or substitutes the type."""
    material = profiles.material_for_concept({}, {}, "n1", template.name)
    assert material.has_diagram and not material.affordances


# ── matching is narrow ──────────────────────────────────────────────────────


@pytest.mark.parametrize("concept,expected", [
    ("Animal cell structure", "animal_cell"),
    ("The heart", "heart"),
    ("Neuron anatomy", "neuron"),
    ("DNA replication", "dna"),
    ("The nephron", "nephron"),
    ("Supply and demand", "supply_demand"),
    ("Pythagorean theorem", "right_triangle"),
    ("Earth's layers", "earth_layers"),
])
def test_a_concept_finds_its_diagram(concept, expected):
    found = match(concept)
    assert found is not None and found.id == expected


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_every_template_is_found_by_its_own_name(template):
    """A tag is matched as whole words after punctuation is dropped, so a
    tag holding a hyphen ("free-body") or a stem ("mitochondri") matched
    nothing at all, its own template's name included."""
    assert match(template.name) is template


def test_punctuation_does_not_hide_a_match():
    """"Earth's layers" has to reach the tag "earth layer"."""
    assert match("Earth's layers") is not None
    assert match("cell-structure") is not None


def test_a_concept_with_no_diagram_gets_none():
    """§4.16 step 4: neither possible → the generator never emits `label`."""
    assert match("The causes of the French Revolution") is None
    assert match("Narrative voice in Beloved") is None


def test_a_tag_is_not_matched_inside_another_word():
    """A plant-cell diagram under "cell phone networks" is the failure this
    narrowness exists to prevent."""
    found = match("Excellence in management")
    assert found is None or "cell" not in found.id


def test_matching_is_case_insensitive():
    assert match("ANIMAL CELL") is not None


def test_the_first_match_in_registry_order_wins():
    """So the order is a priority: "cell structure" gets the cell, not the
    membrane."""
    found = match("Cell structure")
    assert found is not None and found.id == "animal_cell"
