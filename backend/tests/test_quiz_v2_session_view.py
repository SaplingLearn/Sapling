"""Naming a session's concepts (`GET /sessions/{id}`, `/resume`; §7, §9.1).

An item row carries a concept NODE ID and nothing else — §3.2 keeps text out
of those rows on purpose — so the preview screen would otherwise have to ask
a student to confirm a quiz about `rich-node-cs-recursion`. These names are
read from the graph beside the session rather than stored on it.

Two rules do the work here, and both are about not inventing things:

- a concept the student's graph no longer holds is DROPPED, not named from
  the session, because there is no mastery to report next to it;
- a graph read that fails costs the preview its focus list and nothing else.
  A quiz with no focus section still asks its questions, and 500-ing a
  built session over a decorative list would throw away work the student
  already waited for.
"""
from __future__ import annotations

import asyncio

import pytest

from services.quiz_v2 import wire


def run(coro):
    return asyncio.run(coro)


def items(*pairs):
    return [
        {"id": f"qi_{i}", "position": i, "type": "mc", "concept_node_id": node_id}
        for i, node_id in enumerate(pairs)
    ]


@pytest.fixture
def graph(monkeypatch):
    """A student with two concepts on their graph, at known mastery."""
    nodes = [
        {"id": "n1", "concept_name": "Recursion"},
        {"id": "n2", "concept_name": "Control Flow"},
    ]
    monkeypatch.setattr("services.graph_service.get_graph",
                        lambda user_id: {"nodes": nodes})
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {i: {"p_known": 0.4} for i in ids})
    monkeypatch.setattr("learning.shown_mastery.shown_mastery",
                        lambda state: 0.4 if state else 0.0)
    return nodes


@pytest.fixture
def rendered(monkeypatch):
    """`sessions.render` stubbed, so these tests are about the names only."""
    box: dict = {}

    def render(session_id, *, user_id):
        return {"session": {"id": session_id}, "items": box.get("items", []),
                "resume_position": None}

    monkeypatch.setattr(wire.session_service, "render", render)
    return box


# ── the names a preview needs ───────────────────────────────────────────────


def test_a_session_carries_its_concepts(graph, rendered):
    rendered["items"] = items("n1", "n2")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["name"] for c in view["concepts"]] == ["Recursion", "Control Flow"]


# The two tests below assert the LEARNING SYSTEM IS CONNECTED: a concept's
# shown mastery, and "stale" coming from the loop's own due date. #985 ships
# quiz v2 with that seam OFF (`wire.LEARNING_SYSTEM`, build manual §1b
# override 3), so with no learner state a concept reads UNMEASURED_SHOWN and
# nothing is ever stale — which is correct here and wrong on the branch that
# adds the connection back.
#
# Skipped, not deleted: they are the spec `feat/quiz-v2-learning-system`
# un-skips, and the only machine-checkable record that the seam re-wires the
# right two things.
@pytest.mark.skip(reason="learning-system seam off in #985; feat/quiz-v2-learning-system un-skips")
def test_each_concept_carries_the_number_the_graph_shows(graph, rendered):
    """Shown mastery (Q10), not `p_known`: the preview sits next to the
    knowledge map, and two different numbers for one concept is a bug a
    student notices before we do."""
    rendered["items"] = items("n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"][0]["mastery"] == 0.4


