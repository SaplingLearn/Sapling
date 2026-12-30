"""POST /api/documents/doc/{id}/rerun: a student reads their document again
from its kept original (services/documents/rerun.py).

The real route, the real pipeline (`run_document_agents`) and the real save
run over an in-memory PostgREST; only the model calls, the text extraction
and `apply_graph_update` (which adds the nodes it is given) are stubbed.
"""
from __future__ import annotations

import asyncio
import contextlib
import sys
import threading
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

import routes.document_rerun as route
from agents.classifier import DocumentClassification
from agents.concept_extraction import Concept, ConceptList
from agents.summary import Summary
from agents.syllabus_extraction import SyllabusAssignment, SyllabusAssignments
from main import app
from services import abuse_limits, blob_store, concept_dedupe, request_limits
from services.blob_store import BlobStoreError, MemoryBlobStore
from services.concept_dedupe import plan_concepts
from services.document_indexing import INDEXED, INDEXING
from services.documents import library, originals, rerun
from services.documents.post_roll import _POST_ROLL_TASKS, drain_post_roll
from services.encryption import bind, decrypt, decrypt_json, encrypt, encrypt_json
from services.llm_budget import LLMBudgetExceeded
from tests.originals_fakes import install
from tests.support.uploads import _parse_sse

client = TestClient(app)

URL = "/api/documents/doc/doc-1/rerun"
DATA = b"%PDF-1.4 week 3 slides"
SHA = originals.sha256_hex(DATA)
TEXT = "The chain rule composes the derivatives of nested functions. " * 3
NEW_TEXT = "A better reading of the same page about nested functions. " * 3
OLD_NOTES = [{"name": "Chain Rule", "description": "old words"},
             {"name": "Limits", "description": "kept as it was"}]

pytestmark = [pytest.mark.usefixtures("no_sync_db_on_loop")]


def _seal(column: str, value: str) -> str:
    return encrypt(value, bind=bind("documents", column, "doc-1"))


class Env:
    """What a test reads back, and the knobs it turns."""

    def __init__(self, db, store):
        self.db, self.store = db, store
        self.user = "u1"
        self.text = TEXT
        self.names = ["Chain Rule", "Gradient Descent"]
        self.abstract = "A new abstract."
        self.syllabus: SyllabusAssignments | None = None
        self.merges: list[dict] = []
        self.merge_errors = 0
        self.awarded: list[bool] = []
        self.extracted_as: list[str] = []
        self.on_merge = lambda: None
        self.reindexed: list[tuple] = []
        self.events: list[tuple] = []
        self.doc: dict = {}

    def notes(self) -> list[dict]:
        return decrypt_json(self.doc["concept_notes"],
                            bind=bind("documents", "concept_notes", "doc-1"))

    def summary(self) -> str:
        return decrypt(self.doc["summary"], bind=bind("documents", "summary", "doc-1"))

    def stored_text(self) -> str:
        return decrypt(self.doc["extracted_text"],
                       bind=bind("documents", "extracted_text", "doc-1"))

    def prereqs(self, *_a, achievements=True) -> int:
        self.awarded.append(achievements)
        return 0

    def tree(self) -> list[str]:
        return [n["concept_name"] for n in self.db.rows["graph_nodes"]]

    def plant(self, *names: str) -> None:
        self.db.rows["graph_nodes"].extend(
            {"user_id": "u1", "course_id": "course-1", "concept_name": n, "p_known": 0.8,
             "mastery_tier": "learning"} for n in names)

    def writes(self) -> list[tuple]:
        return [c for c in self.db.calls if c[0] == "documents" and c[1] != "select"]


