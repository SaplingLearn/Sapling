"""The tutor's course-materials read tool for Pydantic AI agents.

Per ADR 0001 (adopt Pydantic AI) and refactor #3 (chat tutor), the tutor
fetches grounding context on demand instead of having every piece of state
stuffed into a single system prompt. (The legacy chat tutor's session-history
and progress tools were deleted with it, 2026-11-30.)

  - `search_course_materials` — pull document summaries + concept notes
    relevant to the student's current question, scored by simple keyword
    overlap (no embeddings yet — the corpus per course is small enough
    that BM25-lite is fine; revisit when courses cross ~200 docs).

Each tool exposes two surfaces, mirroring the pattern in
`graph_read.py` and `quiz_history.py`:

  - The pure async function — callable from routes/tests, takes ids
    explicitly so it can be unit-tested without a `RunContext`.
  - The `*_tool` wrapper — registers on a Pydantic AI Agent and pulls
    the security-sensitive ids (user_id, course_id, session_id) from
    `ctx.deps`. The LLM is only allowed to choose the *query string* /
    `last_n`; it can never specify whose data to read.

Encryption: `documents.summary`, `documents.concept_notes`, and
`messages.content` are encrypted at rest (see CLAUDE.md / encryption.py).
Every read in this file decrypts at the boundary before returning to
the agent, so the tool contract never leaks ciphertext to the LLM.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Literal

from pydantic import BaseModel, Field
from pydantic_ai import RunContext

from agents.deps import SaplingDeps
from db.connection import table
from services.academics import course_offering_ids
from services.encryption import bind, decrypt_if_present, decrypt_json

# Shared tokenizer (#149): factored to services/token_overlap.py so the
# graph-context seed block selects concepts with the same token semantics
# this module ranks documents with. `_tokenize` stays importable under its
# historical name for callers/tests.
from services.token_overlap import tokenize as _tokenize
from services.tool_signals import Expect, report_empty_result_async

logger = logging.getLogger(__name__)


# search_course_materials


class CourseMaterial(BaseModel):
    """One document's worth of grounding context for the chat tutor."""

    document_id: str
    file_name: str
    summary: str | None = None
    # Each entry is {"name": str, "description": str}. Stored as list[dict]
    # rather than a typed nested model so we can pass through whatever
    # shape the document agent wrote without forcing migrations on legacy
    # rows (some older docs use {"name", "description"}, some add extras).
    concept_notes: list[dict] = Field(default_factory=list)


def _coerce_concept_notes(value: Any) -> list[dict]:
    """Normalize a documents.concept_notes payload into list[dict].

    The column has been written under several historical shapes:
      - list[dict] (current document agent output)
      - dict (single concept; older legacy rows)
      - None / empty string (extraction failed)

    Anything we cannot recognize collapses to []. We deliberately do not
    raise — the agent should still get the doc back (with summary), just
    without notes, when concept extraction was incomplete.
    """
    if not value:
        return []
    if isinstance(value, dict):
        return [value]
    if isinstance(value, list):
        return [n for n in value if isinstance(n, dict)]
    return []


def _score_material(query_tokens: set[str], doc: dict) -> int:
    """Keyword-overlap score: count of distinct query tokens that appear
    in the doc's filename + summary + concept-note text. Filename is
    included because a student asking 'the syllabus' should pull the
    file literally named 'syllabus.pdf' even if the summary doesn't echo
    that word."""
    if not query_tokens:
        # No query => everything ties at 0; caller falls back to insertion order.
        return 0
    doc_text_parts: list[str] = [doc.get("file_name") or "", doc.get("summary") or ""]
    for note in doc.get("concept_notes") or []:
        if isinstance(note, dict):
            doc_text_parts.append(note.get("name") or "")
            doc_text_parts.append(note.get("description") or "")
    doc_tokens = _tokenize(" ".join(doc_text_parts))
    return len(query_tokens & doc_tokens)


# How many candidate documents to fetch per requested result. Keyword ranking
# happens in Python after the fetch, so the query must return a POOL, not the
# final answer — but it must still be bounded (every row is AES-decrypted on
# the SSE path). 10x means a 5-result search reads at most 50 rows.
_MATERIAL_CANDIDATE_FACTOR = 10