def test_a_concept_is_named_once_however_many_items_ask_about_it(graph, rendered):
    rendered["items"] = items("n1", "n1", "n2", "n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["concept_id"] for c in view["concepts"]] == ["n1", "n2"]


def test_the_order_is_the_order_the_quiz_asks_in(graph, rendered):
    """Read out loud on the preview. A student who chose Control Flow first
    should see it first, not wherever the alphabet puts it."""
    rendered["items"] = items("n2", "n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["concept_id"] for c in view["concepts"]] == ["n2", "n1"]


def test_a_concept_the_graph_no_longer_holds_is_dropped(graph, rendered):
    """Not named from the session row: a deleted course's node has no
    mastery to report, and a row with an invented number beside it would be
    worse than no row."""
    rendered["items"] = items("n1", "gone")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert [c["concept_id"] for c in view["concepts"]] == ["n1"]


def test_an_item_with_no_concept_adds_nothing(graph, rendered):
    rendered["items"] = [{"id": "qi_0", "position": 0, "type": "mc",
                          "concept_node_id": None}]
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"] == []


# ── the names never cost the session ────────────────────────────────────────


def test_the_items_and_resume_position_are_untouched(graph, rendered):
    """Additive: the payload the session screen already reads is the same
    payload, with one more key."""
    rendered["items"] = items("n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["items"] == rendered["items"]
    assert view["resume_position"] is None
    assert view["session"]["id"] == "qs_1"


def test_a_failed_graph_read_costs_the_list_not_the_session(monkeypatch, rendered):
    """A quiz with no focus section still asks its questions. Failing the
    whole request would throw away a generation the student waited ten
    seconds for."""
    def explode(user_id):
        raise RuntimeError("graph down")

    monkeypatch.setattr("services.graph_service.get_graph", explode)
    rendered["items"] = items("n1")
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"] == []
    assert view["items"] == rendered["items"]


def test_no_graph_is_read_when_no_item_names_a_concept(monkeypatch, rendered):
    """The read is a graph fetch plus a state read. A session that cannot
    use them should not pay for them."""
    calls = []
    monkeypatch.setattr("services.graph_service.get_graph",
                        lambda user_id: calls.append(user_id) or {"nodes": []})
    rendered["items"] = []
    view = run(wire.session_view("qs_1", user_id="u1"))
    assert view["concepts"] == []
    assert calls == []


# ── the hub's resume card (§9.6) ────────────────────────────────────────────


@pytest.fixture
def resumable(monkeypatch):
    """`sessions.resumable` and the item/response reads behind the card."""
    box: dict = {"session": None, "items": [], "answers": {}}

    monkeypatch.setattr(wire.session_service, "resumable",
                        lambda user_id, *, course_id=None: box["session"])
    monkeypatch.setattr(wire.store, "session_items",
                        lambda session_id: box["items"])
    monkeypatch.setattr(wire.store, "responses_for",
                        lambda ids: box["answers"])
    return box


def test_no_session_is_a_real_answer(resumable):
    """A student with nothing to resume gets no card, not an empty one."""
    assert run(wire.resume(user_id="u1", course_id=None)) == {"session": None}


def test_the_card_is_told_how_far_in_they_got(graph, resumable):
    resumable["session"] = {"id": "qs_1", "status": "abandoned"}
    resumable["items"] = items("n1", "n1", "n1", "n1")
    resumable["answers"] = {"qi_0": [{"outcome": "correct"}],
                            "qi_1": [{"outcome": "wrong"}]}
    found = run(wire.resume(user_id="u1", course_id=None))
    assert found["progress"] == {"answered": 2, "total": 4}


def test_the_card_is_told_what_the_quiz_was_about(graph, resumable):
    """"Resume Recursion" is a decision a student can make at a glance; a
    session id is not."""
    resumable["session"] = {"id": "qs_1", "status": "abandoned"}
    resumable["items"] = items("n1")
    found = run(wire.resume(user_id="u1", course_id=None))
    assert [c["name"] for c in found["concepts"]] == ["Recursion"]


def test_the_sessions_ciphertext_never_leaves(graph, resumable):
    """`plan_json` is the encrypted plan. The card has no use for it, and a
    payload that carries a column the browser cannot read is how a
    dependency nobody intended gets made."""
    resumable["session"] = {"id": "qs_1", "status": "abandoned",
                            "plan_json": "enc2:0:zzz"}
    resumable["items"] = items("n1")
    found = run(wire.resume(user_id="u1", course_id=None))
    assert "plan_json" not in found["session"]
    assert found["session"]["id"] == "qs_1"


def test_a_failed_detail_read_still_offers_the_card(monkeypatch, resumable):
    """A plainer card beats a hub that will not paint."""
    resumable["session"] = {"id": "qs_1", "status": "abandoned"}

    def explode(session_id):
        raise RuntimeError("db down")

    monkeypatch.setattr(wire.store, "session_items", explode)
    found = run(wire.resume(user_id="u1", course_id=None))
    assert found["session"]["id"] == "qs_1"
    assert found["progress"] == {"answered": 0, "total": 0}


# ── where a session says it came from (§3.1) ────────────────────────────────


def test_every_entry_the_catalog_allows_is_one_the_database_allows():
    """`quiz_v2_sessions.entry` is a CHECK constraint. A value the catalog
    hands through that the constraint refuses does not log a bad label — it
    fails the INSERT, and the student's quiz never generates."""
    from pathlib import Path

    from services.quiz_v2 import catalog

    sql = Path("db/migrations/20261206200100_quiz_v2_sessions.sql").read_text(
        encoding="utf-8")
    allowed = sql.split("entry           TEXT NOT NULL CHECK (entry IN (", 1)[1]
    allowed = allowed.split("))", 1)[0]
    named = {part.strip().strip("',") for part in allowed.replace("\n", " ").split()}
    assert set(catalog.ENTRIES) <= named - {""}


def test_an_entry_nobody_recognises_becomes_the_default():
    """The client's `?from=` has its own vocabulary (`link`, `nav`, `hub`).
    Telemetry must never be the reason a quiz does not get built."""
    from services.quiz_v2 import catalog

    assert catalog.entry_or_default("link") == catalog.DEFAULT_ENTRY
    assert catalog.entry_or_default(None) == catalog.DEFAULT_ENTRY
    assert catalog.entry_or_default("") == catalog.DEFAULT_ENTRY


def test_a_recognised_entry_is_kept():
    from services.quiz_v2 import catalog

    assert catalog.entry_or_default("hub_up_next") == "hub_up_next"


# ── a session knows its course even when the link did not (§9.6) ────────────


def test_the_course_is_read_off_the_concept_when_the_link_omits_it(monkeypatch):
    """`buildQuizHref` carries exactly one target, so "Quiz this concept"
    and the hub's Up next card both arrive with a concept and no course. A
    session with no course is invisible to the hub's resume card and absent
    from that course's history — and the node the student picked knows its
    course perfectly well."""
    monkeypatch.setattr(
        "services.graph_service.get_graph",
        lambda user_id: {"nodes": [
            {"id": "n1", "concept_name": "Recursion", "course_id": "c1"},
        ]},
    )
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {})
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    _needs, course = wire._concept_needs("u1", None, ["n1"])
    assert course == "c1"


def test_an_explicit_course_is_never_overruled(monkeypatch):
    monkeypatch.setattr(
        "services.graph_service.get_graph",
        lambda user_id: {"nodes": [
            {"id": "n1", "concept_name": "Recursion", "course_id": "c1"},
        ]},
    )
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {})
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    _needs, course = wire._concept_needs("u1", "c1", ["n1"])
    assert course == "c1"


def test_a_concept_with_no_course_leaves_the_session_without_one(monkeypatch):
    """Better than inventing one: a quiz filed under the wrong course would
    show up on a hub the student never asked about it from."""
    monkeypatch.setattr(
        "services.graph_service.get_graph",
        lambda user_id: {"nodes": [{"id": "n1", "concept_name": "Recursion"}]},
    )
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {})
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    _needs, course = wire._concept_needs("u1", None, ["n1"])
    assert course is None


