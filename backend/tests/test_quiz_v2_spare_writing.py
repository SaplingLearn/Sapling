"""Writing the retry round's new versions (spec §9.3; handoff §6.7).

The retry round asks a NEW version of each missed question, and for a long
time nothing wrote one: the round was always empty and every miss went to
Quick Reviews. Nothing failed; the intro just never had anything to offer.

What is pinned here is the part that makes a spare a spare — same concept,
type and difficulty, a different question, stored where the main round
will never show it — and the two moments it is written: when the miss
happens, and at the retry intro for any that are still missing.
"""
from __future__ import annotations

import asyncio

import pytest

from quiz_v2_fixtures import ITEMS
from services.quiz_v2 import checking, grounding, sessions, spares, store, wire
from services.quiz_v2 import spares as spares_mod


class FakeStore:
    def __init__(self):
        self.items: list[dict] = []

    def insert_items(self, rows):
        self.items.extend(rows)

    def item_row(self, item, *, key, hints):
        return {"id": item.id, "position": item.position, "type": item.type,
                "difficulty": item.difficulty, "is_spare": item.is_spare,
                "concept_node_id": item.concept_node_id,
                "blueprint_id": item.blueprint_id,
                "question_hash": item.question_hash, "payload": item.payload}

    def session_items(self, session_id, *, spares=False):
        return [row for row in self.items if bool(row["is_spare"]) is spares]

    def __getattr__(self, name):
        return getattr(store, name)


@pytest.fixture
def fake(monkeypatch):
    fake = FakeStore()
    monkeypatch.setattr(sessions, "store", fake)
    monkeypatch.setattr(spares, "store", fake)
    return fake


def missed(item_id="qi_3", position=3, **over) -> dict:
    return {"id": item_id, "session_id": "qs_1", "position": position, "type": "mc",
            "concept_node_id": "n1", "difficulty": "hard",
            "question_hash": "hash-of-the-original", **over}


async def ground(_concept):
    return grounding.Source(kind=grounding.GENERAL)


def writer(*, prompt="A new question?", seen=None, fail=False):
    async def write_batch(specs, sources, groups=None, templates=None):
        if fail:
            raise RuntimeError("the model is down")
        if seen is not None:
            seen.extend(specs)
        return [
            checking.Candidate(
                slot=spec.position, type_key=spec.type_key,
                payload={**ITEMS["mc"]["payload"], "prompt": f"{prompt} {spec.position}"},
                key=ITEMS["mc"]["key"], concept_node_id=spec.concept_node_id,
            )
            for spec in specs
        ]

    return write_batch


def write(missed_items, **kw):
    options = {"names": {"n1": "Meiosis"}, "write_batch": writer(), "ground": ground}
    options.update(kw)
    return asyncio.run(spares.write("qs_1", missed_items, **options))


# ── what a spare is ─────────────────────────────────────────────────────────


def test_a_spare_is_asked_for_as_the_same_concept_type_and_difficulty():
    seen: list = []
    write([missed()], write_batch=writer(seen=seen))
    spec = seen[0]
    assert (spec.concept_node_id, spec.concept_name) == ("n1", "Meiosis")
    assert (spec.type_key, spec.difficulty) == ("mc", "hard")


def test_a_spare_is_stored_where_the_main_round_never_shows_it(fake):
    stored = write([missed()])
    assert len(stored) == 1
    row = fake.items[0]
    assert row["is_spare"] is True
    # The difficulty the retry round matches on, not a default.
    assert row["difficulty"] == "hard"
    assert fake.session_items("qs_1") == []


def test_a_spare_takes_a_position_no_question_or_skip_can_reach(fake):
    """Positions are unique in a session. The plan counts up from zero and
    a skipped question lands one past its end."""
    write([missed(position=3)])
    assert fake.items[0]["position"] == spares.SPARE_POSITION_BASE + 3


def test_a_twin_spare_keeps_the_question_it_is_a_twin_of(fake):
    write([missed(blueprint_id="bp_4")])
    assert fake.items[0]["blueprint_id"] == "bp_4"


def test_the_same_question_again_is_not_a_spare(fake):
    """Its answer was shown. A spare has to be a question they have not met."""
    original = checking.Candidate(
        slot=spares.SPARE_POSITION_BASE + 3, type_key="mc",
        payload={**ITEMS["mc"]["payload"], "prompt": "A new question? 10003"},
        key=ITEMS["mc"]["key"], concept_node_id="n1")
    stored = write([missed(question_hash=original.hash_of())])
    assert stored == []
    assert fake.items == []


def test_a_question_asked_before_is_not_a_spare_either(fake):
    recent = checking.Candidate(
        slot=0, type_key="mc",
        payload={**ITEMS["mc"]["payload"], "prompt": "A new question? 10003"},
        key=ITEMS["mc"]["key"], concept_node_id="n1")
    assert write([missed()], recent_hashes=frozenset({recent.hash_of()})) == []


