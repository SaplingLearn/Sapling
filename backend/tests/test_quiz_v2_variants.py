"""Variants on purpose, and a scripted question per slot (spec §4, §6.4).

Two things that were true of every quiz v2 session and that no test saw:

- **No session ever asked for a variant.** "Select all that apply" and
  ranking were in the catalog, the type models and the renderer; the planner
  had no field for them, the brief never named one and the stored row's
  `variant` was always NULL. One appeared only when a model set the flag by
  itself.
- **In function mode a session of one type served one question.** The
  handler answered every slot of a type with the same fixture, so the
  session's own repeat guard dropped the second as `recently_asked`.
"""
from __future__ import annotations

import asyncio
import json
from collections import Counter

import pytest

from agents import quiz_v2_writer as writer
from quiz_v2_fixtures import ITEMS, VARIANT_ITEMS
from services.quiz_v2 import catalog, checking, grading, planner, sessions, types, writing
from services.quiz_v2.fit import Material
from test_quiz_v2_sessions import FakeStore, options, run

#: A concept every type can be planned for: numbers, prose and a diagram.
RICH = Material(
    affordances=frozenset({
        "definition", "process", "quantity", "dataset", "experiment", "argument",
        "comparison", "structure", "category", "cause_effect", "misconception",
        "example",
    }),
    prose_words=400, has_diagram=True, quantitative_course=True, prose_course=True,
)


def _concept(**kw) -> planner.ConceptNeed:
    return planner.ConceptNeed(node_id="n1", name="Meiosis", material=RICH, **kw)


def _plan(types_: list[str], *, length="standard", preset="custom"):
    return planner.plan_session(
        [_concept()], length=length, preset=preset, selected_types=types_).items


# ── the catalog's two rules ─────────────────────────────────────────────────


def test_every_planned_variant_is_one_the_catalog_lists():
    listed = {v for group in catalog.VARIANTS.values() for v in group}
    for type_key in catalog.TYPE_KEYS:
        for nth in range(6):
            for calculation in (False, True):
                planned = catalog.planned_variant(type_key, nth, calculation=calculation)
                assert planned is None or planned in listed


def test_every_catalog_variant_can_be_recorded():
    """`variant_of` reaches all eight ids, so the column can hold any of
    them and none is a name nothing ever writes."""
    seen = {
        catalog.variant_of("mc", {}),
        catalog.variant_of("mc", {"multi": True}),
        catalog.variant_of("mc", {"calculation": True}),
        catalog.variant_of("tf", {"calculation": True}),
        catalog.variant_of("sequence", {}),
        catalog.variant_of("sequence", {"rank": True}),
        catalog.variant_of("fill", {"segments": ["a ", {"blank": "b"}]}),
        catalog.variant_of("fill", {"segments": [{"blank": "a"}, " and ", {"blank": "b"}]}),
    }
    assert seen == {v for group in catalog.VARIANTS.values() for v in group}


def test_a_type_with_no_variants_records_none():
    assert catalog.variant_of("sort", ITEMS["sort"]["payload"]) is None
    assert catalog.variant_of("tf", ITEMS["tf"]["payload"]) is None


def test_every_flagged_variant_has_a_rule_for_the_writer():
    """The id alone tells a model nothing: a variant the planner can ask
    for and the brief cannot explain is a slot written as the plain form."""
    assert set(catalog.VARIANT_FLAGS) <= set(writer.VARIANT_RULES)


@pytest.mark.parametrize("variant", sorted(VARIANT_ITEMS))
def test_every_flagged_variant_has_a_fixture_that_is_that_variant(variant):
    fixture = VARIANT_ITEMS[variant]
    types.validate_item(fixture["type"], fixture["payload"], fixture["key"])
    assert catalog.variant_of(fixture["type"], fixture["payload"]) == variant
    for flag, value in catalog.VARIANT_FLAGS[variant].items():
        assert fixture["payload"][flag] is value


def test_the_fixtures_cover_every_flagged_variant():
    assert set(VARIANT_ITEMS) == set(catalog.VARIANT_FLAGS)


