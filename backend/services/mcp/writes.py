"""The write tools (Trov #166): Claude saves into the student's Sapling.

Each is a thin wrapper over the service function the web app's route writes
through, with the route's guards (services/mcp/guards.py), plus the
connection's switch for the kind of write:

* ``save_note`` / ``update_note``: ``notes_service.create_note`` /
  ``update_note`` (``POST`` / ``PATCH /api/notes``); switch ``notes``.
* ``add_deadline``: ``calendar_service.save_new_assignments`` (the
  calendar's ``POST /api/calendar/save``: enrollment-only, de-duplicated);
  ``update_deadline``: the calendar ``PATCH``'s fields; switch ``deadlines``.

Provenance is the server's, never an argument (the argument models refuse
unknown keys): a note is stored ``source='mcp'``, a deadline
``origin='mcp'``, both with this connection's id and ``review_state =
'pending'``, so the student sees "From Claude" and keeps or removes it. The
stamp is written as the service role, after every check ran as the student,
because under a student's token the provenance triggers
(20261212223706_mcp_connect.sql) store every insert as the app's. An update
is likewise narrowed to rows THIS connection made (another note or deadline
of the student's is "not found") and puts the row back to ``pending``.

What these never do: grade or score anything, move mastery, delete, or touch
a shared row. Notes stay private scratch: nothing indexes a note into
``course_chunks`` or drafts a check item, quiz key or graded item from one
(pinned by tests/test_mcp_tools.py). No model runs here.
"""
from __future__ import annotations

import asyncio

from pydantic import Field, model_validator

from db.connection import table
from db.scope import service_scope
from models import LONG_TEXT_MAX, AssignmentType, Id, IsoDay
from services import academics, calendar_service, notes_service
from services.encryption import bind, encrypt_if_present
from services.gradebook import owned_assignment
from services.mcp import guards
from services.mcp.errors import ToolRefused
from services.mcp.reads import NOTES_FLAG, STUDENT_TEXT_NOTICE, course_labels, deadline_out, note_out
from services.mcp.registry import Args
from services.mcp.tokens import Principal
from services.notes_service import NOTE_BODY_MAX, NOTE_TAG_MAX, NOTE_TAGS_MAX, NOTE_TITLE_MAX

TITLE_MAX = 500  # assignments.title, as the calendar body bounds it


def provenance(principal: Principal, column: str = "source") -> dict:
    """The stamp on everything Claude makes (`origin` on assignments)."""
    return {column: "mcp", "mcp_connection_id": principal.connection_id, "review_state": "pending"}


def _refuse_unless_any(values: dict) -> None:
    if not any(v is not None for v in values.values()):
        raise ValueError("give at least one field to change")


# ── notes ───────────────────────────────────────────────────────────────────


class SaveNoteArgs(Args):
    course_id: Id = Field(description="A course_id from list_courses.")
    title: str = Field(min_length=1, max_length=NOTE_TITLE_MAX)
    body: str = Field(min_length=1, max_length=NOTE_BODY_MAX, description="Markdown.")
    tags: list[str] = Field(default_factory=list, max_length=NOTE_TAGS_MAX)

    @model_validator(mode="after")
    def _tag_bounds(self):
        if any(len(t) > NOTE_TAG_MAX for t in self.tags):
            raise ValueError(f"a tag is at most {NOTE_TAG_MAX} characters")
        return self


class UpdateNoteArgs(Args):
    note_id: Id = Field(description="The id of a note Claude saved through this connection.")
    title: str | None = Field(default=None, min_length=1, max_length=NOTE_TITLE_MAX)
    body: str | None = Field(default=None, min_length=1, max_length=NOTE_BODY_MAX)
    tags: list[str] | None = Field(default=None, max_length=NOTE_TAGS_MAX)
    course_id: Id | None = Field(default=None, description="Move the note to this course.")

    @model_validator(mode="after")
    def _some_change(self):
        _refuse_unless_any({"title": self.title, "body": self.body, "tags": self.tags,
                            "course_id": self.course_id})
        if any(len(t) > NOTE_TAG_MAX for t in self.tags or ()):
            raise ValueError(f"a tag is at most {NOTE_TAG_MAX} characters")
        return self


async def _answer(note: dict) -> dict:
    labels = await asyncio.to_thread(course_labels, {note.get("offering_id")})
    return {"note": note_out(note, labels, full=False), "notice": STUDENT_TEXT_NOTICE}


async def save_note(principal: Principal, args: SaveNoteArgs) -> dict:
    await asyncio.to_thread(guards.require_scope, principal, "notes")
    await asyncio.to_thread(guards.require_feature, principal, NOTES_FLAG)
    offering_id = await asyncio.to_thread(guards.require_course, principal, args.course_id)
    with service_scope():  # the provenance stamp (checks above ran as the student)
        note = await notes_service.create_note(
            user_id=principal.user_id, offering_id=offering_id, title=args.title,
            body=args.body, tags=args.tags, provenance=provenance(principal),
        )
    return await _answer(note)


def _not_claudes_note() -> ToolRefused:
    return ToolRefused(guards.NOT_FOUND, "No note with that id that Claude saved through this "
                                         "connection. Claude can only change notes it saved.")


