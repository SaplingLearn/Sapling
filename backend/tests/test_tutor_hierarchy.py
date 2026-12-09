"""Tutor hierarchy (docs/design/tutor-plans-hierarchy.md): session kinds, a
chat that starts on the student's own message, and a chat's quick checks.

1. Every session the Tutor lists or opens says `kind` ("plan" | "chat" |
   "session") and `plan_id`, derived from data it already has.
2. A just-ask chat saves no canned greeting: started with the student's first
   message, that message is answered as its first turn on the stream (the
   JSON start refuses it); started empty,
   nothing is saved until the student writes.
3. "Check me on <concept>" in a chat poses ONE check item on that concept,
   graded by the same grader and written through the same evidence flush as
   a plan's check; Hint and Skip; nothing of a plan moves.
"""
from __future__ import annotations

import copy
import json
from unittest.mock import AsyncMock, MagicMock

import pytest

from services.just_ask import CHAT_CHECK_KEY, UNGRADED_DETAIL, grades_in_chat, just_ask_state
from services.session_modes import session_kind, session_plan_id
from tests import test_learn_loop_routes as _routes
from tests.db_fakes import with_async_twins
from tests.split_patches import patch_loop, patch_tutor
from tests.test_learn_loop_routes import ITEM, NOW, WRONG, _feedback_agent, client

gate_on, no_rate_limit, seams = _routes.gate_on, _routes.no_rate_limit, _routes.seams

LOOP = "/api/learn/loop"


# ── 1. Session kinds ────────────────────────────────────────────────────────


def test_session_kind_is_derived_from_the_data_a_session_has():
    # a plan session: its loop document names the plan, or its row does
    assert session_kind({"phase": "teach", "plan_id": "p1"}) == "plan"
    assert session_kind({"phase": "teach"}, "p1") == "plan"
    assert session_plan_id({"plan_id": "p1"}) == "p1" and session_plan_id({}, "p2") == "p2"
    # a chat: a just-ask session, or a legacy row with no loop document
    assert session_kind(just_ask_state()) == "chat"
    assert session_kind({}) == "chat" and session_kind(None) == "chat"
    assert session_kind({"phase": None, "origin": None}) == "chat"  # a list row's selected keys
    # every other loop session
    assert session_kind({"phase": "probe"}) == "session"
    assert session_kind({"phase": "teach", "origin": "guide_ask"}) == "session"
    # a loop session whose document is still empty is no legacy chat
    assert session_kind({}, loop=True) == "session"
    assert session_plan_id(just_ask_state()) is None


def test_status_says_the_sessions_kind_and_plan(gate_on, seams):
    def status() -> dict:
        r = client.get(f"{LOOP}/status", params={"session_id": "s1", "user_id": "u1"})
        assert r.status_code == 200, r.text
        return r.json()

    seams.store["doc"] = just_ask_state()
    body = status()
    assert (body["kind"], body["plan_id"], body["focus_node_id"]) == ("chat", None, None)
    seams.store["doc"] = _routes._plan_state(plan_id="p1", plan_index=1)
    body = status()
    assert (body["kind"], body["plan_id"]) == ("plan", "p1")
    seams.store["doc"] = _routes._plan_state()
    assert status()["kind"] == "session"
    seams.store["doc"] = {}  # a legacy tutor row: no loop document (the typed load adds its defaults)
    assert (status()["kind"], status()["plan_id"]) == ("chat", None)


def test_an_open_loop_session_entry_says_its_kind_and_plan():
    from services.loop.sessions import _open_session_entry

    def entry(state, plan_id=None):
        return _open_session_entry({"id": "s1", "topic": "t", "started_at": None,
                                    "loop_state": state, "plan_id": plan_id})

    assert entry({"phase": "teach"}, "p1")["kind"] == "plan" and entry({"phase": "teach"}, "p1")["plan_id"] == "p1"
    assert entry({"phase": "teach", "plan_id": "p2"})["plan_id"] == "p2"
    assert entry(just_ask_state())["kind"] == "chat"
    assert (entry({"phase": "probe"})["kind"], entry({"phase": "probe"})["plan_id"]) == ("session", None)


