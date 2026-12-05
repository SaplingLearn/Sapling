"""Every one of the 26 types can actually be WRITTEN by a model (spec §4, §6.4).

The fixtures elsewhere in this suite prove the server can grade an item of
each type. They do not prove a model can produce one, and those are
different claims: the fixtures are complete items, and what a model sends
is only the fields `payload_shape` asked it for. Everything else — the
concept, the source, the explanation, a `label`'s diagram — the server
fills in afterwards.

So a type can be perfectly graded, perfectly rendered, fully fixtured, and
still be impossible to generate: the writer is told about one shape and
the validator wants another, the item is dropped, and the only symptom is
a quiz that is one question short with no line saying why.

These drive the real path — `writing._candidate`, which is what turns a
model's reply into a candidate — with ONLY the fields a model is given,
for all 26 types at once.
"""
from __future__ import annotations

import json
from dataclasses import dataclass

import pytest

from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import types, writing
from services.quiz_v2.catalog import TYPE_KEYS
from services.quiz_v2.types import SERVER_OWNED, SERVER_OWNED_BY_TYPE


@dataclass
class _Spec:
    """The planner's slot, as `_candidate` reads it."""
    type_key: str
    slot: int = 0
    position: int = 0
    concept_node_id: str = "n1"
    concept_name: str = "Meiosis"
    mastery: float = 0.2
    stale: bool = False
    has_misconception: bool = False


@dataclass
class _Written:
    """One item as the writer's `WrittenBatch` carries it."""
    slot: int
    type_key: str
    payload_json: str
    key_json: str
    explanation: str = "Because the homologues separate in meiosis I."
    bloom: str = "understand"


def _writer_reply(type_key: str) -> _Written:
    """The fixture, cut down to what a model is actually asked for.

    `payload_shape` hides the server's fields, so a model never writes
    them — and an item that only validates WITH them is an item no model
    can produce.
    """
    hidden = set(SERVER_OWNED) | set(SERVER_OWNED_BY_TYPE.get(type_key, ()))
    payload = {f: v for f, v in ITEMS[type_key]["payload"].items() if f not in hidden}
    return _Written(
        slot=0,
        type_key=type_key,
        payload_json=json.dumps(payload),
        key_json=json.dumps(ITEMS[type_key]["key"]),
    )


@pytest.mark.parametrize("type_key", sorted(TYPE_KEYS))
def test_a_model_can_write_this_type(type_key):
    """The writer's own fields are enough; the server supplies the rest."""
    if type_key == "label":
        pytest.skip("§4.16: a label's diagram is the drawing stage's, below")

    spec = _Spec(type_key)
    candidate = writing._candidate(_writer_reply(type_key), {0: spec}, {}, None)
    assert candidate is not None, f"{type_key}: the writer's reply was dropped"

    # The three the server owns and the writer is never shown.
    assert candidate.payload["concept"] == {"id": "n1", "name": "Meiosis"}
    assert candidate.payload["source"]["kind"] == "general"
    assert candidate.payload["explanation"]

    # And it passes the gate a real item has to pass before it is stored.
    types.validate_item(type_key, candidate.payload, candidate.key)


def test_a_label_needs_its_diagram_from_the_drawing_stage():
    """§4.16: the geometry is the server's, so the writer alone cannot
    finish a `label` — which is exactly why a slot with no diagram must be
    substituted rather than handed to the writer (`_no_diagrams`)."""
    spec = _Spec("label")
    candidate = writing._candidate(_writer_reply("label"), {0: spec}, {}, None)
    assert candidate is not None
    with pytest.raises(types.ItemInvalid):
        types.validate_item("label", candidate.payload, candidate.key)


def test_every_type_is_told_about_every_field_it_must_send():
    """A required field missing from the shape hint is a type a model can
    never write: it is not told to send the field, and the item is
    rejected for not having it. All 26 at once, because the hint is
    generated and one change to `_shape` breaks them together."""
    missing = {}
    for type_key in sorted(TYPE_KEYS):
        module = types.module_for(type_key)
        hidden = set(SERVER_OWNED) | set(SERVER_OWNED_BY_TYPE.get(type_key, ()))
        for label, model, hint in (
            ("payload", module.Payload, types.payload_shape(type_key)),
            ("key", module.Key, types.key_shape(type_key)),
        ):
            required = set(model.model_json_schema().get("required") or ())
            if label == "payload":
                required -= hidden
            unnamed = sorted(f for f in required if f"{f}:" not in hint)
            if unnamed:
                missing[f"{type_key}.{label}"] = unnamed
    assert missing == {}


# ── a label slot with no diagram available (§4.16 step 4) ───────────────────


class _Concept:
    def __init__(self, node_id, material=None):
        self.node_id = node_id
        self.material = material


def _label_slot():
    from services.quiz_v2.planner import PlannedItem

    return PlannedItem(
        position=0, concept_node_id="n1", concept_name="Meiosis",
        type_key="label", difficulty="medium",
    )


@pytest.mark.anyio
async def test_a_label_slot_is_substituted_when_nothing_can_draw_it():
    """A `label` spec must never reach the writer with no diagram.

    It would come back missing `diagram`, `slots` and `drawn_by` — three
    required fields the writer is deliberately never shown — and be
    dropped by `validate_item`. Silently: the student asked for twelve
    questions and got eleven, with nothing anywhere saying why.

    §4.16 step 4 already has the right answer for a diagram that cannot be
    had, and it is the answer the blind-solve failure takes: another type
    the student chose, and a line the preview shows. The two ways the
    drawing stage can be ABSENT — not wired, or raised — were the two that
    skipped it.
    """
    from services.quiz_v2 import sessions

    specs, templates, finished, notes = await sessions._draw_diagrams(
        [_label_slot()], {}, [_Concept("n1")],
        types=["mc", "label"], draw=None,
    )
    assert templates == {} and finished == []
    assert [s.type_key for s in specs] == ["mc"], "the slot should become a type they chose"
    assert specs[0].substituted_from == "label"
    assert notes and "label" in notes[0].lower()


@pytest.mark.anyio
async def test_a_drawing_stage_that_raises_substitutes_rather_than_drops():
    """Same rule when the stage is wired but fails. A quiz without
    diagrams is still a quiz; a quiz missing a question it never explains
    is not."""
    from services.quiz_v2 import sessions

    async def boom(_specs, _sources):
        raise RuntimeError("the drawer is down")

    specs, _templates, _finished, notes = await sessions._draw_diagrams(
        [_label_slot()], {}, [_Concept("n1")],
        types=["mc", "label"], draw=boom,
    )
    assert [s.type_key for s in specs] == ["mc"]
    assert notes