async def update_note(principal: Principal, args: UpdateNoteArgs) -> dict:
    await asyncio.to_thread(guards.require_scope, principal, "notes")
    await asyncio.to_thread(guards.require_feature, principal, NOTES_FLAG)
    current = await notes_service.get_note(note_id=args.note_id, user_id=principal.user_id)
    if not current:
        raise _not_claudes_note()
    labels = await asyncio.to_thread(course_labels, {current.get("offering_id")})
    if not guards.course_allowed(principal, labels.get(current.get("offering_id") or "", {}).get("course_id")):
        raise _not_claudes_note()
    patch: dict = {k: v for k, v in (("title", args.title), ("body", args.body), ("tags", args.tags))
                   if v is not None}
    if args.course_id is not None:
        patch["offering_id"] = await asyncio.to_thread(guards.require_course, principal, args.course_id)
    patch["review_state"] = "pending"  # changed by Claude: the student reviews it again
    with service_scope():
        updated = await notes_service.update_note(
            note_id=args.note_id, user_id=principal.user_id, patch=patch,
            connection_id=principal.connection_id,
        )
    if not updated:
        raise _not_claudes_note()
    return await _answer(updated)


# ── deadlines ───────────────────────────────────────────────────────────────


class AddDeadlineArgs(Args):
    course_id: Id = Field(description="A course_id from list_courses.")
    title: str = Field(min_length=1, max_length=TITLE_MAX)
    due_date: IsoDay = Field(description="YYYY-MM-DD.")
    assignment_type: AssignmentType = "other"
    notes: str | None = Field(default=None, max_length=LONG_TEXT_MAX)

    @model_validator(mode="after")
    def _dated(self):
        if not self.due_date or not self.title.strip():
            raise ValueError("a deadline needs a title and a date")
        return self


class UpdateDeadlineArgs(Args):
    deadline_id: Id = Field(description="The id of a deadline Claude added through this connection.")
    title: str | None = Field(default=None, min_length=1, max_length=TITLE_MAX)
    due_date: IsoDay | None = Field(default=None, description="YYYY-MM-DD; an empty string clears it.")
    assignment_type: AssignmentType | None = None
    notes: str | None = Field(default=None, max_length=LONG_TEXT_MAX)

    @model_validator(mode="after")
    def _some_change(self):
        _refuse_unless_any({"title": self.title, "due_date": self.due_date,
                            "assignment_type": self.assignment_type, "notes": self.notes})
        return self


def _skipped(reason: str | None) -> ToolRefused:
    """Why the calendar save left the deadline out, as a tool error."""
    if reason == calendar_service.SKIP_DUPLICATE:
        return ToolRefused("duplicate", "The student already has a deadline with that title "
                                        "on that day in this course.")
    if reason == calendar_service.SKIP_NO_ENROLLMENT:
        return ToolRefused(guards.NOT_FOUND, "The student is not enrolled in that course.")
    return ToolRefused(guards.INVALID, "Sapling could not save that deadline.")


def add_deadline(principal: Principal, args: AddDeadlineArgs) -> dict:
    guards.require_scope(principal, "deadlines")
    guards.require_course(principal, args.course_id)
    item = {"title": args.title, "course_id": args.course_id, "due_date": args.due_date,
            "assignment_type": args.assignment_type, "notes": args.notes}
    with service_scope():  # the provenance stamp (checks above ran as the student)
        result = calendar_service.save_new_assignments(
            principal.user_id, [item], source="manual",
            provenance=provenance(principal, "origin"),
        )
    if not result.get("ids"):
        reasons = [s.get("reason") for s in result.get("skipped") or []]
        raise _skipped(reasons[0] if reasons else None)
    meta = {"course_id": args.course_id, **_course_code(args.course_id)}
    row = {"id": result["ids"][0], "title": args.title.strip(), "due_date": args.due_date,
           "assignment_type": args.assignment_type, "source": "manual", "origin": "mcp",
           "review_state": "pending"}
    out = deadline_out(row, meta)
    out["notes"] = args.notes
    return {"deadline": out, "notice": STUDENT_TEXT_NOTICE}


def _course_code(course_id: str) -> dict:
    rows = table("courses").select("course_code", filters={"id": f"eq.{course_id}"}, limit=1) or []
    return {"course_code": rows[0].get("course_code") if rows else None}


def _not_claudes_deadline() -> ToolRefused:
    return ToolRefused(guards.NOT_FOUND, "No deadline with that id that Claude added through this "
                                         "connection. Claude can only change deadlines it added.")


def _deadline_course(principal: Principal, enrollment_id: str) -> str | None:
    for enrollment in academics.user_enrollment_ids(principal.user_id):
        if enrollment.get("id") == enrollment_id and enrollment.get("offering_id"):
            return academics.offering_course_id(enrollment["offering_id"])
    return None


def update_deadline(principal: Principal, args: UpdateDeadlineArgs) -> dict:
    guards.require_scope(principal, "deadlines")
    owned = owned_assignment(principal.user_id, args.deadline_id)  # as the student
    if not owned:
        raise _not_claudes_deadline()
    course_id = _deadline_course(principal, owned["enrollment_id"])
    if not guards.course_allowed(principal, course_id):
        raise _not_claudes_deadline()
    patch: dict = {k: v for k, v in (("title", args.title), ("assignment_type", args.assignment_type))
                   if v is not None}
    if args.due_date is not None:
        patch["due_date"] = args.due_date or None  # "" clears the date, as the calendar reads it
    if args.notes is not None:
        patch["notes"] = encrypt_if_present(args.notes, bind=bind("assignments", "notes", args.deadline_id))
    patch["review_state"] = "pending"
    with service_scope():
        rows = table("assignments").update(patch, filters={
            "id": f"eq.{args.deadline_id}", "enrollment_id": f"eq.{owned['enrollment_id']}",
            "origin": "eq.mcp", "mcp_connection_id": f"eq.{principal.connection_id}",
        }) or []
    if not rows:
        raise _not_claudes_deadline()
    meta = {"course_id": course_id, **(_course_code(course_id) if course_id else {"course_code": None})}
    return {"deadline": deadline_out(rows[0], meta), "notice": STUDENT_TEXT_NOTICE}
