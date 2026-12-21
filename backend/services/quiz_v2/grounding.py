"""What material is this concept's question written from? (spec §6.2)

Four steps, and the fourth is the one that matters: an item's
``source.kind`` is what was ACTUALLY used, never what was hoped for. A
question written from the model's own knowledge and labelled "Lecture 7,
slide 5" is a lie the student has no way to catch, and it is the single
failure this module exists to make impossible.

The retrieval itself is the quiz's existing one (``services/quiz/grounding``
over ``course_chunks``, visibility through ``chunk_visibility``). What v2
adds is on top of it:

- a richer QUERY — the concept, its focus section, its graph neighbours and
  the three intents that actually find teaching material (PR #846);
- a per-document CAP, so one exhaustive lecture cannot fill every slot and
  leave the other six documents unread;
- a relevance pass (``quiz_v2_relevance``) whose verdict, not the embedding
  score, decides the source mode;
- and the mode itself, per concept: ``material``, ``catalog`` or ``general``.

Nothing here calls a model. The rerank's answers are passed in by the
session service, which runs one call for the whole session, so the decisions
below are a pure function of their arguments.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

#: Spec §6.2 step 1. Eight rather than the old five because v2 asks a wider
#: question (neighbours and intents) and then THROWS CHUNKS AWAY in step 2 —
#: retrieving five and rejecting three leaves two.
TOP_K = 8

#: Spec §6.2 step 1: at most this many chunks from any one document, so a
#: single exhaustive lecture cannot crowd out the other six.
PER_DOC_CAP = 3

#: Spec §6.2 step 3: a concept is `material` only with at least this many
#: chunks the rerank called `high`. One good chunk is a definition; two is
#: enough to ask something about it.
MIN_HIGH_CHUNKS = 2

#: Spec §6.2 step 2: what the rerank answers about a chunk.
HIGH = "high"
PARTIAL = "partial"
OFF = "off"
ON_TOPIC = (HIGH, PARTIAL, OFF)

#: Spec §6.2 step 2: what a chunk can support. Fed to the planner's fit rules
#: (§16.2) — a concept whose only chunks are definitions cannot carry a
#: `data` item, however relevant they are.
SUB_SKILLS = ("definition", "mechanism", "example", "data", "procedure", "argument")

#: Spec §6.2 step 3: the three source modes, and §6.2 step 4's chip for each.
MATERIAL = "material"
CATALOG = "catalog"
GENERAL = "general"
SOURCE_KINDS = (MATERIAL, CATALOG, GENERAL)

#: Spec §6.2 step 1 (PR #846): what a student's material is searched FOR.
#: Searching the concept name alone finds the slide that defines it; these
#: find the slide that works an example with it, which is what a question
#: needs.
INTENTS = ("explanations", "worked examples", "practice problems")


@dataclass(frozen=True)
class Chunk:
    """One retrieved passage, with what the rerank said about it."""

    chunk_id: str
    text: str
    doc_id: str | None = None
    doc_title: str | None = None
    #: Page, slide or section — what the UI chip shows the student.
    locator: str | None = None
    #: Embedding similarity, 0..1.
    similarity: float = 0.0
    #: The rerank's verdict. `partial` until one has run: an unreranked chunk
    #: is not evidence of relevance, and calling it `high` would let a failed
    #: rerank silently promote every concept to `material`.
    on_topic: str = PARTIAL
    sub_skill: str | None = None
    #: Where the passage came from (`services.grounding.provenance`): course
    #: material, the reader's own notes or work, or a classmate's upload that
    #: is not course material. None = unknown, which never counts (Trov #175).
    source_kind: str | None = None

    @property
    def is_high(self) -> bool:
        return self.on_topic == HIGH


@dataclass(frozen=True)
class Source:
    """What one concept's items are written from, and what the chip says."""

    kind: str
    chunks: tuple[Chunk, ...] = ()
    #: Whether catalog/syllabus text is available as a fallback.
    has_catalog: bool = False
    #: The sub-skills the kept chunks support — the planner's fit input.
    affordances: frozenset[str] = frozenset()
    #: True when retrieval RAISED. Distinct from "nothing matched": the
    #: former is a statement about our infrastructure, the latter about the
    #: student's material, and E8 exists to tell them apart.
    retrieval_failed: bool = False
    #: Trov #175: what this concept's keys are written from, as a whole
    #: (`services.grounding.provenance.KEY_SOURCES`), set by the session
    #: service once the source is decided. Only `course_material` counts
    #: toward mastery. None = not decided, which never counts.
    key_source: str | None = None

    @property
    def chunk_ids(self) -> tuple[str, ...]:
        return tuple(chunk.chunk_id for chunk in self.chunks)

    @property
    def relevance(self) -> float:
        """The usefulness signal's `relevance` component (§16.3).

        The best chunk's similarity, but only when the rerank AGREED it is on
        topic: a high similarity on a chunk the rerank rejected measures the
        embedding, not the item.
        """
        agreed = [c.similarity for c in self.chunks if c.is_high]
        return max(agreed, default=0.0)

    def citation(self) -> dict:
        """What §6.2 step 4 puts on the item, and nothing it cannot back up.

        A `general` item carries no document, no title and no locator — not
        an empty string, which renders as a chip with nothing in it and reads
        to a student as a citation that failed to load.
        """
        if self.kind != MATERIAL or not self.chunks:
            return {"kind": self.kind}
        first = self.chunks[0]
        cited = {
            "kind": MATERIAL,
            "doc_id": first.doc_id,
            "doc_title": first.doc_title,
            "locator": first.locator,
            "chunk_ids": list(self.chunk_ids),
            # F7: whose material it is, so the chip never calls a classmate's
            # passage or the course's slides "Your material".
            "source_kind": first.source_kind,
        }
        return {k: v for k, v in cited.items() if v is not None}