@pytest.fixture
def env(monkeypatch):
    db = install(monkeypatch, originals, library, rerun, concept_dedupe)
    monkeypatch.setattr(rerun, "offering_course_id", {"off-a": "course-1"}.get)
    monkeypatch.setattr(rerun, "require_course_enrollment", lambda u, c: "off-a")
    store = MemoryBlobStore()
    blob_store.use(store)
    e = Env(db, store)
    originals.put_original(school_id="school-1", sha256=SHA, data=DATA,
                           mime_type="application/pdf")
    e.doc = db.doc(
        "doc-1", blob_sha256=SHA, category="reading", shareability="course_material",
        share_block_reason=None, index_status=INDEXED, index_attempts=1, index_leased_at=None,
        index_error=None, summary=_seal("summary", "The old abstract."),
        extracted_text=_seal("extracted_text", TEXT),
        concept_notes=encrypt_json(OLD_NOTES, bind=bind("documents", "concept_notes", "doc-1")))
    e.plant("Chain Rule", "Limits")

    def merge(user_id, update, course_id=None, achievements=True, **_):
        e.awarded.append(achievements)
        e.on_merge()
        if e.merge_errors:
            e.merge_errors -= 1
            raise RuntimeError("graph down (test)")
        e.merges.append({"user_id": user_id, "course_id": course_id, **update})
        e.plant(*(n["concept_name"] for n in update["new_nodes"]
                  if n["concept_name"] not in e.tree()))

    def output(make):
        return AsyncMock(side_effect=lambda *a, **k: SimpleNamespace(output=make()))

    monkeypatch.setattr(route, "get_session_user_id", lambda request: e.user)
    monkeypatch.setattr(rerun, "extract_text_from_file", lambda data, name, mime: e.extracted_as.append(name) or e.text)
    monkeypatch.setattr(rerun, "_reindex", lambda *a: e.reindexed.append(a))
    monkeypatch.setattr(rerun.events_service, "log_event",
                        lambda name, **kw: e.events.append((name, kw)))
    e.classify = output(lambda: DocumentClassification(
        category="syllabus" if e.syllabus else "lecture_notes",
        is_syllabus=e.syllabus is not None, confidence=0.9, rationale="t"))
    with contextlib.ExitStack() as stack:
        for target, mock in {
            "agents.classifier.classifier_agent.run": e.classify,
            "agents.summary.summary_agent.run": output(lambda: Summary(
                headline="h", abstract=e.abstract, key_points=["a", "b", "c"])),
            "agents.concept_extraction.concept_extraction_agent.run": output(lambda: ConceptList(
                concepts=[Concept(name=n, description=f"about {n}", importance=0.5)
                          for n in e.names])),
            "agents.syllabus_extraction.syllabus_extraction_agent.run": output(
                lambda: e.syllabus),
            "agents.document.record_agent_usage": lambda r, **kw: r,
            "agents.document.course_concept_names": lambda u, c: [],
            "agents.document.write_document_prerequisites": e.prereqs,
            "agents.tools.graph.apply_graph_update": merge,
        }.items():
            stack.enter_context(patch(target, mock))
        yield e
    blob_store.use(None)
    assert rerun._running == set(), "a run kept its document's slot"


def _run() -> list[tuple[str, dict]]:
    with client.stream("POST", URL) as r:
        assert r.status_code == 200, r.read()
        return _parse_sse(r.read())


def _steps(events) -> list[tuple[str, str]]:
    return [(t, d["step"]) for t, d in events]


def _data(events, step: str) -> dict:
    return next(d for _t, d in events if d["step"] == step)["data"]


def _assert_failed(events, message: str) -> None:
    assert _steps(events)[-2:] == [("error", "failed"), ("status", "done")]
    assert events[-2][1]["message"] == message
    assert "result" not in [t for t, _ in events]


# ── a run ───────────────────────────────────────────────────────────────────


def test_a_run_streams_the_uploads_steps_and_says_what_changed(env):
    events = _run()

    assert _steps(events) == [
        ("status", "start"), ("progress", "extracting_text"), ("progress", "extracted_text"),
        ("progress", "classify"), ("progress", "classified"), ("progress", "extract"),
        ("progress", "extracted"), ("progress", "graph_update"), ("progress", "graph_updated"),
        ("result", "finalize"), ("status", "done")]
    assert _data(events, "extracted") == {"concepts": ["Chain Rule", "Gradient Descent"]}
    assert _data(events, "done") == {"document_id": "doc-1"}
    result = _data(events, "finalize")
    assert result["rerun"] == {
        "added": ["Gradient Descent"], "kept": ["Chain Rule"], "not_found": ["Limits"]}
    assert result["summary"]["abstract"] == "A new abstract."
    assert result["graph_updated"] is True and result["concepts_capped"] is None


