"""Where a `label` item's diagram comes from (spec §4.16, steps 1–4).

The rule these tests exist to hold is that **a diagram nobody checked is
never served**. A diagram is the one thing in a quiz a student cannot argue
with: a wrong sentence invites a second look, a wrong drawing just looks
authoritative, and a student who cannot place a chip reads it as their own
gap rather than ours.

So: every diagram is DRAWN (a curated template holds no artwork, and served
one was an empty box with pins on it), a drawn diagram serves only after an
independent solver places every chip from the drawing alone, and a diagram
that cannot be verified takes its slot's TYPE with it rather than being
drawn and hoped for.
"""
from __future__ import annotations

from dataclasses import dataclass, replace

import pytest

from services.quiz_v2 import diagram_templates, diagrams, drawing


@dataclass(frozen=True)
class Spec:
    position: int = 1
    concept_node_id: str = "n1"
    #: A concept NO curated template names, so the drawer is given no part
    #: list unless a test asks for one.
    concept_name: str = "enzyme kinetics"
    type_key: str = "label"
    difficulty: str = "medium"
    sections: tuple = ()
    substituted_from: str | None = None
    substitution_reason: str = ""


GOOD_SPEC = {
    "viewbox": [400.0, 300.0],
    "shapes": [{"id": "body", "kind": "ellipse", "geometry": [200, 150, 160, 110],
                "fill_token": "panel", "stroke_token": "ink"}],
    "slots": [
        {"id": "s1", "x": 60.0, "y": 40.0, "anchor_shape_id": "body"},
        {"id": "s2", "x": 340.0, "y": 40.0, "anchor_shape_id": "body"},
        {"id": "s3", "x": 200.0, "y": 260.0, "anchor_shape_id": "body"},
    ],
}
CHIPS = ["nucleus", "membrane", "mitochondrion"]
KEY = {"slots": {"s1": 0, "s2": 1, "s3": 2}}
MATERIAL = "The nucleus holds the DNA. The membrane surrounds the cell. The mitochondrion makes ATP."


def drawer(*results):
    """A drawing agent that returns each result in turn."""
    calls = []
    queue = list(results)

    async def draw_one(spec, *, material="", parts=None, retry_reason=None):
        calls.append(retry_reason)
        asked.append(list(parts or []))
        return queue.pop(0) if queue else None

    asked: list = []
    draw_one.calls = calls
    draw_one.parts = asked
    return draw_one


def spec_with(slots: int) -> dict:
    """GOOD_SPEC with this many slots, a row of them well apart."""
    return {
        **GOOD_SPEC,
        "slots": [
            {"id": f"s{n + 1}", "x": 25.0 + 50.0 * n, "y": 150.0,
             "anchor_shape_id": "body"}
            for n in range(slots)
        ],
    }


def drawn_for(template) -> tuple[dict, dict, list[str]]:
    """What a drawer that did as it was told returns for a template: one
    slot per listed part, in the list's order."""
    spec = spec_with(template.slot_count)
    return (spec,
            {"slots": {s["id"]: i for i, s in enumerate(spec["slots"])}},
            list(template.parts))


def identity(spec: dict) -> dict:
    return {s["id"]: i for i, s in enumerate(spec["slots"])}


def solver(placement):
    async def solve(spec, chips):
        return placement

    return solve


async def resolve(spec=None, *, draw_one, solve, material=MATERIAL):
    return await drawing.resolve(
        spec or Spec(), {},
        draw_one=draw_one, solve_blind=solve,
        material_for=lambda _s, _src: material,
    )


# ── step 1: what a curated template knows ───────────────────────────────────


