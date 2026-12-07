"""Practice from your files (spec §6.8, §3.5).

A student points at exams, homework or study guides already in their
library; a blueprint agent reads each question into a row; they untick what
they do not want; generation makes TWINS — the same type and skill, new
numbers and new context, citing the original.

**Twins, never copies.** Re-serving a student their own past exam measures
whether they remember that exam. The blueprint keeps the SHAPE of each
question (its type, its concept, what skill it tested, what it was worth)
and `stem_summary` — a summary, encrypted, for the student to recognise it
by — and the writer builds a new question to that shape.

**Only documents they own.** A set names document ids, and every one is
checked against the student's own library before anything is read. A
blueprint built from a classmate's shared upload would put that classmate's
exam in front of them.
"""

from __future__ import annotations

import logging
import uuid

from db.connection import table
from db.scope import runs_as_service
from services import encryption
from services.encryption import (
    decrypt_if_present,
    decrypt_json_column,
    encrypt_if_present,
)
from services.quiz_v2 import errors

logger = logging.getLogger("routes.quiz_v2")

SETS = "quiz_v2_source_sets"
BLUEPRINTS = "quiz_v2_blueprints"

#: Spec §3.5: what kind of document a set is built from.
KINDS = ("exam", "homework", "study_guide")

READING = "reading"
READY = "ready"
FAILED = "failed"

#: How many documents one set may name. A set is a thing a student picked by
#: hand on one screen; past this it is a library import, which is a
#: different feature with different costs.
MAX_DOCUMENTS = 10

#: And how many questions one set may hold. A 200-question final would
#: otherwise cost 200 blueprint rows and a generation nobody asked for.
MAX_BLUEPRINTS = 60


def new_set_id() -> str:
    return f"qss_{uuid.uuid4()}"


def new_blueprint_id() -> str:
    return f"qbp_{uuid.uuid4()}"


@runs_as_service
def _owned_documents(user_id: str, document_ids: list[str]) -> list[str]:
    """Which of these documents are this student's own.

    Their own, not merely visible to them: a classmate's shared upload may
    be retrievable for grounding and is still not something to build a
    blueprint of.
    """
    wanted = [d for d in dict.fromkeys(document_ids) if d][:MAX_DOCUMENTS]
    if not wanted:
        return []
    rows = table("documents").select(
        "id",
        filters={"id": f"in.({','.join(wanted)})", "user_id": f"eq.{user_id}"},
    ) or []
    return [str(r["id"]) for r in rows if r.get("id")]


@runs_as_service
def create_set(*, user_id: str, body: dict) -> dict:
    """Open a set at `reading`. The blueprint agent fills it in.

    `reading` rather than `ready` from the start: the screen shows a
    progress state, and a set that claimed to be ready with no rows would
    render as an empty list the student cannot tell from a failure.
    """
    kind = str(body.get("kind") or "exam")
    if kind not in KINDS:
        raise errors.answer_shape_invalid({"kind": kind})
    owned = _owned_documents(user_id, list(body.get("document_ids") or []))
    if not owned:
        raise errors.answer_shape_invalid({"document_ids": "none of those are yours"})

    set_id = new_set_id()
    table(SETS).insert({
        "id": set_id,
        "user_id": user_id,
        "course_id": body.get("course_id"),
        "kind": kind,
        "document_ids": owned,
        "status": READING,
    })
    return {"id": set_id, "kind": kind, "status": READING,
            "document_ids": owned}


@runs_as_service
def save_blueprints(set_id: str, questions: list[dict]) -> int:
    """Store what the blueprint agent read. Returns how many were kept.

    `stem_summary` is encrypted: it is a summary of the student's own exam
    question, which is exactly the kind of thing that must not sit in
    plaintext in a table an operator can read.
    """
    rows = []
    for position, question in enumerate(questions[:MAX_BLUEPRINTS]):
        row = {
            "id": new_blueprint_id(),
            "set_id": set_id,
            "position": position,
            "type": str(question.get("type") or "mc"),
            "concept_node_id": question.get("concept_node_id"),
            "points": question.get("points"),
            "skill": question.get("skill"),
            "include": True,
        }
        row["stem_summary"] = encrypt_if_present(
            question.get("stem_summary"),
            bind=encryption.bind(BLUEPRINTS, "stem_summary", row),
        )
        rows.append(row)
    if rows:
        table(BLUEPRINTS).insert(rows)
    table(SETS).update({"status": READY if rows else FAILED},
                       {"id": f"eq.{set_id}"})
    return len(rows)


