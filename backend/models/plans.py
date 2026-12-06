"""The Tutor plans' wire contract (docs/design/tutor-plans-backend.md).

Field for field `frontend/src/lib/plans/types.ts`: the response models
(`Plan`, `PlanList`, `PlanOptions`, `PlanPreview`, `PlanSessionStart`) are what
the plan routes answer; the request models (`PlanDraft`, `PlanPatch`) are
validated here, and their `*Body` twins add the `user_id` a write names in its
body, as the loop's bodies do (resolved from the session cookie when empty),
and the student's `tz_offset_min` (their local day).

Dates on the wire are ISO strings: a day (`2026-12-10`) for a target's or a
session's date, a timestamp for `created_at`/`ended_at`/`finished_at`. The
response models take a `date`/`datetime` too and send its ISO form. A draft's
`dates` must be ISO days, distinct and ascending; whether one is in the past
is not checked here.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, StringConstraints, model_validator

from models import ID_MAX, Id

PlanTargetKind = Literal["exam", "assignment", "course", "custom"]
PlanStatus = Literal["active", "finished", "stopped"]
PlanSessionState = Literal["done", "next", "upcoming"]
PlanSessionKind = Literal["learn", "practice_exam"]

#: A plan's sessions: at most this many.
SESSION_COUNT_MAX = 8
#: A `custom` target's own pick of concepts: 1..CUSTOM_CONCEPTS_MAX.
CUSTOM_CONCEPTS_MAX = 12
#: Any other target's picked concepts: 0..CONCEPTS_MAX.
CONCEPTS_MAX = 40
#: The student's note for the tutor, after stripping.
NOTE_MAX = 500


def _iso_out(value: Any) -> Any:
    """A `date`/`datetime` as the ISO string the wire carries."""
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    return value


def _iso_day_in(value: Any) -> Any:
    """Only an ISO day string (YYYY-MM-DD) becomes a date: no timestamps, no
    numbers (pydantic would read an int as a unix time)."""
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if not isinstance(value, str) or len(value) != 10:
        raise ValueError("dates must be ISO days (YYYY-MM-DD)")
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValueError("dates must be ISO days (YYYY-MM-DD)") from None


#: An ISO string on the way out (a `date`/`datetime` is formatted).
IsoOut = Annotated[str, BeforeValidator(_iso_out)]
#: An ISO day on the way in.
IsoDay = Annotated[date, BeforeValidator(_iso_day_in)]
#: The note: stripped, then at most NOTE_MAX characters.
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=NOTE_MAX)]
ConceptId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=ID_MAX)]
Readiness = dict[str, float | None]


def _distinct(ids: list[str], what: str) -> None:
    if len(set(ids)) != len(ids):
        raise ValueError(f"{what} must be distinct")


def _check_dates(days: list[date]) -> None:
    if any(later <= earlier for earlier, later in zip(days, days[1:], strict=False)):
        raise ValueError("dates must be distinct and ascending")


# ── responses ───────────────────────────────────────────────────────────────


class PlanTarget(BaseModel):
    """What the plan is for."""

    kind: PlanTargetKind
    ref_id: str | None = None
    title: str
    date: IsoOut | None = None
    concept_ids: list[str] = Field(default_factory=list)


class PlanSession(BaseModel):
    """One session of a plan; `index` is 1-based."""

    index: int = Field(ge=1)
    kind: PlanSessionKind
    state: PlanSessionState
    date: IsoOut | None = None
    concept_ids: list[str] = Field(default_factory=list)
    check_in: bool = False
    session_id: str | None = None
    finished_at: IsoOut | None = None


class Plan(BaseModel):
    id: str
    course_id: str
    target: PlanTarget
    status: PlanStatus
    concept_ids: list[str]
    prerequisite_ids: list[str] = Field(default_factory=list)
    note: str = ""
    sessions: list[PlanSession]
    readiness_start: Readiness = Field(default_factory=dict)
    readiness_end: Readiness | None = None
    created_at: IsoOut
    ended_at: IsoOut | None = None


class PlanList(BaseModel):
    """Active first (newest first), then ended (newest first)."""

    plans: list[Plan]


class PlanDefaults(BaseModel):
    """New plan's pre-filled session settings (`PlanOptions.defaults`)."""

    session_count: int
    check_in: bool
    practice_exam: bool


