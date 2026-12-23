"""The grounding base (services/grounding): one spec in, one bundle out.

Hermetic: every table is an in-memory stand-in that honours the filters,
order and limit the readers send, with document columns encrypted the way
the upload pipeline writes them. Retrieval is faked at `rag_service`'s
seams (the RPC, the embedding, the ownership reads), so `include_shared`
is checked on the rows the base really returns.
"""
from __future__ import annotations

import asyncio
from dataclasses import replace
from types import SimpleNamespace

import pytest

from services import grounding, rag_service
from services.encryption import encrypt, encrypt_json
from services.grounding import documents, gathering, learner, offerings, passages
from services.grounding.spec import DocumentRead, GroundingSpec, LearnerRead, PassageRead
from services.tool_signals import Expect

ME, CLASSMATE = "user_me", "user_classmate"
COURSE, OFFERING, OLD_OFFERING = "course-cs", "off-cs-f26", "off-cs-s26"
BU = "CAS CS 111"


def run(coro):
    return asyncio.run(coro)


# ── A tiny PostgREST stand-in ─────────────────────────────────────────────────


def _values(condition: str) -> list[str]:
    return [v.strip('"') for v in condition[4:-1].split(",")]


def _matches(row: dict, filters: dict) -> bool:
    for column, condition in filters.items():
        value = row.get(column)
        if condition == "is.null":
            if value is not None:
                return False
        elif condition.startswith("eq."):
            if str(value) != condition[3:]:
                return False
        elif condition.startswith("in.("):
            if str(value) not in _values(condition):
                return False
        else:
            raise AssertionError(f"filter {column}={condition} not modelled")
    return True


class _DB:
    def __init__(self):
        self.rows: dict[str, list[dict]] = {}
        self.reads: list[tuple[str, dict]] = []
        self.fail: set[str] = set()

    def add(self, name: str, **row):
        self.rows.setdefault(name, []).append(row)

    def _select(self, name, columns="*", filters=None, order=None, limit=None, **_):
        self.reads.append((name, dict(filters or {})))
        if name in self.fail:
            raise RuntimeError(f"{name} is down")
        rows = [r for r in self.rows.get(name, []) if _matches(r, filters or {})]
        for part in reversed([p for p in (order or "").split(",") if p]):
            column, _, direction = part.partition(".")
            rows.sort(key=lambda r: str(r.get(column)), reverse=direction == "desc")
        picked = rows[:limit] if limit else rows
        return [dict(r) if columns == "*" else {c: r.get(c) for c in columns.split(",")} for r in picked]

    def table(self, name):
        db = self

        class _Table:
            def select(self, *args, **kwargs):
                return db._select(name, *args, **kwargs)

            async def aselect(self, *args, **kwargs):
                return db._select(name, *args, **kwargs)

        return _Table()


@pytest.fixture
def db(monkeypatch):
    fake = _DB()
    for module in (documents, learner, passages, rag_service):
        monkeypatch.setattr(module, "table", fake.table)
    fake.reports = []

    def report(tool, **kwargs):
        fake.reports.append({"tool": tool, **kwargs})
        return False

    async def areport(tool, **kwargs):
        return report(tool, **kwargs)

    for module in (learner, gathering):
        monkeypatch.setattr(module, "report_empty_result", report)
        monkeypatch.setattr(module, "report_empty_result_async", areport)
    fake.states = {}

    def read_states(user_id, node_ids, now=None):
        return {
            n: SimpleNamespace(p_known=fake.states[n][0], opps=fake.states[n][1])
            for n in node_ids if n in fake.states
        }

    monkeypatch.setattr(learner, "read_states", read_states)
    return fake


