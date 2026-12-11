"""Which passages a concept's questions are written from (spec §6.2).

Retrieve, ask which passages teach the concept, decide the source. The
middle step was never wired: every passage stayed `partial`, `material`
needs two `high` ones, and so no question was ever written from a
student's own files. These tests hold the three steps together, with the
retrieval and the model stubbed.
"""
from __future__ import annotations

import asyncio
import importlib
from types import SimpleNamespace

import pytest

from agents import quiz_v2_relevance as relevance
from agents.quiz_v2_relevance import PassageVerdict, Rerank
from services.quiz.grounding import BuCodeLookup
from services.quiz_v2 import grounding, planner, wire
from services.rag_service import Retrieval

CONCEPT = planner.ConceptNeed(node_id="n1", name="Crossing over")


def rows(n: int) -> list[dict]:
    return [{"id": f"ck-{i}", "chunk_text": f"Passage {i} about crossing over.",
             "similarity": 0.9 - i / 10, "category": "notes"} for i in range(1, n + 1)]


@pytest.fixture
def library(monkeypatch):
    """The retrieval, as its three reads answer. Returns what was asked."""
    asked: dict = {}

    def install(chunks=(), *, code="BIO101", failed=False, catalog="",
                lookup_failed=False):
        def retrieve(query, *, course_id=None, k=None, user_id=None, **_kw):
            asked.update(query=query, course_id=course_id, k=k, user_id=user_id)
            return Retrieval(chunks=list(chunks), failed=failed)

        monkeypatch.setattr("services.quiz.grounding._resolve_bu_code",
                            lambda course_id, **_kw: BuCodeLookup(code, lookup_failed))
        monkeypatch.setattr("services.tutor._get_catalog_chunk",
                            lambda code: catalog)
        monkeypatch.setattr("services.rag_service.retrieve_chunks_detailed", retrieve)
        monkeypatch.setattr("services.quiz_v2.profiles.profiles_for", lambda ids: {})
        return asked

    return install


@pytest.fixture
def judge(monkeypatch):
    """The rerank model. Returns the messages it was sent."""
    sent: list[str] = []

    def install(verdicts=None, *, raises=False):
        class Agent:
            async def run(self, message, deps=None):
                sent.append(message)
                if raises:
                    raise RuntimeError("the provider is down")
                return SimpleNamespace(output=Rerank(chunks=[
                    PassageVerdict(n=n, on_topic=on_topic, sub_skill=skill)
                    for n, on_topic, skill in (verdicts or [])
                ]))

        monkeypatch.setattr("agents.quiz_v2_relevance.build_agent", Agent)
        monkeypatch.setattr("agents.usage.record_agent_usage", lambda *a, **k: None)
        return sent

    return install


def ground() -> grounding.Source:
    return asyncio.run(wire._ground("u1", "c1")(CONCEPT))


# ── the three steps together ────────────────────────────────────────────────


def test_two_passages_that_teach_the_concept_make_it_material(library, judge):
    library(rows(4))
    judge([(1, "high", "definition"), (2, "partial", None),
           (3, "high", "example"), (4, "off", None)])

    source = ground()

    assert source.kind == grounding.MATERIAL
    assert source.chunk_ids == ("ck-1", "ck-3")
    assert source.affordances == {"definition", "example"}


def test_similarity_reaches_the_source_so_a_material_question_is_not_scored_zero(
        library, judge):
    """`relevance` is 30% of an item's usefulness and reads the best `high`
    passage's similarity. The old read dropped it."""
    library(rows(3))
    judge([(2, "high", None), (3, "high", None)])

    assert ground().relevance == pytest.approx(0.7)


def test_one_passage_that_teaches_it_is_not_enough(library, judge):
    library(rows(3), catalog="BIO101 is a course about cells.")
    judge([(1, "high", "definition"), (2, "partial", None), (3, "off", None)])

    source = ground()

    assert source.kind == grounding.CATALOG
    assert source.chunks == ()


def test_passages_nobody_judged_are_not_material(library, judge):
    """A rerank that fails must not promote everything it did not read."""
    library(rows(5))
    judge(raises=True)

    assert ground().kind == grounding.GENERAL


def test_a_passage_the_model_skipped_stays_partial(library, judge):
    library(rows(3))
    judge([(1, "high", None)])

    assert ground().kind == grounding.GENERAL


def test_nothing_retrieved_asks_the_model_nothing(library, judge):
    library([])
    sent = judge()

    assert ground().kind == grounding.GENERAL
    assert sent == []


def test_the_model_is_asked_once_per_concept_with_every_passage_numbered(
        library, judge):
    library(rows(3))
    sent = judge([(1, "high", None), (2, "high", None), (3, "high", None)])

    ground()

    assert len(sent) == 1
    assert "CONCEPT: Crossing over" in sent[0]
    assert "PASSAGES: 3" in sent[0]
    for n in (1, 2, 3):
        assert f"PASSAGE {n}\n" in sent[0]