def test_a_spare_that_fails_its_gate_is_not_stored(fake):
    async def gate(candidates):
        return [checking.Candidate(
            slot=c.slot, type_key=c.type_key, payload=c.payload,
            key={"correct": [99]}, concept_node_id=c.concept_node_id)
            for c in candidates]

    assert write([missed()], gate=gate) == []


# ── what cannot have one ────────────────────────────────────────────────────


def test_a_missed_diagram_has_no_spare(fake):
    """A `label` question is its diagram, drawn and verified by its own
    stage. It goes to Quick Reviews."""
    assert write([missed(type="label")]) == []
    assert spares.can_spare(missed(type="label")) is False


def test_a_question_with_no_concept_has_no_spare():
    assert spares.can_spare(missed(concept_node_id=None)) is False


def test_a_spare_is_never_spared():
    assert spares.can_spare(missed(is_spare=True)) is False


def test_missing_names_only_the_misses_still_without_one():
    have = {spares.SPARE_POSITION_BASE + 3}
    owed = spares.missing([missed(), missed("qi_5", 5), missed("qi_6", 6, type="label")], have)
    assert [item["id"] for item in owed] == ["qi_5"]


# ── never the reason something else fails ───────────────────────────────────


def test_a_writer_that_raises_costs_the_spare_and_nothing_else(fake):
    assert write([missed()], write_batch=writer(fail=True)) == []


# ── when they are written ───────────────────────────────────────────────────


@pytest.mark.parametrize("body, answered, final", [
    ({"round": "main"}, {"outcome": "wrong", "can_try_again": False}, True),
    # One attempt left: not a miss yet.
    ({"round": "main"}, {"outcome": "wrong", "can_try_again": True}, False),
    ({"round": "main"}, {"outcome": "partial", "can_try_again": False}, False),
    ({"round": "main"}, {"outcome": "correct", "can_try_again": False}, False),
    # The retry round's own misses go to Quick Reviews.
    ({"round": "retry"}, {"outcome": "wrong", "can_try_again": False}, False),
])
def test_a_spare_is_started_by_a_final_miss_in_the_main_round(body, answered, final):
    assert wire._is_final_miss(body, answered) is final


def test_the_retry_intro_writes_what_is_still_missing(monkeypatch):
    written: list[list[str]] = []

    async def write_spares(session_id, items, *, user_id, course_id):
        written.append([str(i["id"]) for i in items])

    monkeypatch.setattr(wire, "_write_spares", write_spares)
    monkeypatch.setattr(wire.spare_writer, "spare_positions",
                        lambda session_id: {spares.SPARE_POSITION_BASE + 3})
    asyncio.run(wire._spares_ready(
        "qs_1", [missed(), missed("qi_5", 5)], user_id="u1", course_id="c1"))
    assert written == [["qi_5"]]


def test_the_retry_intro_writes_nothing_when_every_spare_exists(monkeypatch):
    async def write_spares(*_a, **_k):
        raise AssertionError("nothing is owed")

    monkeypatch.setattr(wire, "_write_spares", write_spares)
    monkeypatch.setattr(wire.spare_writer, "spare_positions",
                        lambda session_id: {spares.SPARE_POSITION_BASE + 3})
    asyncio.run(wire._spares_ready("qs_1", [missed()], user_id="u1", course_id="c1"))


def test_the_retry_intro_stops_waiting_but_the_writing_carries_on(monkeypatch):
    """The student is looking at a screen. Past the bound the round is
    built from what exists."""
    finished = []

    async def slow(session_id, items, *, user_id, course_id):
        await asyncio.sleep(0.05)
        finished.append(True)

    async def scenario():
        monkeypatch.setattr(wire, "_write_spares", slow)
        monkeypatch.setattr(wire, "SPARE_WAIT_S", 0.001)
        monkeypatch.setattr(wire.spare_writer, "spare_positions", lambda session_id: set())
        await wire._spares_ready("qs_1", [missed()], user_id="u1", course_id="c1")
        assert finished == []
        await asyncio.sleep(0.1)
        assert finished == [True]

    asyncio.run(scenario())


# ── the intro's list (handoff §6.7) ─────────────────────────────────────────


class _Miss:
    def __init__(self, wager):
        self.wager = wager


@pytest.mark.parametrize("wager, mastery, reason", [
    ("certain", 0.9, "sure"),
    ("fairly", 0.9, "sure"),
    # Sure beats weak: they did not know that they did not know.
    ("certain", 0.1, "sure"),
    ("unsure", 0.1, "weak"),
    ("unsure", 0.9, None),
])
def test_each_missed_question_says_why_it_was_picked(wager, mastery, reason):
    row = wire._missed_row(
        {"id": "qi_3", "type": "mc", "concept_node_id": "n1",
         "payload": {"prompt": "What pairs up first?"}},
        _Miss(wager), {"n1": {"name": "Meiosis", "mastery": mastery}})
    assert row == {"item_id": "qi_3", "concept": "Meiosis",
                   "prompt": "What pairs up first?", "type": "mc", "reason": reason}


