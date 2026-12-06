"""#636: the tutor knows — and records — whether it is standing on course
material.

Before this, `retrieve_chunks` threw away the one fact that distinguishes
"this course has nothing on that" from "we could not look", so the tutor
answered from general knowledge with no signal to the student and nothing
countable afterwards.

Covered here: the status/reason classification on the quiz's taxonomy, the
trusted line the prompt gets, and the recording — the fields on
`chat.message_sent` (which is what makes ungrounded turns countable per
course) and the `feature` tag on `rag.retrieval_failed`.
"""
from __future__ import annotations

from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

from main import app
from services.rag_service import ChunkSource, Retrieval
from services.tutor.grounding import (
    COURSE_UNRESOLVED,
    COVERAGE_UNKNOWN,
    FAILED,
    GROUNDED,
    NO_CHUNKS_FOR_COURSE,
    NO_MATCH_FOR_CONCEPT,
    RETRIEVAL_FAILED_CONTEXT_LINE,
    UNGROUNDED,
    UNGROUNDED_CONTEXT_LINE,
    UNGROUNDED_WITH_CATALOG_CONTEXT_LINE,
    TurnGrounding,
    grounding_event_fields,
    grounding_for,
)
from tests.agent_run_fakes import run_result
from tests.db_fakes import with_async_twins
from tests.split_patches import patch_tutor

client = TestClient(app)


# ── classification ────────────────────────────────────────────────────────


def _classify(retrieval, *, k_chunks, count=7):
    # Patched where it is LOOKED UP: `grounding` imports it by name.
    with patch("services.tutor.grounding.course_chunk_count",
               return_value=count) as c:
        g = grounding_for(
            retrieval, bu_code="CS101", user_id="u1",
            k_chunks=k_chunks, has_catalog=False,
        )
    return g, c


def test_chunks_in_the_prompt_are_grounded_and_cost_no_coverage_query():
    g, count = _classify(Retrieval(chunks=[{"id": "c1"}]), k_chunks=1)
    assert g.status == GROUNDED and g.reason is None and g.grounded
    count.assert_not_called(), "a grounded turn must pay for no extra query"


def test_material_that_did_not_match_is_no_match_for_concept():
    g, _ = _classify(Retrieval(chunks=[]), k_chunks=0, count=7)
    assert (g.status, g.reason) == (UNGROUNDED, NO_MATCH_FOR_CONCEPT)
    assert g.course_chunks == 7


def test_an_empty_course_is_no_chunks_for_course():
    g, _ = _classify(Retrieval(chunks=[]), k_chunks=0, count=0)
    assert (g.status, g.reason) == (UNGROUNDED, NO_CHUNKS_FOR_COURSE)


def test_an_untrustworthy_count_is_coverage_unknown_not_an_empty_course():
    g, _ = _classify(Retrieval(chunks=[]), k_chunks=0, count=None)
    assert (g.status, g.reason) == (UNGROUNDED, COVERAGE_UNKNOWN)
    assert g.course_chunks is None


def test_a_failed_retrieval_is_never_reported_as_an_absence():
    """"This course's material doesn't cover that" is a claim about data a
    failed lookup never read."""
    g, count = _classify(Retrieval(chunks=[], failed=True), k_chunks=0)
    assert (g.status, g.reason) == (FAILED, COVERAGE_UNKNOWN)
    count.assert_not_called()


def test_groundedness_follows_what_reached_the_prompt():
    """A caller may drop a retrieved chunk (e.g. one that merely repeats the
    catalog block), and groundedness is a property of the text the model
    saw, not of the rows that came back."""
    g, _ = _classify(Retrieval(chunks=[{"id": "c1"}]), k_chunks=0, count=3)
    assert g.status == UNGROUNDED


def test_sources_ride_the_verdict():
    src = ChunkSource(index=1, label="course slides")
    with patch("services.tutor.grounding.course_chunk_count", return_value=1):
        g = grounding_for(
            Retrieval(chunks=[{"id": "c1"}]), bu_code="CS101", user_id="u1",
            k_chunks=1, has_catalog=True, sources=(src,),
        )
    assert g.sources == (src,)
    assert g.wire_sources() == [src.as_wire()]
    assert g.has_catalog is True


