"""Rows and calls shared by the learning loop's real-database tests (#927)."""

from __future__ import annotations

import hashlib
import uuid

from tests.integration.conftest import COURSE_CS, USER_ACTIVE


LOOP = "/api/learn/loop"
OFFERING = "rich-off-cs101-f25"


def _node(name, *, owner=USER_ACTIVE, course=COURSE_CS):
    from db.connection import table

    node_id = str(uuid.uuid4())
    table("graph_nodes").insert(
        {"id": node_id, "user_id": owner, "course_id": course, "concept_name": name}
    )
    return node_id


def _session(*, owner=USER_ACTIVE, state=None):
    from db.connection import table

    session_id = str(uuid.uuid4())
    table("sessions").insert(
        {
            "id": session_id,
            "user_id": owner,
            "offering_id": OFFERING,
            "mode": "socratic",
            "topic": "Integration goal persistence",
            "loop_state": state or {"phase": "probe"},
            "loop_state_rev": 0,
        }
    )
    return session_id


def _practice_bank(name, *, course=COURSE_CS):
    """Two authored synthetic capacity-only assets, never graded in this suite.

    Canonical encryption/hash conventions exercise the real item reader. One
    item is the protected posttest and the other the probe's practice reserve,
    leaving no diagnostic item, while allowing an actual practice proposal.
    """
    from db.connection import table
    from learning.checks import question_hash
    from services.check_item_service import concept_key
    from services.encryption import encrypt_if_present, encrypt_json

    for variant in range(2):
        prompt = f"Synthetic integration capacity asset {variant} for {name}."
        table("check_items").insert({
            "id": str(uuid.uuid4()), "course_id": course, "concept_key": concept_key(name),
            "format": "free", "difficulty": 2, "prompt": encrypt_if_present(prompt),
            "question_hash": question_hash(prompt),
            "reference_answer": encrypt_if_present("Synthetic capacity fixture, not a real assessment."),
            "final_answer": encrypt_if_present("fixture response"),
            "rubric_json": encrypt_json([{"id": "r1", "text": "Synthetic criterion"},
                                        {"id": "r2", "text": "Synthetic explanation"}]),
            "common_wrong_json": encrypt_json([{"key": "fixture", "text": "Synthetic mismatch"}]),
        })


def _body(session_id, *, user=USER_ACTIVE):
    return {"session_id": session_id, "user_id": user}


def _goal(
    client, session_id, target, text="Apply this concept in a private project", *, user=USER_ACTIVE
):
    return client.post(
        f"{LOOP}/goal",
        json={**_body(session_id, user=user), "goal": {"text": text, "target_node_ids": [target]}},
    )


def evidence(node, *, operation=None, tagged=True, **changes):
    key = uuid.uuid4().hex
    value = {
        "node_id": node,
        "channel": "free_response",
        "correct": True,
        "session_id": "atomic-integration-session",
        "question_hash": hashlib.sha256(key.encode()).hexdigest(),
        "check_item_id": f"atomic-{key}",
        "operation_id": operation or str(uuid.uuid4()),
        **changes,
    }
    if tagged:
        value["planning_provenance"] = {
            "check_item_id": value["check_item_id"],
            "difficulty": 2,
            "synthetic_idk": False,
            "previously_seen": False,
        }
    return value


def apply(value, *, owner=USER_ACTIVE):
    from services.graph_service import apply_graph_update

    return apply_graph_update(owner, {"evidence": [value]}, COURSE_CS)


def journal(db_conn, node):
    return db_conn.execute(
        "SELECT * FROM node_mastery_events WHERE node_id=%s ORDER BY created_at,evidence_seq,id",
        (node,),
    ).fetchall()