def test_a_concept_that_cannot_be_named_is_listed_without_a_reason():
    row = wire._missed_row(
        {"id": "qi_3", "type": "mc", "concept_node_id": "gone", "payload": {}},
        _Miss("unsure"), {})
    assert (row["concept"], row["reason"]) == ("", None)


# ── what the summary is told about the retry round ──────────────────────────


def test_a_retry_answer_is_listed_on_the_question_it_fixed():
    """It is recorded against the new version's row, which the student
    never sees listed. "Fixed on retry" is a fact about the question."""
    items = [
        {"id": "qi_3", "position": 3, "responses": [{"round": "main", "outcome": "wrong"}]},
        {"id": "qi_4", "position": 4, "responses": [{"round": "main", "outcome": "correct"}]},
    ]
    merged = wire._with_retry_answers(
        items, {"3": [{"round": "retry", "outcome": "correct"}]})
    assert [r["round"] for r in merged[0]["responses"]] == ["main", "retry"]
    assert merged[1]["responses"] == items[1]["responses"]
    # The main round's own rows are not changed under whoever read them.
    assert len(items[0]["responses"]) == 1


def test_retry_answers_are_found_by_the_spares_position(monkeypatch):
    monkeypatch.setattr(wire.store, "session_items", lambda session_id, spares=False: [
        {"id": "sp_1", "position": spares_mod.SPARE_POSITION_BASE + 3},
        {"id": "sp_2", "position": spares_mod.SPARE_POSITION_BASE + 5},
    ])
    monkeypatch.setattr(wire.store, "responses_for", lambda ids: {
        "sp_1": [{"round": "retry", "outcome": "correct", "xp_delta": 4}]})
    assert wire._retry_answers("qs_1") == {
        "3": [{"round": "retry", "outcome": "correct", "xp_delta": 4}]}


def test_a_failed_read_costs_the_retry_squares_not_the_summary(monkeypatch):
    def down(*_a, **_k):
        raise RuntimeError("postgrest is down")

    monkeypatch.setattr(wire.store, "session_items", down)
    assert wire._retry_answers("qs_1") == {}


def test_the_sessions_xp_is_every_answer_of_both_rounds():
    """It was stamped as 0 on every session: each answer recorded its own
    change and nothing added them up."""
    items = [
        {"responses": [{"xp_delta": -6}, {"xp_delta": 0}]},
        {"responses": [{"xp_delta": 10}]},
        {"responses": []},
    ]
    assert wire._net_xp(items, {"3": [{"xp_delta": 4}]}) == 8
    assert wire._net_xp([], {}) == 0


# ── which spare stands in for which miss ────────────────────────────────────


class _Picked:
    def __init__(self, item_id):
        self.item_id, self.concept_node_id, self.type_key = item_id, "n1", "mc"


def _row(item_id, position, **over):
    return {"id": item_id, "position": position, "type": "mc", "concept_node_id": "n1",
            "difficulty": "medium", "question_hash": f"h-{item_id}", **over}


def test_a_miss_takes_the_spare_written_for_it():
    """Two misses of one concept and type: matched on shape alone, each
    could be handed the other's, and "fixed on retry" would then be drawn
    on the wrong question."""
    rendered = {"items": [_row("qi_3", 3), _row("qi_5", 5)]}
    pool = [_row("sp_for_5", spares.SPARE_POSITION_BASE + 5),
            _row("sp_for_3", spares.SPARE_POSITION_BASE + 3)]
    chosen = wire._spares_for(rendered, pool, [_Picked("qi_3"), _Picked("qi_5")])
    assert {miss: spare.item_id for miss, spare in chosen.items()} == {
        "qi_3": "sp_for_3", "qi_5": "sp_for_5"}


def test_an_older_sessions_spares_are_still_matched_on_shape():
    rendered = {"items": [_row("qi_3", 3)]}
    pool = [_row("sp_old", 40)]
    chosen = wire._spares_for(rendered, pool, [_Picked("qi_3")])
    assert chosen["qi_3"].item_id == "sp_old"


def test_no_spare_is_handed_to_two_misses():
    rendered = {"items": [_row("qi_3", 3), _row("qi_5", 5)]}
    pool = [_row("sp_for_3", spares.SPARE_POSITION_BASE + 3)]
    chosen = wire._spares_for(rendered, pool, [_Picked("qi_3"), _Picked("qi_5")])
    assert list(chosen) == ["qi_3"]