@pytest.mark.anyio
@pytest.mark.parametrize("template", diagram_templates.TEMPLATES, ids=lambda t: t.id)
async def test_a_template_concept_is_drawn_and_never_served_shapeless(template):
    """The bug this file now guards: a concept a template names used to
    come back as the TEMPLATE, which holds no artwork, and the student saw
    an empty box with numbered pins on it. All twenty go to the drawer, and
    what is served has shapes, on a course with no material at all."""
    spec, key, chips = drawn_for(template)
    draw_one = drawer((spec, key, chips))
    found = await resolve(Spec(concept_name=template.name),
                          draw_one=draw_one, solve=solver(identity(spec)),
                          material="")
    assert draw_one.calls == [None], "the drawer was not asked"
    assert found.generated and not found.substituted, found.reason
    assert found.payload["diagram"]["kind"] == "generated"
    assert found.payload["diagram"]["spec"]["shapes"]
    assert found.payload["drawn_by"] == drawing.AI
    assert len(found.payload["slots"]) == template.slot_count
    assert found.key == key


@pytest.mark.anyio
@pytest.mark.parametrize("template", diagram_templates.TEMPLATES, ids=lambda t: t.id)
async def test_a_template_concept_that_cannot_be_drawn_is_substituted(template):
    """No drawing is not a reason to serve the template after all: the slot
    takes another type (step 4), exactly as for any other concept."""
    found = await resolve(Spec(concept_name=template.name),
                          draw_one=drawer(None, None), solve=solver(None),
                          material="")
    assert found.substituted and found.payload is None
    assert found.reason == diagrams.SCHEMA


def test_a_resolved_slot_has_no_way_to_carry_a_template():
    """`Drawn` is a drawn item or nothing. The field that let a template
    through to the writer is gone, with the writer's half of it."""
    import dataclasses

    assert {f.name for f in dataclasses.fields(drawing.Drawn)} == {
        "position", "payload", "key", "reason"}
    assert not hasattr(drawing, "apply_template")
    assert not hasattr(drawing, "template_brief")


@pytest.mark.anyio
async def test_the_drawer_is_told_the_parts_a_template_lists():
    """What a template legitimately knows: which parts such a diagram
    labels, and so about how many."""
    template = diagram_templates.match("Neuron")
    spec, key, chips = drawn_for(template)
    draw_one = drawer((spec, key, chips))
    await resolve(Spec(concept_name="Neuron"), draw_one=draw_one,
                  solve=solver(identity(spec)), material="")
    assert draw_one.parts == [["dendrite", "cell body", "axon", "axon terminal"]]


@pytest.mark.anyio
async def test_a_concept_no_template_names_is_drawn_from_the_material_alone():
    draw_one = drawer((GOOD_SPEC, KEY, CHIPS))
    found = await resolve(draw_one=draw_one, solve=solver(KEY["slots"]))
    assert found.generated
    assert draw_one.parts == [[]]
    assert drawing.known_parts("enzyme kinetics") == []


@pytest.mark.anyio
async def test_the_templates_parts_ground_the_labels_with_no_material():
    """"Neuron" says nothing about dendrites, so on a course with no
    lecture indexed the labels were ungrounded and the diagram refused. The
    curated list is the grounding: a person wrote down what it labels."""
    template = diagram_templates.match("Neuron")
    spec, key, chips = drawn_for(template)
    found = await resolve(Spec(concept_name="Neuron"),
                          draw_one=drawer((spec, key, chips)),
                          solve=solver(identity(spec)), material="")
    assert found.generated, found.reason


@pytest.mark.anyio
async def test_a_template_concept_labelled_with_other_parts_is_refused():
    """The list is also the CHECK. A drawer that ignored it and labelled a
    neuron with parts neither the list nor the material names has drawn
    something nobody can vouch for."""
    spec = spec_with(4)
    found = await resolve(
        Spec(concept_name="Neuron"),
        draw_one=drawer((spec, {"slots": identity(spec)},
                         ["golgi", "lysosome", "centriole", "vacuole"])),
        solve=solver(identity(spec)), material="")
    assert found.substituted
    assert found.reason == diagrams.UNGROUNDED


@pytest.mark.anyio
async def test_the_course_may_call_a_templates_part_something_else():
    """Guidance, not an order: where the material names the part, the
    course's word is grounded by the material."""
    spec = spec_with(4)
    found = await resolve(
        Spec(concept_name="Neuron"),
        draw_one=drawer((spec, {"slots": identity(spec)},
                         ["dendrite", "soma", "axon", "synaptic bouton"])),
        solve=solver(identity(spec)),
        material="The soma integrates input. Each synaptic bouton releases transmitter.")
    assert found.generated, found.reason