async def search_course_materials(
    course_id: str | None,
    query: str,
    limit: int = 5,
    *,
    user_id: str,
) -> list[CourseMaterial]:
    """Return the top `limit` live documents owned by `user_id` in
    `course_id`, ranked by keyword overlap with `query`.

    Soft-deleted documents are excluded (`deleted_at is.null`) — a file the
    student removed from their Library must stop reaching the tutor.

    #125: documents are user-scoped *within* a shared course, so the query
    MUST filter on user_id as well as course_id — otherwise another enrolled
    student's private summary/concept_notes get decrypted into this user's LLM
    context. user_id is keyword-only and required so no caller can silently
    omit the scope.

    Drops rows that have neither a summary nor concept notes — there's
    nothing to ground on, and including them would waste a tool-result
    slot on an empty payload. When `course_id` is None we return [];
    the chat tutor only grounds on materials inside the active course
    (cross-course search would leak other-class context into the chat).

    Failures degrade to [] rather than raising. The agent can always answer
    from its base knowledge — losing course materials downgrades quality but
    shouldn't 500 the chat. Every degrade path logs, including the
    no-offering one: to the model an empty result is indistinguishable from
    "this course has no materials", so a retrieval gap has to be visible in
    the logs or it stays invisible forever.
    """
    if not course_id:
        return []

    def _fetch() -> list[dict[str, Any]]:
        try:
            # `documents` keys on offering_id (0025) — it has no course_id
            # column, so filtering on one 400s and the `except` below turns
            # that into a silent []: the tutor loses every course document
            # with no visible error. Resolve the abstract course to the
            # user's offerings first, per the academics convention.
            # Every offering of the course — the keyspace the WRITER stamps.
            # Documents are written with `resolve_offering(course_id,
            # create=True)` (routes/documents.py): current term at upload
            # time, `enrollments` never consulted. Enrolled offerings, even
            # unioned with TODAY's current-term offering, are strictly
            # narrower: enrolled Fall-26, uploaded Spring-27, asked in
            # Summer-27 — neither names Spring, so those uploads vanish from
            # the tutor while the Library still lists them (the #553/#529
            # shape; see `academics.course_offering_ids`). Widening costs no
            # security: `user_id` below is the access boundary (#125), so
            # this can only re-include the student's OWN uploads.
            offering_ids = course_offering_ids(course_id)
            if not offering_ids:
                # Never silent. None is "could not tell" (the read failed or
                # overran its scan cap), [] is a course with no offering at
                # all; either way this is a RETRIEVAL GAP, but the model sees
                # the same `[]` a materials-free course produces and narrates
                # it as "your class doesn't cover this" — the failure mode
                # that went unnoticed because nothing was logged. No user_id
                # in the message (Style Guide: never log raw student
                # identifiers).
                logger.warning(
                    "search_course_materials resolved no offering for "
                    "course=%s (%s); returning no materials (retrieval gap, "
                    "not an empty course)",
                    course_id,
                    "scope unknown" if offering_ids is None else "no offerings",
                )
                return []
            return (
                table("documents").select(
                    "id,file_name,summary,concept_notes",
                    filters={
                        # #125 user scope is preserved: documents are
                        # user-scoped WITHIN a shared offering.
                        "offering_id": f"in.({','.join(offering_ids)})",
                        "user_id": f"eq.{user_id}",
                        # `documents` is soft-deleted (routes/documents.py
                        # stamps deleted_at; every other reader filters it out
                        # — study_guide.py, flashcards.py). Without this, a
                        # file the student deleted from their Library keeps
                        # getting decrypted into LLM context forever.
                        "deleted_at": "is.null",
                    },
                    order="created_at.desc",
                    # Bound the read. This runs on the latency-critical SSE
                    # path and EVERY returned row gets AES-decrypted below
                    # before the list is truncated to `limit`, so an unbounded
                    # select makes a student with a large Library pay decrypt
                    # cost for documents that can never be returned. The cap
                    # is a multiple of `limit`, not `limit` itself: keyword
                    # ranking happens after the fetch, so ranking over only
                    # the 5 newest documents would silently turn this into
                    # "most recent" instead of "most relevant". `created_at
                    # .desc` means the cap drops the OLDEST documents.
                    limit=max(1, int(limit)) * _MATERIAL_CANDIDATE_FACTOR,
                )
                or []
            )
        except Exception:
            logger.exception(
                "search_course_materials fetch failed course=%s",
                course_id,
            )
            return []

    rows = await asyncio.to_thread(_fetch)

    # Decrypt at the boundary. Both summary and concept_notes are
    # encrypted at rest — never hand ciphertext to the LLM.
    decrypted: list[dict[str, Any]] = []
    for r in rows:
        summary = decrypt_if_present(r.get("summary"), bind=bind("documents", "summary", r))
        notes_raw = r.get("concept_notes")
        if isinstance(notes_raw, str) and notes_raw:
            try:
                notes = _coerce_concept_notes(
                    decrypt_json(notes_raw, bind=bind("documents", "concept_notes", r))
                )
            except Exception:
                logger.warning(
                    "search_course_materials: concept_notes decrypt failed doc=%s",
                    r.get("id"),
                )
                notes = []
        else:
            notes = _coerce_concept_notes(notes_raw)

        # Drop entries with nothing groundable. A doc with no summary AND
        # no notes is effectively a filename — useless to the tutor.
        if not summary and not notes:
            continue

        decrypted.append(
            {
                "id": r.get("id") or "",
                "file_name": r.get("file_name") or "",
                "summary": summary,
                "concept_notes": notes,
            }
        )

    query_tokens = _tokenize(query)
    # Sort descending by score; stable sort preserves recency order
    # (already sorted DESC by created_at) for ties — most-recent wins.
    decrypted.sort(key=lambda d: _score_material(query_tokens, d), reverse=True)

    capped = decrypted[: max(0, int(limit))]
    return [
        CourseMaterial(
            document_id=d["id"],
            file_name=d["file_name"],
            summary=d["summary"],
            concept_notes=d["concept_notes"],
        )
        for d in capped
        if d["id"]
    ]