def test_the_tutor_session_list_says_each_rows_kind_and_plan():
    base = {"mode": "socratic", "started_at": "2026-01-01T00:00:00", "ended_at": None, "close_json": None,
            "offering_id": None, "loop_v": None, "origin": None, "loop_plan_id": None, "plan_id": None}
    rows = [
        {**base, "id": "plan", "topic": "A", "loop_phase": "teach", "loop_v": "1", "plan_id": "p1"},
        {**base, "id": "chat", "topic": "B", "loop_phase": "teach", "origin": "just_ask"},
        {**base, "id": "legacy", "topic": "C", "loop_phase": None},
        {**base, "id": "session", "topic": "D", "loop_phase": "probe", "loop_v": "1"},
    ]
    seen: dict = {}

    def factory(name):
        mock = MagicMock()

        def select(cols, filters=None, order=None, limit=None, **_k):
            if name == "sessions":
                seen["cols"] = cols
                return copy.deepcopy(rows)
            return []
        mock.select.side_effect = select
        mock.select_with_count.return_value = ([], 0)
        return mock

    with patch_tutor("table", side_effect=with_async_twins(factory)):
        r = client.get("/api/learn/sessions/user_andres")
    assert r.status_code == 200, r.text
    listed = {s["id"]: (s["kind"], s["plan_id"]) for s in r.json()["sessions"]}
    assert listed == {"plan": ("plan", "p1"), "chat": ("chat", None), "legacy": ("chat", None),
                      "session": ("session", None)}
    assert "origin:loop_state->>origin" in seen["cols"] and "loop_plan_id:loop_state->>plan_id" in seen["cols"]
    assert ",plan_id" in seen["cols"]
    assert all("loop_v" not in s and "origin" not in s for s in r.json()["sessions"])


# ── 2. A chat starts on the student's message ──────────────────────────────


def _opener(**extra):
    topic_p, offering_p, graph_p = _routes._opener_patches()
    return topic_p, offering_p, graph_p


def _start(path="/start-session", *, agent=None, materialize=None, **extra):
    from services.tutor_sessions import PENDING_SESSIONS

    topic_p, offering_p, graph_p = _routes._opener_patches()
    if agent is None:
        agent = MagicMock()
        agent.run = AsyncMock(side_effect=AssertionError("a chat's start runs no model"))
    with topic_p, offering_p, graph_p, \
            patch_loop("loop_tutor_agent", agent), \
            patch_loop("record_agent_usage", side_effect=lambda r, **k: r), \
            patch_loop("_consume_pending_off_loop", AsyncMock(side_effect=materialize or (lambda *a: False))):
        r = client.post(LOOP + path, json={"user_id": "u1", "topic": "Ask anything", "course_id": "c1",
                                           "origin": "just_ask", **extra})
    return r, PENDING_SESSIONS


def test_a_chat_started_empty_saves_no_greeting_and_nothing_yet(gate_on, seams):
    r, pending = _start()
    assert r.status_code == 200, r.text
    assert r.json()["initial_message"] == ""
    payload = pending.pop(r.json()["session_id"])
    assert payload["assistant_reply"] is None  # materialisation writes no greeting row
    assert payload["loop_state"] == just_ask_state()
    seams.save_msg.assert_not_called()  # nothing saved until the student writes


def _materializer(seams, seen):
    """What the first turn's materialisation does, here: the pending chat's row
    (its loop document) and — since it has no greeting — no message."""
    from services.tutor_sessions import PENDING_SESSIONS

    def materialize(session_id, user_id):
        payload = PENDING_SESSIONS.pop(session_id)
        seen.update(session_id=session_id, payload=payload)
        seams.store["doc"] = copy.deepcopy(payload["loop_state"])
        return True

    return materialize