def test_the_save_keeps_the_earlier_concepts_and_touches_nothing_else(env):
    before = dict(env.doc)
    _run()

    assert env.summary() == "A new abstract."
    assert env.notes() == [
        {"name": "Chain Rule", "description": "about Chain Rule"},
        {"name": "Gradient Descent", "description": "about Gradient Descent"},
        {"name": "Limits", "description": "kept as it was"}]
    changed = {k for k in env.doc if env.doc[k] != before.get(k)}
    assert changed == {"summary", "concept_notes"}  # the category included
    # One update, as the service role; the reads are the student's own.
    assert env.writes() == [("documents", "update", True)]
    assert env.reindexed == []


def test_the_tree_only_gains_nodes(env):
    before = [dict(n) for n in env.db.rows["graph_nodes"]]
    _run()

    assert env.db.rows["graph_nodes"][:2] == before  # still there, mastery as it was
    assert env.tree() == ["Chain Rule", "Limits", "Gradient Descent"]
    (merge,) = env.merges
    assert set(merge) == {"user_id", "course_id", "new_nodes"}  # no evidence, no void
    assert (merge["user_id"], merge["course_id"]) == ("u1", "course-1")


def test_a_near_duplicate_name_is_kept_not_added(env):
    env.names = ["The Chain Rule", "Limit"]
    rerun_block = _data(_run(), "finalize")["rerun"]
    assert rerun_block == {"added": [], "kept": ["The Chain Rule", "Limit"], "not_found": []}
    assert [n["name"] for n in env.notes()] == ["The Chain Rule", "Limit"]


def test_added_leaves_out_what_the_cap_kept_off_the_tree(env):
    env.names = ["Chain Rule", *(f"Topic {w}" for w in (
        "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel"))]
    result = _data(_run(), "finalize")

    assert result["rerun"]["added"] == [n for n in env.tree() if n.startswith("Topic")]
    assert len(result["rerun"]["added"]) == 6
    assert result["concepts_capped"] == {"kept": 6, "found": 8, "limit": 6, "similar": 1}


def test_a_new_concept_the_course_already_had_is_added_whatever_the_cap(env):
    """It is new to this document, and it is on the tree."""
    env.plant("Zeta Function")
    env.names = [*(f"Topic {w}" for w in (
        "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf")), "Zeta Function"]
    added = _data(_run(), "finalize")["rerun"]["added"]
    assert "Zeta Function" in added and "Topic Golf" not in added


def test_two_names_of_one_new_concept_are_added_once():
    names = ["Binary Search Tree", "Binary Search Trees"]
    assert rerun.compare_concepts(names, [], plan_concepts(names, []))["added"] == names[:1]


def test_a_document_without_concepts_gets_its_first(env):
    env.doc["concept_notes"] = None
    assert _data(_run(), "finalize")["rerun"] == {
        "added": ["Chain Rule", "Gradient Descent"], "kept": [], "not_found": []}


def test_a_blank_abstract_does_not_erase_the_summary(env):
    env.abstract = " "
    _run()
    assert env.summary() == "The old abstract."


def test_the_usage_event_holds_counts_only(env):
    _run()
    ((name, kw),) = env.events  # no document.upload, no document.processed
    assert name == "document.rerun" and name in rerun.events_service.EVENT_TAXONOMY
    assert kw["user_id"] == "u1" and kw["category"] == "usage"
    assert kw["payload"] == {"added": 1, "kept": 1, "not_found": 1, "text_changed": False}


def test_a_syllabus_saves_no_dates_and_no_run_awards_xp(env):
    env.syllabus = SyllabusAssignments(
        course_title="Calculus", grading_categories=[], assignments=[
            SyllabusAssignment(title="Midterm", due_date="2027-03-01")])
    with patch("services.documents.persistence.save_assignments_to_db") as save, \
         patch("services.calendar_service.save_assignments_to_db") as save_home, \
         patch("services.xp_service.award_xp") as xp:
        events = _run()

    result = _data(events, "finalize")
    assert result["classification"]["is_syllabus"] is True and result["syllabus"] is None
    assert env.doc["category"] == "reading"
    for mock in (save, save_home, xp):
        mock.assert_not_called()
    assert env.awarded == [False, False]  # the nodes, then the edges: no achievement either
    assert {name for name, _verb, _svc in env.db.calls} == {
        "documents", "document_blobs", "courses", "graph_nodes"}


