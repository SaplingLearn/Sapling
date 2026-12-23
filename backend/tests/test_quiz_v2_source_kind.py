"""A grounded item's citation passes the item check (prod, 2026-12-13).

Trov #175's F7 added `source_kind` to `quiz_v2/grounding.py::Source.citation`,
but the strict payload model (`types/base.py::Source`, extra="forbid") never
learned the field. Every item written from course material was refused by
`types.validate_item` and dropped as `shape_invalid`, so a grounded quiz served
one or two questions of twelve, or none (QUIZ_V2_NOT_ENOUGH_ITEMS).
"""

from __future__ import annotations

import copy

import pytest

from services.grounding import provenance
from services.quiz_v2 import catalog, checking, grounding, types
from services.quiz_v2.types.base import ItemInvalid
from tests.quiz_v2_fixtures import item


def _material(source_kind: str | None) -> grounding.Source:
    chunk = grounding.Chunk(
        chunk_id="ch-1", text="Mitosis has four phases.", doc_id="doc-1",
        doc_title="Lecture 7", locator="slide 5", similarity=0.9,
        on_topic=grounding.HIGH, source_kind=source_kind,
    )
    return grounding.Source(kind=grounding.MATERIAL, chunks=(chunk,))


@pytest.mark.parametrize("type_key", sorted(catalog.TYPE_KEYS))
def test_every_type_accepts_a_material_citation_with_its_source_kind(type_key):
    payload, key = item(type_key)
    payload = copy.deepcopy(payload)
    payload["source"] = _material(provenance.COURSE_MATERIAL).citation()
    assert payload["source"]["source_kind"] == provenance.COURSE_MATERIAL
    types.validate_item(type_key, payload, key)


@pytest.mark.parametrize("source_kind", provenance.SOURCE_KINDS)
def test_each_provenance_label_is_accepted(source_kind):
    payload, key = item("mc")
    payload = copy.deepcopy(payload)
    payload["source"] = _material(source_kind).citation()
    types.validate_item("mc", payload, key)


def test_an_unknown_label_is_still_refused():
    payload, key = item("mc")
    payload = copy.deepcopy(payload)
    payload["source"] = {**_material(provenance.COURSE_MATERIAL).citation(),
                         "source_kind": "someone_elses_homework"}
    with pytest.raises(ItemInvalid):
        types.validate_item("mc", payload, key)


def test_a_grounded_candidate_is_served_not_dropped_as_shape_invalid():
    payload, key = item("mc")
    payload = copy.deepcopy(payload)
    payload["source"] = _material(provenance.COURSE_MATERIAL).citation()
    candidate = checking.Candidate(
        slot=1, type_key="mc", payload=payload, key=key, concept_node_id="n1")
    assert checking.check(candidate).reason != checking.SHAPE