def test_a_json_start_on_a_first_message_is_refused(gate_on, seams):
    """A chat's first message is answered on the stream only: the JSON start
    opens nothing for it."""
    seen: dict = {}
    r, _pending = _start(materialize=_materializer(seams, seen), message="What is a call stack?")
    assert r.status_code == 422, r.text
    assert "start-session/stream" in r.json()["detail"]
    assert seen == {}
    seams.save_msg.assert_not_called()


def test_a_streamed_chat_start_streams_the_first_turn_and_names_the_session(gate_on, seams):
    seen: dict = {}
    agent = MagicMock()
    with patch_loop("stream_structured_turn", _routes._fake_stream("Key idea: a stack. Next?")):
        r, _ = _start("/start-session/stream", agent=agent, materialize=_materializer(seams, seen),
                      message="What is a call stack?")
    assert r.status_code == 200, r.text
    events = _routes._sse_events(r.text)
    # the stream opens on the session it opened, before the turn's own events
    assert events[0] == {"type": "session", "step": "loop", "message": "Session.",
                         "data": {"session_id": seen["session_id"]}}
    done = next(e for e in events if e["type"] == "done")
    assert done["data"]["session_id"] == seen["session_id"]
    assert "a stack" in done["data"]["reply"]
    # the transcript opens on the student's own message, then the answer: no greeting
    rows = [(c.args[1], c.args[2]) for c in seams.save_msg.call_args_list]
    assert rows[0] == ("user", "What is a call stack?") and [role for role, _ in rows] == ["user", "assistant"]
    assert seen["payload"]["assistant_reply"] is None
    assert seams.store["doc"]["origin"] == "just_ask" and seams.store["doc"]["plan"] == {"approved": [], "cursor": 0}


def test_only_a_chat_starts_on_a_message(gate_on, seams):
    r = client.post(f"{LOOP}/start-session", json={"user_id": "u1", "topic": "Recursion", "message": "hi"})
    assert r.status_code == 422


def test_a_pending_chat_resumes_with_no_greeting():
    from services import tutor_sessions

    tutor_sessions.stash_pending("s-chat", {"user_id": "u1", "mode": "socratic", "topic": "T",
                                            "offering_id": None, "assistant_reply": None,
                                            "graph_update": {}, "loop": True, "loop_state": just_ask_state()})
    try:
        r = client.get("/api/learn/sessions/s-chat/resume?user_id=u1")
    finally:
        tutor_sessions.discard_if_pending("s-chat", user_id="u1", reason="deleted", always=True)
    assert r.status_code == 200, r.text
    assert r.json()["messages"] == []


def test_materialising_a_chat_in_memory_writes_its_row_and_no_greeting(monkeypatch):
    from services import tutor_sessions
    from services.tutor import pending

    tutor_sessions.stash_pending("s-mem", {"user_id": "u1", "mode": "socratic", "topic": "T",
                                           "offering_id": "off-1", "assistant_reply": None,
                                           "graph_update": {}, "loop": True, "loop_state": just_ask_state()})
    sessions, save = MagicMock(), MagicMock()
    monkeypatch.setattr(pending, "table", lambda name: sessions)
    monkeypatch.setattr(pending, "save_message_sync", save)
    monkeypatch.setattr(pending.events_service, "log_event", MagicMock())
    try:
        assert pending._consume_pending("s-mem", "u1") is True
    finally:
        tutor_sessions.PENDING_SESSIONS.pop("s-mem", None)
    row = sessions.upsert.call_args.args[0]
    assert row["id"] == "s-mem" and row["loop_state"] == just_ask_state()
    save.assert_not_called()


def test_a_stashed_chat_carries_no_greeting_to_the_store():
    from services import tutor_sessions

    params = tutor_sessions._stash_params("s1", {
        "user_id": "u1", "mode": "socratic", "topic": "T", "course_id": "c1", "offering_id": "o1",
        "use_shared_context": True, "assistant_reply": None, "graph_update": {},
        "loop": True, "loop_state": just_ask_state(),
    })
    assert params["p_assistant_reply"] is None and params["p_loop_state"] == just_ask_state()