@pytest.mark.parametrize("name, mime, read_as", [
    ("notes.txt", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
     "original.docx"),
    ("Week 3", "application/pdf", "original.pdf"),
    ("Week 3.PDF", "application/pdf", "Week 3.PDF"),
    ("scan.txt", "application/octet-stream", "scan.txt"),
])
def test_a_renamed_document_is_read_as_what_it_is(env, name, mime, read_as):
    """The extractor goes by the extension too, and the name is the student's."""
    env.doc["file_name"] = name
    env.db.rows["document_blobs"][0]["mime_type"] = mime
    _run()
    assert env.extracted_as == [read_as]


def test_the_retried_merge_writes_only_the_plans_names_and_awards_nothing(env):
    env.names = [f"Topic {w}" for w in (
        "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel")]
    env.merge_errors = 1
    with patch.object(rerun, "apply_concepts_to_graph", wraps=rerun.apply_concepts_to_graph) as again:
        result = _data(_run(), "finalize")
    (_user, _course, names), kwargs = again.call_args
    assert names == result["rerun"]["added"] and len(names) == 6
    assert kwargs == {"achievements": False}
    assert not any(env.awarded)


# ── new text ────────────────────────────────────────────────────────────────


def test_new_text_is_saved_in_the_same_write_and_indexed_after(env):
    env.text = NEW_TEXT
    env.doc["index_attempts"] = 3
    _run()

    assert env.stored_text() == NEW_TEXT and env.summary() == "A new abstract."
    assert env.writes() == [("documents", "update", True)]
    # The write takes the index claim, so no sweep comes in before `_reindex`.
    assert env.doc["index_status"] == INDEXING and env.doc["index_attempts"] == 1
    leased = datetime.strptime(env.doc["index_leased_at"], "%Y-%m-%dT%H:%M:%SZ")
    assert abs(datetime.now(timezone.utc).replace(tzinfo=None) - leased) < timedelta(minutes=1)
    (cond,) = env.db.ors
    assert cond.startswith(f"(index_status.neq.{INDEXING},index_leased_at.lt.")
    assert env.reindexed == [("doc-1", "u1")]
    assert env.events[0][1]["payload"]["text_changed"] is True


def test_the_reindex_withdraws_the_old_chunks_first_and_uses_the_claim(monkeypatch):
    calls = []
    monkeypatch.setattr(rerun, "withdraw_moved_document_chunks",
                        lambda *a: calls.append(("withdraw", *a)))
    monkeypatch.setattr(rerun, "index_document",
                        lambda doc_id, **kw: calls.append(("index", doc_id, kw)))
    rerun._reindex("doc-1", "u1")
    assert calls == [("withdraw", "doc-1", "u1"), ("index", "doc-1", {"claimed": True})]


def test_a_failed_withdrawal_still_indexes_the_new_text(monkeypatch):
    def boom(*_a):
        raise RuntimeError("chunks down (test)")

    indexed = []
    monkeypatch.setattr(rerun, "withdraw_moved_document_chunks", boom)
    monkeypatch.setattr(rerun, "index_document", lambda doc_id, **kw: indexed.append(doc_id))
    rerun._reindex("doc-1", "u1")
    assert indexed == ["doc-1"]


def test_new_text_while_the_document_is_being_indexed_changes_nothing(env):
    env.text = NEW_TEXT
    env.db.busy = True
    before = dict(env.doc)
    _assert_failed(_run(), rerun.CHANGED)
    assert env.doc == before and env.merges == [] and env.reindexed == []


@pytest.mark.parametrize("stored, expected_changed", [(None, True), ("held_before", False)])
def test_the_share_block_only_tightens(env, monkeypatch, stored, expected_changed):
    env.text, env.doc["share_block_reason"] = NEW_TEXT, stored
    monkeypatch.setattr(rerun, "screen_for_sharing",
                        lambda text: SimpleNamespace(reason="graded_work"))
    _run()
    assert env.doc["share_block_reason"] == ("graded_work" if expected_changed else stored)
    assert env.doc["shareability"] == "course_material"


def test_a_clean_screen_does_not_lift_a_block(env):
    env.text, env.doc["share_block_reason"] = NEW_TEXT, "held_before"
    _run()
    assert env.doc["share_block_reason"] == "held_before"


def test_the_model_reads_the_document_inside_the_untrusted_envelope(env):
    from services.prompt_safety import wrap_document_input

    _run()
    assert env.classify.await_args.args[0] == wrap_document_input(TEXT)


# ── refused before the stream ───────────────────────────────────────────────