@pytest.mark.parametrize("variant", sorted(VARIANT_ITEMS))
def test_a_variant_fixture_grades_its_right_and_wrong_answers(variant):
    fixture = VARIANT_ITEMS[variant]
    right = grading.grade(fixture["type"], fixture["payload"], fixture["key"],
                          fixture["right"])
    wrong = grading.grade(fixture["type"], fixture["payload"], fixture["key"],
                          fixture["wrong"])
    assert right.outcome == "correct"
    assert wrong.outcome != "correct"


def test_the_rank_fixture_is_answered_like_the_plain_sequence():
    """A journey drags the same way for both forms."""
    for half in ("right", "wrong"):
        assert VARIANT_ITEMS["sequence.rank"][half] == ITEMS["sequence"][half]


# ── the planner asks ────────────────────────────────────────────────────────


def test_one_mc_slot_in_three_is_select_all():
    variants = [item.variant for item in _plan(["mc"])]
    assert len(variants) == 12
    assert Counter(variants) == {"mc.single": 8, "mc.multi": 4}
    assert variants[:3] == ["mc.single", "mc.multi", "mc.single"]


def test_one_sequence_slot_in_three_is_a_ranking():
    variants = [item.variant for item in _plan(["sequence"])]
    assert Counter(variants) == {"sequence.time": 8, "sequence.rank": 4}


def test_the_count_is_per_type_not_per_position():
    """A mixed session's second `mc` is the multi-select wherever it sits."""
    items = _plan(["mc", "sort", "sequence"])
    by_type: dict[str, list] = {}
    for item in items:
        by_type.setdefault(item.type_key, []).append(item.variant)
    assert by_type["mc"][:2] == ["mc.single", "mc.multi"]
    assert by_type["sequence"][:2] == ["sequence.time", "sequence.rank"]
    assert set(by_type["sort"]) == {None}


def test_the_calculation_preset_words_mc_and_tf_as_calculations():
    items = _plan(["mc", "tf"], preset=catalog.CALCULATION_PRESET)
    assert {i.variant for i in items if i.type_key == "tf"} == {"tf.calc"}
    assert {i.variant for i in items if i.type_key == "mc"} == {"mc.tf_calc", "mc.multi"}


def test_another_preset_asks_for_no_calculation_wording():
    items = _plan(["mc", "tf"], preset="recall")
    assert {i.variant for i in items if i.type_key == "tf"} == {None}
    assert "mc.tf_calc" not in {i.variant for i in items}


def test_the_same_setup_plans_the_same_variants():
    assert [i.variant for i in _plan(["mc", "sequence"])] == \
           [i.variant for i in _plan(["mc", "sequence"])]


# ── the writer is told, and the server keeps the flag ──────────────────────


def _brief(spec) -> str:
    return writing._brief(spec, {})


def test_the_brief_names_the_variant_and_what_it_means():
    multi = next(i for i in _plan(["mc"]) if i.variant == "mc.multi")
    brief = _brief(multi)
    assert "variant mc.multi" in brief
    assert writer.VARIANT_RULES["mc.multi"] in brief
    ranked = next(i for i in _plan(["sequence"]) if i.variant == "sequence.rank")
    assert writer.VARIANT_RULES["sequence.rank"] in _brief(ranked)


def test_a_slot_with_no_variant_has_no_variant_line():
    brief = _brief(_plan(["sort"])[0])
    assert "variant" not in brief


class _Written:
    def __init__(self, slot, type_key, payload, key):
        self.slot, self.type_key = slot, type_key
        self.payload_json, self.key_json = json.dumps(payload), json.dumps(key)
        self.explanation, self.bloom, self.hints = "Because.", "apply", ["a", "b", "c"]


def _as_written(fixture: dict, *, drop: tuple[str, ...] = ()) -> dict:
    hidden = set(types.SERVER_OWNED) | set(drop)
    return {k: v for k, v in fixture["payload"].items() if k not in hidden}


def test_a_ranking_written_without_its_flag_still_gets_it():
    """The writer was asked for a ranking and wrote one; whether it
    remembered `rank` decides only which caption the student reads."""
    spec = next(i for i in _plan(["sequence"]) if i.variant == "sequence.rank")
    fixture = VARIANT_ITEMS["sequence.rank"]
    item = _Written(spec.position, "sequence", _as_written(fixture, drop=("rank",)),
                    fixture["key"])
    candidate = writing._candidate(item, {spec.position: spec}, {})
    assert candidate.payload["rank"] is True
    assert checking.check(candidate).servable


