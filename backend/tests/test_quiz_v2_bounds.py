"""A bound a model overshot is cut to size, never the reason an item is lost.

Claude's strict JSON output cannot hold a length, a count or a range while it
writes (CLAUDE.md, "Structured-output bounds are local on Claude"). Before
this, one explanation a sentence too long failed its item as `shape_invalid`
and the student got a shorter quiz. The type models now clip free prose at a
word boundary, keep the first N of an over-long list and move a number back
inside its range. STRUCTURE is still refused: an unknown field, a wrong type,
a key that names an option that is not there.

Table-driven on purpose: every bounded field is one row, so a bound added to
a type without its clip shows up as a missing row in review.
"""
from __future__ import annotations

import copy
import json

import pytest

from agents.quiz_v2_writer import (
    HINTS_PER_ITEM,
    MAX_EXPLANATION_CHARS,
    MAX_HINT_CHARS,
    WrittenBatch,
    WrittenItem,
)
from services.quiz_v2 import catalog, types
from services.quiz_v2.types.base import (
    MAX_EXPLANATION_CHARS as PAYLOAD_EXPLANATION_CHARS,
    MAX_PROMPT_CHARS,
    MAX_STEM_CHARS,
    ItemInvalid,
    split_long_prompt,
)
from tests.quiz_v2_fixtures import ITEMS

ALL_TYPES = sorted(catalog.TYPE_KEYS)


def _half(type_key: str, part: str) -> dict:
    return copy.deepcopy(ITEMS[type_key][part])


def _parse(type_key: str, part: str, value: dict):
    parse = types.parse_payload if part == "payload" else types.parse_key
    return parse(type_key, value).model_dump()


def _at(value, path):
    for step in path:
        value = value[step]
    return value


def _put(value, path, new):
    for step in path[:-1]:
        if isinstance(value, dict) and step not in value:
            value[step] = {}
        value = value[step]
    value[path[-1]] = new


