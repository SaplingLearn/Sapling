"""The 26 question types: their models, their validators and `answered`
(plan Phase 2 step 7; spec §4, §6.5 step 1, §9.2).

The table-driven tests run over every type, so a new one is covered the day
it is added. The per-type tests below them pin the rules that are specific to
one type and that a generic test could not see — the half-credit shapes, the
checks that refuse a degenerate item, and the places where the key must not
be reachable from the payload.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from services.quiz_v2 import catalog, types
from services.quiz_v2.types.base import ItemInvalid
from tests.quiz_v2_fixtures import ITEMS, item

ALL_TYPES = sorted(catalog.TYPE_KEYS)


# ── Every type, the same way ────────────────────────────────────────────────


def test_every_catalog_type_has_a_module():
    """`MODULE_NAMES` is the registry; `MODULES` is only what has been loaded
    so far, because the modules import on first use (78 Pydantic models is
    184 ms this package does not spend at boot for a flag that is off).

    The name map is checked against the catalog at import too — this asserts
    the same thing from the outside, and `load_all` proves every name
    actually resolves, which a map of strings alone cannot.
    """
    assert set(types.MODULE_NAMES) == set(catalog.TYPE_KEYS)
    assert set(types.load_all()) == set(catalog.TYPE_KEYS)


def test_a_type_is_not_imported_until_it_is_needed():
    """The point of the lazy registry. Reloaded so the assertion is about a
    fresh import rather than whatever another test happened to load."""
    import importlib

    fresh = importlib.reload(types)
    assert fresh.MODULES == {}
    fresh.module_for("mc")
    assert set(fresh.MODULES) == {"mc"}
    fresh.load_all()  # leave the registry whole for every other test


def test_every_type_has_a_fixture():
    """A type with no example cannot be exercised by the grader tests, the
    evidence tests or the E2E handlers, so it is not really implemented."""
    assert set(ITEMS) == set(catalog.TYPE_KEYS)


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_every_module_exports_the_contract(type_key):
    module = types.module_for(type_key)
    assert module.KEY == type_key
    for name in ("Payload", "Key", "Answer", "validate_item", "answered"):
        assert hasattr(module, name), f"{type_key} is missing {name}"


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_the_fixture_item_validates(type_key):
    payload, key = item(type_key)
    types.validate_item(type_key, payload, key)


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_right_and_a_wrong_answer_both_parse(type_key):
    for which in ("right", "wrong"):
        types.parse_answer(type_key, ITEMS[type_key][which])


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_answered_is_true_for_an_answer_and_false_for_none(type_key):
    fixture = ITEMS[type_key]
    assert types.answered(type_key, fixture["right"]), f"{type_key}: a real answer"
    assert not types.answered(type_key, fixture["unanswered"]), f"{type_key}: an empty one"


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_an_unparseable_answer_is_not_answered_rather_than_crashing(type_key):
    """Check is enabled from this, and a client that sends nonsense must get
    a disabled button, not a 500."""
    assert not types.answered(type_key, {"nonsense": True})
    assert not types.answered(type_key, "not even an object")


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_an_unknown_field_is_refused_in_every_model(type_key):
    """extra="forbid" everywhere: a model that silently dropped a renamed key
    would turn a typo into a keyless item that marks everyone wrong."""
    payload, key = item(type_key)
    with pytest.raises(ItemInvalid):
        types.parse_payload(type_key, {**payload, "surprise": 1})
    with pytest.raises(ItemInvalid):
        types.parse_key(type_key, {**key, "surprise": 1})


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_the_payload_never_carries_the_key(type_key):
    """Learning-loop invariant 6: the payload is what the student sees before
    answering. A field named like a key in it would be served with the
    question. The split into two columns is the structural guarantee; this is
    the check that nobody reintroduces one by name."""
    payload_fields = set(types.module_for(type_key).Payload.model_fields)
    forbidden = {"correct", "answer", "accepted", "model_answer", "value",
                 "order", "pairs", "bucket_of", "spans", "sequence", "slots_key"}
    # `slots` on `label` is the drop-target geometry, not the mapping; the
    # mapping is `Key.slots`. Everything else must be absent.
    assert not (payload_fields & forbidden), f"{type_key}: {payload_fields & forbidden}"


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_an_unknown_type_key_is_a_clean_error(type_key):
    with pytest.raises(types.UnknownType):
        types.module_for(type_key + "_nope")


# ── mc ──────────────────────────────────────────────────────────────────────


def test_mc_refuses_a_key_that_names_an_option_that_is_not_there():
    payload, _ = item("mc")
    with pytest.raises(ItemInvalid):
        types.validate_item("mc", payload, {"correct": [4]})


def test_mc_refuses_two_identical_options():
    payload, key = item("mc")
    with pytest.raises(ItemInvalid):
        types.validate_item("mc", {**payload, "options": ["A", "A", "B"]}, key)


def test_a_single_answer_mc_cannot_name_two_correct_options():
    payload, _ = item("mc")
    with pytest.raises(ItemInvalid):
        types.validate_item("mc", payload, {"correct": [0, 1]})


def test_a_multi_select_mc_cannot_mark_every_option_correct():
    """Every option correct makes the partial-credit formula degenerate, and
    it is not a question."""
    payload, _ = item("mc")
    multi = {**payload, "multi": True}
    with pytest.raises(ItemInvalid):
        types.validate_item("mc", multi, {"correct": [0, 1, 2, 3]})


def test_mc_selecting_one_box_is_enough_to_check_a_multi_select():
    """Spec §9.2: deciding HOW MANY to pick is part of the answer, so Check
    must not wait for a particular number."""
    assert types.answered("mc", {"selected": [0]})


# ── tf ──────────────────────────────────────────────────────────────────────


def test_tf_has_no_default_value_so_an_unanswered_item_is_not_false():
    """A defaulted False would submit "false" for a student who answered
    nothing, and score half of them correct by accident."""
    assert types.parse_answer("tf", {}).value is None
    assert not types.answered("tf", {})


def test_tf_refuses_a_statement_that_is_a_question():
    payload, key = item("tf")
    with pytest.raises(ItemInvalid):
        types.validate_item("tf", {**payload, "statement": "Is this true?"}, key)


# ── fill ────────────────────────────────────────────────────────────────────


def test_fill_refuses_a_blank_with_no_key():
    payload, _ = item("fill")
    with pytest.raises(ItemInvalid):
        types.validate_item("fill", payload, {"blanks": {"phase": {"accepted": ["x"]}}})


def test_fill_refuses_a_key_for_a_blank_that_is_not_shown():
    payload, key = item("fill")
    extra = {"blanks": {**key["blanks"], "ghost": {"accepted": ["x"]}}}
    with pytest.raises(ItemInvalid):
        types.validate_item("fill", payload, extra)


def test_fill_refuses_a_sentence_that_is_only_blanks():
    _, key = item("fill")
    payload = {
        "prompt": "Fill it in.",
        "concept": {"name": "Meiosis"},
        "source": {"kind": "general"},
        "segments": [{"blank": "phase"}, {"blank": "structure"}],
    }
    with pytest.raises(ItemInvalid):
        types.validate_item("fill", payload, key)


def test_fill_refuses_a_blank_that_accepts_nothing():
    with pytest.raises(ValidationError):
        types.module_for("fill").BlankKey.model_validate({})


def test_one_filled_gap_is_enough_to_check():
    assert types.answered("fill", {"blanks": {"phase": "prophase I", "structure": ""}})


# ── why ─────────────────────────────────────────────────────────────────────


def test_why_needs_both_halves_before_check():
    """Checking with only the answer picked would score the reason wrong for
    a student who had not answered it yet."""
    assert not types.answered("why", {"answer": 0, "reason": None})
    assert not types.answered("why", {"answer": None, "reason": 0})
    assert types.answered("why", {"answer": 0, "reason": 0})


# ── passage ─────────────────────────────────────────────────────────────────


def test_passage_refuses_a_text_outside_the_word_band():
    payload, key = item("passage")
    short = {**payload, "sentences": payload["sentences"][:3]}
    with pytest.raises(ItemInvalid):
        types.validate_item("passage", short, key)


def test_passage_refuses_a_best_sentence_that_is_also_a_half_credit_one():
    payload, _ = item("passage")
    key = {"parts": [{"correct": 0}, {"sentence": 3, "also_accept": [3]}]}
    with pytest.raises(ItemInvalid):
        types.validate_item("passage", payload, key)


def test_passage_refuses_a_choice_key_on_an_evidence_part():
    payload, _ = item("passage")
    with pytest.raises(ItemInvalid):
        types.validate_item("passage", payload, {"parts": [{"correct": 0}, {"correct": 1}]})


# ── connect ─────────────────────────────────────────────────────────────────


def test_connect_refuses_two_left_items_pointing_at_one_right_item():
    payload, _ = item("connect")
    with pytest.raises(ItemInvalid):
        types.validate_item("connect", payload, {"pairs": [0, 0, 1, 2]})


def test_connect_refuses_uneven_columns():
    payload, key = item("connect")
    with pytest.raises(ItemInvalid):
        types.validate_item("connect", {**payload, "right": payload["right"][:3]}, key)


# ── sort / sequence / build ─────────────────────────────────────────────────


def test_sort_refuses_an_empty_bucket():
    """An empty bucket is a free elimination and almost always a writer slip."""
    payload, _ = item("sort")
    with pytest.raises(ItemInvalid):
        types.validate_item("sort", payload, {"bucket_of": [0, 0, 0, 0, 0]})


def test_sequence_refuses_a_key_that_places_an_item_twice():
    payload, _ = item("sequence")
    with pytest.raises(ItemInvalid):
        types.validate_item("sequence", payload, {"order": [0, 0, 1, 2]})


def test_build_refuses_an_item_with_no_decoys():
    """Without a decoy the student can assemble by elimination."""
    payload, _ = item("build")
    with pytest.raises(ItemInvalid):
        types.validate_item("build", payload, {"sequence": [0, 1, 2, 3, 4]})


# ── highlight / position / sketch ───────────────────────────────────────────


def test_highlight_refuses_a_key_that_is_the_whole_text():
    payload, _ = item("highlight")
    with pytest.raises(ItemInvalid):
        types.validate_item("highlight", payload, {"spans": [0, 1, 2]})


def test_highlight_refuses_both_granularities_at_once():
    with pytest.raises(ItemInvalid):
        types.parse_payload("highlight", {
            "prompt": "Highlight it.",
            "concept": {"name": "Meiosis"},
            "source": {"kind": "material"},
            "sentences": ["a", "b"],
            "tokens": ["a", "b"],
        })


def test_position_refuses_a_scale_whose_ends_say_the_same_thing():
    payload, key = item("position")
    same = {**payload, "scale": {"min_label": "DNA", "max_label": "DNA"}}
    with pytest.raises(ItemInvalid):
        types.validate_item("position", same, key)


def test_sketch_refuses_key_points_that_are_not_left_to_right():
    payload, _ = item("sketch")
    key = {"points": [{"x": 0.9, "y": 0.5}, {"x": 0.1, "y": 1.0}], "shape": "curve"}
    with pytest.raises(ItemInvalid):
        types.validate_item("sketch", payload, key)


def test_sketch_needs_two_points_to_count_as_a_drawing():
    assert not types.answered("sketch", {"strokes": [[0.5, 0.5]]})
    assert types.answered("sketch", {"strokes": [[0.1, 0.1], [0.9, 0.9]]})


# ── label: the generated-diagram safety rules (spec §4.16) ──────────────────


GENERATED = {
    "kind": "generated",
    "spec": {
        "viewbox": [200.0, 200.0],
        "shapes": [
            {"id": "body", "kind": "ellipse", "geometry": [100.0, 100.0, 80.0, 60.0],
             "fill_token": "panel", "stroke_token": "ink"},
            {"id": "arm", "kind": "line", "geometry": [20.0, 20.0, 60.0, 60.0]},
        ],
        "slots": [
            {"id": "s1", "x": 40.0, "y": 30.0, "anchor_shape_id": "body"},
            {"id": "s2", "x": 160.0, "y": 30.0, "anchor_shape_id": "body"},
            {"id": "s3", "x": 100.0, "y": 140.0, "anchor_shape_id": "arm"},
        ],
    },
}


def _generated_payload(**overrides):
    payload, _ = item("label")
    return {**payload, "diagram": GENERATED, "drawn_by": "ai", **overrides}


def test_a_well_formed_generated_diagram_is_accepted():
    _, key = item("label")
    types.validate_item("label", _generated_payload(), key)


def test_a_generated_diagram_cannot_carry_raw_svg_or_html():
    """The renderer draws React SVG elements from typed data; a string with
    markup in it has nowhere to go, and the model must not be able to try."""
    with pytest.raises(ItemInvalid):
        types.parse_payload("label", _generated_payload(diagram={
            "kind": "generated",
            "spec": {**GENERATED["spec"], "shapes": [
                {"id": "x", "kind": "<script>alert(1)</script>", "geometry": [1.0]},
            ]},
        }))


def test_a_generated_shape_cannot_name_a_colour_outside_the_tokens():
    with pytest.raises(ItemInvalid):
        types.parse_payload("label", _generated_payload(diagram={
            "kind": "generated",
            "spec": {**GENERATED["spec"], "shapes": [
                {"id": "x", "kind": "rect", "geometry": [0.0, 0.0, 10.0, 10.0],
                 "fill_token": "url(https://example.com/x.png)"},
            ]},
        }))


@pytest.mark.parametrize("bad_path", ["M0 0 A 5 5 0 0 1 10 10", "M0,0 L10,10 z()"])
def test_a_generated_path_is_held_to_the_restricted_grammar(bad_path):
    with pytest.raises(ItemInvalid):
        types.parse_payload("label", _generated_payload(diagram={
            "kind": "generated",
            "spec": {**GENERATED["spec"], "shapes": [
                {"id": "x", "kind": "path", "d": bad_path},
            ]},
        }))


def test_a_slot_outside_the_viewbox_is_refused():
    _, key = item("label")
    spec = {**GENERATED["spec"], "slots": [
        {"id": "s1", "x": 400.0, "y": 30.0, "anchor_shape_id": "body"},
        {"id": "s2", "x": 160.0, "y": 30.0, "anchor_shape_id": "body"},
        {"id": "s3", "x": 100.0, "y": 140.0, "anchor_shape_id": "arm"},
    ]}
    with pytest.raises(ItemInvalid):
        types.validate_item(
            "label", _generated_payload(diagram={"kind": "generated", "spec": spec}), key
        )


def test_a_slot_anchored_to_no_shape_is_refused():
    _, key = item("label")
    spec = {**GENERATED["spec"], "slots": [
        {"id": "s1", "x": 40.0, "y": 30.0, "anchor_shape_id": "ghost"},
        {"id": "s2", "x": 160.0, "y": 30.0, "anchor_shape_id": "body"},
        {"id": "s3", "x": 100.0, "y": 140.0, "anchor_shape_id": "arm"},
    ]}
    with pytest.raises(ItemInvalid):
        types.validate_item(
            "label", _generated_payload(diagram={"kind": "generated", "spec": spec}), key
        )


def test_slots_too_close_together_are_refused():
    """Spec §4.16: two drop targets within 24 px of each other make the drag
    a coin toss rather than a question."""
    payload, key = item("label")
    crowded = {**payload, "slots": [
        {"id": "s1", "x": 40.0, "y": 30.0},
        {"id": "s2", "x": 45.0, "y": 32.0},
        {"id": "s3", "x": 100.0, "y": 140.0},
    ]}
    with pytest.raises(ItemInvalid):
        types.validate_item("label", crowded, key)


def _template_payload(**overrides):
    payload, _ = item("label")
    return {**payload, "diagram": {"kind": "template", "id": "cell_membrane"},
            "drawn_by": "library", **overrides}


def test_a_template_diagram_is_never_servable():
    """A template names a curated diagram and carries no shapes. Served, it
    was an empty box with numbered pins on it, so no new item may be one —
    whatever it says about who drew it."""
    _, key = item("label")
    for drawn_by in ("library", "ai"):
        with pytest.raises(ItemInvalid, match="no drawing"):
            types.validate_item("label", _template_payload(drawn_by=drawn_by), key)


def test_a_stored_template_row_still_parses():
    """Refused at the gate, not at the door: a row written before the
    templates stopped being served is still read and graded."""
    _, key = item("label")
    assert types.parse_payload("label", _template_payload()).diagram.kind == "template"
    assert types.parse_key("label", key).slots


def _with_shape(**shape):
    spec = {**GENERATED["spec"], "shapes": [
        {"id": "body", "kind": "ellipse", "geometry": [100.0, 100.0, 80.0, 60.0],
         "fill_token": "panel", "stroke_token": "ink", **shape},
        {"id": "arm", "kind": "line", "geometry": [20.0, 20.0, 60.0, 60.0]},
    ]}
    return _generated_payload(diagram={"kind": "generated", "spec": spec})


@pytest.mark.parametrize("shape, said", [
    ({"geometry": [100.0, 100.0, 80.0]}, "needs 4 numbers"),
    ({"geometry": [100.0, 100.0, 0.0, 60.0]}, "has no size"),
    ({"kind": "rect", "geometry": [10.0, 10.0, 50.0, -5.0]}, "has no size"),
    ({"kind": "line", "geometry": [5.0, 5.0, 5.0, 5.0]}, "has no length"),
    ({"kind": "polygon", "geometry": [0.0, 0.0, 10.0, 0.0]}, "needs 6 numbers"),
    ({"kind": "polygon", "geometry": [0.0, 0.0, 10.0, 0.0, 5.0, 9.0, 1.0]}, "odd number"),
    ({"kind": "path", "geometry": [], "d": "M10 10"}, "draws no line"),
    ({"kind": "path", "geometry": [], "d": "L10 10 L20 20"}, "draws no line"),
    ({"fill_token": "none", "stroke_token": "none"}, "no fill and no stroke"),
], ids=["too few numbers", "no width", "negative height", "no length",
        "two-point polygon", "odd polygon", "a path that only moves",
        "a path with no start", "invisible"])
def test_a_shape_the_renderer_cannot_draw_is_refused(shape, said):
    """Every shape in a served diagram is one the student sees. The
    frontend twin is `GeneratedDiagram.tsx::drawable`; a diagram whose
    shapes all fail it would be the empty box again."""
    _, key = item("label")
    with pytest.raises(ItemInvalid, match=said):
        types.validate_item("label", _with_shape(**shape), key)


def test_a_filled_shape_needs_no_stroke():
    _, key = item("label")
    types.validate_item(
        "label", _with_shape(fill_token="accent", stroke_token="none"), key)


@pytest.mark.parametrize("viewbox", [[200.0, 320.0], [900.0, 200.0]],
                         ids=["tall", "ribbon"])
def test_a_diagram_too_tall_or_too_flat_for_the_card_is_refused(viewbox):
    """The figure fills the width of its box. A tall one pushes the slots
    off a phone's screen; a ribbon leaves no room for its pins."""
    _, key = item("label")
    spec = {**GENERATED["spec"], "viewbox": viewbox}
    with pytest.raises(ItemInvalid, match="viewbox"):
        types.validate_item(
            "label", _generated_payload(diagram={"kind": "generated", "spec": spec}), key)