# ── step 2 + 3: drawn, then verified ────────────────────────────────────────


@pytest.mark.anyio
async def test_a_verified_drawing_is_served():
    found = await resolve(
        draw_one=drawer((GOOD_SPEC, KEY, CHIPS)),
        solve=solver({"s1": 0, "s2": 1, "s3": 2}),
    )
    assert found.generated
    assert found.payload["drawn_by"] == drawing.AI
    assert found.payload["chips"] == CHIPS


@pytest.mark.anyio
async def test_a_generated_item_says_who_drew_it():
    """§4.16: a student should always know which diagrams came from their
    course and which came from us."""
    found = await resolve(draw_one=drawer((GOOD_SPEC, KEY, CHIPS)),
                          solve=solver({"s1": 0, "s2": 1, "s3": 2}))
    assert found.payload["drawn_by"] == "ai"


@pytest.mark.anyio
async def test_the_payload_carries_the_spec_never_svg():
    """The security argument for this whole type: typed data our renderer
    draws, never markup anything could execute."""
    found = await resolve(draw_one=drawer((GOOD_SPEC, KEY, CHIPS)),
                          solve=solver({"s1": 0, "s2": 1, "s3": 2}))
    assert found.payload["diagram"]["kind"] == "generated"
    assert found.payload["diagram"]["spec"]["shapes"][0]["kind"] == "ellipse"


@pytest.mark.anyio
async def test_a_diagram_the_solver_cannot_label_is_refused():
    """If a solver with only the drawing cannot place the chips, a student
    cannot either — the item is unanswerable rather than hard, and the
    student has no way to tell the difference."""
    found = await resolve(
        draw_one=drawer((GOOD_SPEC, KEY, CHIPS), (GOOD_SPEC, KEY, CHIPS)),
        solve=solver({"s1": 1, "s2": 0, "s3": 2}),
    )
    assert found.substituted
    assert found.reason == diagrams.BLIND_SOLVE


@pytest.mark.anyio
async def test_an_unavailable_solver_is_not_a_pass():
    """Fail-closed, the same rule A124 uses on a check item's key."""
    found = await resolve(
        draw_one=drawer((GOOD_SPEC, KEY, CHIPS), (GOOD_SPEC, KEY, CHIPS)),
        solve=solver(None),
    )
    assert found.substituted
    assert found.reason == diagrams.BLIND_SOLVE


@pytest.mark.anyio
async def test_labels_the_material_never_taught_are_refused():
    """A part that is correct but was never taught is not a fair thing to
    ask."""
    found = await resolve(
        draw_one=drawer((GOOD_SPEC, KEY, ["golgi", "lysosome", "centriole"])),
        solve=solver({"s1": 0, "s2": 1, "s3": 2}),
        material="The nucleus holds the DNA.",
    )
    assert found.substituted
    assert found.reason == diagrams.UNGROUNDED


@pytest.mark.anyio
async def test_a_drawing_that_never_came_back_is_refused():
    found = await resolve(draw_one=drawer(None, None), solve=solver(None))
    assert found.substituted


# ── one regeneration, and only for a fixable fault ──────────────────────────


@pytest.mark.anyio
async def test_a_failed_drawing_is_redrawn_once_and_told_why():
    """A model asked again with the same prompt returns the same diagram.
    Telling it the reason is the point of allowing a retry at all."""
    draw_one = drawer((GOOD_SPEC, KEY, CHIPS), (GOOD_SPEC, KEY, CHIPS))
    await resolve(draw_one=draw_one, solve=solver({"s1": 1, "s2": 0, "s3": 2}))
    assert len(draw_one.calls) == 2
    assert draw_one.calls[0] is None
    assert "could not place" in (draw_one.calls[1] or "")