# ── a concept is due when its review date has passed (§8.5) ─────────────────


def _needs_with_due_dates(monkeypatch, **due_at):
    """`_concept_needs` over one concept per keyword, each with that review
    date on its learner state (None for a state that was never scheduled),
    plus `unseen`, which has no state at all."""
    from learning.learner_state import LearnerState

    monkeypatch.setattr(
        "services.graph_service.get_graph",
        lambda user_id: {"nodes": [
            {"id": node_id, "concept_name": node_id.title(), "course_id": "c1"}
            for node_id in (*due_at, "unseen")
        ]},
    )
    monkeypatch.setattr(
        "learning.learner_state.read_states",
        lambda user_id, ids: {
            node_id: LearnerState(user_id=user_id, node_id=node_id, p_known=0.6,
                                  fsrs_due_at=when, exists=True)
            for node_id, when in due_at.items()
        },
    )
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    needs, _course = wire._concept_needs("u1", "c1", [*due_at, "unseen"])
    return {need.node_id: need for need in needs}


@pytest.mark.skip(reason="learning-system seam off in #985; feat/quiz-v2-learning-system un-skips")
def test_stale_is_the_learning_systems_own_due(monkeypatch):
    """One definition of due for the whole app: the review date FSRS
    scheduled has passed. The quiz used to work out its own from
    retrievability, and could call a concept fine that the Hub called due."""
    from datetime import UTC, datetime, timedelta

    now = datetime.now(UTC)
    needs = _needs_with_due_dates(
        monkeypatch,
        overdue=now - timedelta(days=2),
        ahead=now + timedelta(days=2),
        unscheduled=None,
    )

    assert needs["overdue"].stale
    assert not needs["ahead"].stale
    assert not needs["unscheduled"].stale


def test_a_concept_never_learned_is_not_stale(monkeypatch):
    """It has no state at all, so there is nothing to have forgotten.
    Counting it as due as well as unmastered would charge it twice and make
    a fresh course look like a backlog."""
    needs = _needs_with_due_dates(monkeypatch)

    assert not needs["unseen"].stale


def test_due_agrees_with_the_function_the_rest_of_the_app_asks():
    """The adapter hands the learner model's row to `learner_next.is_due`
    and adds nothing of its own, the instant of the date included."""
    from datetime import UTC, datetime

    from learning.learner_next import ConceptState, is_due
    from learning.learner_state import LearnerState
    from services.quiz_v2 import reviews

    at = datetime(2026, 12, 1, 18, tzinfo=UTC)
    state = LearnerState(user_id="u1", node_id="n1", p_known=0.6, fsrs_due_at=at)
    for now in (at.replace(hour=17), at, at.replace(hour=19)):
        assert reviews.is_due_state(state, now) is is_due(
            ConceptState(node_id="n1", p_known=0.6, fsrs_due_at=at), now)
    assert reviews.is_due_state(state, at), "the date itself is due"
    assert not reviews.is_due_state(None, at)


