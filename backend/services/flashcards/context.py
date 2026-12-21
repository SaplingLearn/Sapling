"""Grounding context for flashcard generation (#118, moved from
``routes/flashcards.py``): the tutor session summary, and what a deck is
grounded in, read through the ONE grounding base (``services/grounding``,
the ``flashcards`` profile; docs/design/unified-grounding.md): the course's
library documents, passages retrieved for the topic, and the student's weak
concepts.

The course (`_course_for`): ``course_id`` when the client sent it (the Study
screen always does for a selected course); otherwise the topic matched
against the courses the student is ENROLLED in
(`grounding.enrolled_course_by_name`: a bare name cannot be told apart from a
same-named course elsewhere, so unenrolled courses are never matched by
name). An explicit ``course_id`` still reads the student's own documents in
that course's offerings after they unenroll: they uploaded them.

The documents (keyed on the offering, 0025; `grounding.offering_ids_for`),
always the student's own live rows, at most 50, newest first:

- with a ``semester`` (#141): STRICTLY that term's offering of the course; a
  term with no offering contributes nothing;
- without one: every offering of the course, because uploads are stamped with
  the CURRENT term's offering at upload time, so a single-offering read loses
  last term's notes at rollover.

Passages are retrieved over the course's whole index, which has no term, so
a deck with a ``semester`` gets none (the base skips the read) rather than
another term's.

No course (a free-text topic, or a name the student is not enrolled in) means
NO documents, NO passages and NO weak concepts, with or without a semester.
Documents used to fall back to every document the student owns, and weak
concepts to every concept in every course: both grounded a topic in unrelated
courses ("Recursion" told to prioritise linear algebra).

Weak concepts are the A160 skill's (decayed BKT once a concept has a graded
answer of its own, else Not started), never the stored
``graph_nodes.mastery_score`` mirror: Not started and Getting started (the
`learning.bkt.is_weak` tiers) count as weak, weakest first (Not started as
0), THEN capped at 15. When the topic is ITSELF one of the course's concepts
there is nothing else to prioritise, and the list is empty.

Every read degrades: a failed lookup or read (logged by the base) costs the
deck that part, never the generation.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field

from db.connection import table
from services import grounding
from services.encryption import EncryptionError, bind, decrypt_json

logger = logging.getLogger(__name__)


def _get_session_summary(session_id: str) -> str:
    try:
        rows = table("sessions").select(
            "id,summary_json", filters={"id": f"eq.{session_id}"}, limit=1
        )
        if not rows or not rows[0].get("summary_json"):
            return ""
        raw = rows[0]["summary_json"]
        if isinstance(raw, str):
            try:
                return json.dumps(decrypt_json(raw, bind=bind("sessions", "summary_json", session_id)))
            except EncryptionError:
                return ""  # refused (moved/tampered): never the raw value
            except Exception:
                # Opens neither as ciphertext nor as plaintext JSON: a value
                # under another key or a corrupt row. Never the raw value (Trov ticket 183).
                logger.warning(
                    "_get_session_summary: summary_json of session %s does not open",
                    session_id, exc_info=True,
                )
                return ""
        return json.dumps(raw)
    except Exception:
        return ""


def _normalized(name: str | None) -> str:
    return " ".join((name or "").split()).casefold()


@dataclass(frozen=True)
class FlashcardGrounding:
    """What one deck is grounded in, in the shapes ``generate_flashcards``
    reads (module docstring)."""

    #: {file_name, category, summary, concept_notes: [{name, description}]}
    documents: list[dict] = field(default_factory=list)
    #: Course passages for the topic, best first.
    passages: list[str] = field(default_factory=list)
    weak_concepts: list[str] = field(default_factory=list)


def _course_for(user_id: str, topic: str, course_id: str | None) -> str | None:
    """The abstract course the deck is about, or None (module docstring)."""
    try:
        course = grounding.course_for(user_id, course_id=course_id, course_name=topic)
    except Exception:  # noqa: BLE001 — no course is no grounding, never a failed deck
        logger.warning("flashcard generate: could not resolve the course; generating without "
                       "course material", exc_info=True)
        return None
    if course is None:
        logger.info("flashcard generate: topic matches no enrolled course; "
                    "generating without course material")
    return course


def _document(source: grounding.SourceDoc) -> dict:
    return {
        "file_name": source.file_name,
        "category": source.category or "document",
        "summary": source.summary,
        "concept_notes": [{"name": name, "description": description}
                          for name, description in source.notes],
    }


def _weak_concepts(got: grounding.Grounding, topic: str) -> list[str]:
    """The base's weakest (already weakest first and capped), unless the
    topic is itself one of the course's concepts."""
    wanted = _normalized(topic)
    if wanted and any(_normalized(c.name) == wanted for c in got.skills):
        return []
    return list(got.weak)


def _course_grounding(
    user_id: str,
    topic: str,
    *,
    semester: str | None = None,
    course_id: str | None = None,
    weak_concepts: bool = True,
) -> FlashcardGrounding:
    """The deck's documents, passages and weak concepts (module docstring).
    ``weak_concepts`` False (an on-topic deck) makes no learner read."""
    course = _course_for(user_id, topic, course_id)
    if not course:
        return FlashcardGrounding()
    got = grounding.gather(
        user_id, course, grounding.profiles.flashcards(topic, weak_concepts=weak_concepts),
        semester=semester,
    )
    return FlashcardGrounding(
        documents=[_document(s) for s in got.sources],
        passages=[p.text for p in got.passages],
        weak_concepts=_weak_concepts(got, topic) if weak_concepts else [],
    )