@pytest.mark.anyio
async def test_the_second_drawing_can_still_succeed():
    draw_one = drawer((GOOD_SPEC, KEY, ["x", "y", "z"]),
                      (GOOD_SPEC, KEY, CHIPS))

    async def solve(spec, chips):
        return {"s1": 0, "s2": 1, "s3": 2} if chips == CHIPS else None

    found = await resolve(draw_one=draw_one, solve=solve)
    assert found.generated


@pytest.mark.anyio
async def test_an_ungrounded_drawing_is_not_redrawn():
    """Asking again produces the same parts with the same gap — the material
    does not discuss them, and a second call buys nothing."""
    draw_one = drawer((GOOD_SPEC, KEY, ["golgi", "lysosome", "centriole"]),
                      (GOOD_SPEC, KEY, CHIPS))
    await resolve(draw_one=draw_one, solve=solver({"s1": 0, "s2": 1, "s3": 2}),
                  material="The nucleus holds the DNA.")
    assert len(draw_one.calls) == 1


@pytest.mark.anyio
async def test_there_is_never_a_third_attempt():
    """A third call on a model that has drawn two bad diagrams is paying
    twice for the same answer."""
    draw_one = drawer(*[(GOOD_SPEC, KEY, CHIPS)] * 5)
    await resolve(draw_one=draw_one, solve=solver({"s1": 1, "s2": 0, "s3": 2}))
    assert len(draw_one.calls) == 2


# ── a drawing the renderer cannot use is redrawn, not served ────────────────


def _crowded() -> dict:
    """Two pins on top of each other on a phone."""
    spec = spec_with(3)
    spec["slots"][1] = {**spec["slots"][1], "x": spec["slots"][0]["x"] + 30.0}
    return spec


def _shapeless() -> dict:
    """Parses, and draws nothing: its only shape has no size."""
    return {**GOOD_SPEC, "shapes": [
        {"id": "body", "kind": "rect", "geometry": [10, 10, 0, 0],
         "fill_token": "panel", "stroke_token": "ink"}]}


def _invisible() -> dict:
    return {**GOOD_SPEC, "shapes": [
        {"id": "body", "kind": "ellipse", "geometry": [200, 150, 160, 110],
         "fill_token": "none", "stroke_token": "none"}]}


def _ribbon() -> dict:
    return {**GOOD_SPEC, "viewbox": [900.0, 120.0]}


@pytest.mark.anyio
@pytest.mark.parametrize("bad, said", [
    (_crowded, "too close"),
    (_shapeless, "has no size"),
    (_invisible, "no fill and no stroke"),
    (_ribbon, "viewbox"),
], ids=["crowded pins", "shapeless", "invisible", "ribbon"])
async def test_a_drawing_that_cannot_be_shown_is_redrawn_and_told_why(bad, said):
    """These used to be found one stage later, by the item check, where
    nothing redraws: the item was dropped as a bad shape and the slot left
    empty. Caught here, the drawer is told the fault and the second drawing
    is the one served. And a blind solve is not paid for on the first."""
    solved = []

    async def solve(spec, chips):
        solved.append(spec)
        return KEY["slots"]

    draw_one = drawer((bad(), KEY, CHIPS), (GOOD_SPEC, KEY, CHIPS))
    found = await resolve(draw_one=draw_one, solve=solve)
    assert found.generated, found.reason
    assert found.payload["diagram"]["spec"] == GOOD_SPEC
    assert said in (draw_one.calls[1] or "")
    assert solved == [GOOD_SPEC]


@pytest.mark.anyio
@pytest.mark.parametrize("bad", [_crowded, _shapeless, _invisible, _ribbon])
async def test_a_drawing_that_can_never_be_shown_takes_another_type(bad):
    found = await resolve(draw_one=drawer((bad(), KEY, CHIPS), (bad(), KEY, CHIPS)),
                          solve=solver(KEY["slots"]))
    assert found.substituted
    assert found.reason == diagrams.GEOMETRY