def _harden_materials(materials: list[CourseMaterial]) -> list[CourseMaterial]:
    """#150: envelope student-derived free text at the LLM boundary.

    Summaries and concept-note descriptions are distilled from student
    uploads — long free text, so they get the full untrusted envelope.
    Short scalars (file names, concept names) only get delimiter
    neutralization; the system prompt's UNTRUSTED CONTENT POLICY covers
    them. Applied in the TOOL wrapper, not the pure function, so routes
    and tests reading materials directly still get clean data.
    """
    from services.prompt_safety import neutralize_delimiters, wrap_untrusted

    hardened: list[CourseMaterial] = []
    for m in materials:
        notes: list[dict] = []
        for note in m.concept_notes:
            note = dict(note)
            if isinstance(note.get("name"), str):
                note["name"] = neutralize_delimiters(note["name"])
            if isinstance(note.get("description"), str) and note["description"]:
                note["description"] = wrap_untrusted(
                    note["description"], source="document concept note"
                )
            notes.append(note)
        hardened.append(
            CourseMaterial(
                document_id=m.document_id,
                file_name=neutralize_delimiters(m.file_name),
                summary=(
                    wrap_untrusted(m.summary, source="document summary")
                    if m.summary
                    else m.summary
                ),
                concept_notes=notes,
            )
        )
    return hardened


async def search_course_materials_tool(
    ctx: RunContext[SaplingDeps],
    query: str,
    limit: int = 5,
) -> list[CourseMaterial]:
    """Pydantic AI tool wrapper.

    The LLM supplies `query` (and optionally `limit`); `course_id` and
    `user_id` are pulled from `ctx.deps` so the model can't aim a search at
    another course's — or another user's — materials. Fetches through the
    retrieval seam (ADR 0023): `deps.retrieval` when injected (evals),
    else the Supabase-backed default — identical to calling
    `search_course_materials` directly. Free-text fields arrive at the
    model inside the #150 untrusted envelope (`_harden_materials`).
    """
    from agents.tools.retrieval import resolve_retrieval

    materials = await resolve_retrieval(ctx.deps).course_materials(
        ctx.deps.course_id, query, limit, user_id=ctx.deps.user_id
    )
    if getattr(ctx.deps, "retrieval", None) is None and ctx.deps.course_id:
        # F5: this tool returned [] for every student for months (a filter on
        # a dropped column, swallowed) and nothing noticed, because an empty
        # list is what "no materials yet" looks like. Ranking never filters —
        # any live document with content comes back — so an empty result for a
        # student who HAS live documents in this course is a discrepancy.
        # Skipped for an injected retrieval (evals, ADR 0023): a fixture has no
        # database behind it to disagree with.
        await report_empty_result_async(
            "search_course_materials",
            user_id=ctx.deps.user_id,
            count=len(materials),
            expect=Expect.HAS_DOCUMENTS,
            feature=getattr(ctx.deps, "feature", "unknown"),
            scope={"course_offerings.course_id": f"eq.{ctx.deps.course_id}"},
            payload={"course_id": ctx.deps.course_id},
        )
    hardened = _harden_materials(materials)
    # M7: concepts named in what this search returned may be added this turn.
    from agents.tools.graph import allow_concept_text
    allow_concept_text(ctx.deps, *(m.model_dump_json() for m in hardened))
    return hardened


# read_session_history


# Map storage role values to the tool's public role values. The
# messages.role column historically used 'assistant'; the agent-facing
# contract uses 'model' to align with Pydantic AI / Gemini terminology.
_ROLE_MAP: dict[str, Literal["user", "model"]] = {
    "user": "user",
    "model": "model",
    "assistant": "model",
    "system": "model",  # legacy; collapse into model so it's never lost.
}


# read_user_progress


# Mastery thresholds come from config (#557). They used to be duplicated
# here — 0.7/0.4 against the canonical 0.75/0.45 — on the stated rationale
# that "the agent's definitions can evolve independently". They didn't
# evolve; they drifted, and the result was a student reading "Struggling"
# on the Tree while this tool counted them as in-progress in the same
# session. If the tutor ever needs a genuinely different cut, it gets a
# named constant in config.py, not a literal here.