# ── the trusted line ──────────────────────────────────────────────────────


def test_an_ungrounded_turn_is_told_so():
    g = TurnGrounding(status=UNGROUNDED, reason=NO_MATCH_FOR_CONCEPT,
                      bu_code="CS101")
    assert g.context_line() == UNGROUNDED_CONTEXT_LINE


def test_an_ungrounded_turn_with_the_catalog_does_not_deny_the_catalog():
    """The plain ungrounded line ends "there is none in front of you", which
    is false when the catalog block is in the same prompt — and it would make
    the tutor disclaim an answer it can give. "What are the prerequisites?" in
    a class with no uploads is that turn."""
    g = TurnGrounding(status=UNGROUNDED, reason=NO_MATCH_FOR_CONCEPT,
                      bu_code="CS101", has_catalog=True)
    line = g.context_line()
    assert line == UNGROUNDED_WITH_CATALOG_CONTEXT_LINE
    assert line != UNGROUNDED_CONTEXT_LINE
    # It still withholds the class's own materials, and still names the
    # catalog as usable rather than telling the model nothing is there.
    assert "INDEXED MATERIALS" in line
    assert "catalog entry above is still yours to use" in line
    assert "answering from general knowledge" not in line


def test_the_catalog_does_not_soften_a_failed_lookup():
    """A failed lookup is still "I couldn't check", catalog or not: the
    catalog says nothing about whether the class's materials were searched."""
    g = TurnGrounding(status=FAILED, reason=COVERAGE_UNKNOWN,
                      bu_code="CS101", has_catalog=True)
    assert g.context_line() == RETRIEVAL_FAILED_CONTEXT_LINE


def test_a_failed_turn_is_told_the_difference():
    """"Your class has nothing on this" is advice about their course; "I
    couldn't check" is advice about us. The student must not get the first
    when the second is true."""
    g = TurnGrounding(status=FAILED, reason=COVERAGE_UNKNOWN, bu_code="CS101")
    assert g.context_line() == RETRIEVAL_FAILED_CONTEXT_LINE
    assert "could not be searched" in g.context_line()


def test_a_grounded_turn_gets_no_line():
    assert TurnGrounding(status=GROUNDED, bu_code="CS101").context_line() == ""


def test_no_course_gets_no_line_but_is_still_recorded():
    """Both wordings speak of "this course's materials", and there is no
    course here to speak of — but the verdict is still recorded."""
    g = TurnGrounding(status=UNGROUNDED, reason=COURSE_UNRESOLVED, bu_code=None)
    assert g.context_line() == ""
    assert g.event_payload()["grounding_reason"] == COURSE_UNRESOLVED


# ── the record ────────────────────────────────────────────────────────────


def test_the_event_fields_are_flat_and_name_the_course():
    g = TurnGrounding(status=UNGROUNDED, reason=NO_CHUNKS_FOR_COURSE,
                      course_chunks=0, bu_code="CS101")
    assert g.event_payload() == {
        "grounding": UNGROUNDED,
        "grounding_reason": NO_CHUNKS_FOR_COURSE,
        "grounding_chunks": 0,
        "grounding_has_catalog": False,
        "grounding_course_chunks": 0,
        "course_code": "CS101",
    }


def test_a_turn_nobody_judged_contributes_no_fields():
    """Absent is a turn nobody judged; "grounded" would be a claim."""
    assert grounding_event_fields(None) == {}
    assert grounding_event_fields({"reply": "hi"}) == {}
    assert grounding_event_fields({"grounding": "ungrounded"}) == {}


def test_the_wire_block_names_nobody():
    g = TurnGrounding(status=UNGROUNDED, reason=NO_MATCH_FOR_CONCEPT,
                      course_chunks=12, bu_code="CS101")
    assert set(g.wire()) == {
        "status", "reason", "chunks", "has_catalog", "course_chunks",
        "course_code",
    }