@pytest.mark.anyio
async def test_whatever_is_served_passes_the_types_own_validator():
    """The property the session relies on: a `Drawn` with a payload is an
    item `checking.check` will not drop as a bad shape."""
    from services.quiz_v2 import types

    found = await resolve(draw_one=drawer((GOOD_SPEC, KEY, CHIPS)),
                          solve=solver(KEY["slots"]))
    types.validate_item("label", {
        **found.payload,
        "concept": {"id": "n1", "name": "enzyme kinetics"},
        "source": {"kind": "general"},
    }, found.key)


# ── step 4: give up by substituting the type ────────────────────────────────


def test_a_refused_diagram_substitutes_a_type_the_student_chose():
    """§16.4: the type picker is a hard constraint on the set. Quietly
    adding a type they turned off would make their choice meaningless."""
    replacement, note = drawing.substituted_spec(
        Spec(), selected=["label", "sequence", "mc"], material=None)
    assert replacement is not None
    assert replacement.type_key in ("sequence", "mc")
    assert replacement.substituted_from == "label"
    assert "Label" in note


def test_the_slot_is_dropped_when_nothing_they_chose_fits():
    """Rather than serving filler they refused."""
    replacement, note = drawing.substituted_spec(
        Spec(), selected=["label"], material=None)
    assert replacement is None
    assert note


def test_the_note_tells_the_student_what_happened():
    """"A question was replaced" with no reason reads as a bug."""
    _replacement, note = drawing.substituted_spec(
        Spec(), selected=["label", "mc"], material=None)
    assert "Label" in note and "instead" in note


def test_the_substitution_note_does_not_blame_the_model():
    """Our problem, not something to explain to a student mid-quiz."""
    note = diagrams.substitution_note("the nephron")
    assert "the nephron" in note
    assert "model" not in note.lower() and "ai" not in note.lower().split()


# ── the whole plan ──────────────────────────────────────────────────────────


@pytest.mark.anyio
async def test_only_label_slots_are_drawn():
    specs = [Spec(position=1, type_key="mc"), Spec(position=2),
             Spec(position=3, type_key="short")]
    out = await drawing.resolve_all(
        specs, {}, draw_one=drawer((GOOD_SPEC, KEY, CHIPS)),
        solve_blind=solver({"s1": 0, "s2": 1, "s3": 2}),
        material_for=lambda _s, _src: MATERIAL,
    )
    assert set(out) == {2}


@pytest.mark.anyio
async def test_a_plan_with_no_label_slots_calls_nothing():
    draw_one = drawer((GOOD_SPEC, KEY, CHIPS))
    out = await drawing.resolve_all(
        [Spec(type_key="mc")], {}, draw_one=draw_one,
        solve_blind=solver(None), material_for=None)
    assert out == {}
    assert draw_one.calls == []


@pytest.mark.anyio
async def test_a_slot_whose_drawing_raised_is_substituted_not_lost():
    """A session that silently serves eleven items when the student asked
    for twelve has no way to say why."""
    async def explode(spec, *, material="", parts=None, retry_reason=None):
        raise RuntimeError("provider down")

    out = await drawing.resolve_all(
        [Spec(position=4)], {}, draw_one=explode,
        solve_blind=solver(None), material_for=None)
    assert out[4].substituted


@pytest.mark.anyio
async def test_two_concepts_are_both_drawn():
    """One a template names and one it does not: the same stage, and a
    drawn item for each."""
    heart = diagram_templates.match("the heart")
    specs = [Spec(position=1),
             Spec(position=2, concept_node_id="n2", concept_name="the heart")]

    async def draw_one(spec, *, material="", parts=None, retry_reason=None):
        return drawn_for(heart) if parts else (GOOD_SPEC, KEY, CHIPS)

    async def solve(spec, chips):
        return identity(spec)

    out = await drawing.resolve_all(
        specs, {}, draw_one=draw_one, solve_blind=solve,
        material_for=lambda _s, _src: MATERIAL,
    )
    assert set(out) == {1, 2}
    assert out[1].generated and out[2].generated
    assert out[2].payload["chips"] == list(heart.parts)