def _doc(db: _DB, doc_id: str, *, created_at: str, user_id: str = ME, offering_id: str = OFFERING,
         summary: str | None = None, notes: list[str] | None = None, text: str | None = None,
         deleted_at: str | None = None):
    db.add(
        "documents", id=doc_id, user_id=user_id, offering_id=offering_id,
        file_name=f"{doc_id}.pdf", category="lecture_notes", created_at=created_at,
        deleted_at=deleted_at,
        summary=encrypt(summary) if summary else None,
        concept_notes=encrypt_json([{"name": n, "description": ""} for n in notes]) if notes else None,
        extracted_text=encrypt(text) if text else None,
    )


# ── Profiles ──────────────────────────────────────────────────────────────────


def test_the_study_guide_profile_reads_own_documents_within_the_outline_budget():
    spec = grounding.profiles.study_guide(["d1", "d2"], mistake_concepts=["Loops"])
    assert spec.feature == "study_guide" and spec.passages is None
    assert spec.documents == DocumentRead(
        material_ids=("d1", "d2"), columns=("summary", "concept_notes", "extracted_text"),
        max_sources=30, per_source_chars=10_000, total_chars=60_000,
    )
    assert spec.learner == LearnerRead(skills=True, mistakes=True, max_mistakes=12,
                                       max_mistakes_per_concept=3, mistake_concepts=("Loops",))


def test_a_study_guide_sections_passages_are_the_chosen_documents_own_rows_only():
    read = grounding.profiles.study_guide_passages("Recursion", ["d1", "d2"])
    assert (read.scope, read.include_shared, read.include_catalog) == ("documents", False, False)
    assert (read.document_ids, read.k, read.k_per_document, read.max_chars) == (
        ("d1", "d2"), 6, 2, 2_000)


def test_the_phase_two_profiles_differ_only_in_their_params():
    flashcards = grounding.profiles.flashcards("Recursion")
    assert flashcards.documents is not None and flashcards.learner is not None
    assert (flashcards.documents.max_sources, flashcards.documents.order) == (50, "newest_first")
    assert flashcards.documents.per_source_chars is None and flashcards.documents.total_chars is None
    assert flashcards.learner.weak_limit == 15
    quiz = grounding.profiles.quiz("Recursion")
    assert quiz.passages == PassageRead(query="Recursion", k=5, include_catalog=True, coverage=True)
    tutor = grounding.profiles.tutor_artifact("Recursion")
    assert tutor.passages == PassageRead(query="Recursion", k=6) and tutor.learner is None


# ── Documents ─────────────────────────────────────────────────────────────────


def test_only_the_readers_own_live_documents_in_the_offerings_are_read(db):
    _doc(db, "d-mine", created_at="2026-09-01", summary="Mine.")
    _doc(db, "d-theirs", created_at="2026-09-02", user_id=CLASSMATE, summary="Theirs.")
    _doc(db, "d-other", created_at="2026-09-03", offering_id="off-bio", summary="Bio.")
    _doc(db, "d-gone", created_at="2026-09-04", summary="Gone.", deleted_at="2026-09-05")
    read = DocumentRead(material_ids=("d-theirs", "d-other", "d-gone", "d-mine"))
    got = run(grounding.aread_documents(ME, read, offering_ids=[OFFERING]))
    assert [(d.id, d.label, d.body) for d in got] == [("d-mine", "S1", "Summary: Mine.")]


def test_past_max_sources_the_last_ids_given_are_kept_and_long_ids_never_sent(db):
    for n in range(5):
        _doc(db, f"d{n}", created_at=f"2026-09-0{n + 1}", summary=f"Doc {n}.")
    read = DocumentRead(material_ids=("d0", "d1", "x" * 101, "d2", "d3", "d4"), max_sources=3)
    got = run(grounding.aread_documents(ME, read, offering_ids=[OFFERING]))
    assert [d.id for d in got] == ["d2", "d3", "d4"]
    assert "x" * 101 not in db.reads[-1][1]["id"]


