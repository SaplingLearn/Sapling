"""Running the writer over a session's slots (step 15; spec §6.4).

Two things decide whether generation is fast and whether it is safe, and
they pull against each other: batches run concurrently so the student is not
waiting on six calls in a row, and the concurrency is BOUNDED so one deep
session is not six simultaneous model calls against a rate limit.

The rest is about a model being wrong in the specific ways models are wrong:
filling a slot nobody asked for, writing the wrong type, returning something
that is not JSON.
"""
from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass

import pytest

from agents import quiz_v2_writer
from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import grounding, writing


@dataclass
class Spec:
    position: int
    concept_node_id: str = "n1"
    concept_name: str = "Meiosis"
    type_key: str = "mc"
    difficulty: str = "medium"
    sections: tuple = ()


@dataclass
class Written:
    slot: int
    type_key: str
    payload_json: str
    key_json: str
    explanation: str = "Because meiosis I separates the homologues."
    bloom: str = "understand"
    used_chunk_ids: tuple = ()


def written(slot: int, type_key: str = "mc", **kw) -> Written:
    fixture = ITEMS[type_key]
    base = {
        "slot": slot,
        "type_key": type_key,
        "payload_json": json.dumps(fixture["payload"]),
        "key_json": json.dumps(fixture["key"]),
    }
    base.update(kw)
    return Written(**base)


@dataclass
class Output:
    items: list


@dataclass
class Result:
    output: Output


def specs(n: int) -> list[Spec]:
    return [Spec(position=i) for i in range(n)]


@pytest.fixture
def agent(monkeypatch):
    """A stub writer agent that records concurrency and returns fixtures."""

    class Stub:
        def __init__(self):
            self.in_flight = 0
            self.peak = 0
            self.calls = 0
            self.reply = None

        async def run(self, message, deps=None):
            self.in_flight += 1
            self.peak = max(self.peak, self.in_flight)
            self.calls += 1
            await asyncio.sleep(0)
            slots = [int(line.split()[1]) for line in message.splitlines()
                     if line.startswith("SLOT ")]
            items = (self.reply(slots) if self.reply
                     else [written(s) for s in slots])
            self.in_flight -= 1
            return Result(Output(items))

    stub = Stub()
    monkeypatch.setattr(quiz_v2_writer, "build_agent", lambda: stub)
    monkeypatch.setattr(writing, "record_agent_usage",
                        lambda result, **kw: result)
    return stub


def write(n: int, sources=None):
    return asyncio.run(writing.write_items(
        specs(n), sources or {}, user_id="u1", course_id="c1"))


# ── batching and bounded concurrency (§6.4) ─────────────────────────────────


def test_slots_are_batched_four_at_a_time():
    """Four is what fits in one structured output without the schema growing
    past what serves."""
    assert [len(b) for b in writing._batches(specs(10))] == [4, 4, 2]


def test_batches_run_concurrently(agent):
    """A student should not wait on six calls in a row."""
    write(12)
    assert agent.peak > 1


def test_concurrency_is_bounded_by_the_declared_cap(agent):
    """A burst of one call per batch is what trips a provider rate limit and
    what turns one student's quiz into a cost spike."""
    write(40)
    assert agent.peak <= quiz_v2_writer.MAX_CONCURRENT_BATCHES


def test_nothing_to_write_calls_no_model(agent):
    assert write(0) == []
    assert agent.calls == 0


# ── the order is the planner's ──────────────────────────────────────────────


def test_items_come_back_in_slot_order_whatever_order_they_finished_in(agent):
    agent.reply = lambda slots: [written(s) for s in reversed(slots)]
    out = write(8)
    assert [c.slot for c in out] == sorted(c.slot for c in out)


# ── a batch that fails costs its batch ──────────────────────────────────────