# ── 3. A chat's quick checks ───────────────────────────────────────────────


@pytest.fixture
def chat(seams):
    """A just-ask chat, one course concept (node-1, "Recursion") with ITEM."""
    seams.store["doc"] = just_ask_state()
    seams.list_items.return_value = [ITEM]
    with patch_loop("_course_concept", return_value="Recursion") as concept:
        seams.course_concept = concept
        yield seams


def _check_on(node="node-1"):
    return client.post(f"{LOOP}/chat/check", json={"session_id": "s1", "user_id": "u1", "node_id": node})


def _answer(**kw):
    return client.post(f"{LOOP}/check/answer", json={"session_id": "s1", "user_id": "u1",
                                                      "question_hash": ITEM.question_hash, **kw})


def _plan_untouched(doc: dict) -> None:
    assert doc["plan"] == {"approved": [], "cursor": 0} and doc["phase"] == "teach"
    assert "concept" not in doc and not doc.get("concept_checks")


def test_check_me_on_a_concept_poses_one_check_item(gate_on, chat):
    r = _check_on()
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["outcome"] == "posed" and body["phase"] == "check"
    assert body["check"]["question_hash"] == ITEM.question_hash and body["check"]["prompt"]
    assert (body["node_id"], body["concept_name"]) == ("node-1", "Recursion")
    chat.course_concept.assert_called_once_with("u1", "c1", "node-1")
    doc = chat.store["doc"]
    entry = doc["steps"][ITEM.question_hash]
    assert doc["current"] == ITEM.question_hash and entry[CHAT_CHECK_KEY] is True and entry["node_id"] == "node-1"
    assert grades_in_chat(doc, ITEM.question_hash)
    _plan_untouched(doc)
    assert [c.args[2] for c in chat.save_msg.call_args_list] == [ITEM.prompt]
    # idempotent: asked again, the open check is answered, nothing new is selected
    chat.select_item.reset_mock()
    again = _check_on().json()
    assert again["outcome"] == "open" and again["check"]["question_hash"] == ITEM.question_hash
    chat.select_item.assert_not_called()
    # GET /status restores it read-only, in the check phase
    status = client.get(f"{LOOP}/status", params={"session_id": "s1", "user_id": "u1"}).json()
    assert status["phase"] == "check" and status["check"]["question_hash"] == ITEM.question_hash


def _evidence_of_one_graded_answer(seams, **answer) -> list[dict]:
    flushed: list = []
    seams.flush.side_effect = lambda deps, course: flushed.append((copy.deepcopy(deps.pending_evidence), course)) or [
        {"node_id": "node-1"}]
    agent_p, usage_p, _ = _feedback_agent()
    with agent_p, usage_p:
        r = _answer(**answer)
    assert r.status_code == 200, r.text
    assert len(flushed) == 1, "ONE evidence flush through the graph writer"
    return [flushed[0], r.json()]


