"""Whether a tutor turn is grounded in course material, and how that is
recorded (#636, on #635's source metadata).

Before this, an ungrounded tutor turn was invisible. `retrieve_chunks_detailed`
already separated the three outcomes — matched, cleanly matched nothing, raised
— but the tutor called `retrieve_chunks`, which is `…_detailed(...).chunks` and
throws the third away. So the model could not say "your class hasn't uploaded
anything on this, here is the general answer", and nobody could count how often
that happened, per course or at all.

Three jobs here:

* `TurnGrounding` — the turn's status and its reason, on the quiz's existing
  taxonomy (`services/quiz/grounding.py::_log_rag_uncovered`), so the two
  surfaces' reports mean the same thing.
* the trusted line the prompt gets when a turn is NOT grounded, so the model
  knows it is on general knowledge rather than inferring that from an absent
  block.
* the wire and event shapes: a status used only in a prompt is not
  observability, and #636 is labelled as such. The payload rides
  `chat.message_sent` (one per persisted turn, already registered in
  `EVENT_TAXONOMY`) rather than a new event type, which is also what makes
  ungrounded turns countable per course without a taxonomy change.
"""
from __future__ import annotations

from typing import NamedTuple

from services.rag_service import ChunkSource, Retrieval, course_chunk_count

# ── statuses ──────────────────────────────────────────────────────────────
#: Document chunks from the course are in the prompt.
GROUNDED = "grounded"
#: Retrieval ran and put no course document in the prompt.
UNGROUNDED = "ungrounded"
#: Retrieval RAISED. Distinct from `UNGROUNDED` because "this course's
#: material does not cover that" is a claim about data, and a failed lookup
#: never read any.
FAILED = "failed"
#: The turn was judged not to need course context at all (#639), so nothing
#: was looked up. Not a grounding verdict — it is the absence of one, and
#: counting it as ungrounded would make the #639 saving look like a
#: regression in coverage.
SKIPPED = "skipped"

# ── reasons (the quiz's taxonomy, same meanings) ───────────────────────────
#: The turn needed no course context (#639).
CONTEXT_NOT_NEEDED = "context_not_needed"
#: No BU course code to partition `course_chunks` on — no course in the
#: session, or a course with no catalog code.
COURSE_UNRESOLVED = "course_unresolved"
#: We could not learn whether the course has material: retrieval raised, or
#: the coverage count was unreadable. Never asserted as absence.
COVERAGE_UNKNOWN = "coverage_unknown"
#: The course has nothing this reader can retrieve.
NO_CHUNKS_FOR_COURSE = "no_chunks_for_course"
#: The course has material; none of it matched this turn.
NO_MATCH_FOR_CONCEPT = "no_match_for_concept"


#: Trusted framing (NOT inside the untrusted envelope — it is ours, not a
#: student's). Said positively: the failure mode without it is a tutor that
#: answers in the course's voice about notation it has never seen.
UNGROUNDED_CONTEXT_LINE = (
    "COURSE MATERIAL: nothing in this course's indexed materials matched "
    "this question, so you are answering from general knowledge. If the "
    "answer depends on course specifics — this class's notation, its "
    "definition of a term, what its syllabus covers — say in one short "
    "clause that you are not drawing on their course materials here. Do not "
    "cite, quote or describe a course document on this turn: there is none "
    "in front of you."
)

#: The ungrounded line for a turn that DOES carry the catalog block (#636
#: follow-up). The plain ungrounded line tells the model there is no course
#: document in front of it, which is false when "COURSE CATALOG INFO (official
#: BU course data)" is sitting directly above it in the same prompt — and it
#: would make the tutor disclaim an answer it can give properly. "What are the
#: prerequisites?" in a class with no uploads is exactly that turn. So the
#: distinction the student needs is drawn where it actually lies: the official
#: catalog entry is there and authoritative for course facts; what is missing
#: is anything from the class's own indexed materials.
UNGROUNDED_WITH_CATALOG_CONTEXT_LINE = (
    "COURSE MATERIAL: nothing in this course's INDEXED MATERIALS (its "
    "uploaded notes, slides and readings) matched this question. The official "
    "course catalog entry above is still yours to use and is authoritative "
    "for course facts like prerequisites, credits and the catalog "
    "description. For anything that depends on this class's own materials — "
    "its notation, its definition of a term, what a particular lecture "
    "covered — say in one short clause that you are not drawing on them here. "
    "Do not cite, quote or describe an uploaded course document on this turn: "
    "there is none in front of you."
)

#: The same, for a turn where the lookup FAILED. The difference matters to
#: the student: "your class has nothing on this" is advice about their
#: course, "I couldn't check" is advice about us.
RETRIEVAL_FAILED_CONTEXT_LINE = (
    "COURSE MATERIAL: this course's materials could not be searched on this "
    "turn (a lookup failure, not an empty course), so you are answering from "
    "general knowledge. If the answer depends on course specifics, say you "
    "could not check their materials this time — do not say their course has "
    "nothing on it. Do not cite, quote or describe a course document on this "
    "turn."
)