def _refused(env, status: int) -> str:
    before = dict(env.doc)
    r = client.post(URL)
    assert r.status_code == status, r.text
    assert env.doc == before and env.classify.await_count == 0
    return r.json()["detail"]


def test_another_students_document_is_404(env):
    env.user = "u2"
    assert _refused(env, 404) == rerun.NOT_FOUND


def test_a_trashed_document_is_404(env):
    env.doc["deleted_at"] = "2026-12-01T00:00:00+00:00"
    assert _refused(env, 404) == rerun.NOT_FOUND


def test_a_missing_document_is_404(env):
    assert client.post("/api/documents/doc/nope/rerun").status_code == 404


def test_a_dropped_courses_document_is_404(env, monkeypatch):
    from fastapi import HTTPException

    def refuse(_u, _c):
        raise HTTPException(status_code=404, detail="You're not enrolled in that course.")

    monkeypatch.setattr(rerun, "require_course_enrollment", refuse)
    assert "enrolled" in _refused(env, 404)


@pytest.mark.parametrize("why", ["never kept", "taken down", "no store"])
def test_no_saved_original_is_409(env, why):
    if why == "never kept":
        env.doc["blob_sha256"] = None
    elif why == "taken down":
        env.db.rows["document_blobs"].clear()
    else:
        blob_store.use(None)
    assert _refused(env, 409) == rerun.NO_ORIGINAL


def test_a_document_in_no_course_is_409(env):
    env.doc["offering_id"] = None
    assert _refused(env, 409) == rerun.NO_COURSE


def test_an_unreadable_blob_index_is_503(env):
    env.db.fail.add(("document_blobs", "select"))
    assert "failed (test)" not in _refused(env, 503)


def test_a_run_in_progress_is_409_and_costs_nothing(env):
    with rerun._run_slot("doc-1"):
        assert _refused(env, 409) == rerun.ALREADY_RUNNING
        assert not any("doc-rerun" in key for key in request_limits._rate_state)
    assert _steps(_run())[-1] == ("status", "done")


def test_a_run_on_another_replica_is_409(env, pg_lease_db, monkeypatch):
    monkeypatch.setattr(pg_lease_db, "_claim_db", lambda key, holder, ttl: False)
    assert _refused(env, 409) == rerun.ALREADY_RUNNING


def test_the_lease_is_keyed_by_document_and_released(env, pg_lease_db, monkeypatch):
    seen = []
    monkeypatch.setattr(pg_lease_db, "_claim_db",
                        lambda key, holder, ttl: seen.append(("claim", key)) or True)
    monkeypatch.setattr(pg_lease_db, "_release_db",
                        lambda key, holder: seen.append(("release", key)))
    _run()
    assert seen == [("claim", "document_rerun:doc-1"), ("release", "document_rerun:doc-1")]


def test_the_hourly_limit_is_429_and_gives_the_slot_back(env):
    limit = abuse_limits.DOCUMENT_RERUN
    assert limit.window_sec == 3600
    for _ in range(limit.limit):
        request_limits.enforce_abuse_limit(limit, "u1")
    r = client.post(URL)
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    assert limit.detail in r.json()["detail"]
    assert _settled()
    assert env.classify.await_count == 0


def _settled() -> bool:
    """The slot is given back on a worker thread; wait for it."""
    for _ in range(100):
        if not rerun._running:
            return True
        threading.Event().wait(0.02)
    return False


# ── failures before the save: the document is as it was ─────────────────────


def _unchanged_failure(env, message: str) -> dict:
    before = dict(env.doc)
    events = _run()
    _assert_failed(events, message)
    assert env.doc == before
    assert env.merges == [] and env.events == [] and env.reindexed == []
    return events[-2][1]


def test_unreadable_text_fails(env):
    env.text = "  "
    _unchanged_failure(env, rerun.UNREADABLE)
    assert env.classify.await_count == 0


def test_an_original_gone_since_the_check_fails(env):
    env.store.objects.clear()
    _unchanged_failure(env, rerun.NO_ORIGINAL)


def test_a_store_failure_fails(env, monkeypatch):
    def boom(key):
        raise BlobStoreError("R2 GET answered 500")

    monkeypatch.setattr(env.store, "get", boom)
    _unchanged_failure(env, rerun.FAILED)


def test_a_model_failure_fails(env):
    env.classify.side_effect = RuntimeError("model down (test)")
    _unchanged_failure(env, rerun.FAILED)


