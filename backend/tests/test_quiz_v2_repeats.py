"""The repeat guard covers this quiz's own questions (spec §6.5 step 4).

Until this file's subject existed, the guard read the OLD quiz's attempts
and nothing else, and the writer was never shown the list at all. So a
student's second quiz on a concept could be their first one again, and the
only thing that could notice was the check that drops a repeat, after the
call that wrote it had been paid for.

Three facts are held here: the store returns what this student was asked,
per concept; the SAME entries are the hashes refused and the stems the
writer is shown; and the scripted writer steps round them, so a second
function-mode session on a concept is still a full one.
"""
from __future__ import annotations

import asyncio

import pytest

from quiz_v2_fixtures import ITEMS
from services import encryption
from services.quiz_v2 import checking, planner, store, wire, writing
from services.quiz_v2.shared import repetition
from test_quiz_v2_variants import function_mode  # noqa: F401  (a fixture)

USER = "user_1"


def _row(item_id, node, qhash, prompt, *, created="2026-12-01T10:00:00+00:00"):
    row = {"id": item_id, "concept_node_id": node, "question_hash": qhash,
           "created_at": created, "quiz_v2_sessions": {"user_id": USER}}
    row["payload_json"] = encryption.encrypt_json(
        {"prompt": prompt}, bind=encryption.bind(store.ITEMS, "payload_json", row))
    return row


class _Items:
    """`quiz_v2_items`, answering one select and remembering what it asked."""

    def __init__(self, rows):
        self.rows, self.asked = rows, []

    def select(self, cols="*", filters=None, order=None, limit=None, **kw):
        self.asked.append({"cols": cols, "filters": dict(filters or {}),
                           "order": order, "limit": limit})
        return list(self.rows)


@pytest.fixture
def items(monkeypatch):
    def use(rows):
        fake = _Items(rows)
        monkeypatch.setattr(store, "table", lambda name: fake)
        return fake
    return use


# ── the read ────────────────────────────────────────────────────────────────


def test_the_read_is_the_students_own_served_questions(items):
    fake = items([_row("qi_1", "n1", "h1", "What does meiosis halve?")])
    assert store.recent_questions(USER, ["n1"]) == {
        "n1": [("h1", "What does meiosis halve?")]}
    asked = fake.asked[0]
    assert asked["filters"]["quiz_v2_sessions.user_id"] == f"eq.{USER}"
    assert "quiz_v2_sessions!inner(user_id)" in asked["cols"]
    # A spare the student was never shown is not something they were asked.
    assert asked["filters"]["is_spare"] == "is.false"
    assert asked["order"].startswith("created_at.desc")
    assert asked["limit"] == store.RECENT_SCAN_ROWS


def test_the_writer_is_shown_the_question_not_only_its_prompt(items):
    """A true/false prompt is "True or false?": a do-not-repeat list of
    that, fifteen times, tells the writer nothing it can steer round."""
    row = _row("qi_1", "n1", "h1", "True or false?")
    row["payload_json"] = encryption.encrypt_json(
        {"prompt": "True or false?", "statement": "Crossing over happens in prophase II.",
         "calculation": False},
        bind=encryption.bind(store.ITEMS, "payload_json", row))
    items([row])
    assert store.recent_questions(USER, ["n1"]) == {
        "n1": [("h1", "True or false? Crossing over happens in prophase II.")]}


def test_a_diagram_is_not_remembered_as_a_repeat(items):
    """A drawn diagram's prompt is one fixed sentence and its chips are the
    parts' names: the same identity every time, so remembering it would
    mean a concept is labelled once, ever."""
    fake = items([])
    store.recent_questions(USER, ["n1"])
    assert fake.asked[0]["filters"]["type"] == "not.in.(label)"


def test_each_concept_keeps_its_newest_and_each_question_once(items):
    rows = [_row(f"qi_{n}", "n1", f"h{n}", f"Question {n}?") for n in range(20)]
    rows.insert(1, _row("qi_again", "n1", "h0", "Question 0?"))
    rows.append(_row("qi_other", "n2", "hx", "Another concept?"))
    items(rows)
    found = store.recent_questions(USER, ["n1", "n2"])
    assert [qhash for qhash, _ in found["n1"]] == [f"h{n}" for n in range(15)]
    assert found["n2"] == [("hx", "Another concept?")]


def test_nothing_is_read_for_nobody_or_nothing(items):
    fake = items([])
    assert store.recent_questions("", ["n1"]) == {}
    assert store.recent_questions(USER, []) == {}
    assert fake.asked == []


# ── one list: what is refused is what the writer was shown ──────────────────


def _concepts(*node_ids):
    return [planner.ConceptNeed(node_id=n, name=n.upper()) for n in node_ids]