def test_the_budget_is_an_even_share_capped_per_source_and_none_lifts_it(db):
    for n in range(4):
        _doc(db, f"d{n}", created_at=f"2026-09-0{n + 1}", text="y" * 9_000)
    ids = ("d0", "d1", "d2", "d3")
    capped = run(grounding.aread_documents(
        ME, DocumentRead(material_ids=ids, columns=("extracted_text",), per_source_chars=5_000,
                         total_chars=12_000), offering_ids=[OFFERING]))
    assert {len(d.body) for d in capped} == {3_000}
    whole = run(grounding.aread_documents(
        ME, DocumentRead(material_ids=ids, columns=("extracted_text",), per_source_chars=None,
                         total_chars=None), offering_ids=[OFFERING]))
    assert {len(d.body) for d in whole} == {9_000}
    assert grounding.source_chars(4, DocumentRead(per_source_chars=5_000, total_chars=12_000)) == 3_000
    assert grounding.source_chars(1, DocumentRead(per_source_chars=5_000, total_chars=12_000)) == 5_000
    assert grounding.source_chars(3, DocumentRead(per_source_chars=None, total_chars=None)) is None


def test_a_whole_course_read_keeps_the_newest_in_the_order_asked(db):
    for n in range(4):
        _doc(db, f"d{n}", created_at=f"2026-09-0{n + 1}", summary=f"Doc {n}.")
    _doc(db, "d-old", created_at="2026-02-01", offering_id=OLD_OFFERING, summary="Last term.")
    oldest_first = run(grounding.aread_documents(
        ME, DocumentRead(max_sources=3), offering_ids=[OFFERING, OLD_OFFERING]))
    assert [d.id for d in oldest_first] == ["d1", "d2", "d3"]
    newest_first = grounding.read_documents(
        ME, DocumentRead(max_sources=10, order="newest_first"), offering_ids=[OFFERING, OLD_OFFERING])
    assert [d.id for d in newest_first] == ["d3", "d2", "d1", "d0", "d-old"]
    assert [d.label for d in newest_first] == ["S1", "S2", "S3", "S4", "S5"]


def test_no_offering_reads_nothing(db):
    assert run(grounding.aread_documents(ME, DocumentRead(), offering_ids=[])) == []
    assert db.reads == []


# ── Which offerings ───────────────────────────────────────────────────────────


def test_offering_resolution_keeps_the_semester_rules(monkeypatch):
    monkeypatch.setattr(offerings, "course_offering_ids", lambda course: [OFFERING, OLD_OFFERING])
    monkeypatch.setattr(offerings, "term_id_for_label", lambda label: {"Fall 2026": "t-f26"}.get(label))
    asked: list[tuple] = []

    def resolve(course, term, *, fallback):
        asked.append((course, term, fallback))
        return OFFERING if term == "t-f26" else None

    monkeypatch.setattr(offerings, "resolve_offering", resolve)
    assert grounding.offering_ids_for(COURSE) == [OFFERING, OLD_OFFERING]
    assert grounding.offering_ids_for(COURSE, offering_id="off-x") == ["off-x"]
    assert grounding.offering_ids_for(COURSE, semester="Fall 2026") == [OFFERING]
    # A term with no offering contributes nothing: never every offering.
    assert grounding.offering_ids_for(COURSE, semester="Spring 1999") == []
    assert grounding.offering_ids_for(None) == []
    assert asked == [(COURSE, "t-f26", False)]


# ── Passages ──────────────────────────────────────────────────────────────────


def _chunk_rows(*specs: tuple[str, str]) -> list[dict]:
    return [{"id": cid, "chunk_text": cid.upper(), "similarity": 0.9, "uploader_id": up}
            for cid, up in specs]