def test_a_chat_check_answered_right_is_graded_and_written_like_a_plan_check(gate_on, chat):
    _check_on()
    (evidence, course), body = _evidence_of_one_graded_answer(chat, answer="n == 0 returns 1")
    assert body["graded"] is True and body["verdict"] == "correct" and body["phase"] == "feedback"
    assert course == "c1" and [e["node_id"] for e in evidence] == ["node-1"] and evidence[0]["correct"] is True
    chat.grade.assert_awaited_once()
    doc = chat.store["doc"]
    entry = doc["steps"][ITEM.question_hash]
    assert doc["current"] is None and entry["feedback_given"] is True and entry["last_verdict"] == "correct"
    _plan_untouched(doc)  # no cursor, no planned concept, no per-concept count
    status = client.get(f"{LOOP}/status", params={"session_id": "s1", "user_id": "u1"}).json()
    assert status["phase"] == "teach" and status["kind"] == "chat"  # the chat carries on in teach

    # the plan session's check writes the same evidence through the same flush
    chat.grade.reset_mock()
    chat.store["doc"] = _routes._state()  # qh-1 open in a plan-less teaching session
    chat.store["doc"]["steps"]["qh-1"]["node_id"] = "node-1"
    (plan_evidence, plan_course), plan_body = _evidence_of_one_graded_answer(chat, answer="n == 0 returns 1")
    # the same observation of the same answer (the help it had and its operation
    # id are the step's own: the plan step here was opened at rung 1)
    keys = ("node_id", "channel", "idk", "correct", "session_id", "check_item_id", "question_hash",
            "confidence", "grader_backend", "same_session_recheck", "planning_provenance")

    def same(e):
        return {k: e.get(k) for k in keys}

    assert [same(e) for e in plan_evidence] == [same(e) for e in evidence] and plan_course == course
    assert plan_body["verdict"] == body["verdict"]


def test_a_chat_check_answered_wrong_is_graded_not_yet(gate_on, chat):
    chat.grade.return_value = WRONG
    _check_on()
    (evidence, _), body = _evidence_of_one_graded_answer(chat, answer="it loops forever")
    assert body["graded"] is True and body["verdict"] == "not_yet"
    assert evidence[0]["correct"] is False and evidence[0]["node_id"] == "node-1"
    _plan_untouched(chat.store["doc"])


def test_a_chat_check_takes_a_hint_on_the_same_ladder(gate_on, chat):
    _check_on()
    qh = ITEM.question_hash
    chat.store["doc"]["steps"][qh]["first_shown_at"] = NOW - 600  # past the independent-time gate
    attempt = client.post(f"{LOOP}/step/attempt", json={
        "session_id": "s1", "user_id": "u1", "question_hash": qh,
        "attempt_text": "Separate chaining keeps colliding keys in a list at the slot."})
    assert attempt.status_code == 200 and attempt.json()["counted"] is True, attempt.text
    h = client.post(f"{LOOP}/hint", json={"session_id": "s1", "user_id": "u1", "question_hash": qh})
    assert h.status_code == 200 and h.json()["rung"] == 1, h.text
    assert chat.store["doc"]["steps"][qh]["rung"] == 1
    chat.flush.assert_not_called()  # a hint is no grade


def test_a_chat_check_can_be_skipped_with_no_mastery_change(gate_on, chat):
    _check_on()
    qh = ITEM.question_hash
    r = client.post(f"{LOOP}/chat/check/skip", json={"session_id": "s1", "user_id": "u1", "question_hash": qh})
    assert r.status_code == 200 and r.json() == {"outcome": "skipped", "phase": "teach"}
    doc = chat.store["doc"]
    assert doc["current"] is None and doc["steps"][qh]["skipped_at"] == NOW
    assert "graded_at" not in doc["steps"][qh]
    chat.flush.assert_not_called()
    chat.grade.assert_not_called()
    _plan_untouched(doc)
    assert _answer(answer="n == 0").status_code == 404  # a skipped check takes no answer
    again = client.post(f"{LOOP}/chat/check/skip", json={"session_id": "s1", "user_id": "u1", "question_hash": qh})
    assert again.status_code == 404
    # the next check on the concept is another item (this one is keyed in the session)
    chat.list_items.return_value = [ITEM]
    assert _check_on().json()["outcome"] == "no_check"


def test_a_concept_with_no_check_item_says_so(gate_on, chat):
    """The race the client cannot see: the concept's last item went after the
    status read that offered "Check me" on it."""
    chat.list_items.return_value = []
    r = _check_on()
    assert r.status_code == 200, r.text
    assert r.json() == {"outcome": "no_check", "phase": "teach", "check": None,
                        "node_id": "node-1", "concept_name": "Recursion"}
    assert chat.store["doc"].get("current") is None and not chat.store["doc"].get("steps")
    chat.save_msg.assert_not_called()