def test_a_guardrail_trip_fails(env):
    from pydantic_ai.exceptions import UnexpectedModelBehavior

    env.classify.side_effect = UnexpectedModelBehavior("bad output (test)")
    _unchanged_failure(env, rerun.FAILED)


def test_a_failed_save_fails(env):
    env.db.fail.add(("documents", "update"))
    _unchanged_failure(env, rerun.FAILED)


def test_notes_that_do_not_open_are_never_written_over(env):
    env.doc["concept_notes"] = "neither ciphertext nor JSON"
    _unchanged_failure(env, rerun.FAILED)


@pytest.mark.parametrize("code_path", ["ocr", "pipeline"])
def test_a_budget_refusal_gives_its_own_message(env, monkeypatch, code_path):
    refusal = LLMBudgetExceeded(
        limit=1, used=1, reset_at=datetime.now(timezone.utc) + timedelta(hours=1))
    if code_path == "ocr":
        def ocr(*_a):
            raise refusal
        monkeypatch.setattr(rerun, "extract_text_from_file", ocr)
    else:
        env.classify.side_effect = refusal
    error = _unchanged_failure(env, refusal.detail)
    assert error["data"]["code"] == "LLM_BUDGET_EXCEEDED"


@pytest.mark.parametrize("change", [
    {"deleted_at": "2026-12-28T00:00:00+00:00"},  # deleted, or taken down
    {"offering_id": "off-b"},                      # moved to another course
    {"blob_sha256": "f" * 64},
])
def test_a_document_changed_during_the_run_is_not_written(env, change):
    classified = env.classify.side_effect

    def meanwhile(*a, **k):
        env.doc.update(change)
        return classified(*a, **k)

    env.classify.side_effect = meanwhile
    old = {k: env.doc[k] for k in ("summary", "concept_notes")}
    _assert_failed(_run(), rerun.CHANGED)
    assert {k: env.doc[k] for k in old} == old and env.merges == []


def test_a_save_whose_answer_was_lost_is_still_a_save(env, monkeypatch):
    real = env.db.__class__.__call__

    def lossy(db, name):
        handle = real(db, name)
        if name == "documents":
            update = handle.update

            def written_then_lost(*a, **k):
                update(*a, **k)
                raise httpx.ReadTimeout("no answer (test)")
            handle.update = written_then_lost
        return handle

    monkeypatch.setattr(rerun, "table", lambda name: lossy(env.db, name))
    events = _run()
    assert _steps(events)[-2:] == [("result", "finalize"), ("status", "done")]
    assert env.summary() == "A new abstract." and len(env.merges) == 1


# ── the graph merge failing after the save ──────────────────────────────────


def test_a_merge_that_fails_once_is_retried(env):
    env.merge_errors = 1
    env.names = ["Chain Rule", *(f"Topic {w}" for w in (
        "Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf"))]
    result = _data(_run(), "finalize")
    assert result["graph_updated"] is True and len(result["rerun"]["added"]) == 6
    assert result["concepts_capped"] == {"kept": 6, "found": 7, "limit": 6, "similar": 1}
    assert len(env.merges) == 1


def test_a_merge_that_keeps_failing_is_reported_and_a_new_run_finishes_it(env):
    env.merge_errors = 2
    env.text = NEW_TEXT
    events = _run()

    _assert_failed(events, rerun.MERGE_FAILED)
    assert events[-2][1]["data"]["code"] == rerun.MERGE_FAILED_CODE
    assert events[-1][1]["data"] == {"document_id": "doc-1"}
    # What it says is saved is saved, and the new text is indexed all the same.
    assert env.summary() == "A new abstract." and env.reindexed == [("doc-1", "u1")]
    assert "Gradient Descent" not in env.tree() and env.events == []

    env.doc["index_status"] = INDEXED
    assert _data(_run(), "finalize")["graph_updated"] is True
    assert "Gradient Descent" in env.tree()
    assert [n["name"] for n in env.notes()] == ["Chain Rule", "Gradient Descent", "Limits"]


# ── a client that goes away ─────────────────────────────────────────────────


def _over_asgi(scenario):
    async def main():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
            return await scenario(c)

    return asyncio.run(main())