def query_for(
    concept: str,
    *,
    section: str | None = None,
    neighbours: tuple[str, ...] = (),
) -> str:
    """Spec §6.2 step 1: the retrieval query for one concept.

    The neighbours are capped: a hub concept with forty edges would otherwise
    produce a query that is mostly other concepts' names, and the retrieval
    would come back about them.
    """
    parts = [concept]
    if section:
        parts.append(section)
    parts.extend(neighbours[:4])
    parts.extend(INTENTS)
    return " ".join(part for part in parts if part)


def cap_per_document(chunks: list[Chunk], cap: int = PER_DOC_CAP) -> list[Chunk]:
    """Spec §6.2 step 1: at most `cap` chunks from any one document, keeping
    the retrieval's own order (which is similarity order).

    A chunk with no document id is never capped against another: unindexed
    rows share no document, and treating a missing id as one shared document
    would throw away all but three of them.
    """
    seen: dict[str, int] = {}
    kept: list[Chunk] = []
    for chunk in chunks:
        if not chunk.doc_id:
            kept.append(chunk)
            continue
        count = seen.get(chunk.doc_id, 0)
        if count >= cap:
            continue
        seen[chunk.doc_id] = count + 1
        kept.append(chunk)
    return kept


def apply_rerank(chunks: list[Chunk], verdicts: list[dict]) -> list[Chunk]:
    """Spec §6.2 step 2: attach the rerank's answers, positionally.

    A verdict list of the wrong length is DROPPED whole rather than matched
    as far as it goes: a model that returned six answers for eight chunks has
    lost track of which chunk is which, and applying the first six would
    label chunks with other chunks' verdicts.
    """
    if len(verdicts) != len(chunks):
        logger.warning(
            "quiz_v2 rerank: %d verdicts for %d chunks, ignoring",
            len(verdicts), len(chunks),
        )
        return chunks
    out = []
    for chunk, verdict in zip(chunks, verdicts, strict=True):
        on_topic = str(verdict.get("on_topic") or PARTIAL)
        sub_skill = verdict.get("sub_skill")
        out.append(
            Chunk(
                chunk_id=chunk.chunk_id,
                text=chunk.text,
                doc_id=chunk.doc_id,
                doc_title=chunk.doc_title,
                locator=chunk.locator,
                similarity=chunk.similarity,
                on_topic=on_topic if on_topic in ON_TOPIC else PARTIAL,
                sub_skill=str(sub_skill) if sub_skill in SUB_SKILLS else None,
                source_kind=chunk.source_kind,
            )
        )
    return out


def source_for(
    chunks: list[Chunk],
    *,
    has_catalog: bool = False,
    retrieval_failed: bool = False,
) -> Source:
    """Spec §6.2 step 3: the source mode for one concept.

    `off` chunks are dropped entirely rather than kept as weak material: a
    chunk the rerank called off-topic in the prompt is a chunk the writer may
    write a question from, and an off-topic question cited to a real slide is
    worse than an honest general one.
    """
    kept = tuple(c for c in chunks if c.on_topic != OFF)
    high = [c for c in kept if c.is_high]
    affordances = frozenset(c.sub_skill for c in kept if c.sub_skill)

    if len(high) >= MIN_HIGH_CHUNKS:
        # Only the `high` chunks go to the writer. A `partial` one in the
        # prompt of a `material` item is how an item ends up cited to a slide
        # that does not support it.
        return Source(
            kind=MATERIAL,
            chunks=tuple(high),
            has_catalog=has_catalog,
            affordances=affordances,
            retrieval_failed=retrieval_failed,
        )
    if has_catalog:
        return Source(kind=CATALOG, has_catalog=True,
                      retrieval_failed=retrieval_failed)
    return Source(kind=GENERAL, retrieval_failed=retrieval_failed)


def passages_for(source: Source) -> list[tuple[str, str]]:
    """The (id, text) pairs the writer's slot brief quotes as data.

    Only a `material` source has any: a `catalog` or `general` item is
    written from the course's own description or the model's knowledge, and
    handing it passages it must not cite is how a mode gets mixed silently.
    """
    if source.kind != MATERIAL:
        return []
    return [(chunk.chunk_id, chunk.text) for chunk in source.chunks]


@dataclass
class Plan:
    """Every planned concept's source, and the session-wide counts §13 logs."""

    by_concept: dict[str, Source] = field(default_factory=dict)

    def counts(self) -> dict[str, int]:
        """How many concepts landed in each mode. Enums and numbers only
        (invariant 14)."""
        tally = {kind: 0 for kind in SOURCE_KINDS}
        for source in self.by_concept.values():
            tally[source.kind] = tally.get(source.kind, 0) + 1
        return tally

    @property
    def grounded_share(self) -> float:
        """The share of concepts written from the student's own material —
        the number §13 tracks, because it is the one that says whether the
        product is doing what it claims."""
        if not self.by_concept:
            return 0.0
        return self.counts()[MATERIAL] / len(self.by_concept)


__all__ = [
    "CATALOG",
    "GENERAL",
    "HIGH",
    "INTENTS",
    "MATERIAL",
    "MIN_HIGH_CHUNKS",
    "OFF",
    "ON_TOPIC",
    "PARTIAL",
    "PER_DOC_CAP",
    "SOURCE_KINDS",
    "SUB_SKILLS",
    "TOP_K",
    "Chunk",
    "Plan",
    "Source",
    "apply_rerank",
    "cap_per_document",
    "passages_for",
    "query_for",
    "source_for",
]
