"""An answer at /quiz writes evidence and moves mastery, on the real database.

Quiz v2 shipped (#985) with `wire.LEARNING_SYSTEM = False`: an answer was
graded and stored and nothing reached the learner model. #1015 turned it on.
The unit suite stubs the database, so it cannot show the three things that
only exist against Postgres:

- `learning_evidence_commit` validates every event against an explicit key
  ALLOWLIST. Quiz v2 is the only writer that sends `surface_type`, so before
  `…_evidence_commit_accepts_quiz_surface.sql` every graded quiz v2 answer
  failed its evidence write with "Invalid evidence transaction envelope".
- the journal row names the question type it came from (A162);
- the learner state for the concept is created or moved by that one answer.

The session and its item are written through the quiz's own store (so the
sealed columns are bound as in production) and the answer goes through
`wire.answer`, the body of `POST /api/quiz/v2/items/{id}/answer`.
"""

import asyncio

import pytest

from tests.integration.conftest import COURSE_CS, USER_ACTIVE

pytestmark = pytest.mark.integration

NODE = "rich-node-cs-recursion"
QUESTION_HASH = "itquizv2evidence01"


def _serve_one_mc(*, key_source: str) -> str:
    """One multiple-choice item in a session under way; returns the item id."""
    from services.quiz_v2 import store

    session_id = store.new_session_id()
    store.create_session(
        session_id=session_id,
        user_id=USER_ACTIVE,
        course_id=COURSE_CS,
        entry="builder",
        plan={},
        length="quick",
        preset="custom",
        types=["mc"],
        budget_ms=0,
    )
    store.update_session(session_id, user_id=USER_ACTIVE, status=store.IN_PROGRESS)
    item = store.ItemRow(
        id=store.new_item_id(),
        session_id=session_id,
        position=1,
        type="mc",
        payload={
            "prompt": "What must every recursive function have?",
            "concept": {"id": NODE, "name": "Recursion"},
            "source": {"kind": "material"},
            "options": ["A base case", "A loop", "A global variable", "Two arguments"],
        },
        concept_node_id=NODE,
        question_hash=QUESTION_HASH,
        recommended_ms=60_000,
        generation_meta={"gate": "verified", "key_source": key_source},
    )
    store.insert_items([store.item_row(item, key={"correct": [0]}, hints=[])])
    return item.id


def _journal(db_conn) -> list[dict]:
    return db_conn.execute(
        "SELECT event_type, surface_type, part_index, question_hash "
        "FROM node_mastery_events WHERE node_id = %s AND question_hash = %s",
        (NODE, QUESTION_HASH),
    ).fetchall()


def _state(db_conn) -> dict | None:
    return db_conn.execute(
        "SELECT p_known, opps, last_evidence_at FROM learner_state "
        "WHERE user_id = %s AND node_id = %s",
        (USER_ACTIVE, NODE),
    ).fetchone()


def test_a_correct_answer_writes_evidence_and_moves_mastery(db_conn):
    from services.grounding import provenance
    from services.quiz_v2 import wire

    assert wire.LEARNING_SYSTEM is True, "the seam is on: an answer reaches apply_graph_update"
    item_id = _serve_one_mc(key_source=provenance.KEY_COURSE_MATERIAL)
    before = _state(db_conn)
    assert _journal(db_conn) == []

    answered = asyncio.run(
        wire.answer(item_id, user_id=USER_ACTIVE, body={"answer": {"selected": [0]}, "attempt": 1})
    )

    assert answered["outcome"] == "correct"
    assert answered["mastery"]["moved"] is True, answered["mastery"]
    assert [c["concept_id"] for c in answered["mastery"]["concepts"]] == [NODE]

    # The journal: one evidence row, and it says which question type wrote it.
    rows = _journal(db_conn)
    assert len(rows) == 1, rows
    assert rows[0]["event_type"] == "evidence"
    assert rows[0]["surface_type"] == "mc"
    assert rows[0]["part_index"] is None, "a single-answer item is not a part"

    # The learner model: the concept has one more graded answer, and a
    # correct one raised the belief.
    after = _state(db_conn)
    assert after is not None, "the answer created or kept the concept's learner state"
    assert after["opps"] == (before["opps"] if before else 0) + 1
    assert after["last_evidence_at"] is not None
    if before is not None:
        assert after["p_known"] > before["p_known"]


def test_an_answer_whose_key_is_not_from_course_material_writes_nothing(db_conn):
    """Trov #175, still true with the seam on: the answer is graded and
    stored, and it is not evidence."""
    from services.grounding import provenance
    from services.quiz_v2 import wire

    item_id = _serve_one_mc(key_source=provenance.KEY_UNGROUNDED)
    before = _state(db_conn)

    answered = asyncio.run(
        wire.answer(item_id, user_id=USER_ACTIVE, body={"answer": {"selected": [0]}, "attempt": 1})
    )

    assert answered["outcome"] == "correct"
    assert answered["mastery"]["moved"] is False
    assert _journal(db_conn) == []
    assert _state(db_conn) == before
    stored = db_conn.execute(
        "SELECT outcome FROM quiz_v2_item_responses WHERE item_id = %s", (item_id,)
    ).fetchall()
    assert [row["outcome"] for row in stored] == ["correct"]
