"""The shapes the writer is told to produce (spec §6.4).

Every one of these is a bug found by running generation against a real
model, and every one of them made the quiz UNUSABLE rather than merely
worse: the writer produced keys that could not parse, checking dropped the
whole batch, and the student got "Not enough questions for that mix" every
single time.

The shape hint is the only description of a key the model ever sees. One
wrong word in it is twenty-six types unable to generate, so each of these
pins a specific way the hint used to lie.
"""
from __future__ import annotations

import pytest

from services.quiz_v2 import types
from services.quiz_v2.catalog import TYPE_KEYS
from services.quiz_v2.types.base import as_misconception_key


# ── the hint must not lie about a type ──────────────────────────────────────


@pytest.mark.parametrize("type_key", sorted(TYPE_KEYS))
def test_no_shape_describes_an_optional_string_as_an_object(type_key):
    """`str | None` is `anyOf: [string, null]` with no top-level `type`.

    Reading `type` alone fell through to the `$ref` default and printed
    `object`, so the model sent `{...}` where a string was required and
    EVERY key it wrote was rejected. Every key in §4 has at least one
    optional string, so this one word broke all 26 types at once.
    """
    assert "misconception: string?" in types.key_shape(type_key)


@pytest.mark.parametrize("type_key", sorted(TYPE_KEYS))
def test_no_shape_leaves_a_bare_class_name_for_the_model_to_guess(type_key):
    """`rubric: Criterion[]` names a type the model has never seen, so it
    invents one and the key comes back missing required fields."""
    for shape in (types.key_shape(type_key), types.payload_shape(type_key)):
        for word in shape.replace("{", " ").replace("}", " ").replace(",", " ").split():
            # A capitalised bare word is an unexpanded model name.
            assert not (word[:1].isupper() and word.rstrip("[]?").isalpha()), shape


def test_a_dict_field_says_what_goes_inside_it():
    """`fill`'s blanks are `dict[str, BlankKey]`. Rendered bare as "object"
    the writer had nothing to go on, and every fill key came back
    unparseable."""
    shape = types.key_shape("fill")
    assert "{<id>:" in shape
    assert "accepted" in shape


def test_a_nested_model_is_spelled_out():
    shape = types.key_shape("explain")
    assert "criterion" in shape and "weight" in shape


def test_the_shape_stays_bounded():
    """The brief is repeated once per slot, so an unbounded expansion would
    become most of the prompt."""
    for type_key in TYPE_KEYS:
        assert len(types.payload_shape(type_key)) < 1200, type_key


# ── a misconception is a key, not a sentence ────────────────────────────────


def test_a_sentence_becomes_a_key_rather_than_failing_the_item():
    # The store only files identifier-shaped keys, and a model told only
    # "string" reasonably writes prose. Losing the whole question over an
    # optional §5.5 diagnosis field is the worse trade.
    assert as_misconception_key("Students confuse meiosis I and II") == (
        "students_confuse_meiosis_i_and_ii"
    )


def test_a_key_the_model_got_right_is_left_alone():
    assert as_misconception_key("confuses_meiosis_i_and_ii") == "confuses_meiosis_i_and_ii"


def test_a_long_sentence_is_clipped_not_refused():
    from services.quiz_v2.types.base import MAX_MISCONCEPTION_CHARS

    out = as_misconception_key("word " * 200)
    assert out is not None and len(out) <= MAX_MISCONCEPTION_CHARS
    assert not out.endswith("_")


def test_nothing_key_like_becomes_none():
    # Which is exactly what "no misconception named" already means.
    assert as_misconception_key("   ") is None
    assert as_misconception_key("!!!") is None


def test_a_real_key_survives_a_round_trip_through_the_store_rule():
    from learning.misconceptions import is_key

    assert is_key(as_misconception_key("Thinks recursion needs a loop"))


def test_a_prose_misconception_does_not_fail_a_key():
    """Normalised on the way IN, so no type can be broken by it — the
    `tf` key that was dropped for a 121-character misconception now parses
    and simply carries a shorter key."""
    key = types.parse_key("tf", {"value": True,
                                 "misconception": "Students think recursion always needs a base case check first"})
    assert key.value is True
    assert key.misconception == "students_think_recursion_always_needs_a_base_case_check_first"


def test_the_same_normalisation_reaches_every_type():
    """It lives on BaseKey, which all 26 inherit, rather than being
    repeated per type where one could be forgotten."""
    from services.quiz_v2.types.base import BaseKey

    assert "misconception" in BaseKey.model_fields
    for type_key in TYPE_KEYS:
        assert issubclass(types.module_for(type_key).Key, BaseKey), type_key


# ── a constraint the validator enforces must be in the brief ────────────────


def test_a_union_shows_every_branch():
    """Taking the first branch collapsed `fill`'s `(string | BlankSegment)[]`
    to `string[]`, so the writer was told a fill question is a list of plain
    strings — and wrote sentences with no gaps. It was obeying."""
    shape = types.payload_shape("fill")
    assert "(string|{" in shape and "blank" in shape


@pytest.mark.parametrize(
    ("fragment", "type_key"),
    [
        # `a|b[]` reads as "an a, or a list of b", which is a different shape.
        pytest.param(")[]", "fill", id="a_union_inside_a_list_is_parenthesised"),
        # `Literal["slider"]`. Shown as plain `string` the model wrote whatever
        # it liked and the item was refused by a pattern it had never seen.
        pytest.param("slider", "manip", id="a_fixed_value_is_named"),
        pytest.param("cells|bar|line|text", "manip", id="a_closed_set_lists_its_options"),
        # `build` needs four blocks and the model wrote three.
        pytest.param("(4-10)", "build", id="a_bounded_list_says_how_many"),
    ],
)
def test_the_brief_shows_the_constraint(fragment, type_key):
    assert fragment in types.payload_shape(type_key)


def test_a_bounded_number_says_its_range():
    # `sketch` points are fractions of the plot. Shown as plain "number"
    # the model wrote pixel coordinates and every point was out of range.
    assert "number (0-1)" in types.key_shape("sketch")


def test_the_brief_does_not_ask_for_fields_the_server_overwrites():
    """`concept` and `source` are replaced after the model answers, so
    asking for them spent prompt on every slot and invited the model to
    fill fields that were about to be thrown away."""
    for type_key in TYPE_KEYS:
        shape = types.payload_shape(type_key)
        for owned in types.SERVER_OWNED:
            assert f"{owned}:" not in shape, f"{type_key} still asks for {owned}"


def test_a_label_writer_is_asked_only_for_the_chips():
    """§4.16: the diagram is the drawing stage's — a generated one never
    reaches the writer, and a curated one has its geometry written back
    over whatever the writer said."""
    shape = types.payload_shape("label")
    assert "chips" in shape
    assert "diagram" not in shape and "viewbox" not in shape


def test_the_brief_stays_small_enough_to_repeat_per_slot():
    for type_key in TYPE_KEYS:
        both = types.payload_shape(type_key) + types.key_shape(type_key)
        assert len(both) < 500, (type_key, len(both))