@pytest.mark.anyio
async def test_a_concept_gets_one_diagram_however_many_slots_ask():
    """The planner plans three `label` slots on one concept without a
    second thought. Three drawings of one structure name the same parts:
    one question asked three times, and two draws and two solves paid for
    it. The first slot is drawn; the others take another type."""
    specs = [Spec(position=3), Spec(position=1), Spec(position=5)]
    draw_one = drawer(*[(GOOD_SPEC, KEY, CHIPS)] * 3)
    out = await drawing.resolve_all(
        specs, {}, draw_one=draw_one, solve_blind=solver(KEY["slots"]),
        material_for=lambda _s, _src: MATERIAL,
    )
    assert draw_one.calls == [None]
    assert out[1].generated
    assert out[3].substituted and out[3].reason == diagrams.ONE_PER_CONCEPT
    assert out[5].substituted and out[5].reason == diagrams.ONE_PER_CONCEPT


@pytest.mark.anyio
async def test_a_concept_whose_drawing_failed_is_not_drawn_again_for_its_other_slots():
    draw_one = drawer(None, None, (GOOD_SPEC, KEY, CHIPS))
    out = await drawing.resolve_all(
        [Spec(position=1), Spec(position=2)], {}, draw_one=draw_one,
        solve_blind=solver(KEY["slots"]), material_for=None)
    assert len(draw_one.calls) == 2  # the first slot's draw and its one redraw
    assert out[1].substituted and out[2].substituted


# ── the generated payload ───────────────────────────────────────────────────


def test_the_generated_payload_asks_the_student_to_label_the_concept():
    payload = drawing.generated_payload(
        Spec(concept_name="the nephron"), GOOD_SPEC, CHIPS)
    assert payload["prompt"] == "Label the parts of the nephron."


def test_the_generated_payload_carries_the_slots_without_their_answers():
    """`as_payload` strips them, and this keeps them stripped: a payload is
    served to the student."""
    payload = drawing.generated_payload(Spec(), GOOD_SPEC, CHIPS)
    assert all("answer" not in slot for slot in payload["slots"])
    assert [s["id"] for s in payload["slots"]] == ["s1", "s2", "s3"]


def test_a_spec_replace_keeps_the_position():
    """`substituted_spec` rewrites the type in place; the planner's order is
    the served order."""
    replacement, _note = drawing.substituted_spec(
        replace(Spec(), position=9), selected=["label", "mc"], material=None)
    assert replacement.position == 9


# ── the whole path, through the real agents ─────────────────────────────────


@pytest.mark.anyio
async def test_the_real_wiring_produces_a_valid_label_item(monkeypatch):
    """The one test that runs the REAL closures, the REAL agents (on the
    function-mode seam) and the REAL type model together.

    Every other test here injects the two model calls, which is what makes
    them fast and total — and also what makes them blind to the wiring. The
    agent's output shape not matching its own function-mode handler is
    exactly the kind of bug that passes every unit test and fails the first
    time a student asks for a label question.
    """
    import importlib

    import agents._providers as providers
    from services.quiz_v2 import wire
    from services.quiz_v2.types import label

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    monkeypatch.setattr(providers, "_FROZEN_MODE", None, raising=False)
    # The env var alone is not enough: `_providers` imports the named module
    # to register its handlers, and a module import is CACHED. Any earlier
    # test that called `clear_function_handlers()` leaves the registry empty,
    # and re-importing a module Python already has registers nothing —
    # a failure that depends on which tests ran first.
    handlers = importlib.import_module("agents.function_handlers_e2e")
    if "quiz_v2_diagram" not in providers._FUNCTION_HANDLERS:
        importlib.reload(handlers)

    out = await drawing.resolve_all(
        [Spec()], {},
        draw_one=wire._draw_one("u1", "c1"),
        solve_blind=wire._solve_diagram("u1", "c1"),
        material_for=lambda _s, _src: (
            "Homologous pair, spindle fibre and centromere in meiosis."),
    )
    found = out[1]
    assert found.generated, f"refused: {found.reason}"
    assert found.payload["drawn_by"] == "ai"

    # The payload the student would be served must satisfy the type's own
    # model — schema and geometry, §4.16 steps 1 and 2.
    payload = {**found.payload,
               "concept": {"id": "n1", "name": "Meiosis"},
               "source": {"kind": "general"}}
    label.validate_item(
        label.Payload.model_validate(payload),
        label.Key.model_validate(found.key),
    )