def test_pins_that_would_overlap_on_a_phone_are_refused():
    """A pin keeps its size while the figure is scaled, so the distance
    that matters is a share of the diagram's width: 30 units is plenty on a
    200-unit drawing and two pins on top of each other on an 800-unit one."""
    payload, key = item("label")
    slots = [
        {"id": "s1", "x": 100.0, "y": 100.0, "anchor_shape_id": "body"},
        {"id": "s2", "x": 130.0, "y": 100.0, "anchor_shape_id": "body"},
        {"id": "s3", "x": 100.0, "y": 180.0, "anchor_shape_id": "body"},
    ]

    def at(width, height):
        spec = {**GENERATED["spec"], "viewbox": [width, height], "slots": slots}
        return {**payload, "diagram": {"kind": "generated", "spec": spec},
                "slots": [{k: s[k] for k in ("id", "x", "y")} for s in slots],
                "drawn_by": "ai"}

    types.validate_item("label", at(200.0, 200.0), key)
    with pytest.raises(ItemInvalid, match="too close"):
        types.validate_item("label", at(800.0, 600.0), key)


def test_label_refuses_one_chip_answering_two_slots():
    payload, _ = item("label")
    with pytest.raises(ItemInvalid):
        types.validate_item("label", payload, {"slots": {"s1": 0, "s2": 0, "s3": 1}})