# ── the picker's tiles (§7, §16.4) ──────────────────────────────────────────


@pytest.fixture
def course_graph(monkeypatch):
    """Four concepts on one course, so the picker has a course to browse."""
    nodes = [
        {"id": f"n{i}", "concept_name": name, "course_id": "c1"}
        for i, name in enumerate(["Recursion", "Control Flow", "Pointers", "Types"])
    ]
    monkeypatch.setattr("services.graph_service.get_graph",
                        lambda user_id: {"nodes": nodes})
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {})
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    monkeypatch.setattr("learning.shown_mastery.shown_mastery", lambda state: 0.0)
    return nodes


def test_the_picker_gets_the_whole_course_not_the_planner_fallback(
        course_graph, monkeypatch):
    """The Builder's whole job is browsing. Three concepts is what the
    PLANNER falls back to when nobody chose, and serving that to a picker
    would hide most of the course behind nothing."""
    monkeypatch.setattr(wire, "_units_for", lambda user_id, course_id: {})
    found = run(wire.setup(user_id="u1", course_id="c1", concepts=[], entry=None))
    assert len(found["concepts"]) == 4


def test_a_chosen_concept_is_still_in_the_list(course_graph, monkeypatch):
    """Setup draws the chosen cards from this same list, so dropping them
    would leave the screen unable to name what the student picked."""
    monkeypatch.setattr(wire, "_units_for", lambda user_id, course_id: {})
    found = run(wire.setup(user_id="u1", course_id="c1", concepts=["n2"], entry=None))
    assert "n2" in [c["concept_id"] for c in found["concepts"]]
    assert found["chosen"] == ["n2"]


def test_a_concept_the_student_does_not_have_is_not_echoed(course_graph, monkeypatch):
    """A stale link naming a deleted concept must not pre-tick a card that
    does not exist."""
    monkeypatch.setattr(wire, "_units_for", lambda user_id, course_id: {})
    found = run(wire.setup(user_id="u1", course_id="c1", concepts=["gone"], entry=None))
    assert found["chosen"] == []


def test_a_tile_carries_the_unit_it_belongs_to(course_graph, monkeypatch):
    """A shelf in the Builder is the same shelf as the roadmap's, because
    both read the course outline. A second grouping of one course is a
    second mental model of it."""
    monkeypatch.setattr(wire, "_units_for", lambda user_id, course_id: {
        "n0": {"unit": "Program Structure", "exams": ["Midterm 2"]}})
    found = run(wire.setup(user_id="u1", course_id="c1", concepts=[], entry=None))
    tile = next(t for t in found["concepts"] if t["concept_id"] == "n0")
    assert tile["unit"] == "Program Structure"
    assert tile["exams"] == ["Midterm 2"]


def test_a_course_with_no_outline_still_has_concepts(course_graph, monkeypatch):
    """Worth quizzing either way: they come back unshelved rather than not
    at all."""
    def explode(user_id, course_id):
        raise RuntimeError("no outline")

    monkeypatch.setattr("services.topic_checklist_service.get_checklist", explode)
    found = run(wire.setup(user_id="u1", course_id="c1", concepts=[], entry=None))
    assert len(found["concepts"]) == 4
    assert all(t["unit"] == "" for t in found["concepts"])


def test_the_course_root_is_not_a_concept(monkeypatch):
    """A subject root is the COURSE wearing a node's clothes: no material of
    its own, so a quiz about it is a quiz about nothing. In the picker it
    reads as a concept the student has never heard of."""
    monkeypatch.setattr(
        "services.graph_service.get_graph",
        lambda user_id: {"nodes": [
            {"id": "subject_root__c1", "concept_name": "CS101", "course_id": "c1",
             "is_subject_root": True},
            {"id": "n1", "concept_name": "Recursion", "course_id": "c1"},
        ]},
    )
    monkeypatch.setattr("learning.learner_state.read_states",
                        lambda user_id, ids: {})
    monkeypatch.setattr("learning.misconceptions.open_for",
                        lambda user_id, ids: [])
    monkeypatch.setattr(wire, "_units_for", lambda user_id, course_id: {})
    found = run(wire.setup(user_id="u1", course_id="c1", concepts=[], entry=None))
    assert [c["concept_id"] for c in found["concepts"]] == ["n1"]