class TurnGrounding(NamedTuple):
    """What one tutor turn was grounded in.

    Defaults describe the honest base case: nothing retrieved, and we have
    not established why — so a caller that builds one without looking cannot
    accidentally assert that a course is empty.
    """

    status: str = UNGROUNDED
    reason: str | None = COVERAGE_UNKNOWN
    #: Document chunks IN the prompt (not merely named): groundedness is a
    #: property of the text the model saw.
    k_chunks: int = 0
    #: Whether the official catalog block was injected. Course material too,
    #: so a catalog-only turn is not quite ungrounded — but it is not
    #: grounded in the class's own documents either, which is what `status`
    #: reports. Both are recorded rather than collapsed.
    has_catalog: bool = False
    #: Chunks this reader could retrieve for the course. Resolved ONLY when
    #: retrieval came back empty — the difference between "no material at
    #: all" and "material, none of it matched". None = not asked, or the
    #: count was not trustworthy.
    course_chunks: int | None = None
    #: The BU course code the chunk store partitions on, or None.
    bu_code: str | None = None
    #: #635 citations, in prompt order. See `rag_service.ChunkSource` for
    #: what one may contain and why.
    sources: tuple[ChunkSource, ...] = ()

    @property
    def grounded(self) -> bool:
        return self.status == GROUNDED

    def context_line(self) -> str:
        """The trusted line to inject, or "" when none is warranted.

        Nothing is said on a grounded turn (the block speaks for itself); on
        a skipped one, because a "no course material" line on an
        acknowledgement would be a false statement about the course made on
        the one kind of turn that never asked; and when no course resolved
        (`bu_code is None`), because both lines speak of "this course's
        materials" and there is no course to speak of. The status is still
        recorded in those cases — the line is prompt text, not the record.
        """
        if self.bu_code is None:
            return ""
        if self.status == FAILED:
            return RETRIEVAL_FAILED_CONTEXT_LINE
        if self.status == UNGROUNDED:
            # The catalog block changes what is true to say: see
            # UNGROUNDED_WITH_CATALOG_CONTEXT_LINE.
            return (UNGROUNDED_WITH_CATALOG_CONTEXT_LINE if self.has_catalog
                    else UNGROUNDED_CONTEXT_LINE)
        return ""

    def wire(self) -> dict:
        """The grounding block the API hands the client.

        Every field here is about the COURSE and about this turn. None of it
        names a person, a document of anyone else's, or any student's
        choices: `course_chunks` is the size of the pool THIS reader may
        retrieve from, which they could count from their own Library and
        their class's shared material.
        """
        return {
            "status": self.status,
            "reason": self.reason,
            "chunks": self.k_chunks,
            "has_catalog": self.has_catalog,
            "course_chunks": self.course_chunks,
            "course_code": self.bu_code,
        }

    def wire_sources(self) -> list[dict]:
        return [src.as_wire() for src in self.sources]

    def event_payload(self) -> dict:
        """Grounding fields for `chat.message_sent` (#636)."""
        return grounding_event_fields({"grounding": self.wire()})


#: What a turn that looked nothing up reports.
SKIPPED_GROUNDING = TurnGrounding(status=SKIPPED, reason=CONTEXT_NOT_NEEDED)


def no_course_grounding() -> TurnGrounding:
    """A turn with no BU course code to retrieve against."""
    return TurnGrounding(status=UNGROUNDED, reason=COURSE_UNRESOLVED)


def grounding_for(
    retrieval: Retrieval,
    *,
    bu_code: str,
    user_id: str | None,
    k_chunks: int,
    has_catalog: bool,
    sources: tuple[ChunkSource, ...] = (),
) -> TurnGrounding:
    """Classify one retrieval, reading the coverage count only when it is
    the question that is actually open.

    `k_chunks` is what reached the PROMPT, which can differ from
    `len(retrieval.chunks)` (a caller may drop a chunk that merely repeats
    the catalog block), and groundedness is a property of what the model saw.
    """
    if k_chunks > 0:
        return TurnGrounding(
            status=GROUNDED, reason=None, k_chunks=k_chunks,
            has_catalog=has_catalog, bu_code=bu_code, sources=sources,
        )
    if retrieval.failed:
        # Retrieval raised: we never learned whether this course's material
        # covers the question, so neither `no_match_for_concept` nor
        # `no_chunks_for_course` may be claimed, and the count is not worth a
        # query to answer a question we cannot answer anyway.
        return TurnGrounding(
            status=FAILED, reason=COVERAGE_UNKNOWN,
            has_catalog=has_catalog, bu_code=bu_code,
        )
    count = course_chunk_count(bu_code, user_id)
    if count is None:
        reason = COVERAGE_UNKNOWN
    elif count == 0:
        reason = NO_CHUNKS_FOR_COURSE
    else:
        reason = NO_MATCH_FOR_CONCEPT
    return TurnGrounding(
        status=UNGROUNDED, reason=reason, course_chunks=count,
        has_catalog=has_catalog, bu_code=bu_code,
    )


def grounding_event_fields(response: dict | None) -> dict:
    """The `chat.message_sent` grounding fields for a turn's wire response.

    Reads the `grounding` block the turn already put on the wire, so the
    recorded verdict and the one the client was shown cannot drift apart.
    Keys are prefixed `grounding_` so they cannot collide with the event's
    existing `mode`/`session_id`, and flat so `/usage/summary`'s
    `by_event_type` breakdowns can group on them; `course_code` is what makes
    ungrounded turns countable per course.

    A response with no grounding block — a #761 replay, a patched test double
    — contributes NO fields, rather than a guessed verdict. An absent field
    is a turn nobody judged; "grounded" would be a claim.
    """
    block = (response or {}).get("grounding")
    if not isinstance(block, dict):
        return {}
    return {
        "grounding": block.get("status"),
        "grounding_reason": block.get("reason"),
        "grounding_chunks": block.get("chunks"),
        "grounding_has_catalog": block.get("has_catalog"),
        "grounding_course_chunks": block.get("course_chunks"),
        "course_code": block.get("course_code"),
    }