@pytest.fixture
def index(db, monkeypatch):
    """The course's index: a classmate's shared row, the reader's upload,
    a row the reader only contributed to, and the course row."""
    db.add("courses", id=COURSE, course_code=BU)
    for cid, uploader in (("c-theirs", CLASSMATE), ("c-mine", ME), ("c-both", CLASSMATE)):
        db.add("course_chunks", id=cid, uploader_id=uploader)
    db.add("course_chunk_contributors", chunk_id="c-both", user_id=ME)
    db.add("course_chunk_contributors", chunk_id="c-both", user_id=CLASSMATE)
    ranked = _chunk_rows(("c-theirs", CLASSMATE), ("c-mine", ME), ("c-both", CLASSMATE))
    sent: list[dict] = []

    def rpc(name, params):
        sent.append(params)
        return [dict(r) for r in ranked]

    monkeypatch.setattr(rag_service, "rpc", rpc)
    monkeypatch.setattr(rag_service, "_embed_query", lambda q: [1.0, 0.0])
    monkeypatch.setattr(rag_service, "decrypt_if_present", lambda v, **_: v)
    monkeypatch.setattr(rag_service, "prefer_reader_term", lambda rows, **_: rows)
    db.sent = sent
    return db


def test_course_passages_with_shared_off_never_return_a_classmates_row(index):
    read = PassageRead(query="loops", k=5, include_shared=False)
    got = grounding.read_passages(ME, read, course_id=COURSE, feature="test")
    assert [p.id for p in got.passages] == ["c-mine", "c-both"]
    assert (got.bu_code, got.failed, got.skipped) == (BU, False, False)
    assert index.sent[0]["filter_user_id"] == ME


def test_course_passages_with_shared_on_read_the_class_pool(index):
    got = grounding.read_passages(ME, PassageRead(query="loops", k=5), course_id=COURSE, feature="test")
    assert [p.id for p in got.passages] == ["c-theirs", "c-mine", "c-both"]


def test_own_rows_only_fails_closed(index, monkeypatch):
    # No reader: nothing, and no query at all.
    assert rag_service.retrieve_chunks_detailed("q", BU, own_only=True).chunks == []
    assert index.sent == []
    # The ownership read failing is a failed retrieval, never an unfiltered one.
    index.fail.add("course_chunk_contributors")
    monkeypatch.setattr(rag_service, "log_event", lambda *a, **k: None)
    got = grounding.read_passages(ME, PassageRead(query="q", include_shared=False),
                                  course_id=COURSE, feature="test")
    assert got.passages == () and got.failed


def test_a_term_scoped_gather_reads_no_course_passages(index, monkeypatch):
    """The course's index spans every term (course_chunks are keyed on the BU
    code, with no term), so a deck the student scoped to Fall 2025 must not
    be handed Spring 2026 passages: the course-wide read is skipped."""
    monkeypatch.setattr(offerings, "offering_ids_for", lambda course, **kw: [OLD_OFFERING])
    spec = grounding.profiles.flashcards("loops", weak_concepts=False)

    scoped = gathering.gather(ME, COURSE, spec, semester="Fall 2025")
    assert scoped.passages == () and index.sent == []
    assert not scoped.diagnostics.passages_failed and not scoped.diagnostics.passages_skipped
    one_offering = run(grounding.agather(ME, COURSE, spec, offering_id=OLD_OFFERING))
    assert one_offering.passages == () and index.sent == []

    # Unscoped, the deck reads the course's passages as before.
    whole = gathering.gather(ME, COURSE, spec)
    assert [p.id for p in whole.passages] == ["c-theirs", "c-mine", "c-both"]