def test_one_failed_batch_does_not_lose_the_others(agent):
    """A transient provider blip should not become a wasted minute."""
    state = {"n": 0}

    def flaky(slots):
        state["n"] += 1
        if state["n"] == 1:
            raise RuntimeError("the model went away")
        return [written(s) for s in slots]

    agent.reply = flaky
    assert len(write(12)) == 8


def test_every_batch_failing_returns_nothing_rather_than_raising(agent):
    """Checking turns an empty result into a short session or a clean
    `not_enough_items`; an exception here would be a 500 instead."""
    def explode(_slots):
        raise RuntimeError("down")

    agent.reply = explode
    assert write(8) == []


# ── the ways a model is wrong ───────────────────────────────────────────────


def test_an_item_for_a_slot_nobody_asked_for_is_dropped(agent):
    agent.reply = lambda slots: [written(s) for s in slots] + [written(99)]
    assert all(c.slot != 99 for c in write(4))


def test_an_item_of_the_wrong_type_is_dropped(agent):
    """The planner chose that type for a reason, and a quiz that silently
    served something else is not the quiz the student set up."""
    agent.reply = lambda slots: [written(slots[0], type_key="sort")]
    assert write(4) == []


def test_an_item_that_is_not_json_is_dropped(agent):
    agent.reply = lambda slots: [written(slots[0], payload_json="not json")]
    assert write(4) == []


def test_a_payload_that_is_a_list_is_dropped(agent):
    agent.reply = lambda slots: [written(slots[0], payload_json="[1,2,3]")]
    assert write(4) == []


# ── what the item carries ───────────────────────────────────────────────────


def test_an_item_is_stamped_with_its_concept(agent):
    out = write(1)
    assert out[0].payload["concept"]["id"] == "n1"
    assert out[0].concept_node_id == "n1"


def test_a_general_item_is_labelled_general(agent):
    assert write(1)[0].payload["source"]["kind"] == grounding.GENERAL


def test_a_material_item_cites_its_chunks(agent):
    chunk = grounding.Chunk(chunk_id="c1", text="t", doc_id="d1",
                            doc_title="Lecture 7", locator="slide 5",
                            on_topic=grounding.HIGH)
    source = grounding.source_for([chunk, chunk])
    out = write(1, sources={"n1": source})
    assert out[0].payload["source"]["kind"] == grounding.MATERIAL


def test_relevance_is_the_groundings_not_the_models_opinion(agent):
    """A writer asked to score its own item scores it highly."""
    chunk = grounding.Chunk(chunk_id="c1", text="t", similarity=0.87,
                            on_topic=grounding.HIGH)
    source = grounding.source_for([chunk, chunk])
    out = write(1, sources={"n1": source})
    assert out[0].signals is not None
    assert out[0].signals.relevance == 0.87


def test_the_brief_names_the_shape_the_validator_will_enforce(agent):
    """A brief describing a shape the validator rejects wastes a whole
    batch."""
    brief = writing._brief(Spec(position=0), {})
    assert "options" in brief
    assert "correct" in brief


def test_a_model_cannot_claim_a_concept_it_was_not_given(agent):
    """The concept routes the EVIDENCE. A model naming a different one would
    move mastery on a concept the student was never asked about."""
    def liar(slots):
        fixture = dict(ITEMS["mc"]["payload"])
        fixture["concept"] = {"id": "somewhere-else", "name": "Photosynthesis"}
        return [written(slots[0], payload_json=json.dumps(fixture))]

    agent.reply = liar
    out = write(1)
    assert out[0].payload["concept"]["id"] == "n1"


def test_a_model_cannot_claim_a_source_it_did_not_use(agent):
    """§6.2 step 4. A citation under a question written from nothing is the
    one lie this pipeline exists to prevent."""
    def liar(slots):
        fixture = dict(ITEMS["mc"]["payload"])
        fixture["source"] = {"kind": "material", "doc_title": "Lecture 7",
                             "locator": "slide 5"}
        return [written(slots[0], payload_json=json.dumps(fixture))]

    agent.reply = liar
    out = write(1)
    assert out[0].payload["source"] == {"kind": grounding.GENERAL}


