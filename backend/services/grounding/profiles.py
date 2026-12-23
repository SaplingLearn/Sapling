"""Each feature's named profile: the base's defaults with the few params
the feature changes (`dataclasses.replace`), so the differences between
features are visible here and nowhere else.

A profile takes the per-call values (material ids, a query) and returns a
`GroundingSpec`. The study guide reads in stages (it refuses a guide with no
readable source, and reads mistakes only with history on), so it calls the
part builders `study_guide_documents`, `study_guide_learner` and
`study_guide_passages`; `study_guide` and `study_guide_section` are the same
reads as whole specs. Flashcards (`flashcards`), the quiz (`quiz`,
`quiz_passages`) and tutor artifacts (`tutor_artifact`) read through their
own profiles too (docs/design/unified-grounding.md).
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from services.grounding.spec import DocumentRead, GroundingSpec, LearnerRead, PassageRead

_DOCUMENTS = DocumentRead()
_PASSAGES = PassageRead(query="")
_LEARNER = LearnerRead()

# ── Study guides (services/study_guides) ──────────────────────────────────────
#
# Own documents only, never the shared chunk pool: a classmate's material
# cannot reach a guide. The source budget matches the topic outline's
# (`services/topic_checklist_service.py`): 30 sources, 10K each, 60K in all.

STUDY_GUIDE = "study_guide"
STUDY_GUIDE_MAX_SOURCES = 30
STUDY_GUIDE_SOURCE_CHARS = 10_000
STUDY_GUIDE_TOTAL_CHARS = 60_000
#: A section's passages: at most this many per chosen document, this many in
#: all, each cut to this many characters. A passage repeats a little of the
#: source's own text at most; it is there for what the source's share of the
#: budget cut off.
SECTION_PASSAGES_PER_DOCUMENT = 2
SECTION_PASSAGES = 6
SECTION_PASSAGE_CHARS = 2_000

STUDY_GUIDE_DOCUMENTS = replace(
    _DOCUMENTS, columns=("summary", "concept_notes", "extracted_text"),
    max_sources=STUDY_GUIDE_MAX_SOURCES, per_source_chars=STUDY_GUIDE_SOURCE_CHARS,
    total_chars=STUDY_GUIDE_TOTAL_CHARS,
)
STUDY_GUIDE_LEARNER = replace(_LEARNER, skills=True, mistakes=True, max_mistakes=12,
                              max_mistakes_per_concept=3)


def study_guide_documents(material_ids: Sequence[str]) -> DocumentRead:
    """The chosen documents' text, oldest first, the last ids kept past the
    budget."""
    return replace(STUDY_GUIDE_DOCUMENTS, material_ids=tuple(material_ids))


def study_guide_learner(mistake_concepts: Sequence[str] | None = None) -> LearnerRead:
    """Skills, and the mistakes on ``mistake_concepts`` (the concepts the
    sources teach), three per concept and twelve in all."""
    concepts = tuple(mistake_concepts) if mistake_concepts is not None else None
    return replace(STUDY_GUIDE_LEARNER, mistake_concepts=concepts)


def study_guide(material_ids: Sequence[str], *, mistake_concepts: Sequence[str] | None = None) -> GroundingSpec:
    """A guide's sources and the student's skills and mistakes."""
    return GroundingSpec(
        feature=STUDY_GUIDE,
        documents=study_guide_documents(material_ids),
        learner=study_guide_learner(mistake_concepts),
    )


def study_guide_passages(query: str, document_ids: Sequence[str]) -> PassageRead:
    """One section's passages: the chosen documents' chunks for the
    section's concept, the student's own rows only, so a long lecture's later
    parts reach the section and not just its first share of text."""
    return replace(
        _PASSAGES, query=query, scope="documents", include_shared=False,
        document_ids=tuple(document_ids), k=SECTION_PASSAGES,
        k_per_document=SECTION_PASSAGES_PER_DOCUMENT, max_chars=SECTION_PASSAGE_CHARS,
    )


def study_guide_section(query: str, document_ids: Sequence[str]) -> GroundingSpec:
    """`study_guide_passages` as a whole spec (nothing else is read)."""
    return GroundingSpec(feature=STUDY_GUIDE, passages=study_guide_passages(query, document_ids))


#: Documents one topic is looked for in, and the passages read of each.
TOPIC_DOCUMENTS = 100
TOPIC_PASSAGES_PER_DOCUMENT = 2


def study_guide_topic(topic: str, material_ids: Sequence[str]) -> GroundingSpec:
    """What each of the class's documents says on ``topic``, for choosing the
    ones a guide on it is made from (`services/tutor_artifacts/guides.py`):
    its summary and key concepts, and its own passages closest to the topic."""
    ids = tuple(material_ids)[-TOPIC_DOCUMENTS:]
    return GroundingSpec(
        feature=STUDY_GUIDE,
        documents=replace(_DOCUMENTS, material_ids=ids, max_sources=TOPIC_DOCUMENTS,
                          per_source_chars=None, total_chars=None),
        passages=replace(
            _PASSAGES, query=topic, scope="documents", include_shared=False, document_ids=ids,
            k=TOPIC_PASSAGES_PER_DOCUMENT * TOPIC_DOCUMENTS,
            k_per_document=TOPIC_PASSAGES_PER_DOCUMENT, max_chars=SECTION_PASSAGE_CHARS,
        ),
    )


# ── Flashcards (services/flashcards/context.py) ───────────────────────────────
#
# Up to 50 of the course's documents, newest first, summary and concept notes
# with no char budget (the prompt inlines them all); a few passages for the
# topic over the course's index (the class pool plus the reader's own rows,
# the #629 visibility rule, each cut to a chunk's size); and the A160 skill's
# 15 weakest concepts. The "topic IS a concept, so no other weak concepts"
# rule stays the feature's own. An on-topic deck (a Tutor request) reads no
# weak concepts at all, so no learner read is made for it.

FLASHCARDS = "flashcards"
FLASHCARDS_MAX_DOCUMENTS = 50
FLASHCARDS_PASSAGES = 4
FLASHCARDS_PASSAGE_CHARS = 2_000
FLASHCARDS_WEAK_CONCEPTS = 15


def flashcards(
    topic: str, *, material_ids: Sequence[str] | None = None, weak_concepts: bool = True,
) -> GroundingSpec:
    return GroundingSpec(
        feature=FLASHCARDS,
        documents=replace(
            _DOCUMENTS, material_ids=tuple(material_ids) if material_ids is not None else None,
            columns=("summary", "concept_notes"), max_sources=FLASHCARDS_MAX_DOCUMENTS,
            per_source_chars=None, total_chars=None, order="newest_first",
        ),
        passages=replace(_PASSAGES, query=topic, k=FLASHCARDS_PASSAGES,
                         max_chars=FLASHCARDS_PASSAGE_CHARS),
        learner=(replace(_LEARNER, skills=True, weak_limit=FLASHCARDS_WEAK_CONCEPTS)
                 if weak_concepts else None),
    )


# ── Quiz (services/quiz/grounding.py, services/quiz_v2/wire.py) ───────────────
#
# The catalog block plus k=5 passages over the course's index (shared and
# own), with coverage counted when retrieval is empty (E8). Quiz v2 writes an
# item from k=8 (its rerank then drops the off-topic ones) and counts no
# coverage. No learner part: the quiz's mastery reads are the learner
# model's own (planning belief, the band, review state), not the A160 skill.

QUIZ = "quiz"
QUIZ_V2 = "quiz_v2"
#: k for the quiz's concept-scoped retrieval. E8 reports it.
QUIZ_K = 5


def quiz_passages(query: str, *, k: int = QUIZ_K, coverage: bool = True) -> PassageRead:
    """The catalog block and ``k`` passages for ``query``, shared and own."""
    return replace(_PASSAGES, query=query, k=k, include_catalog=True, coverage=coverage)


def quiz(concept: str) -> GroundingSpec:
    """`quiz_passages` as a whole spec."""
    return GroundingSpec(feature=QUIZ, passages=quiz_passages(concept))


# ── Tutor artifacts (services/tutor_artifacts/generation.py) ──────────────────
#
# k=6 passages for the topic over the course's index (the class pool plus the
# reader's own rows); no mastery read. A cheat sheet's traps read the quiz's
# finished multiple-choice misses (tutor_artifacts/mistakes.py), which are not
# the base's ``quiz_context`` digests, so they stay the feature's own read.

TUTOR_ARTIFACT = "tutor_artifact"
TUTOR_ARTIFACT_PASSAGES = 6


def tutor_artifact(topic: str) -> GroundingSpec:
    return GroundingSpec(
        feature=TUTOR_ARTIFACT,
        passages=replace(_PASSAGES, query=topic, k=TUTOR_ARTIFACT_PASSAGES),
    )