def test_a_select_all_written_without_its_flag_is_not_lost():
    """Two correct options with `multi` left false was refused as a
    single-answer question naming two answers."""
    spec = next(i for i in _plan(["mc"]) if i.variant == "mc.multi")
    fixture = VARIANT_ITEMS["mc.multi"]
    item = _Written(spec.position, "mc", _as_written(fixture, drop=("multi",)),
                    fixture["key"])
    candidate = writing._candidate(item, {spec.position: spec}, {})
    assert candidate.payload["multi"] is True
    assert checking.check(candidate).servable


def test_a_plain_slot_is_not_given_a_flag_it_did_not_write():
    spec = _plan(["mc"])[0]
    assert spec.variant == "mc.single"
    item = _Written(spec.position, "mc", _as_written(ITEMS["mc"]), ITEMS["mc"]["key"])
    candidate = writing._candidate(item, {spec.position: spec}, {})
    assert "multi" not in candidate.payload


# ── the row records what was written ────────────────────────────────────────


class _VariantStore(FakeStore):
    def item_row(self, item, *, key, hints):
        return {**super().item_row(item, key=key, hints=hints), "variant": item.variant}


@pytest.fixture
def variant_store(monkeypatch):
    fake = _VariantStore()
    monkeypatch.setattr(sessions, "store", fake)
    return fake


def _checked(slot: int, type_key: str, payload: dict, key: dict) -> checking.Checked:
    return checking.Checked(
        checking.Candidate(slot=slot, type_key=type_key, payload=payload, key=key,
                           concept_node_id="n1"),
        servable=True)


def test_the_stored_row_records_the_variant(variant_store):
    multi, ranked = VARIANT_ITEMS["mc.multi"], VARIANT_ITEMS["sequence.rank"]
    sessions._store_items("qs_1", [
        _checked(0, "mc", ITEMS["mc"]["payload"], ITEMS["mc"]["key"]),
        _checked(1, "mc", multi["payload"], multi["key"]),
        _checked(2, "sequence", ranked["payload"], ranked["key"]),
        _checked(3, "sort", ITEMS["sort"]["payload"], ITEMS["sort"]["key"]),
        _checked(4, "fill", ITEMS["fill"]["payload"], ITEMS["fill"]["key"]),
    ], {})
    assert [row["variant"] for row in variant_store.items] == [
        "mc.single", "mc.multi", "sequence.rank", None, "fill.multi"]


def test_the_stored_row_records_what_its_key_was_written_from(monkeypatch):
    """Trov #175: `generation_meta.key_source` is what `items._commit` reads
    to keep a key not written from course material out of evidence. A concept
    with no decided source is ungrounded."""
    from services.quiz_v2 import grounding

    captured = []

    class _MetaStore(FakeStore):
        def item_row(self, item, *, key, hints):
            captured.append(item.generation_meta)
            return super().item_row(item, key=key, hints=hints)

    monkeypatch.setattr(sessions, "store", _MetaStore())
    sources = {"n1": grounding.Source(kind=grounding.CATALOG, has_catalog=True,
                                      key_source="course_material")}
    sessions._store_items("qs_1", [_checked(0, "mc", ITEMS["mc"]["payload"], ITEMS["mc"]["key"])],
                          sources)
    sessions._store_items("qs_1", [_checked(0, "mc", ITEMS["mc"]["payload"], ITEMS["mc"]["key"])], {})
    assert [m["key_source"] for m in captured] == ["course_material", "ungrounded"]


def test_a_spare_is_asked_for_in_the_form_of_the_question_it_replaces():
    from services.quiz_v2 import spares

    spec = spares._spec(
        {"id": "qi_1", "position": 3, "type": "mc", "variant": "mc.multi",
         "concept_node_id": "n1", "difficulty": "hard"}, {"n1": "Meiosis"})
    assert spec.variant == "mc.multi"


# ── function mode: a question per slot ──────────────────────────────────────