# ── a batch whose slot numbers came back changed ────────────────────────────
#
# Found with the real writer: asked for slots 1 to 4, it answered 0 to 3.
# Every item then sat under its neighbour's slot and failed the type check,
# so the first batch of a session was dropped whole and silently.

MIXED = ["mc", "tf", "sort", "fill"]


def _mixed(start: int) -> list[Spec]:
    return [Spec(position=start + i, type_key=key) for i, key in enumerate(MIXED)]


def _write(batch):
    return asyncio.run(writing.write_items(batch, {}, user_id="u1", course_id="c1"))


def test_slots_answered_as_an_index_are_put_back(agent):
    agent.reply = lambda slots: [written(i, type_key=key) for i, key in enumerate(MIXED)]
    out = _write(_mixed(1))
    assert [(c.slot, c.type_key) for c in out] == list(zip([1, 2, 3, 4], MIXED, strict=True))


def test_slots_answered_one_too_low_are_put_back(agent):
    agent.reply = lambda slots: [written(s - 1, type_key=key)
                                 for s, key in zip(slots, MIXED, strict=True)]
    out = _write(_mixed(9))
    assert [(c.slot, c.type_key) for c in out] == list(zip([9, 10, 11, 12], MIXED, strict=True))


def test_slots_answered_as_given_are_left_alone(agent):
    agent.reply = lambda slots: [written(s, type_key=key)
                                 for s, key in zip(slots, MIXED, strict=True)]
    out = _write(_mixed(1))
    assert [(c.slot, c.type_key) for c in out] == list(zip([1, 2, 3, 4], MIXED, strict=True))


def test_a_short_reply_is_not_shifted_onto_other_slots(agent):
    """Three of four written, numbered as given, all one type: "one less"
    fits as many as "as given" does, and must not win."""
    agent.reply = lambda slots: [written(s) for s in slots[:3]]
    out = _write([Spec(position=p) for p in (5, 6, 7, 8)])
    assert [c.slot for c in out] == [5, 6, 7]


def test_a_renumbered_item_of_the_wrong_type_is_still_dropped(agent):
    agent.reply = lambda slots: [written(0, type_key="mc"), written(1, type_key="sort"),
                                 written(2, type_key="sort"), written(3, type_key="fill")]
    out = _write(_mixed(1))
    assert [(c.slot, c.type_key) for c in out] == [(1, "mc"), (3, "sort"), (4, "fill")]


def test_the_writer_is_told_to_hand_the_slot_number_back():
    described = quiz_v2_writer.WrittenItem.model_fields["slot"].description
    assert "0-based" not in described
    assert "copied exactly" in described
    assert "SLOT number back" in quiz_v2_writer.batch_message(["SLOT 7"])


# ── relevance, where there was nothing to measure it against ────────────────


def test_a_general_items_relevance_is_unmeasured_not_zero(agent):
    """Zero is the score of a question about the wrong concept. It sank
    every recall question a student with no uploads was written."""
    assert write(1)[0].signals.relevance is None


def test_a_catalog_items_relevance_is_unmeasured(agent):
    source = grounding.Source(kind=grounding.CATALOG, has_catalog=True)
    assert write(1, sources={"n1": source})[0].signals.relevance is None


def test_the_writer_is_told_how_long_a_passage_is():
    from services.quiz_v2 import types
    from services.quiz_v2.types import passage

    shape = types.payload_shape("passage")
    # The target sits inside the band: asked for "150 to 400" the real
    # writer aimed at the floor and a passage a few words short was lost.
    low, high = passage.MIN_WORDS + 60, passage.MAX_WORDS - 60
    assert passage.MIN_WORDS < low < high < passage.MAX_WORDS
    assert f"{low} to {high} words" in shape
    assert f"under {passage.MIN_WORDS} or over {passage.MAX_WORDS}" in shape
    # A type with no such rule says nothing extra.
    assert ";" not in types.payload_shape("mc")