@runs_as_service
def read_documents(document_ids: list[str]) -> list[tuple[str, str, str]]:
    """(id, title, text) for each document, skipping any with no text.

    The extracted text, not the file: the blueprint agent reads what the OCR
    pipeline already produced, so a scanned exam works exactly as a typed one
    does and nothing re-runs OCR to build a blueprint.
    """
    wanted = [d for d in dict.fromkeys(document_ids) if d]
    if not wanted:
        return []
    # A document's name is `file_name`; it has no `title`, and asking for one
    # is a 400 that took every read of a paper with it.
    rows = table("documents").select(
        "id,file_name,extracted_text",
        filters={"id": f"in.({','.join(wanted)})"},
    ) or []
    out = []
    for row in rows:
        text = decrypt_if_present(
            row.get("extracted_text"),
            bind=encryption.bind("documents", "extracted_text", row),
        )
        if text and text.strip():
            out.append((str(row["id"]), str(row.get("file_name") or ""), text))
    return out


def mark_failed(set_id: str) -> None:
    """A set whose documents held nothing readable.

    `failed`, not an empty `ready`: the screen can then say "we could not
    read those files" instead of showing an empty list, which reads as "your
    exam had no questions on it".
    """
    table(SETS).update({"status": FAILED}, {"id": f"eq.{set_id}"})


@runs_as_service
def read_set(set_id: str, *, user_id: str) -> dict:
    """The set and its blueprint rows, for the screen where the student
    unticks what they do not want."""
    found = table(SETS).select(
        "id,user_id,course_id,kind,document_ids,status,created_at",
        filters={"id": f"eq.{set_id}", "user_id": f"eq.{user_id}"},
        limit=1,
    ) or []
    if not found:
        raise errors.session_not_found()
    rows = table(BLUEPRINTS).select(
        "id,set_id,position,type,concept_node_id,points,skill,stem_summary,include",
        filters={"set_id": f"eq.{set_id}"},
        order="position",
    ) or []
    for row in rows:
        row["stem_summary"] = decrypt_json_column(
            row.get("stem_summary"),
            bind=encryption.bind(BLUEPRINTS, "stem_summary", row),
        )
    return {"set": found[0], "questions": rows}


@runs_as_service
def set_included(set_id: str, *, user_id: str, excluded: list[str]) -> int:
    """Apply the student's ticks. Returns how many are still included.

    Scoped through the set's owner, so a blueprint id from someone else's
    set changes nothing rather than quietly flipping their row.
    """
    owned = table(SETS).select(
        "id", filters={"id": f"eq.{set_id}", "user_id": f"eq.{user_id}"}, limit=1)
    if not owned:
        raise errors.session_not_found()
    table(BLUEPRINTS).update({"include": True}, {"set_id": f"eq.{set_id}"})
    wanted = [b for b in dict.fromkeys(excluded) if b]
    if wanted:
        table(BLUEPRINTS).update(
            {"include": False},
            {"set_id": f"eq.{set_id}", "id": f"in.({','.join(wanted)})"},
        )
    rows = table(BLUEPRINTS).select(
        "id", filters={"set_id": f"eq.{set_id}", "include": "eq.true"}) or []
    return len(rows)


__all__ = [
    "BLUEPRINTS",
    "FAILED",
    "KINDS",
    "MAX_BLUEPRINTS",
    "MAX_DOCUMENTS",
    "READING",
    "READY",
    "SETS",
    "create_set",
    "mark_failed",
    "read_documents",
    "new_blueprint_id",
    "new_set_id",
    "read_set",
    "save_blueprints",
    "set_included",
]
