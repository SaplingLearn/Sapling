"""What the grounding base returns: one typed bundle per gather, and the
typed pieces each reader returns on its own."""
from __future__ import annotations

from dataclasses import dataclass, field

from learning.mastery import LadderTier


@dataclass(frozen=True)
class SourceDoc:
    """One of the student's documents, opened. ``body`` is what a prompt
    reads (summary, key concepts, then the text), within the budget; the
    parts are kept for callers that format their own. Nothing here is
    wrapped: the prompt builder wraps it as untrusted."""

    id: str
    #: As stored, uncut: a caller that shows it cuts it.
    file_name: str
    label: str
    body: str
    summary: str = ""
    #: ``concept_notes`` as (name, description) pairs.
    notes: tuple[tuple[str, str], ...] = ()
    #: ``extracted_text``, uncut ("" when not read).
    text: str = ""
    category: str | None = None
    created_at: str | None = None

    @property
    def concepts(self) -> list[str]:
        return [name for name, _ in self.notes]


@dataclass(frozen=True)
class Passage:
    """One retrieved ``course_chunks`` row, decrypted."""

    id: str | None
    text: str
    #: The document it came from (scope="documents" only).
    doc_id: str | None = None
    similarity: float | None = None
    category: str | None = None
    #: Where it came from (`provenance.SOURCE_KINDS`): course material, the
    #: catalog, the reader's own notes or work, or a classmate's upload that
    #: is not course material. None when the read could not tell (counted as
    #: not course material, `provenance.key_source`).
    source_kind: str | None = None

    @property
    def is_course_material(self) -> bool:
        """A key written from this passage alone may count (Trov #172)."""
        from services.grounding.provenance import KEY_SOURCE_KINDS

        return self.source_kind in KEY_SOURCE_KINDS


@dataclass(frozen=True)
class Passages:
    """What one passage read produced, and whether it really ran."""

    passages: tuple[Passage, ...] = ()
    catalog: str = ""
    #: Retrieval raised, or the embeddings breaker refused it: an outage.
    failed: bool = False
    #: Embedding is off by design (not real model mode, no key): a mode,
    #: not a fault. The empty result says nothing about the course.
    skipped: bool = False
    #: The course's BU code (the index partition), when scope="course".
    bu_code: str | None = None
    #: The course row could not be read: coverage is unknown, not absent.
    resolution_failed: bool = False
    #: Chunks indexed for the course, counted only when asked and the
    #: retrieval came back empty. None = not counted, or the count failed.
    course_chunks: int | None = None


@dataclass(frozen=True)
class ConceptSkill:
    """One concept of the student's tree in the course."""

    node_id: str
    name: str
    #: A160: decayed p_known once graded (opps > 0), else None (Not started).
    skill: float | None
    tier: LadderTier


@dataclass(frozen=True)
class Mistake:
    """One recorded quiz mistake. ``id`` (``m1``, ``m2``, ...) is what a
    writer cites; ``concept`` is the name in the student's tree."""

    id: str
    concept: str
    text: str


@dataclass(frozen=True)
class Learner:
    skills: tuple[ConceptSkill, ...] = ()
    weak: tuple[str, ...] = ()
    mistakes: tuple[Mistake, ...] = ()

    def by_name(self) -> dict[str, float | None]:
        """Skill per concept name, in the tree's order."""
        return {c.name: c.skill for c in self.skills}


@dataclass(frozen=True)
class Diagnostics:
    """Which reads failed or were skipped. A gather never raises: a failed
    part comes back empty with its flag set here."""

    documents_failed: bool = False
    passages_failed: bool = False
    passages_skipped: bool = False
    learner_failed: bool = False
    bu_code: str | None = None
    resolution_failed: bool = False
    course_chunks: int | None = None


@dataclass(frozen=True)
class Grounding:
    sources: tuple[SourceDoc, ...] = ()
    passages: tuple[Passage, ...] = ()
    catalog: str = ""
    skills: tuple[ConceptSkill, ...] = ()
    weak: tuple[str, ...] = ()
    mistakes: tuple[Mistake, ...] = ()
    diagnostics: Diagnostics = field(default_factory=Diagnostics)
