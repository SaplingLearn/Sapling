"""An item's source is what was actually used (plan Phase 2 step 13; §6.2).

The failure this module exists to prevent is a question written from the
model's own knowledge and labelled "Lecture 7, slide 5". A student has no
way to catch that one — they go looking in a slide deck for something that
was never there — so most of these tests are about what a citation is NOT
allowed to claim.
"""
from __future__ import annotations

from services.quiz_v2.grounding import (
    CATALOG,
    GENERAL,
    HIGH,
    INTENTS,
    MATERIAL,
    MIN_HIGH_CHUNKS,
    OFF,
    PARTIAL,
    PER_DOC_CAP,
    TOP_K,
    Chunk,
    Plan,
    apply_rerank,
    cap_per_document,
    passages_for,
    query_for,
    source_for,
)


def chunk(n: int = 0, *, on_topic: str = HIGH, doc: str | None = "doc-1", **kw) -> Chunk:
    base = {
        "chunk_id": f"c{n}",
        "text": f"passage {n}",
        "doc_id": doc,
        "doc_title": "Lecture 7",
        "locator": "slide 5",
        "similarity": 0.9 - n / 100,
        "on_topic": on_topic,
    }
    base.update(kw)
    return Chunk(**base)


# ── 1. the query (§6.2 step 1) ──────────────────────────────────────────────


def test_the_query_asks_for_teaching_material_not_just_the_concept():
    """PR #846: the concept name alone finds the slide that DEFINES it; the
    intents find the slide that works an example with it, which is what a
    question needs."""
    query = query_for("Meiosis")
    assert "Meiosis" in query
    for intent in INTENTS:
        assert intent in query


def test_the_focus_section_and_the_neighbours_are_searched_too():
    query = query_for("Meiosis", section="Lecture 7", neighbours=("Mitosis",))
    assert "Lecture 7" in query
    assert "Mitosis" in query


def test_a_hub_concepts_neighbours_cannot_take_over_its_own_query():
    """Forty edges would otherwise produce a query that is mostly other
    concepts' names, and the retrieval would come back about them."""
    many = tuple(f"Neighbour {i}" for i in range(40))
    query = query_for("Meiosis", neighbours=many)
    assert "Neighbour 39" not in query
    assert query.count("Neighbour") <= 4


# ── the per-document cap (§6.2 step 1) ──────────────────────────────────────


def test_one_exhaustive_lecture_cannot_fill_every_slot():
    chunks = [chunk(i, doc="doc-1") for i in range(TOP_K)]
    assert len(cap_per_document(chunks)) == PER_DOC_CAP


def test_the_cap_keeps_the_retrievals_own_order():
    """Which is similarity order: the cap drops the weakest of a document's
    chunks, not an arbitrary three."""
    chunks = [chunk(i, doc="doc-1") for i in range(TOP_K)]
    assert [c.chunk_id for c in cap_per_document(chunks)] == ["c0", "c1", "c2"]


def test_each_document_gets_its_own_allowance():
    chunks = [chunk(i, doc=f"doc-{i % 3}") for i in range(9)]
    kept = cap_per_document(chunks)
    assert len(kept) == 9


def test_chunks_with_no_document_are_never_capped_against_each_other():
    """Unindexed rows share no document; treating a missing id as one shared
    document would throw away all but three of them."""
    chunks = [chunk(i, doc=None) for i in range(TOP_K)]
    assert len(cap_per_document(chunks)) == TOP_K


# ── 2. the rerank (§6.2 step 2) ─────────────────────────────────────────────


def test_the_rerank_decides_relevance_not_the_embedding_score():
    chunks = [chunk(0, on_topic=PARTIAL), chunk(1, on_topic=PARTIAL)]
    reranked = apply_rerank(chunks, [{"on_topic": HIGH, "sub_skill": "example"},
                                     {"on_topic": OFF}])
    assert reranked[0].is_high
    assert reranked[0].sub_skill == "example"
    assert reranked[1].on_topic == OFF


def test_a_verdict_list_of_the_wrong_length_is_dropped_whole():
    """A model that returned six answers for eight chunks has lost track of
    which chunk is which, and applying the first six would label chunks with
    other chunks' verdicts."""
    chunks = [chunk(i, on_topic=PARTIAL) for i in range(3)]
    assert apply_rerank(chunks, [{"on_topic": HIGH}]) == chunks


def test_a_verdict_outside_the_enum_reads_as_partial_not_as_high():
    chunks = [chunk(0, on_topic=PARTIAL)]
    assert apply_rerank(chunks, [{"on_topic": "extremely"}])[0].on_topic == PARTIAL


def test_a_sub_skill_outside_the_enum_is_dropped_rather_than_stored():
    chunks = [chunk(0)]
    assert apply_rerank(chunks, [{"on_topic": HIGH, "sub_skill": "vibes"}])[0].sub_skill is None


def test_an_unreranked_chunk_is_not_evidence_of_relevance():
    """Defaulting to `high` would let a failed rerank silently promote every
    concept to `material`, which is exactly the lie this module prevents."""
    assert Chunk(chunk_id="c", text="t").on_topic == PARTIAL


# ── 3. the source mode (§6.2 step 3) ────────────────────────────────────────


def test_two_high_chunks_make_a_concept_material():
    source = source_for([chunk(i) for i in range(MIN_HIGH_CHUNKS)])
    assert source.kind == MATERIAL


def test_one_high_chunk_is_a_definition_not_a_quiz():
    source = source_for([chunk(0)], has_catalog=True)
    assert source.kind == CATALOG