# ── calc / steps ────────────────────────────────────────────────────────────


def test_calc_refuses_a_key_unit_the_student_cannot_pick():
    payload, key = item("calc")
    with pytest.raises(ItemInvalid):
        types.validate_item("calc", payload, {**key, "unit": "parsecs"})


def test_calc_refuses_two_tolerance_rules_at_once():
    with pytest.raises(ValidationError):
        types.module_for("calc").Key.model_validate(
            {"value": 1.0, "tol_abs": 0.1, "tol_rel": 0.1}
        )


def test_calc_keeps_the_answer_as_text_so_the_parser_decides():
    """Parsing in the client would make two answers of one: "1 1/2" and 1.5
    have to be the same answer, and only the server's parser knows that."""
    assert types.parse_answer("calc", {"value": "1 1/2"}).value == "1 1/2"


def test_calc_can_be_checked_without_picking_a_unit():
    """Grading says "right number, wrong unit"; refusing to check until a
    unit is chosen would hide exactly that feedback."""
    assert types.answered("calc", {"value": "1.6"})


def test_steps_refuses_two_steps_that_ask_the_same_thing():
    payload, key = item("steps")
    same = {**payload, "steps": [
        {"label": "DNA per cell", "unit": "pg"},
        {"label": "DNA per cell", "unit": "pg"},
    ]}
    with pytest.raises(ItemInvalid):
        types.validate_item("steps", same, key)