def _long(chars: int) -> str:
    """Prose with no sentence break, comfortably past `chars`."""
    return ("word " * (chars // 5 + 40)).strip()


# ── prose every type carries ────────────────────────────────────────────────


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_long_explanation_is_clipped_on_every_type(type_key):
    payload = _half(type_key, "payload")
    payload["explanation"] = _long(PAYLOAD_EXPLANATION_CHARS)
    parsed = _parse(type_key, "payload", payload)
    assert 0 < len(parsed["explanation"]) <= PAYLOAD_EXPLANATION_CHARS
    types.validate_item(type_key, payload, _half(type_key, "key"))


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_long_stem_is_clipped_on_every_type(type_key):
    payload = _half(type_key, "payload")
    payload["stem"] = _long(MAX_STEM_CHARS)
    parsed = _parse(type_key, "payload", payload)
    assert 0 < len(parsed["stem"]) <= MAX_STEM_CHARS
    types.validate_item(type_key, payload, _half(type_key, "key"))


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_long_prompt_with_no_sentence_break_is_clipped(type_key):
    payload = _half(type_key, "payload")
    payload["prompt"] = _long(MAX_PROMPT_CHARS)
    parsed = _parse(type_key, "payload", payload)
    assert 0 < len(parsed["prompt"]) <= MAX_PROMPT_CHARS


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_a_long_prompt_keeps_its_question_and_moves_the_setup_to_the_stem(type_key):
    """A model that puts the scenario in the prompt wrote a stem in the wrong
    field. Cutting at 400 characters would keep the setup and lose the ask,
    so the last sentence stays the prompt and the rest becomes the stem."""
    payload = _half(type_key, "payload")
    had_stem = payload.get("stem")
    setup = "A lab grows yeast at thirty degrees in sealed flasks. " * 10
    payload["prompt"] = setup + "Why does the rate fall?"
    parsed = _parse(type_key, "payload", payload)
    assert parsed["prompt"] == "Why does the rate fall?"
    assert "sealed flasks" in parsed["stem"]
    if had_stem:
        assert parsed["stem"].startswith(had_stem)


def test_a_prompt_within_the_limit_is_left_alone():
    payload = _half("mc", "payload")
    payload["prompt"] = "The cell is diploid. Which phase halves the count?"
    parsed = _parse("mc", "payload", payload)
    assert parsed["prompt"] == payload["prompt"]
    assert parsed.get("stem") is None


def test_the_split_gives_up_when_the_last_sentence_is_itself_too_long():
    lead, ask = split_long_prompt("Short setup. " + _long(MAX_PROMPT_CHARS), MAX_PROMPT_CHARS)
    assert lead == ""
    assert ask.startswith("Short setup.")


# ── prose one type carries ──────────────────────────────────────────────────

#: (type, half, path to the field, its limit)
PROSE = [
    ("short", "key", ("model_answer",), 1500),
    ("data", "payload", ("chart", "title"), 200),
    ("data", "payload", ("chart", "description"), 1000),
    ("data", "payload", ("chart", "series", 0, "name"), 80),
    ("passage", "payload", ("source_label",), 200),
    ("passage", "payload", ("parts", 0, "prompt"), 400),
    ("design", "payload", ("roles", 0, "prompt"), 300),
    ("scenario", "payload", ("stem",), MAX_STEM_CHARS),
    ("scenario", "key", ("model_answer",), 3000),
    ("scenario", "key", ("rubric", 0, "criterion"), 400),
    ("case", "payload", ("stem",), MAX_STEM_CHARS),
    ("case", "payload", ("parts", 0, "prompt"), 400),
    ("case", "payload", ("parts", 1, "prompt"), 400),
    ("case", "key", ("parts", 1, "model_answer"), 1500),
    ("explain", "key", ("model_answer",), 3000),
    ("explain", "key", ("rubric", 0, "criterion"), 400),
    ("flaw", "key", ("fix_model",), 1000),
    ("dialogue", "payload", ("persona",), 400),
    ("dialogue", "payload", ("opening",), 1000),
    ("dialogue", "key", ("held_belief",), 400),
    ("dialogue", "key", ("model_answer",), 3000),
    ("dialogue", "key", ("rubric", 0, "criterion"), 400),
    ("sketch", "payload", ("axes", "y_label"), 80),
    ("sketch", "payload", ("key_points_hint",), 300),
    ("sketch", "key", ("points", 0, "label"), 120),
    ("position", "payload", ("scale", "min_label"), 80),
    ("position", "payload", ("scale", "max_label"), 80),
    ("steps", "payload", ("steps", 0, "label"), 200),
    ("steps", "payload", ("steps", 0, "placeholder"), 80),
    ("steps", "key", ("steps", 0, "show"), 200),
    ("steps", "key", ("steps", 0, "why"), 400),
    ("manip", "payload", ("control", "label"), 120),
    ("manip", "key", ("outcome",), 400),
    ("predict", "key", ("reveal_text",), 400),
]


@pytest.mark.parametrize(
    "type_key,part,path,limit", PROSE,
    ids=[f"{t}.{p}.{'.'.join(map(str, path))}" for t, p, path, _ in PROSE])
def test_long_prose_is_clipped_not_refused(type_key, part, path, limit):
    value = _half(type_key, part)
    _put(value, path, _long(limit))
    kept = _at(_parse(type_key, part, value), path)
    assert 0 < len(kept) <= limit
    assert kept.startswith("word word")


# ── lists ───────────────────────────────────────────────────────────────────

#: (type, half, path to the list, how many it may hold)
LISTS = [
    ("mc", "payload", ("options",), 6),
    ("fill", "key", ("blanks", "phase", "accepted"), 12),
    ("short", "key", ("accepted",), 20),
    ("short", "key", ("keywords",), 8),
    ("short", "key", ("rubric",), 8),
    ("data", "payload", ("options",), 6),
    ("passage", "payload", ("parts",), 4),
    ("passage", "payload", ("parts", 0, "options"), 6),
    ("passage", "payload", ("paragraph_starts",), 8),
    ("passage", "key", ("parts",), 4),
    ("design", "payload", ("roles", 0, "options"), 6),
    ("scenario", "key", ("rubric",), 8),
    ("scenario", "key", ("keywords",), 20),
    ("why", "payload", ("options",), 6),
    ("why", "payload", ("reasons",), 6),
    ("case", "payload", ("parts",), 5),
    ("case", "payload", ("parts", 0, "options"), 6),
    ("case", "key", ("parts",), 5),
    ("case", "key", ("parts", 1, "keywords"), 8),
    ("explain", "key", ("rubric",), 8),
    ("connect", "payload", ("left",), 8),
    ("connect", "payload", ("right",), 8),
    ("connect", "key", ("pairs",), 8),
    ("compare", "payload", ("rows",), 6),
    ("compare", "payload", ("cell_options",), 12),
    ("compare", "key", ("cells",), 6),
    ("flaw", "payload", ("lines",), 12),
    ("flaw", "key", ("fix_keywords",), 6),
    ("dialogue", "key", ("rubric",), 8),
    ("label", "payload", ("chips",), 10),
    ("sequence", "payload", ("items",), 10),
    ("sequence", "key", ("order",), 10),
    ("sketch", "key", ("points",), 6),
    ("sort", "payload", ("items",), 12),
    ("sort", "key", ("bucket_of",), 12),
    ("highlight", "payload", ("sentences",), 40),
    ("position", "payload", ("markers",), 8),
    ("calc", "payload", ("units",), 8),
    ("calc", "key", ("worked",), 12),
    ("steps", "payload", ("steps",), 6),
    ("steps", "key", ("steps",), 6),
    ("manip", "payload", ("control", "stops"), 8),
    ("predict", "payload", ("options",), 6),
    ("build", "payload", ("blocks",), 10),
]


def _more(seed, index: int):
    """One more element like `seed`, different enough to be its own."""
    if isinstance(seed, str):
        return f"{seed} {index}"
    if isinstance(seed, dict):
        made = copy.deepcopy(seed)
        for name in ("id", "key", "label"):
            if isinstance(made.get(name), str):
                made[name] = f"{made[name]}{index}"
        return made
    return copy.deepcopy(seed)


def _overfull(type_key: str, part: str, path: tuple) -> tuple[dict, list]:
    value = _half(type_key, part)
    try:
        current = list(_at(value, path))
    except KeyError:
        current = []
    seed = current[-1] if current else "one"
    grown = current + [_more(seed, i) for i in range(60)]
    _put(value, path, grown)
    return value, grown


def test_every_bounded_list_in_the_table_really_is_bounded_at_that_number():
    """The table's numbers against the models' own: a limit changed in a type
    and not here would leave the test below proving nothing."""
    for type_key, part, path, limit in LISTS:
        value, grown = _overfull(type_key, part, path)
        kept = _at(_parse(type_key, part, value), path)
        assert len(kept) == limit, (type_key, part, path)
        one_fewer = copy.deepcopy(value)
        _put(one_fewer, path, grown[:limit])
        assert len(_at(_parse(type_key, part, one_fewer), path)) == limit


@pytest.mark.parametrize(
    "type_key,part,path,limit", LISTS,
    ids=[f"{t}.{p}.{'.'.join(map(str, path))}" for t, p, path, _ in LISTS])
def test_an_over_long_list_keeps_its_first_items(type_key, part, path, limit):
    value, grown = _overfull(type_key, part, path)
    kept = _at(_parse(type_key, part, value), path)
    assert len(kept) == limit
    first = grown[0]
    if isinstance(first, (str, int, float)):
        assert kept == grown[:limit]


def test_position_trims_its_order_and_its_values_together():
    """The two lists are one per marker, and the model refuses a key that
    has a value for some markers and not others; so they are grown, and
    trimmed, as a pair."""
    key = _half("position", "key")
    key["order"] = list(range(20))
    key["values"] = [i / 20 for i in range(20)]
    parsed = _parse("position", "key", key)
    assert parsed["order"] == list(range(8))
    assert parsed["values"] == [i / 20 for i in range(8)]


def test_a_trimmed_list_still_answers_to_its_key():
    """Trimming is not a way round the cross-checks: six options kept of
    nine, and a key naming the eighth, is still a broken item."""
    payload = _half("mc", "payload")
    payload["options"] = [f"Option {i}" for i in range(9)]
    with pytest.raises(ItemInvalid):
        types.validate_item("mc", payload, {"correct": [7]})
    types.validate_item("mc", payload, {"correct": [2]})


# ── numbers ─────────────────────────────────────────────────────────────────

#: (type, half, path, the value a model might write, what it becomes)
NUMBERS = [
    ("fill", "payload", ("segments", 1, "width"), 400, 80),
    ("fill", "payload", ("segments", 1, "width"), 0, 1),
    ("short", "payload", ("max_words",), 900, 200),
    ("case", "payload", ("parts", 1, "max_words"), 900, 200),
    ("explain", "payload", ("max_words",), 900, 400),
    ("scenario", "key", ("rubric", 0, "weight"), 40.0, 1.0),
    ("explain", "key", ("rubric", 0, "weight"), 40.0, 1.0),
    ("dialogue", "key", ("rubric", 0, "weight"), 40.0, 1.0),
    ("dialogue", "payload", ("max_turns",), 30, 6),
    ("sketch", "key", ("points", 0, "x"), -0.2, 0.0),
    ("sketch", "key", ("points", 3, "y"), 1.4, 1.0),
    ("sketch", "key", ("points", 0, "tol"), 0.9, 0.5),
    ("position", "key", ("tol",), 0.9, 0.5),
    ("calc", "key", ("sig_figs",), 40, 10),
]


@pytest.mark.parametrize(
    "type_key,part,path,written,kept", NUMBERS,
    ids=[f"{t}.{p}.{'.'.join(map(str, path))}={w}" for t, p, path, w, _ in NUMBERS])
def test_a_number_past_its_range_is_moved_to_the_nearest_end(
        type_key, part, path, written, kept):
    value = _half(type_key, part)
    _put(value, path, written)
    assert _at(_parse(type_key, part, value), path) == kept


def test_a_tolerance_of_nothing_is_the_default_one():
    """Zero is "I stated none", and the field must be more than nothing:
    the real writer sent `tol: 0` and lost a correct `position` item."""
    key = _half("position", "key")
    key["tol"] = 0
    assert _parse("position", "key", key)["tol"] == 0.12
    sketch = _half("sketch", "key")
    sketch["points"][0]["tol"] = 0
    assert _parse("sketch", "key", sketch)["points"][0]["tol"] == 0.12


def test_position_values_off_the_scale_are_dropped_not_squashed():
    """The real writer filled `values` with the markers' own quantities
    (four standard errors: 1.25, 10, 2.5, 5). Moving each to the nearest
    end would make every marker 1.0; the order is the answer, so the item
    is kept and graded on order alone."""
    key = _half("position", "key")
    key["values"] = [1.25, 10, 2.5]
    parsed = _parse("position", "key", key)
    assert parsed["values"] == []
    assert parsed["order"] == key["order"]
    types.validate_item("position", _half("position", "payload"), key)


def test_position_values_on_the_scale_are_kept():
    key = _half("position", "key")
    assert _parse("position", "key", key)["values"] == key["values"]


def test_a_weight_of_nothing_is_still_refused():
    """The clamp has no lower end for a weight: zero is not "a small
    weight", it is a criterion that cannot count."""
    key = _half("scenario", "key")
    key["rubric"][0]["weight"] = 0.0
    with pytest.raises(ItemInvalid):
        types.parse_key("scenario", key)


# ── a slip with one reading is put right ────────────────────────────────────


def test_a_compare_key_written_as_option_text_becomes_indexes():
    """The real writer sent `[["Yes", "No"], ...]` beside `cell_options`,
    twice in a row, and `compare` could not be generated at all."""
    payload, key = _half("compare", "payload"), _half("compare", "key")
    options = payload["cell_options"]
    as_text = {**key, "cells": [[options[i].upper() for i in row] for row in key["cells"]]}
    with pytest.raises(ItemInvalid):
        types.validate_item("compare", payload, as_text)
    fixed_payload, fixed_key = types.repair("compare", payload, as_text)
    assert fixed_key["cells"] == key["cells"]
    types.validate_item("compare", fixed_payload, fixed_key)


def test_a_compare_cell_that_is_no_option_is_left_to_be_refused():
    payload, key = _half("compare", "payload"), _half("compare", "key")
    key["cells"][0][0] = "Seven"
    _payload, fixed = types.repair("compare", payload, key)
    assert fixed["cells"][0][0] == "Seven"
    with pytest.raises(ItemInvalid):
        types.validate_item("compare", payload, fixed)


def test_a_free_text_compare_is_not_touched():
    payload = {**_half("compare", "payload"), "cell_options": []}
    key = {"cells": [["One", "Two"], ["Two", "Four"], ["No", "Yes"]]}
    assert types.repair("compare", payload, key) == (payload, key)


def test_a_spare_right_hand_entry_is_removed_and_the_key_renumbered():
    """The real writer added a decoy to the right column: every pair was
    right and the columns no longer paired off, so the item was dropped."""
    payload, key = _half("connect", "payload"), _half("connect", "key")
    left, right = payload["left"], payload["right"]
    decoyed = {**payload, "right": [right[0], "A decoy nothing matches", *right[1:]]}
    shifted = {**key, "pairs": [p if p == 0 else p + 1 for p in key["pairs"]]}
    with pytest.raises(ItemInvalid):
        types.validate_item("connect", decoyed, shifted)
    fixed_payload, fixed_key = types.repair("connect", decoyed, shifted)
    assert fixed_payload["right"] == right
    assert fixed_key["pairs"] == key["pairs"]
    assert fixed_payload["left"] == left
    types.validate_item("connect", fixed_payload, fixed_key)


def test_a_connect_key_that_is_not_whole_is_left_alone():
    payload, key = _half("connect", "payload"), _half("connect", "key")
    decoyed = {**payload, "right": [*payload["right"], "A decoy"]}
    twice = {**key, "pairs": [0, 0, 1, 2]}
    assert types.repair("connect", decoyed, twice) == (decoyed, twice)


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_repair_leaves_a_sound_item_exactly_as_it_was(type_key):
    payload, key = _half(type_key, "payload"), _half(type_key, "key")
    assert types.repair(type_key, payload, key) == (
        _half(type_key, "payload"), _half(type_key, "key"))


# ── structure is still strict ───────────────────────────────────────────────


@pytest.mark.parametrize("type_key", ALL_TYPES)
def test_clipping_did_not_loosen_the_shape(type_key):
    payload = _half(type_key, "payload")
    payload["surprise"] = "x"
    with pytest.raises(ItemInvalid):
        types.parse_payload(type_key, payload)
    with pytest.raises(ItemInvalid):
        types.parse_payload(type_key, {**_half(type_key, "payload"), "prompt": 7})
    with pytest.raises(ItemInvalid):
        types.parse_payload(type_key, {**_half(type_key, "payload"), "prompt": ""})


def test_a_statement_is_not_prose_to_clip():
    """`tf.statement` IS the question: half of it is a different claim, so an
    over-long one is still refused rather than cut."""
    payload = _half("tf", "payload")
    payload["statement"] = _long(2000)
    with pytest.raises(ItemInvalid):
        types.parse_payload("tf", payload)


# ── the writer's own envelope ───────────────────────────────────────────────


def _written(**over) -> WrittenItem:
    base = dict(slot=0, type_key="mc", payload_json="{}", key_json="{}",
                explanation="Because.", hints=["a", "b", "c"], bloom="apply")
    return WrittenItem(**{**base, **over})


def test_the_writer_explanation_is_clipped():
    item = _written(explanation=_long(MAX_EXPLANATION_CHARS))
    assert 0 < len(item.explanation) <= MAX_EXPLANATION_CHARS


def test_extra_hints_are_dropped_and_long_ones_cut():
    item = _written(hints=[_long(MAX_HINT_CHARS), "b", "c", "d", "e"])
    assert len(item.hints) == HINTS_PER_ITEM
    assert 0 < len(item.hints[0]) <= MAX_HINT_CHARS
    assert item.hints[1:] == ["b", "c"]


def test_the_writer_and_the_payload_agree_on_the_explanation_bound():
    assert MAX_EXPLANATION_CHARS == PAYLOAD_EXPLANATION_CHARS


def test_the_writer_schema_states_no_bound_the_model_cannot_hold():
    """A `maxLength` or `maxItems` in the output schema is the bound Claude
    cannot enforce; it would turn a long hint into a failed batch."""
    schema = json.dumps(WrittenBatch.model_json_schema())
    assert "maxLength" not in schema
    assert "maxItems" not in schema