@pytest.fixture
def function_mode(monkeypatch):
    """Function mode with the E2E handlers registered, whatever ran first
    (see the fixture of the same name in `test_quiz_v2_writer.py`)."""
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    import importlib

    import agents._providers as providers

    monkeypatch.setattr(providers, "_FROZEN_MODE", None, raising=False)
    handlers = importlib.import_module("agents.function_handlers_e2e")
    if "quiz_v2_write" not in providers._FUNCTION_HANDLERS:
        importlib.reload(handlers)
    monkeypatch.setattr(writing, "record_agent_usage", lambda *a, **k: None)


def _write(specs, *, avoid=None) -> list[checking.Candidate]:
    kwargs = {"avoid": avoid} if avoid is not None else {}
    return asyncio.run(writing.write_items(
        specs, {}, user_id="u1", course_id=None, **kwargs))


#: `label` is its diagram and `dialogue` is one per session; every other
#: type can fill a session by itself.
FILLS_A_SESSION = sorted(catalog.TYPE_KEYS - {"label", "dialogue"})


@pytest.mark.parametrize("type_key", FILLS_A_SESSION)
def test_a_scripted_session_of_one_type_keeps_every_question(
        type_key, function_mode, variant_store):
    async def write_batch(specs, sources, groups=None):
        return await writing.write_items(
            specs, sources, user_id="u1", course_id="c1",
            groups=groups)

    planned = len(_plan([type_key]))
    assert planned > 1
    frames = run(sessions.generate(**options(
        length="standard", preset="custom", types=[type_key],
        concepts=[_concept()], write_batch=write_batch)))
    assert frames[-1]["event"] == "ready", frames[-1]
    assert len(variant_store.items) == planned
    assert len({row["payload"]["prompt"] for row in variant_store.items}) == planned


def _label_session(name, types_, *, length="quick"):
    """A scripted session on one concept a curated template names, with no
    material: the Material `wire._session_material` builds when retrieval
    is off, and the real drawing stage on the function-mode seam."""
    from services.quiz_v2 import profiles, wire

    material = profiles.material_for_concept({}, {}, "n1", name)
    assert material.has_diagram and not material.affordances

    async def write_batch(specs, sources, groups=None):
        # §4.16: the writer is never shown a diagram, so it must never be
        # handed the slot. One that reached it was written with no drawing.
        assert all(spec.type_key != "label" for spec in specs)
        return await writing.write_items(
            specs, sources, user_id="u1", course_id="c1", groups=groups)

    return run(sessions.generate(**options(
        length=length, preset="custom", types=types_,
        concepts=[planner.ConceptNeed(node_id="n1", name=name, material=material)],
        write_batch=write_batch, draw=wire._draw("u1", "c1"))))


@pytest.mark.parametrize("name, parts", [
    ("Cell Membrane", ["Phospholipid head", "Hydrophobic tail",
                       "Channel protein", "Cholesterol"]),
    ("DNA Replication", ["Sugar-phosphate backbone", "Hydrogen bond",
                         "Base pair", "Nucleotide"]),
])
def test_a_scripted_label_question_is_a_drawn_figure_on_a_template_concept(
        name, parts, function_mode, variant_store):
    """`label` needs no material when the concept's NAME has a curated
    template (§4.16 step 1), so the function-mode lane can reach it on the
    rich seed's biology concepts with no retrieval at all. What it serves
    is a DRAWN diagram: shapes, one slot per part the template lists, the
    chips in slot order and the key that says so — what the Playwright
    helper has to place. Never the template itself, which has no artwork.

    One per concept: the plan asks for three `label` slots here, the first
    is the diagram and the others are written as the other type chosen."""
    frames = _label_session(name, ["label", "mc"])
    assert frames[-1]["event"] == "ready", frames[-1]
    rows = sorted(variant_store.items, key=lambda row: row["position"])
    assert [row["type"] for row in rows] == ["label", "mc", "mc", "mc", "mc"]

    payload, key = rows[0]["payload"], rows[0]["key"]
    assert payload["prompt"] == f"Label the parts of {name}."
    assert payload["diagram"]["kind"] == "generated"
    assert payload["diagram"]["spec"]["shapes"], "a label with nothing drawn"
    assert payload["drawn_by"] == "ai"
    assert payload["chips"] == parts
    assert [slot["id"] for slot in payload["slots"]] == ["s1", "s2", "s3", "s4"]
    assert key["slots"] == {"s1": 0, "s2": 1, "s3": 2, "s4": 3}
    types.validate_item("label", payload, key)
    # The key's own answer is right and the helper's wrong one is not.
    assert grading.grade("label", payload, key, {"slots": key["slots"]}).outcome \
        == grading.CORRECT
    assert grading.grade("label", payload, key, {
        "slots": {"s1": 1, "s2": 0, "s3": 3, "s4": 2}}).outcome != grading.CORRECT