def test_document_passages_read_only_the_readers_own_documents_and_rows(db, monkeypatch):
    _doc(db, "d1", created_at="2026-09-01", summary="Mine.")
    _doc(db, "d-theirs", created_at="2026-09-02", user_id=CLASSMATE, summary="Theirs.")
    monkeypatch.setattr(rag_service, "query_embedding_enabled", lambda: True)
    monkeypatch.setattr(rag_service, "_embed_query", lambda q: [1.0, 0.0])
    monkeypatch.setattr(rag_service, "_chunk_embeddings",
                        lambda ids: {"a1": [1.0, 0.0], "a2": [0.9, 0.1], "a3": [0.0, 1.0]})
    for cid, uploader in (("a1", ME), ("a2", CLASSMATE), ("a3", ME)):
        db.add("course_chunks", id=cid, uploader_id=uploader, visibility="shared",
               course_id=BU, chunk_text=f"text of {cid} " * 300)
    asked: list[list[str]] = []

    def ledger(ids):
        asked.append(list(ids))
        return {"a1": "d1", "a2": "d1", "a3": "d1"}

    monkeypatch.setattr(rag_service, "_document_chunk_ids", ledger)
    monkeypatch.setattr(rag_service, "decrypt_if_present", lambda v, **_: v)
    read = replace(grounding.profiles.study_guide_passages("loops", ["d1", "d-theirs"]), k_per_document=3)

    got = grounding.read_passages(ME, read, feature="study_guide")

    assert asked == [["d1"]]  # a classmate's document id never reaches the ledger
    # a2 is a shared row of the document the reader neither uploaded nor
    # contributed to: include_shared=False drops it.
    assert [(p.id, p.doc_id) for p in got.passages] == [("a1", "d1"), ("a3", "d1")]
    assert {len(p.text) for p in got.passages} == {2_000}


def test_a_many_document_scan_gives_every_document_its_share(db):
    """A guide's section reads the chosen documents' chunk ledger. One
    unordered read capped at the scan bound returns whichever rows come first
    (the oldest documents'), so the newest lectures were never ranked."""
    docs = [f"lecture-{n:02d}" for n in range(30)]
    for doc in docs:  # oldest first, the order the store would hand rows back
        for n in range(50):
            db.add("course_chunk_sources", chunk_id=f"{doc}-c{n:02d}", doc_id=doc)

    sources = rag_service._document_chunk_ids(docs)

    assert len(sources) <= rag_service._DOCUMENT_SCAN_MAX
    per_doc = {doc: sum(1 for d in sources.values() if d == doc) for doc in docs}
    share = rag_service._DOCUMENT_SCAN_MAX // len(docs)
    assert all(count == share for count in per_doc.values()), per_doc


def test_a_scan_under_the_bound_is_one_read(db):
    for doc in ("d1", "d2"):
        for n in range(5):
            db.add("course_chunk_sources", chunk_id=f"{doc}-c{n}", doc_id=doc)

    sources = rag_service._document_chunk_ids(["d1", "d2"])

    assert len(sources) == 10
    assert [name for name, _ in db.reads] == ["course_chunk_sources"]


def test_document_passages_with_embeddings_off_are_skipped_without_a_read(db, monkeypatch):
    monkeypatch.setattr(rag_service, "query_embedding_enabled", lambda: False)
    read = grounding.profiles.study_guide_passages("loops", ["d1"])
    got = grounding.read_passages(ME, read, feature="study_guide")
    assert got.skipped and not got.failed and got.passages == ()
    assert db.reads == []