def test_a_posed_check_says_whether_the_concept_has_another(gate_on, chat):
    """`checks_left`: the client stops offering a concept once its last check
    is posed, so "Check me" never stays up only to pose nothing."""
    other = ITEM.model_copy(update={"id": "item-2", "question_hash": "qh-2"})
    chat.list_items.return_value = [ITEM, other]
    first = _check_on().json()
    assert first["outcome"] == "posed" and first["checks_left"] is True
    qh = chat.store["doc"]["current"]
    skip = {"session_id": "s1", "user_id": "u1", "question_hash": qh}
    assert client.post(f"{LOOP}/chat/check/skip", json=skip).status_code == 200
    second = _check_on().json()
    assert second["outcome"] == "posed" and chat.store["doc"]["current"] not in (None, qh)
    assert second["checks_left"] is False
    # the "open" answer is the same check again, with nothing to say about the pool
    assert "checks_left" not in _check_on().json()


def _chat_status() -> dict:
    r = client.get(f"{LOOP}/status", params={"session_id": "s1", "user_id": "u1"})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def course_bank(chat):
    """Three course concepts behind the batched read: node-1 has a fresh item,
    node-2 only items the student has seen, node-3 none."""
    seen = ITEM.model_copy(update={"id": "item-s", "concept_key": "sorting", "question_hash": "qh-seen"})
    bank = {"recursion": [ITEM], "sorting": [seen], "graphs": []}
    chat.seen_hashes.return_value = {"qh-seen"}
    with (
        patch_loop("_course_concept_keys", return_value={"node-1": "recursion", "node-2": "sorting", "node-3": "graphs"}),
        patch_loop("items_for_concepts", side_effect=lambda _c, keys: {k: bank[k] for k in keys}) as read,
    ):
        chat.bank, chat.bank_read = bank, read
        yield chat


def _checkable(user_id: str = "u1"):
    return client.get(f"{LOOP}/checkable", params={"session_id": "s1", "user_id": user_id})


def test_a_chat_lists_the_concepts_check_me_can_check(gate_on, course_bank):
    r = _checkable()
    assert r.status_code == 200, r.text
    assert r.json() == {"checkable_node_ids": ["node-1"]}
    course_bank.bank_read.assert_called_once()  # one batched read, not one per concept
    # a check posed on node-1 is keyed in the session: nothing is left to offer
    assert _check_on().json()["checks_left"] is False
    assert _checkable().json() == {"checkable_node_ids": []}


def test_a_chats_status_no_longer_reads_which_concepts_can_be_checked(gate_on, course_bank):
    """Owner decision 2026-12-07: the list is GET /checkable's, asked for after
    the chat opens; /status (what the composer waits on) reads no bank."""
    with patch_loop("_course_concept_keys") as keys:
        body = _chat_status()
    assert "checkable_node_ids" not in body and body["kind"] == "chat"
    keys.assert_not_called()
    course_bank.bank_read.assert_not_called()
    course_bank.seen_hashes.assert_not_called()


def test_only_a_chat_lists_concepts_to_check(gate_on, course_bank):
    course_bank.store["doc"] = _routes._plan_state(plan_id="p1")
    assert _checkable().json() == {"checkable_node_ids": []}
    course_bank.bank_read.assert_not_called()


def test_checkable_is_require_self_first(gate_on, course_bank):
    from fastapi import HTTPException

    with patch_loop("_gate", side_effect=HTTPException(status_code=403, detail="forbidden")) as gate:
        assert _checkable("u2").status_code == 403
    assert gate.call_args.args[0] == "u2"
    course_bank.scope.assert_not_called()
    course_bank.bank_read.assert_not_called()