def test_one_filled_step_is_enough_to_check():
    assert types.answered("steps", {"steps": ["3.2", ""]})


# ── scenario / explain / dialogue: the written types ────────────────────────


def test_a_scenario_needs_six_words_and_an_explain_needs_three():
    assert not types.answered("scenario", {"text": "it would be aneuploid"})
    assert types.answered("scenario", {"text": "the gametes would end up aneuploid because of this"})
    assert not types.answered("explain", {"text": "two words"})
    assert types.answered("explain", {"text": "meiosis one separates homologues"})


def test_a_long_paste_is_clipped_rather_than_refused():
    """Spec §17: the student sees a counter, not an error."""
    answer = types.parse_answer("explain", {"text": "x " * 3000})
    assert len(answer.text) == types.base.MAX_TEXT_CHARS


def test_a_dialogue_finishes_after_one_student_turn():
    assert not types.answered("dialogue", {"transcript": [
        {"speaker": "persona", "text": "Meiosis I splits the chromatids, right?"},
    ]})
    assert types.answered("dialogue", {"transcript": [
        {"speaker": "persona", "text": "Meiosis I splits the chromatids, right?"},
        {"speaker": "student", "text": "No, it separates the homologous pairs."},
    ]})


def test_a_rubric_cannot_have_two_criteria_with_one_id():
    payload, _ = item("explain")
    key = {
        "model_answer": "x",
        "rubric": [
            {"id": "c1", "criterion": "a", "weight": 0.5},
            {"id": "c1", "criterion": "b", "weight": 0.5},
        ],
    }
    with pytest.raises(ItemInvalid):
        types.validate_item("explain", payload, key)


# ── the shared payload fields ───────────────────────────────────────────────


def test_a_group_member_cannot_sit_past_the_end_of_its_group():
    with pytest.raises(ValidationError):
        types.base.Group.model_validate(
            {"id": "g1", "stem": "An experiment.", "position": 3, "of": 2}
        )


def test_media_must_carry_alt_text():
    """A figure a screen reader cannot describe is not an accessible
    question (spec §17)."""
    with pytest.raises(ValidationError):
        types.base.Media.model_validate({"kind": "image", "url": "/x.png", "alt": ""})


def test_a_source_kind_outside_the_three_is_refused():
    """Spec §6.2: the chip says material, syllabus or general practice, and
    `kind` is what was ACTUALLY used. A fourth value would be a chip nobody
    can render honestly."""
    with pytest.raises(ValidationError):
        types.base.Source.model_validate({"kind": "invented"})