def test_a_session_of_only_label_on_one_concept_is_not_a_quiz(
        function_mode, variant_store):
    """One diagram per concept, and nothing else was chosen to stand in for
    the other slots: one question is below the floor (§11), and the student
    is told rather than served the same diagram five times."""
    frames = _label_session("Cell Membrane", ["label"])
    assert frames[-1]["event"] == "error", frames[-1]
    assert [row["type"] for row in variant_store.items] == ["label"]


def test_a_label_the_gate_dropped_is_topped_up_as_another_type(
        function_mode, variant_store):
    """A drawn item a later check refuses leaves a hole, and the top-up
    writes holes. The writer cannot write a `label` (`_label_session`
    asserts it is never asked to): the hole takes another type the student
    chose, and the quiz still has every question."""
    from dataclasses import replace

    from services.quiz_v2 import profiles, wire

    asked: list[list[str]] = []

    async def write_batch(specs, sources, groups=None):
        asked.append([spec.type_key for spec in specs])
        return await writing.write_items(
            specs, sources, user_id="u1", course_id="c1", groups=groups)

    async def gate(candidates):
        return [replace(c, gate_status="dropped") if c.type_key == "label" else c
                for c in candidates]

    material = profiles.material_for_concept({}, {}, "n1", "Cell Membrane")
    frames = run(sessions.generate(**options(
        length="quick", preset="custom", types=["label", "mc"],
        concepts=[planner.ConceptNeed(node_id="n1", name="Cell Membrane",
                                      material=material)],
        write_batch=write_batch, draw=wire._draw("u1", "c1"), gate=gate)))
    assert frames[-1]["event"] == "ready", frames[-1]
    assert all(type_key != "label" for batch in asked for type_key in batch)
    rows = sorted(variant_store.items, key=lambda row: row["position"])
    assert [row["type"] for row in rows] == ["mc"] * 5


def test_no_scripted_label_item_is_ever_a_template(function_mode, variant_store):
    """The empty box, stated as a property of what is STORED: across a
    mixed session on a template concept, every `label` row carries shapes."""
    frames = _label_session("Cell Membrane", ["label", "sequence", "mc"],
                            length="standard")
    assert frames[-1]["event"] == "ready", frames[-1]
    labels = [row for row in variant_store.items if row["type"] == "label"]
    assert len(labels) == 1
    for row in labels:
        assert row["payload"]["diagram"]["kind"] == "generated"
        assert len(row["payload"]["diagram"]["spec"]["shapes"]) > 20


def test_every_scripted_question_is_still_the_fixture_and_still_marked(function_mode):
    from agents.function_handlers_e2e import E2E_QUIZ_V2_MARKER

    written = _write(_plan(["sort"]))
    for candidate in written:
        prompt = candidate.payload["prompt"]
        assert prompt.startswith(f"{E2E_QUIZ_V2_MARKER} {ITEMS['sort']['payload']['prompt']}")
        assert candidate.key == ITEMS["sort"]["key"]
    assert len({c.hash_of() for c in written}) == len(written)


def test_the_scripted_writer_serves_the_variant_the_slot_asked_for(function_mode):
    written = {c.slot: c for c in _write(_plan(["mc", "sequence"]))}
    for spec in _plan(["mc", "sequence"]):
        candidate = written[spec.position]
        assert catalog.variant_of(spec.type_key, candidate.payload) == spec.variant
        assert checking.check(candidate).servable


def test_the_scripted_writer_serves_the_calculation_wordings(function_mode):
    specs = _plan(["mc", "tf"], preset=catalog.CALCULATION_PRESET, length="quick")
    written = {c.slot: c for c in _write(specs)}
    assert {catalog.variant_of(s.type_key, written[s.position].payload) for s in specs} \
        == {s.variant for s in specs}