def test_another_students_session_lists_nothing_as_an_unknown_id_does(gate_on, course_bank):
    """Read as /status reads it (#866 Z41, spec §13 A148): a session that is not
    the student's is a fresh loop with no course — the answer an id naming
    nothing gets — and its document and bank are never read."""
    from fastapi import HTTPException

    course_bank.scope.side_effect = HTTPException(status_code=404, detail="Session not found")
    assert _checkable().json() == {"checkable_node_ids": []}
    pending = {"user_id": "u2", "course_id": "c1", "loop_state": just_ask_state()}
    course_bank.scope.side_effect = None
    with patch_loop("get_pending", return_value=pending):
        assert _checkable().json() == {"checkable_node_ids": []}
    course_bank.load.assert_not_called()
    course_bank.bank_read.assert_not_called()


def test_a_pending_chat_of_the_student_lists_its_concepts(gate_on, course_bank):
    pending = {"user_id": "u1", "course_id": "c1", "loop_state": just_ask_state()}
    with patch_loop("get_pending", return_value=pending):
        assert _checkable().json() == {"checkable_node_ids": ["node-1"]}
    course_bank.scope.assert_not_called()


def test_a_bank_that_cannot_be_read_is_a_503_and_status_still_answers(gate_on, course_bank):
    """An outage is not depletion: the client keeps Check me hidden. The chat
    itself never waits on (or fails with) this read."""
    course_bank.bank_read.side_effect = RuntimeError("check_items down")
    r = _checkable()
    assert r.status_code == 503 and r.json()["detail"] == "Practice availability unavailable; retry"
    assert _chat_status()["kind"] == "chat"


def test_a_concept_not_in_the_course_is_a_404(gate_on, chat):
    from fastapi import HTTPException

    chat.course_concept.side_effect = HTTPException(status_code=404, detail="No such concept in this course")
    assert _check_on("node-x").status_code == 404
    assert chat.store["doc"] == just_ask_state()


def test_the_course_concept_is_read_scoped_to_the_student_and_course():
    from services.loop import quick_check

    seen = {}

    class _T:
        def select(self, cols, filters=None, limit=None, **_k):
            seen.update(cols=cols, filters=filters)
            return [{"id": "node-1", "concept_name": "Recursion"}]

    with patch_loop("table", side_effect=lambda name: _T()):
        assert quick_check._course_concept("u1", "c1", "node-1") == "Recursion"
    assert seen["filters"] == {"id": "eq.node-1", "user_id": "eq.u1", "course_id": "eq.c1"}


def test_a_plan_session_keeps_its_own_check_me(gate_on, chat):
    """A quick check is a chat's: a session answers 409, and the plan's "Check me"
    (/check/next) still refuses a chat, which grades only its quick checks."""
    chat.store["doc"] = _routes._plan_state(plan_id="p1")
    assert _check_on().status_code == 409
    chat.store["doc"] = just_ask_state()
    r = client.post(f"{LOOP}/check/next", json={"session_id": "s1", "user_id": "u1"})
    assert r.status_code == 409 and r.json()["detail"] == UNGRADED_DETAIL
    # an answer on a step that is no quick check is still refused in a chat
    chat.store["doc"] = {**just_ask_state(), "current": "qh-1", "steps": {"qh-1": _routes._step()}}
    assert _answer(answer="n == 0").json()["detail"] == UNGRADED_DETAIL


def test_a_plan_sessions_graded_check_still_moves_its_cursor(gate_on, seams):
    """Unchanged for a plan: the feedback of the concept's last check advances it."""
    from learning.params import LOOP_CHECKS_PER_CONCEPT
    from services.loop.practice import _count_feedback_and_move

    st = _routes._plan_state(concept_checks=LOOP_CHECKS_PER_CONCEPT - 1)
    _count_feedback_and_move(st, {"node_id": "node-1"})
    assert st["plan"]["cursor"] == 1 and st["concept"] == "node-2"
    chat_doc = {**just_ask_state(), "teach_turns": 3}
    before = json.loads(json.dumps(chat_doc))
    _count_feedback_and_move(chat_doc, {"node_id": "node-1"})
    assert chat_doc == before  # a chat's quick check moves and counts nothing