def test_a_failed_passage_read_degrades_to_none_and_says_so(db, monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("index down")

    monkeypatch.setattr(passages, "_from_course", boom)
    got = grounding.read_passages(ME, PassageRead(query="q"), course_id=COURSE, feature="test")
    assert got.failed and got.passages == ()


def test_the_catalog_block_rides_beside_the_passages_and_is_not_repeated(index, monkeypatch):
    import services.tutor as tutor

    monkeypatch.setattr(tutor, "_get_catalog_chunk", lambda code: "C-THEIRS")
    read = PassageRead(query="q", include_catalog=True)
    got = grounding.read_passages(ME, read, course_id=COURSE, feature="quiz")
    assert got.catalog == "C-THEIRS"
    assert [p.id for p in got.passages] == ["c-mine", "c-both"]


def test_coverage_is_counted_only_when_nothing_came_back(index, monkeypatch):
    counted: list[str] = []
    monkeypatch.setattr(passages, "course_chunk_coverage",
                        lambda code, user: counted.append(code) or 0)
    monkeypatch.setattr(rag_service, "rpc", lambda name, params: [])
    got = grounding.read_passages(ME, PassageRead(query="q", coverage=True),
                                  course_id=COURSE, feature="quiz")
    assert (got.course_chunks, counted) == (0, [BU])


# ── The learner ───────────────────────────────────────────────────────────────


def _tree(db: _DB):
    db.add("graph_nodes", id="n1", user_id=ME, course_id=COURSE, concept_name="Recursion", mastery_score=0.9)
    db.add("graph_nodes", id="n2", user_id=ME, course_id=COURSE, concept_name="Loops", mastery_score=0.9)
    db.add("graph_nodes", id="n3", user_id=ME, course_id=COURSE, concept_name="Types", mastery_score=0.9)
    db.add("graph_nodes", id="n4", user_id=ME, course_id=COURSE, concept_name="Graphs", mastery_score=0.1)


def test_the_one_skill_is_the_decayed_belief_once_graded_else_not_started(db):
    """A160: never the stored mastery_score mirror. A concept with no graded
    answer of its own (opps 0, or no state) is None, Not started."""
    _tree(db)
    db.states = {"n1": (0.2, 3), "n2": (0.95, 0), "n3": (0.97, 4)}
    got = {c.name: (c.skill, c.tier) for c in run(grounding.askills(ME, COURSE, feature="test"))}
    assert got == {
        "Graphs": (None, "unexplored"), "Loops": (None, "unexplored"),
        "Recursion": (0.2, "struggling"), "Types": (0.97, "mastered"),
    }
    assert {c.name: c.skill for c in grounding.skills(ME, COURSE, feature="test")} == {
        name: skill for name, (skill, _) in got.items()}


def test_weak_concepts_are_the_lowest_skill_first_and_capped(db):
    _tree(db)
    db.states = {"n1": (0.2, 3), "n3": (0.97, 4)}
    learned = run(grounding.aread_learner(ME, COURSE, LearnerRead(skills=False, weak_limit=2),
                                          feature="test"))
    assert learned.skills == () and learned.weak == ("Graphs", "Loops")


def test_an_empty_mastery_read_reports_through_the_silent_empty_seam(db):
    assert run(grounding.askills(ME, COURSE, feature="flashcards")) == ()
    assert db.reports == [{
        "tool": "flashcards_mastery", "user_id": ME, "count": 0, "expect": Expect.HAS_GRAPH,
        "feature": "flashcards", "scope": {"course_id": f"eq.{COURSE}"},
    }]


def test_mistakes_follow_the_concepts_asked_and_the_caps(db):
    _tree(db)
    db.add("quiz_context", user_id=ME, concept_node_id="n2",
           context_json=encrypt_json({"common_mistakes": ["Off by one", "Off by one ", "Never ends"]}))
    db.add("quiz_context", user_id=ME, concept_node_id="n1",
           context_json=encrypt_json({"weak_areas": ["Base case"]}))
    read = LearnerRead(skills=False, mistakes=True, max_mistakes=2, mistake_concepts=("loops", "Recursion"))
    got = grounding.mistakes(ME, COURSE, read, feature="test")
    assert [(m.id, m.concept, m.text) for m in got] == [
        ("m1", "Loops", "Off by one"), ("m2", "Loops", "Never ends")]


# ── The whole gather ──────────────────────────────────────────────────────────


def test_a_gather_never_raises_and_says_which_part_failed(db, monkeypatch):
    _tree(db)
    db.fail.add("documents")

    async def ids(course_id, **kwargs):
        return [OFFERING]

    monkeypatch.setattr(offerings, "aoffering_ids_for", ids)
    spec = GroundingSpec(feature="test", documents=DocumentRead(), learner=LearnerRead())
    got = run(grounding.agather(ME, COURSE, spec))
    assert got.sources == () and got.diagnostics.documents_failed
    assert [c.name for c in got.skills] == ["Graphs", "Loops", "Recursion", "Types"]
    assert not got.diagnostics.learner_failed


def test_a_gather_reports_an_empty_whole_course_read_only(db, monkeypatch):
    monkeypatch.setattr(offerings, "offering_ids_for", lambda course, **kw: [OFFERING])
    spec = GroundingSpec(feature="flashcards", documents=DocumentRead())
    gathering.gather(ME, COURSE, spec)
    assert [(r["tool"], r["expect"], r["scope"]) for r in db.reports] == [
        ("flashcards_documents", Expect.HAS_DOCUMENTS, {"course_offerings.course_id": f"eq.{COURSE}"})]
    # One term, or a chosen list, is a narrower slice than the probe's.
    gathering.gather(ME, COURSE, spec, semester="Fall 2026")
    gathering.gather(ME, COURSE, GroundingSpec(feature="x", documents=DocumentRead(material_ids=("d1",))))
    assert len(db.reports) == 1


def test_a_gather_carries_retrieval_diagnostics(db, monkeypatch):
    monkeypatch.setattr(rag_service, "query_embedding_enabled", lambda: False)
    _doc(db, "d1", created_at="2026-09-01", summary="Mine.")
    spec = GroundingSpec(
        feature="study_guide", documents=DocumentRead(material_ids=("d1",)),
        passages=PassageRead(query="q", scope="documents", include_shared=False),
    )
    got = run(grounding.agather(ME, COURSE, spec, offering_id=OFFERING))
    assert [s.id for s in got.sources] == ["d1"]
    assert got.passages == () and got.diagnostics.passages_skipped
    assert not got.diagnostics.passages_failed


# ── Trov #172: every passage says where it came from ─────────────────────────


def test_course_passages_carry_the_rpcs_provenance_as_a_source_kind(index, monkeypatch):
    """`match_course_chunks` returns visibility, is_own, is_course_material and
    source_shareability; the passage turns them into one kind. A row with
    none of them (a database before the migration) is not course material."""
    provenance = {
        "c-theirs": {"is_course_material": True, "is_own": False, "source_shareability": "course_material"},
        "c-mine": {"is_course_material": False, "is_own": True, "source_shareability": "personal_notes"},
        "c-both": {},
    }
    real = rag_service.rpc

    def rpc(name, params):
        return [{**row, **provenance[row["id"]]} for row in real(name, params)]

    monkeypatch.setattr(rag_service, "rpc", rpc)
    got = grounding.read_passages(ME, PassageRead(query="loops", k=5), course_id=COURSE, feature="test")
    kinds = {p.id: p.source_kind for p in got.passages}
    assert kinds == {"c-theirs": "course_material", "c-mine": "your_notes", "c-both": "class_upload"}
    assert [p.id for p in got.passages if p.is_course_material] == ["c-theirs"]


def test_document_passages_take_their_documents_kind(db, monkeypatch):
    """A scope="documents" read is the reader's own documents: each passage
    takes its document's kind under the share rule."""
    db.add("documents", id="d-slides", user_id=ME, deleted_at=None, shareability="course_material",
           shareability_confidence=0.9, share_block_reason=None)
    db.add("documents", id="d-notes", user_id=ME, deleted_at=None, shareability="personal_notes",
           shareability_confidence=0.9, share_block_reason=None)
    monkeypatch.setattr(rag_service, "query_embedding_enabled", lambda: True)
    monkeypatch.setattr(rag_service, "_embed_query", lambda q: [1.0, 0.0])
    monkeypatch.setattr(rag_service, "_chunk_embeddings", lambda ids: {"s1": [1.0, 0.0], "n1": [0.9, 0.1]})
    monkeypatch.setattr(rag_service, "_document_chunk_ids", lambda ids: {"s1": "d-slides", "n1": "d-notes"})
    monkeypatch.setattr(rag_service, "decrypt_if_present", lambda v, **_: v)
    for cid in ("s1", "n1"):
        db.add("course_chunks", id=cid, uploader_id=ME, visibility="private", course_id=BU,
               chunk_text=f"text of {cid}")
    read = grounding.profiles.study_guide_passages("loops", ["d-slides", "d-notes"])

    got = grounding.read_passages(ME, read, feature="study_guide")

    assert {p.id: p.source_kind for p in got.passages} == {"s1": "course_material", "n1": "your_notes"}
