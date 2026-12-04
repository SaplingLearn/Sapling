"""Where a `label` item's diagram comes from (spec §4.16, steps 1–4).

The rule these tests exist to hold is that **a diagram nobody checked is
never served**. A diagram is the one thing in a quiz a student cannot argue
with: a wrong sentence invites a second look, a wrong drawing just looks
authoritative, and a student who cannot place a chip reads it as their own
gap rather than ours.

So: the curated template wins when there is one, a drawn diagram serves only
after an independent solver places every chip from the drawing alone, and a
diagram that cannot be verified takes its slot's TYPE with it rather than
being drawn and hoped for.
"""
from __future__ import annotations

from dataclasses import dataclass, replace

import pytest

from services.quiz_v2 import diagram_templates, diagrams, drawing


@dataclass(frozen=True)
class Spec:
    position: int = 1
    concept_node_id: str = "n1"
    #: Deliberately a concept NO curated template matches, so these tests
    #: exercise the drawing path. The template path names its own concepts.
    concept_name: str = "enzyme kinetics"
    type_key: str = "label"
    difficulty: str = "medium"
    sections: tuple = ()
    substituted_from: str | None = None
    substitution_reason: str = ""


GOOD_SPEC = {
    "viewbox": [200.0, 200.0],
    "shapes": [{"id": "body", "kind": "ellipse", "geometry": [100, 100, 80, 60],
                "fill_token": "panel", "stroke_token": "ink"}],
    "slots": [
        {"id": "s1", "x": 20.0, "y": 20.0, "anchor_shape_id": "body"},
        {"id": "s2", "x": 180.0, "y": 20.0, "anchor_shape_id": "body"},
        {"id": "s3", "x": 100.0, "y": 180.0, "anchor_shape_id": "body"},
    ],
}
CHIPS = ["nucleus", "membrane", "mitochondrion"]
KEY = {"slots": {"s1": 0, "s2": 1, "s3": 2}}
MATERIAL = "The nucleus holds the DNA. The membrane surrounds the cell. The mitochondrion makes ATP."


def drawer(*results):
    """A drawing agent that returns each result in turn."""
    calls = []
    queue = list(results)

    async def draw_one(spec, *, material="", retry_reason=None):
        calls.append(retry_reason)
        return queue.pop(0) if queue else None

    draw_one.calls = calls
    return draw_one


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


# ── step 1: the curated template wins ───────────────────────────────────────


@pytest.mark.anyio
async def test_a_matching_template_is_used_and_nothing_is_drawn():
    """Drawn by a person, correct, and free. Paying a model to redraw the
    animal cell would be worse in all three ways."""
    draw_one = drawer(("never", {}, []))
    found = await resolve(Spec(concept_name="animal cell structure"),
                          draw_one=draw_one, solve=solver(None))
    assert found.template is not None
    assert draw_one.calls == []


@pytest.mark.anyio
async def test_a_template_slot_needs_no_blind_solve():
    """The solve checks a diagram WE generated. A curated one was checked by
    the person who drew it, and the writer's labels still face §6.5."""
    found = await resolve(Spec(concept_name="the heart"),
                          draw_one=drawer(), solve=solver(None))
    assert found.template is not None
    assert not found.substituted


def test_the_brief_names_every_slot_in_order():
    """A label whose chips and slots disagree is an item whose key is wrong
    in a way no validator can see: both halves parse, they just mean
    different things."""
    template = diagram_templates.match("animal cell")
    brief = drawing.template_brief(template)
    for slot_id, _x, _y in template.slots:
        assert slot_id in brief
    assert "in that slot order" in brief


def test_the_brief_forbids_moving_the_slots():
    brief = drawing.template_brief(diagram_templates.match("the heart"))
    assert "Do not invent slots, move them, or change their ids" in brief


# ── the template's geometry is the server's, not the writer's ───────────────


def template_payload(**overrides):
    base = {"prompt": "Label the cell.", "chips": list(CHIPS)}
    base.update(overrides)
    return base


def test_a_writer_that_moved_a_slot_changes_nothing():
    """Same rule as the concept and the source in `writing._candidate`: the
    model fills labels, it does not place them."""
    template = diagram_templates.match("animal cell")
    chips = ["a"] * template.slot_count
    payload, _key = drawing.apply_template(
        template_payload(chips=chips,
                         slots=[{"id": "moved", "x": 0.0, "y": 0.0}]),
        {}, template,
    )
    assert [s["id"] for s in payload["slots"]] == [s[0] for s in template.slots]


def test_a_writer_cannot_claim_a_curated_diagram_was_ai_drawn():
    """The student is always told which diagrams came from their course."""
    template = diagram_templates.match("animal cell")
    payload, _key = drawing.apply_template(
        template_payload(chips=["a"] * template.slot_count, drawn_by="ai"),
        {}, template,
    )
    assert payload["drawn_by"] == drawing.LIBRARY


def test_a_writer_cannot_point_the_item_at_another_template():
    template = diagram_templates.match("animal cell")
    payload, _key = drawing.apply_template(
        template_payload(chips=["a"] * template.slot_count,
                         diagram={"kind": "template", "id": "the_heart"}),
        {}, template,
    )
    assert payload["diagram"] == {"kind": "template", "id": template.id}


def test_the_key_is_rebuilt_from_chip_order_not_trusted():
    """The brief asked for one chip per slot in slot order, so a writer that
    filled the labels right and the key wrong still makes a correct item."""
    template = diagram_templates.match("animal cell")
    chips = [f"c{i}" for i in range(template.slot_count)]
    _payload, key = drawing.apply_template(
        template_payload(chips=chips), {"slots": {"nonsense": 7}}, template)
    assert key["slots"] == {
        slot_id: i for i, (slot_id, _x, _y) in enumerate(template.slots)
    }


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
    async def explode(spec, *, material="", retry_reason=None):
        raise RuntimeError("provider down")

    out = await drawing.resolve_all(
        [Spec(position=4)], {}, draw_one=explode,
        solve_blind=solver(None), material_for=None)
    assert out[4].substituted


@pytest.mark.anyio
async def test_two_label_slots_both_resolve():
    specs = [Spec(position=1), Spec(position=2, concept_name="the heart")]  # drawn, template
    out = await drawing.resolve_all(
        specs, {}, draw_one=drawer((GOOD_SPEC, KEY, CHIPS)),
        solve_blind=solver({"s1": 0, "s2": 1, "s3": 2}),
        material_for=lambda _s, _src: MATERIAL,
    )
    assert set(out) == {1, 2}
    # One of each path in one plan: slot 1 has no template and is drawn,
    # slot 2 is the curated heart.
    assert out[1].generated
    assert out[2].template is not None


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