@pytest.fixture
def function_mode(monkeypatch):
    """Function mode with the E2E handlers registered, whatever ran first
    (see the fixture of the same name in `test_quiz_v2_writer.py`)."""
    import importlib

    import agents._providers as providers

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    monkeypatch.setattr(providers, "_FROZEN_MODE", None, raising=False)
    handlers = importlib.import_module("agents.function_handlers_e2e")
    if "quiz_v2_diagram" not in providers._FUNCTION_HANDLERS:
        importlib.reload(handlers)
    return handlers


async def _scripted(name: str):
    """One label slot on `name`, through the real closures on the
    function-mode seam, with no material: what the Playwright lane runs."""
    from services.quiz_v2 import wire

    out = await drawing.resolve_all(
        [Spec(concept_name=name)], {},
        draw_one=wire._draw_one("u1", "c1"),
        solve_blind=wire._solve_diagram("u1", "c1"),
        material_for=lambda _s, _src: "",
    )
    return out[1]


@pytest.mark.anyio
async def test_the_scripted_cell_membrane_is_a_drawn_figure_whose_parts_agree(function_mode):
    """The Playwright lane's `label` question (the rich seed's "Cell
    Membrane"): a figure with shapes, four slots, the four chips in slot
    order, and the key that says so. `frontend/e2e/support/quizV2Answers.ts`
    places chip i in slot s(i+1) for a right answer."""
    from services.quiz_v2 import types

    found = await _scripted("Cell Membrane")
    assert found.generated, f"refused: {found.reason}"
    payload = found.payload
    assert payload["prompt"] == "Label the parts of Cell Membrane."
    assert payload["diagram"]["kind"] == "generated"
    served, scripted = payload["diagram"]["spec"], function_mode.E2E_QUIZ_V2_MEMBRANE
    assert served["viewbox"] == scripted["viewbox"]
    # The scripted figure, shape for shape; only the ids are renumbered.
    assert [{**shape, "id": ""} for shape in served["shapes"]] == [
        {**shape, "id": ""} for shape in scripted["shapes"]]
    assert len(served["shapes"]) > 20
    assert [shape["id"] for shape in served["shapes"]] == [
        f"a{n}" for n in range(1, len(served["shapes"]) + 1)]
    # Each pin points at the shape that is its part: a head, a pair of
    # tails, a half of the channel, the cholesterol.
    kinds = {shape["id"]: shape["kind"] for shape in served["shapes"]}
    assert [kinds[slot["anchor_shape_id"]] for slot in served["slots"]] == [
        "ellipse", "path", "path", "polygon"]
    assert [s["id"] for s in payload["slots"]] == ["s1", "s2", "s3", "s4"]
    assert payload["chips"] == ["Phospholipid head", "Hydrophobic tail",
                                "Channel protein", "Cholesterol"]
    assert found.key == {"slots": {"s1": 0, "s2": 1, "s3": 2, "s4": 3}}
    # No slot carries its answer to the student.
    assert all("answer" not in slot for slot in payload["diagram"]["spec"]["slots"])
    types.validate_item("label", {
        **payload, "concept": {"id": "n1", "name": "Cell Membrane"},
        "source": {"kind": "general"}}, found.key)


@pytest.mark.anyio
@pytest.mark.parametrize("template", diagram_templates.TEMPLATES, ids=lambda t: t.id)
async def test_every_template_concept_is_drawn_on_the_scripted_seam(template, function_mode):
    """Function mode walks the path real mode does, for any concept a
    template names: a drawn, checked diagram with one slot per part."""
    found = await _scripted(template.name)
    assert found.generated, f"refused: {found.reason}"
    assert found.payload["diagram"]["spec"]["shapes"]
    assert [chip.lower() for chip in found.payload["chips"]] == [
        part.lower() for part in template.parts]
    assert found.key["slots"] == {
        f"s{n + 1}": n for n in range(template.slot_count)}