async def _drain() -> None:
    """Until nothing is held: a run's end may itself hand off the re-index."""
    while _POST_ROLL_TASKS:
        await drain_post_roll()
        await asyncio.sleep(0)


async def _cancel(request: asyncio.Task) -> None:
    request.cancel()
    with pytest.raises(asyncio.CancelledError):
        await request


def test_leaving_before_the_save_stops_the_run_and_frees_the_document(env):
    classifying = asyncio.Event()
    answers = env.classify.side_effect

    async def never(*_a, **_k):
        classifying.set()
        await asyncio.Event().wait()

    before = dict(env.doc)

    async def scenario(c):
        env.classify.side_effect = never
        request = asyncio.create_task(c.post(URL))
        await asyncio.wait_for(classifying.wait(), 10)
        assert (await c.post(URL)).status_code == 409  # one at a time
        await _cancel(request)
        await _drain()
        assert rerun._running == set()
        assert env.doc == before and env.merges == []
        env.classify.side_effect = answers
        return await c.post(URL)

    assert _steps(_parse_sse(_over_asgi(scenario).content))[-1] == ("status", "done")
    assert len(env.merges) == 1


def test_leaving_after_the_save_still_finishes_the_run(env):
    env.text = NEW_TEXT
    merging, go_on = threading.Event(), threading.Event()

    def hold():
        merging.set()
        assert go_on.wait(10)

    env.on_merge = hold

    async def scenario(c):
        request = asyncio.create_task(c.post(URL))
        assert await asyncio.to_thread(merging.wait, 10)
        await _cancel(request)
        assert "doc-1" in rerun._running  # still at work
        go_on.set()
        await _drain()

    _over_asgi(scenario)
    assert "Gradient Descent" in env.tree()
    assert env.reindexed == [("doc-1", "u1")]
    assert [name for name, _ in env.events] == ["document.rerun"]


def test_a_stream_that_never_begins_frees_the_document(env):
    async def main():
        run = await rerun.open_rerun("doc-1", "u1", "rid-1")
        assert rerun._running == {"doc-1"}
        response = route._RerunResponse(run)

        async def broken(_message):
            raise OSError("client gone (test)")

        async def receive():
            await asyncio.Event().wait()

        with contextlib.suppress(BaseException):
            await response({"type": "http", "method": "POST"}, receive, broken)
        await _drain()

    asyncio.run(main())
    assert rerun._running == set()


def test_a_request_cancelled_while_it_claims_frees_the_document(env, monkeypatch):
    claiming, answer = threading.Event(), threading.Event()

    def slow_claim(*_a):
        claiming.set()
        assert answer.wait(10)
        return True

    from services import pg_lease

    monkeypatch.setattr(pg_lease, "_claim_db", slow_claim)
    monkeypatch.setattr(pg_lease, "_release_db", lambda *a: None)

    async def main():
        opening = asyncio.create_task(rerun.open_rerun("doc-1", "u1", "rid-1"))
        assert await asyncio.to_thread(claiming.wait, 10)
        await _cancel(opening)
        answer.set()
        await _drain()

    asyncio.run(main())
    assert rerun._running == set()


# ── the function-mode seam (the E2E lane) ───────────────────────────────────


def test_a_run_works_on_the_e2e_handlers(env, monkeypatch):
    from agents import _providers as providers
    from agents.classifier import classifier_agent
    from agents.concept_extraction import concept_extraction_agent
    from agents.summary import summary_agent

    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    # Cold, as test_e2e_function_handlers.py leaves it: the module registers its
    # handlers when it is imported, and another test may have cleared them since.
    monkeypatch.setattr(providers, "_ENV_HANDLERS_LOADED", False)
    monkeypatch.delitem(sys.modules, "agents.function_handlers_e2e", raising=False)
    real_run = type(classifier_agent).run
    try:
        with contextlib.ExitStack() as stack:
            for agent, slot in ((classifier_agent, "classifier"), (summary_agent, "summary"),
                                (concept_extraction_agent, "concepts")):
                # Undo the stub on this agent: the real run, on the seam's model.
                stack.enter_context(patch.object(agent, "run", real_run.__get__(agent)))
                stack.enter_context(agent.override(model=providers.model_for(slot)))
            events = _run()
    finally:
        providers.clear_function_handlers()
    assert _data(events, "finalize")["rerun"]["added"] == ["Gradient Descent", "Learning Rate"]
    assert "gradient descent" in env.summary()