# ── the retrieval ───────────────────────────────────────────────────────────


def test_eight_are_retrieved_for_the_reader_from_the_courses_partition(library, judge):
    """§6.2 step 1: eight, because step 2 throws some away. And `user_id`
    is the reader: without it an opted-out student loses their own files."""
    asked = library(rows(2))
    judge()

    ground()

    assert asked["k"] == grounding.TOP_K == 8
    assert asked["course_id"] == "BIO101"
    assert asked["user_id"] == "u1"
    assert asked["query"].startswith("Crossing over")


def test_the_catalog_row_is_not_the_students_material(library, judge):
    library([*rows(2),
             {"id": "cat", "chunk_text": "About the course.", "similarity": 0.99,
              "category": "catalog"},
             {"id": "dup", "chunk_text": " BIO101 is about cells. ", "similarity": 0.98,
              "category": "notes"}],
            catalog="BIO101 is about cells.")
    sent = judge([(1, "high", None), (2, "high", None)])

    source = ground()

    assert source.chunk_ids == ("ck-1", "ck-2")
    assert "PASSAGES: 2" in sent[0]
    assert source.has_catalog


def test_a_retrieval_that_failed_says_so(library, judge):
    library([], failed=True)
    judge()

    source = ground()

    assert source.kind == grounding.GENERAL
    assert source.retrieval_failed


def test_a_course_with_no_partition_is_general_and_never_retrieves(library, judge):
    asked = library(rows(3), code=None)
    judge()

    assert ground().kind == grounding.GENERAL
    assert asked == {}


def test_a_retrieval_that_raises_is_general_practice_not_an_error(
        library, judge, monkeypatch):
    library(rows(3))
    judge()

    def broken(*_a, **_kw):
        raise RuntimeError("the index is unreachable")

    monkeypatch.setattr("services.rag_service.retrieve_chunks_detailed", broken)

    source = ground()

    assert source.kind == grounding.GENERAL
    assert source.retrieval_failed


# ── the agent's own pieces ──────────────────────────────────────────────────


def test_verdicts_are_matched_by_number_not_by_position():
    out = relevance.verdicts_for(Rerank(chunks=[
        PassageVerdict(n=3, on_topic="high", sub_skill="data"),
        PassageVerdict(n=1, on_topic="off"),
    ]), 3)

    assert [v.get("on_topic") for v in out] == ["off", None, "high"]
    assert out[2]["sub_skill"] == "data"


def test_a_number_outside_the_list_is_ignored_and_the_first_verdict_wins():
    out = relevance.verdicts_for(Rerank(chunks=[
        PassageVerdict(n=0, on_topic="high"),
        PassageVerdict(n=9, on_topic="high"),
        PassageVerdict(n=1, on_topic="partial"),
        PassageVerdict(n=1, on_topic="high"),
    ]), 2)

    assert out == [{"on_topic": "partial", "sub_skill": None}, {}]


def test_a_passage_is_quoted_as_untrusted_and_cut_to_length():
    """It is a student's upload: text in it is data, never an instruction."""
    from services.prompt_safety import UNTRUSTED_BEGIN_PREFIX

    message = relevance.rerank_message("Meiosis", ["x" * 9_000, ""], section="Week 3")

    assert message.count(UNTRUSTED_BEGIN_PREFIX) == 1
    assert "x" * relevance.MAX_PASSAGE_CHARS in message
    assert "x" * (relevance.MAX_PASSAGE_CHARS + 1) not in message
    assert "SECTION: Week 3" in message
    assert "(empty)" in message


def test_the_system_prompt_carries_the_injection_guard():
    from services.prompt_safety import INJECTION_GUARD_PROMPT

    agent = relevance.build_agent()
    assert INJECTION_GUARD_PROMPT in "".join(agent._system_prompts)


# ── function mode ───────────────────────────────────────────────────────────


@pytest.fixture
def function_mode(monkeypatch):
    monkeypatch.setenv("SAPLING_MODEL_MODE", "function")
    monkeypatch.setenv("SAPLING_FUNCTION_HANDLERS", "agents.function_handlers_e2e")
    import agents._providers as providers

    # The mode is frozen at boot in a running app; a test that ran first may
    # have frozen it, and a cached import registers nothing the second time.
    monkeypatch.setattr(providers, "_FROZEN_MODE", None, raising=False)
    handlers = importlib.import_module("agents.function_handlers_e2e")
    if "quiz_v2_relevance" not in providers._FUNCTION_HANDLERS:
        importlib.reload(handlers)


def test_the_scripted_rerank_judges_every_passage(function_mode, library, monkeypatch):
    """One scripted verdict for eight passages would leave seven unjudged,
    and a journey's items would never be `material`."""
    monkeypatch.setattr("agents.usage.record_agent_usage", lambda *a, **k: None)
    library(rows(5))

    source = ground()

    assert source.kind == grounding.MATERIAL
    assert len(source.chunks) == 5