# ── end to end: the event a chat turn records ─────────────────────────────


def _table_factory(name):
    # The sessions row answers both reads: the turn's offering, and the
    # ownership check (services.tutor_sessions) that it is the caller's.
    handle = MagicMock()
    handle.select.return_value = (
        [{"offering_id": "off1", "user_id": "user_andres"}]
        if name == "sessions" else []
    )
    handle.insert.return_value = []
    handle.update.return_value = []
    return handle


def test_a_chat_turn_records_its_grounding_on_chat_message_sent(monkeypatch):
    """#636 is labelled `observability`: the status is recorded, not only
    used in the prompt. It rides `chat.message_sent` — already one per
    persisted turn and already in EVENT_TAXONOMY — and `course_code` is what
    makes ungrounded turns countable per course."""
    seen: list[dict] = []
    agent = MagicMock()
    agent.run = __import__("unittest.mock", fromlist=["AsyncMock"]).AsyncMock(
        return_value=run_result("reply")
    )

    def _log(event_type, **kwargs):
        seen.append({"type": event_type, **kwargs})

    with (
        patch_tutor("table", side_effect=with_async_twins(_table_factory)),
        patch_tutor("agent_for_mode", return_value=agent),
        patch_tutor("offering_course_id", return_value="c1"),
        patch_tutor("_get_course_info", return_value={"course_code": "CS101"}),
        patch_tutor("_get_catalog_chunk", return_value=""),
        patch("services.rag_service.retrieve_chunks_detailed",
              return_value=Retrieval(chunks=[])),
        patch("services.tutor.grounding.course_chunk_count", return_value=0),
        patch("services.graph_context.build_graph_context_block", return_value=""),
        patch_tutor("save_message"),
        patch_tutor("observe_tutor_turn"),
        patch("services.events_service.log_event", side_effect=_log),
    ):
        r = client.post("/api/learn/chat", json={
            "session_id": "s1", "user_id": "user_andres",
            "message": "what is a monad", "mode": "socratic",
        })

    assert r.status_code == 200, r.text
    sent = [e for e in seen if e["type"] == "chat.message_sent"]
    assert len(sent) == 1
    payload = sent[0]["payload"]
    assert payload["grounding"] == UNGROUNDED
    assert payload["grounding_reason"] == NO_CHUNKS_FOR_COURSE
    assert payload["course_code"] == "CS101"
    # And the client is told the same thing the record says.
    assert r.json()["grounding"]["status"] == UNGROUNDED
    assert r.json()["sources"] == []


def test_retrieval_failure_names_the_surface(monkeypatch):
    """`rag.retrieval_failed` carried only course_id + error_type, so a
    spike in it could not be attributed to the tutor or the quiz."""
    from services import rag_service

    seen: list[dict] = []
    monkeypatch.setattr(
        rag_service, "log_event",
        lambda event_type, **kw: seen.append({"type": event_type, **kw}),
    )
    monkeypatch.setattr(
        rag_service, "_embed_query",
        lambda _text: (_ for _ in ()).throw(RuntimeError("index down")),
    )

    out = rag_service.retrieve_chunks_detailed(
        "q", course_id="CS101", user_id="u1", feature="tutor",
    )

    assert out.failed is True
    assert seen[0]["payload"]["feature"] == "tutor"
    assert seen[0]["payload"]["course_id"] == "CS101"


def test_a_caller_with_no_feature_reports_none_rather_than_guessing(monkeypatch):
    from services import rag_service

    seen: list[dict] = []
    monkeypatch.setattr(
        rag_service, "log_event",
        lambda event_type, **kw: seen.append({"type": event_type, **kw}),
    )
    monkeypatch.setattr(
        rag_service, "_embed_query",
        lambda _text: (_ for _ in ()).throw(RuntimeError("index down")),
    )

    rag_service.retrieve_chunks("q", course_id="CS101", user_id="u1")
    assert seen[0]["payload"]["feature"] is None
