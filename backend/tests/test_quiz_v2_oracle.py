"""The quiz v2 oracle's judgements (step 21b; §21.3).

The oracle reads rows a real session actually wrote, so these tests are
about whether it would NOTICE — each one hands it a database in a broken
state and asserts it says so, and hands it a healthy one and asserts it
stays quiet.

A silent oracle is worse than no oracle: it is a green light nobody earned.
"""
from __future__ import annotations

from e2e_oracles import quiz_v2


SEALED = "enc2:0:AAAAAAAAAAAAAAAA:ZZZZ"


def item(id="qi_1", session="qs_1", **kw) -> dict:
    base = {"id": id, "session_id": session, "payload_json": SEALED,
            "key_json": SEALED, "hints_json": SEALED,
            "generation_meta": {"gate": "verified"}}
    base.update(kw)
    return base


def response(id="qr_1", item_id="qi_1", attempt=1, **kw) -> dict:
    base = {"id": id, "item_id": item_id, "round": "main", "attempt": attempt,
            "answer_json": SEALED, "feedback_json": SEALED}
    base.update(kw)
    return base


def healthy() -> dict:
    return {
        "sessions": [{"id": "qs_1", "user_id": "u1", "plan_json": SEALED}],
        "items": [item()],
        "responses": [response()],
        "events": [{"id": "qe_1", "meta": {"rung": 1, "source": "passage"}}],
        "xp_events": [
            {"id": "x1", "user_id": "u1", "amount": 100, "total_after": 100,
             "created_at": "2026-12-03T00:00:00Z"},
            {"id": "x2", "user_id": "u1", "amount": -40, "total_after": 60,
             "created_at": "2026-12-03T01:00:00Z"},
        ],
    }


def test_a_healthy_database_produces_no_findings():
    """The floor. An oracle that fires on a correct stack gets ignored."""
    assert quiz_v2.quiz_v2_findings(**healthy()) == []


def test_an_empty_database_produces_no_findings():
    assert quiz_v2.quiz_v2_findings(
        sessions=[], items=[], responses=[], events=[], xp_events=[]) == []


# ── (a) nothing a student or a model wrote is readable ─────────────────────


def test_a_plaintext_answer_key_is_caught():
    """`key_json` is the answer. Readable in the table is the worst version
    of the leak this whole design is built around."""
    state = healthy()
    state["items"] = [item(key_json='{"correct": [0]}')]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("key_json" in f.summary for f in found)


def test_a_plaintext_student_answer_is_caught():
    state = healthy()
    state["responses"] = [response(answer_json={"selected": [1]})]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("answer_json" in f.summary for f in found)


def test_jsonb_that_arrived_as_a_dict_is_plaintext():
    """PostgREST hands a JSONB column back as a dict, so a column that was
    never encrypted looks like one — that IS the tell."""
    assert not quiz_v2._looks_sealed({"correct": [0]})
    assert not quiz_v2._looks_sealed('{"correct": [0]}')


def test_ciphertext_reads_as_sealed():
    assert quiz_v2._looks_sealed(SEALED)


def test_a_column_that_was_never_written_is_not_a_leak():
    """An optional column with no value is absence, not plaintext."""
    assert quiz_v2._looks_sealed(None)


def test_the_finding_names_the_table_and_the_column():
    state = healthy()
    state["items"] = [item(hints_json='{"hints": []}')]
    summary = quiz_v2.quiz_v2_findings(**state)[0].summary
    assert "quiz_v2_items" in summary and "hints_json" in summary


# ── (b) the one plaintext table holds no prose ─────────────────────────────


def test_a_sentence_in_the_analytics_table_is_caught():
    """Invariant 14: `meta` is counts and enums. The note a student typed
    about a bad question belongs in the encrypted surface."""
    state = healthy()
    state["events"] = [{"id": "qe_1", "meta": {
        "reason": "unclear",
        "note": "this question makes no sense to me and the options all look "
                "the same which is really frustrating",
    }}]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("sentence-shaped" in f.summary for f in found)


def test_an_enum_and_a_count_are_fine():
    state = healthy()
    state["events"] = [{"id": "qe_1", "meta": {"reason": "wrong_key",
                                               "rung": 3, "withheld": False}}]
    assert quiz_v2.quiz_v2_findings(**state) == []


