"""What a generator asks the grounding base to read: one `GroundingSpec`
made of up to three parts, each a frozen dataclass of params.

A part left as None is not read. The defaults are the common case; a
feature's differences are the few fields its profile changes
(`services/grounding/profiles.py`).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

DocumentColumn = Literal["summary", "concept_notes", "extracted_text"]


@dataclass(frozen=True)
class DocumentRead:
    """The student's OWN live documents, never another student's.

    ``material_ids`` None reads every live document of the course's
    offerings (the newest ``max_sources``); a list reads those ids, and past
    ``max_sources`` the LAST ids given are the ones kept (callers list them
    oldest first, so the oldest are the ones left out). An id that is not the
    student's, not in the course or deleted matches nothing.

    The budget cuts each source's composed text (summary, key concepts, then
    the extracted text) to an even share of ``total_chars``, at most
    ``per_source_chars``; None leaves that bound off. A source with nothing
    to read is left out.
    """

    material_ids: tuple[str, ...] | None = None
    columns: tuple[DocumentColumn, ...] = ("summary", "concept_notes")
    max_sources: int = 30
    per_source_chars: int | None = 10_000
    total_chars: int | None = 60_000
    #: Order of the sources returned (and of their labels, ``S1`` first).
    order: Literal["oldest_first", "newest_first"] = "oldest_first"


@dataclass(frozen=True)
class PassageRead:
    """Retrieval over ``course_chunks``. The reader is always the student
    the gather runs for.

    ``scope="course"``: the course's index (its BU-code partition), shared
    rows plus the reader's own, or with ``include_shared=False`` the
    reader's own rows only (uploaded or contributed). ``scope="documents"``:
    only the chunks the named documents produced (``document_ids``, or the
    documents the same spec read), up to ``k_per_document`` each and ``k`` in
    all, best first; the ids are checked to be the reader's own live
    documents first, and ``include_shared=False`` holds there too (a row of
    the document's that the reader neither uploaded nor contributed to is
    dropped). With embeddings off (function mode, no key) a documents read
    makes no database read at all and comes back ``skipped``.
    """

    query: str
    k: int = 5
    scope: Literal["course", "documents"] = "course"
    include_shared: bool = True
    #: The BU catalog block (the quiz's): read beside the passages, and a
    #: retrieved row that repeats it is dropped.
    include_catalog: bool = False
    #: scope="documents": the documents to read from. None = the ones the
    #: spec's `DocumentRead` returned.
    document_ids: tuple[str, ...] | None = None
    k_per_document: int = 3
    #: Each passage's text cut to this many characters. None = whole.
    max_chars: int | None = None
    #: Count the course's indexed chunks when retrieval comes back empty, so
    #: "nothing indexed" and "nothing matched" can be told apart (quiz E8).
    coverage: bool = False


@dataclass(frozen=True)
class LearnerRead:
    """What the student knows, in the course (the graph's abstract id)."""

    #: The ONE skill read (spec §13 A160): the decayed belief once a concept
    #: has a graded answer of its own, else None (Not started).
    skills: bool = True
    #: Quiz-history mistakes (``quiz_context`` digests).
    mistakes: bool = False
    max_mistakes: int = 12
    max_mistakes_per_concept: int = 3
    #: The concepts mistakes are read for, in the order wanted. None = every
    #: concept the student has in the course, in the tree's order.
    mistake_concepts: tuple[str, ...] | None = None
    #: Also return the N weakest concepts (Not started and Getting started on
    #: the ladder), weakest first. None = none.
    weak_limit: int | None = None


@dataclass(frozen=True)
class GroundingSpec:
    """One feature's read. ``feature`` names it on logs, events and the
    `tool_signals` reports (``<feature>_mastery``, ``<feature>_mistakes``)."""

    feature: str
    documents: DocumentRead | None = None
    passages: PassageRead | None = None
    learner: LearnerRead | None = None