def test_with_nothing_relevant_and_no_catalog_the_mode_is_general():
    assert source_for([chunk(0, on_topic=OFF)]).kind == GENERAL


def test_an_off_topic_chunk_never_reaches_the_writer():
    """A chunk in the prompt is a chunk the writer may write a question from,
    and an off-topic question cited to a real slide is worse than an honest
    general one."""
    chunks = [chunk(0), chunk(1), chunk(2, on_topic=OFF)]
    assert "c2" not in source_for(chunks).chunk_ids


def test_a_partial_chunk_is_not_cited_as_material():
    chunks = [chunk(0), chunk(1), chunk(2, on_topic=PARTIAL)]
    assert source_for(chunks).chunk_ids == ("c0", "c1")


def test_a_concepts_affordances_come_from_every_kept_chunk():
    """The planner's fit rules need what the material can SUPPORT, and a
    partial chunk still says the material has data in it."""
    chunks = [
        chunk(0, sub_skill="definition"),
        chunk(1, sub_skill="example"),
        chunk(2, on_topic=PARTIAL, sub_skill="data"),
    ]
    assert source_for(chunks).affordances == {"definition", "example", "data"}


def test_a_failed_retrieval_is_carried_rather_than_read_as_empty_material():
    """"We could not look" is a statement about our infrastructure; "there is
    nothing" is one about the student's material. E8 exists to tell them
    apart."""
    source = source_for([], retrieval_failed=True)
    assert source.kind == GENERAL
    assert source.retrieval_failed


# ── 4. never mix silently (§6.2 step 4) ─────────────────────────────────────


def test_a_material_item_cites_the_document_the_student_can_open():
    source = source_for([chunk(i) for i in range(2)])
    citation = source.citation()
    assert citation["kind"] == MATERIAL
    assert citation["doc_title"] == "Lecture 7"
    assert citation["locator"] == "slide 5"
    assert citation["chunk_ids"] == ["c0", "c1"]


def test_a_general_item_claims_no_document():
    assert source_for([]).citation() == {"kind": GENERAL}


def test_a_citation_never_carries_an_empty_field():
    """An empty string renders as a chip with nothing in it, which reads to a
    student as a citation that failed to load."""
    chunks = [chunk(i, locator=None, doc_title=None) for i in range(2)]
    citation = source_for(chunks).citation()
    assert "locator" not in citation
    assert "doc_title" not in citation


def test_only_a_material_source_hands_the_writer_passages():
    """Handing a general item passages it must not cite is how a mode gets
    mixed silently."""
    assert passages_for(source_for([], has_catalog=True)) == []
    assert passages_for(source_for([])) == []


def test_a_material_source_quotes_its_chunks_by_id():
    source = source_for([chunk(i) for i in range(2)])
    assert passages_for(source) == [("c0", "passage 0"), ("c1", "passage 1")]


# ── relevance, for the usefulness signal (§16.3) ────────────────────────────


def test_relevance_is_the_best_chunk_the_rerank_agreed_about():
    source = source_for([chunk(0, similarity=0.9), chunk(1, similarity=0.7)])
    assert source.relevance == 0.9


def test_a_high_similarity_the_rerank_rejected_measures_the_embedding():
    source = source_for([chunk(0, on_topic=OFF, similarity=0.99)])
    assert source.relevance == 0.0


# ── the session-wide picture (§13) ──────────────────────────────────────────


def test_the_plan_counts_how_many_concepts_landed_in_each_mode():
    plan = Plan({
        "a": source_for([chunk(0), chunk(1)]),
        "b": source_for([], has_catalog=True),
        "c": source_for([]),
    })
    assert plan.counts() == {MATERIAL: 1, CATALOG: 1, GENERAL: 1}


def test_the_grounded_share_is_the_number_worth_watching():
    """It is the one that says whether the product is doing what it claims."""
    plan = Plan({
        "a": source_for([chunk(0), chunk(1)]),
        "b": source_for([]),
    })
    assert plan.grounded_share == 0.5


def test_an_empty_plan_is_not_a_division_by_zero():
    assert Plan().grounded_share == 0.0


# ── Trov #172/#175: whose material, and whether its keys count ──────────────


def test_a_citation_says_whose_material_it_is():
    """F7: the chip said "Your material" for a classmate's passage. The
    citation now carries the first chunk's kind for the chip to read."""
    citation = source_for([chunk(i, source_kind="course_material") for i in range(2)]).citation()
    assert citation["source_kind"] == "course_material"
    unknown = source_for([chunk(i) for i in range(2)]).citation()
    assert "source_kind" not in unknown  # never an empty field


def test_the_rerank_keeps_each_chunks_kind():
    chunks = [chunk(0, on_topic=PARTIAL, source_kind="your_notes")]
    (kept,) = apply_rerank(chunks, [{"on_topic": HIGH}])
    assert kept.source_kind == "your_notes"


def test_a_concepts_key_source_follows_what_it_is_written_from():
    from services.quiz_v2 import wire

    def material(*kinds):
        return source_for([chunk(i, source_kind=k) for i, k in enumerate(kinds)])

    assert wire._key_source(material("course_material", "course_material")) == "course_material"
    assert wire._key_source(material("course_material", "your_notes")) == "not_course_material"
    assert wire._key_source(material("course_material", None)) == "not_course_material"
    assert wire._key_source(source_for([], has_catalog=True)) == "course_material"
    assert source_for([], has_catalog=True).kind == CATALOG
    assert wire._key_source(source_for([])) == "ungrounded"