def test_the_finding_names_the_offending_key_not_its_value():
    """The evidence an operator reads must not itself carry the leak."""
    state = healthy()
    secret = "the mitochondria is the powerhouse of the cell and also " * 2
    state["events"] = [{"id": "qe_1", "meta": {"note": secret}}]
    found = quiz_v2.quiz_v2_findings(**state)[0]
    assert "qe_1:note" in found.evidence["keys"]
    assert secret not in str(found.evidence)


# ── (c) nothing is orphaned ────────────────────────────────────────────────


def test_an_item_whose_session_is_gone_is_caught():
    state = healthy()
    state["items"] = [item(session="qs_missing")]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("session is gone" in f.summary for f in found)


def test_a_response_whose_item_is_gone_is_caught():
    state = healthy()
    state["responses"] = [response(item_id="qi_missing")]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("item is gone" in f.summary for f in found)


# ── (d) one answer per attempt ─────────────────────────────────────────────


def test_two_responses_for_one_attempt_are_caught():
    """That triple is UNIQUE in the schema; two rows means the constraint is
    missing in this environment, which is how a double-tapped Check scores
    twice."""
    state = healthy()
    state["responses"] = [response("qr_1"), response("qr_2")]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("(item, round, attempt)" in f.summary for f in found)


def test_a_second_attempt_is_not_a_duplicate():
    """Try again is a real second attempt (§9.2)."""
    state = healthy()
    state["responses"] = [response("qr_1", attempt=1), response("qr_2", attempt=2)]
    assert quiz_v2.quiz_v2_findings(**state) == []


def test_the_same_attempt_in_the_retry_round_is_not_a_duplicate():
    state = healthy()
    state["responses"] = [response("qr_1"), response("qr_2", round="retry")]
    assert quiz_v2.quiz_v2_findings(**state) == []


# ── (e) a dropped item was never stored ────────────────────────────────────


def test_a_stored_dropped_item_is_caught():
    """A145: checking refuses it before the write, so a stored one means
    something wrote past the pipeline."""
    state = healthy()
    state["items"] = [item(generation_meta={"gate": "dropped"})]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("dropped" in f.summary for f in found)


def test_a_practice_item_is_allowed_to_be_stored():
    """It is served and simply never evidence — a real state, not a fault."""
    state = healthy()
    state["items"] = [item(generation_meta={"gate": "practice"})]
    assert quiz_v2.quiz_v2_findings(**state) == []


# ── (f) XP is derived, not invented ────────────────────────────────────────


def test_a_total_that_is_not_the_running_sum_is_caught():
    state = healthy()
    state["xp_events"] = [
        {"id": "x1", "user_id": "u1", "amount": 100, "total_after": 100,
         "created_at": "2026-12-03T00:00:00Z"},
        {"id": "x2", "user_id": "u1", "amount": 50, "total_after": 999,
         "created_at": "2026-12-03T01:00:00Z"},
    ]
    found = quiz_v2.quiz_v2_findings(**state)
    assert any("running sum" in f.summary for f in found)


def test_xp_going_down_is_not_a_fault():
    """§9.4: XP can drop — decay lowers it, a wrong answer lowers it."""
    assert quiz_v2.quiz_v2_findings(**healthy()) == []


def test_two_students_ledgers_are_summed_separately():
    """One running total across users would make every multi-student stack
    look broken."""
    state = healthy()
    state["xp_events"] = [
        {"id": "a1", "user_id": "u1", "amount": 100, "total_after": 100,
         "created_at": "2026-12-03T00:00:00Z"},
        {"id": "b1", "user_id": "u2", "amount": 70, "total_after": 70,
         "created_at": "2026-12-03T00:30:00Z"},
    ]
    assert quiz_v2.quiz_v2_findings(**state) == []


# ── the evidence sample stays bounded ──────────────────────────────────────


def test_a_finding_lists_a_sample_not_every_row():
    """A finding with ten thousand ids in it is a finding nobody reads."""
    state = healthy()
    state["items"] = [item(f"qi_{i}", session="qs_missing") for i in range(500)]
    found = quiz_v2.quiz_v2_findings(**state)[0]
    assert len(found.evidence["ids"]) <= quiz_v2._SAMPLE


def test_every_finding_carries_this_oracles_name():
    state = healthy()
    state["items"] = [item(key_json="{}", session="qs_missing")]
    assert all(f.oracle == "quiz_v2" for f in quiz_v2.quiz_v2_findings(**state))