class PlanOptions(BaseModel):
    targets: list[PlanTarget]
    default_index: int = Field(ge=0)
    defaults: PlanDefaults
    session_counts: list[int]
    #: The draft's bounds (`PlanDraft` below), so New plan holds a pick to
    #: what a plan can be made of instead of mirroring them: picked concepts
    #: for any target but `custom` (and the dropped prerequisites), a
    #: `custom` target's own pick, and the note's characters.
    concepts_max: int = CONCEPTS_MAX
    custom_concepts_max: int = CUSTOM_CONCEPTS_MAX
    note_max: int = NOTE_MAX


class PlanPreview(BaseModel):
    """The plan a draft would make; nothing is saved."""

    concept_ids: list[str]
    prerequisite_ids: list[str]
    sessions: list[PlanSession]
    readiness_start: Readiness


class PlanSessionStart(BaseModel):
    session_id: str


# ── requests ────────────────────────────────────────────────────────────────


class PlanDraftTarget(BaseModel):
    """`Pick<PlanTarget, "kind" | "ref_id">`: an exam or assignment names its
    id; a `course` or `custom` target has none (a sent one is dropped)."""

    kind: PlanTargetKind
    ref_id: Id | None = None

    @model_validator(mode="after")
    def _ref_matches_kind(self) -> "PlanDraftTarget":
        if self.kind in ("exam", "assignment"):
            if not (self.ref_id or "").strip():
                raise ValueError(f"an {self.kind} target needs its ref_id")
        else:
            self.ref_id = None
        return self


class PlanDraft(BaseModel):
    """New plan's choices (create and preview)."""

    course_id: Id = Field(min_length=1)
    target: PlanDraftTarget
    concept_ids: list[ConceptId] = Field(default_factory=list, max_length=CONCEPTS_MAX)
    #: Prerequisites the student dropped: the scope never adds these (or what
    #: is reached only through them). A picked concept is never one.
    excluded_ids: list[ConceptId] = Field(default_factory=list, max_length=CONCEPTS_MAX)
    session_count: int = Field(ge=1, le=SESSION_COUNT_MAX)
    dates: list[IsoDay] = Field(default_factory=list, max_length=SESSION_COUNT_MAX)
    check_in: bool
    practice_exam: bool
    note: Note = ""

    @model_validator(mode="after")
    def _consistent(self) -> "PlanDraft":
        _distinct(self.concept_ids, "concept_ids")
        _distinct(self.excluded_ids, "excluded_ids")
        if set(self.concept_ids) & set(self.excluded_ids):
            raise ValueError("a concept is either picked or excluded, never both")
        if self.target.kind == "custom" and not 1 <= len(self.concept_ids) <= CUSTOM_CONCEPTS_MAX:
            raise ValueError(f"a custom plan picks 1 to {CUSTOM_CONCEPTS_MAX} concepts")
        _check_dates(self.dates)
        return self


class PlanPatch(BaseModel):
    """Edit an active plan, or stop it. Every field is optional; one left out
    is not changed."""

    concept_ids: list[ConceptId] | None = Field(default=None, min_length=1, max_length=CONCEPTS_MAX)
    session_count: int | None = Field(default=None, ge=1, le=SESSION_COUNT_MAX)
    dates: list[IsoDay] | None = Field(default=None, max_length=SESSION_COUNT_MAX)
    note: Note | None = None
    status: Literal["stopped"] | None = None

    @model_validator(mode="after")
    def _consistent(self) -> "PlanPatch":
        if self.concept_ids is not None:
            _distinct(self.concept_ids, "concept_ids")
        if self.dates is not None:
            _check_dates(self.dates)
        return self


# Each body's `tz_offset_min` is JS ``Date#getTimezoneOffset`` of the
# student's browser: minutes BEHIND UTC (New York in winter is 300, Tokyo
# -540), as ``/api/study``'s daily read takes it. A plan's "today" is the
# student's local day from it (clamped to real-world offsets by
# ``services.study.local_date``); 0, the UTC day, when not sent. A transport
# detail, so not in ``types.ts``.


class PlanDraftBody(PlanDraft):
    """POST /api/learn/plans and /preview: the draft and the student."""

    user_id: Id = ""  # resolved from the session cookie when empty, like the loop's bodies
    tz_offset_min: int = 0


class PlanPatchBody(PlanPatch):
    """PATCH /api/learn/plans/{plan_id}: the patch and the student."""

    user_id: Id = ""  # resolved from the session cookie when empty, like the loop's bodies
    tz_offset_min: int = 0


class PlanSessionStartBody(BaseModel):
    """POST /api/learn/plans/{plan_id}/sessions/{index}/start."""

    user_id: Id = ""  # resolved from the session cookie when empty, like the loop's bodies
    tz_offset_min: int = 0  # accepted like every plan write's; a start plans no day
