"""The curated diagram registry (step 15c; §4.16 step 1).

Two things to hold. The matching has to be NARROW — a wrong diagram is
worse than a written question, because a student cannot argue with a
picture. And the JSON the frontend reads has to be the Python the backend
picks from, or a template the backend chooses is a blank diagram in a quiz.
"""
from __future__ import annotations

import json
import pathlib

import pytest

from services.quiz_v2.diagram_templates import (
    BY_ID,
    MAX_SLOTS,
    MIN_SLOTS,
    TEMPLATES,
    as_json,
    match,
)
from services.quiz_v2.types.label import MIN_SLOT_DISTANCE_PX


# ── the registry is well formed ─────────────────────────────────────────────


def test_the_spec_asks_for_about_twenty_to_start():
    assert len(TEMPLATES) == 20


def test_every_template_has_a_unique_id():
    assert len(BY_ID) == len(TEMPLATES)


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_every_template_has_a_servable_number_of_slots(template):
    assert MIN_SLOTS <= template.slot_count <= MAX_SLOTS


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_every_slot_is_inside_its_viewbox(template):
    width, height = template.viewbox
    for _sid, x, y in template.slots:
        assert 0 <= x <= width and 0 <= y <= height


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_no_two_slots_are_a_drag_and_drop_coin_toss(template):
    """The same rule `types/label.py` enforces on a generated diagram: two
    labels a student cannot tell apart make the question a guess."""
    slots = template.slots
    for i, (_a, ax, ay) in enumerate(slots):
        for _b, bx, by in slots[i + 1:]:
            assert (abs(ax - bx) >= MIN_SLOT_DISTANCE_PX
                    or abs(ay - by) >= MIN_SLOT_DISTANCE_PX)


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_every_slot_has_a_part_for_the_writer_to_name(template):
    """`parts` tells the writer what each slot is for. A slot with nothing
    to name is a slot the writer fills with whatever it likes."""
    assert len(template.parts) == template.slot_count


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda t: t.id)
def test_every_slot_id_is_unique_within_its_template(template):
    ids = [sid for sid, _x, _y in template.slots]
    assert len(set(ids)) == len(ids)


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


# ── the frontend reads the same list ────────────────────────────────────────


def _committed() -> list[dict]:
    path = (pathlib.Path(__file__).resolve().parents[2]
            / "frontend" / "src" / "lib" / "quizV2" / "diagramTemplates.json")
    return json.loads(path.read_text(encoding="utf-8"))


def test_the_exported_json_matches_the_python():
    """A template the backend can pick but the frontend cannot draw is a
    blank diagram in a student's quiz. Re-export with
    `python scripts/export_diagram_templates.py`."""
    assert _committed() == as_json()


def test_the_exported_json_carries_what_the_renderer_needs():
    for entry in _committed():
        assert entry["id"] and entry["name"]
        assert len(entry["viewbox"]) == 2
        assert entry["slots"] and all(
            {"id", "x", "y"} == set(s) for s in entry["slots"])


def test_the_exported_json_carries_no_answers():
    """`parts` says what each slot is ABOUT, for the writer. The chips a
    student drags are the writer's, and the key is never in a file the
    browser downloads."""
    for entry in _committed():
        assert "key" not in entry and "answer" not in entry
