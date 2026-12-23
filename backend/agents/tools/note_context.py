"""Read tool for the note-chat agent.

The agent runs with `ctx.deps.session_id` overloaded to carry the
active note_id (the note-chat route sets it on SaplingDeps before
running the agent). `read_active_note` pulls the note body and its
linked concepts so the chat reply stays grounded in what the student
actually wrote.
"""
from __future__ import annotations

from pydantic import BaseModel
from pydantic_ai import RunContext

from agents.deps import SaplingDeps
from services.notes_service import get_note, list_linked_concepts
from learning.bkt import stored_score


class LinkedConcept(BaseModel):
    id: str
    concept_name: str
    mastery_tier: str
    mastery_score: float


class NoteContext(BaseModel):
    title: str
    body: str
    tags: list[str]
    linked_concepts: list[LinkedConcept]


async def read_active_note(note_id: str, user_id: str, *, note: dict | None = None) -> NoteContext:
    """The note and its linked concepts. `note`: a row the caller already read
    (spec §13 A125: the notes-chat route's screened snapshot) — served as is,
    never re-read, when it is this note."""
    if not (isinstance(note, dict) and note.get("id") == note_id):
        note = await get_note(note_id=note_id, user_id=user_id)
    if not note:
        return NoteContext(title="", body="", tags=[], linked_concepts=[])
    concepts_raw = await list_linked_concepts(note_id=note_id, user_id=user_id)
    concepts = [
        LinkedConcept(
            id=c.get("id") or "",
            concept_name=c.get("concept_name") or "",
            mastery_tier=c.get("mastery_tier") or "unexplored",
            mastery_score=stored_score(c.get("mastery_score")),
        )
        for c in concepts_raw
    ]
    return NoteContext(
        title=note.get("title") or "",
        body=note.get("body") or "",
        tags=list(note.get("tags") or []),
        linked_concepts=concepts,
    )


async def read_active_note_tool(
    ctx: RunContext[SaplingDeps],
) -> NoteContext:
    """Pydantic AI wrapper.

    `note_id` rides on `ctx.deps.session_id` (the route sets it). The
    LLM never names whose note to read.

    #150: the note is student-authored — the body arrives at the model
    inside the untrusted envelope; short scalars (title, tags, linked
    concept names) get delimiter neutralization, covered by the system
    prompt's UNTRUSTED CONTENT POLICY. Applied here (the LLM boundary),
    not in `read_active_note`, so routes/tests get clean data.
    """
    from services.prompt_safety import neutralize_delimiters, note_body_source, wrap_untrusted

    note_id = ctx.deps.session_id
    if not note_id:
        return NoteContext(title="", body="", tags=[], linked_concepts=[])
    # spec §13 A125: the route's screened snapshot when it has one, so the model
    # reads exactly the text the integrity guard checked
    note = await read_active_note(
        note_id=note_id, user_id=ctx.deps.user_id, note=getattr(ctx.deps, "note", None)
    )
    return NoteContext(
        title=neutralize_delimiters(note.title),
        # A note Claude saved through the MCP is labelled so (the route's snapshot
        # carries its `source`).
        body=wrap_untrusted(note.body, source=note_body_source(getattr(ctx.deps, "note", None))),
        tags=[neutralize_delimiters(t) for t in note.tags],
        linked_concepts=[
            LinkedConcept(
                id=c.id,
                concept_name=neutralize_delimiters(c.concept_name),
                mastery_tier=c.mastery_tier,
                mastery_score=c.mastery_score,
            )
            for c in note.linked_concepts
        ],
    )