def test_this_quizs_questions_come_first_then_the_old_quizs(monkeypatch):
    monkeypatch.setattr(
        store, "recent_questions",
        lambda user_id, nodes, **kw: {"n1": [("h1", "New one?"), ("h2", "New two?")]})
    monkeypatch.setattr(
        repetition, "recent_question_identities",
        lambda user_id, node, **kw: [
            repetition.RecentQuestion("h2", "New two?"),
            repetition.RecentQuestion("h9", "An old quiz question?")])
    asked = wire._recently_asked(USER, _concepts("n1", "n2"))
    assert asked["n1"] == [("h1", "New one?"), ("h2", "New two?"),
                           ("h9", "An old quiz question?")]
    assert wire._hashes_of(asked) == frozenset({"h1", "h2", "h9"})
    assert wire._stems_of(asked)["n1"] == [
        "New one?", "New two?", "An old quiz question?"]


def test_the_two_lists_are_capped_together(monkeypatch):
    monkeypatch.setattr(
        store, "recent_questions",
        lambda user_id, nodes, **kw: {"n1": [(f"h{n}", f"Q{n}?") for n in range(12)]})
    monkeypatch.setattr(
        repetition, "recent_question_identities",
        lambda user_id, node, **kw: [
            repetition.RecentQuestion(f"old{n}", f"Old {n}?") for n in range(12)])
    asked = wire._recently_asked(USER, _concepts("n1"))
    assert len(asked["n1"]) == store.RECENT_PER_CONCEPT
    assert len(wire._hashes_of(asked)) == len(wire._stems_of(asked)["n1"])


def test_a_read_that_fails_is_no_known_repeats_not_no_quiz(monkeypatch):
    def broken(*a, **kw):
        raise RuntimeError("the database is away")

    monkeypatch.setattr(store, "recent_questions", broken)
    monkeypatch.setattr(repetition, "recent_question_identities", broken)
    asked = wire._recently_asked(USER, _concepts("n1"))
    assert wire._hashes_of(asked) == frozenset()
    assert wire._stems_of(asked) == {"n1": []}


# ── the writer is shown it ──────────────────────────────────────────────────


def _spec(position=0, node="n1", type_key="mc"):
    return planner.PlannedItem(
        position=position, concept_node_id=node, concept_name="Meiosis",
        type_key=type_key, difficulty="medium")


def test_the_brief_lists_what_this_concept_was_already_asked():
    brief = writing._brief(_spec(), {}, None,
                           {"n1": ["What does meiosis halve?"], "n2": ["Elsewhere?"]})
    assert "do NOT write anything close to these, already asked:" in brief
    assert "- What does meiosis halve?" in brief
    assert "Elsewhere?" not in brief


def test_a_concept_never_asked_about_has_no_such_block():
    assert "already asked" not in writing._brief(_spec(), {}, None, {"n2": ["Q?"]})
    assert "already asked" not in writing._brief(_spec(), {})


def test_the_wire_hands_the_list_to_every_batch(monkeypatch):
    seen = {}

    async def write_items(specs, sources, **kw):
        seen.update(kw)
        return []

    monkeypatch.setattr(writing, "write_items", write_items)
    write = wire._write_batch(USER, "c1", avoid={"n1": ["Q?"]})
    asyncio.run(write([_spec()], {}))
    assert seen["avoid"] == {"n1": ["Q?"]}


# ── function mode: a second quiz on a concept is still a whole one ──────────


def _write(specs, avoid=None):
    return asyncio.run(writing.write_items(
        specs, {}, user_id=USER, course_id=None, avoid=avoid))


def test_the_scripted_writer_steps_round_what_was_already_asked(function_mode):  # noqa: F811
    specs = [_spec(n, type_key="sort") for n in range(4)]
    first = _write(specs)
    asked = {"n1": [c.payload["prompt"] for c in first]}
    second = _write(specs, avoid=asked)
    third = _write(specs, avoid={"n1": asked["n1"] + [c.payload["prompt"] for c in second]})

    hashes = [{c.hash_of() for c in batch} for batch in (first, second, third)]
    assert all(len(h) == len(specs) for h in hashes)
    assert not hashes[0] & hashes[1] and not hashes[1] & hashes[2] and not hashes[0] & hashes[2]
    refused = frozenset(hashes[0])
    for candidate in second:
        assert checking.check(candidate, recent_hashes=refused).servable
        assert candidate.key == ITEMS["sort"]["key"]


def test_without_the_list_the_second_quiz_is_the_first_again(function_mode):  # noqa: F811
    """Why the list has to reach the writer: the guard alone would drop
    every question of the second session."""
    specs = [_spec(n, type_key="sort") for n in range(4)]
    refused = frozenset(c.hash_of() for c in _write(specs))
    again = _write(specs)
    assert all(not checking.check(c, recent_hashes=refused).servable for c in again)
