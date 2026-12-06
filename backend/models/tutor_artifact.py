"""The lesson artifacts' contract: what the Tutor stores for a worked example,
a step-through, a diagram and a cheat sheet (learning-loop spec §13 A154).

The writer (`agents/tutor_artifact.py`) is a TEXT agent that answers with one
JSON object; these models validate it and are what `tutor_artifacts.content`
holds. The shapes are too deep for the structured-output budget
(`tests/test_agent_output_schemas.py`), which is why the study guide's section
writer works the same way. The frontend mirrors them in
`frontend/src/components/learn/chat/artifacts/model.ts`.

Bounds are local (CLAUDE.md, "Structured-output bounds are local on Claude"):
free prose is clipped, lists are clipped, and labels keep a strict length.
"""

from __future__ import annotations

import json
from typing import Annotated, Any, Literal, get_args

from pydantic import BaseModel, BeforeValidator, Field, ValidationError, field_validator, model_validator

from agents._bounded import clip_list, clip_prose
from models.study_guide import ComparisonRow, WorkedStep

Kind = Literal["example", "trace", "diagram", "sheet"]
KINDS: tuple[str, ...] = get_args(Kind)

#: A step-through runs code of at most this many lines.
TRACE_CODE_LINES_MAX = 30


def _prose(limit: int, field: str):
    return clip_prose(limit, f"tutor_artifact.{field}")


def _items(limit: int, field: str):
    return clip_list(limit, f"tutor_artifact.{field}")


class ExampleBody(BaseModel):
    """A problem solved one revealed step at a time (the study guide's worked
    example, the same steps)."""

    problem: Annotated[str, _prose(500, "example.problem")] = Field(max_length=500, min_length=1)
    steps: Annotated[list[WorkedStep], _items(6, "example.steps")] = Field(min_length=2, max_length=6)
    # the answer the last step arrives at, in one sentence (the pane's result bar)
    result: Annotated[str | None, _prose(160, "example.result")] = Field(default=None, max_length=160)


class Frame(BaseModel):
    call: str = Field(max_length=60, min_length=1, description="The call as written, e.g. fact(2).")
    state: Literal["running", "waiting", "returned"]
    value: str | None = Field(default=None, max_length=40, description="What it returned, once returned.")


class TraceStep(BaseModel):
    line: int = Field(ge=0, description="The 0-based line of `code` that runs at this step.")
    frames: Annotated[list[Frame], _items(8, "trace.frames")] = Field(min_length=1, max_length=8)
    caption: Annotated[str, _prose(200, "trace.caption")] = Field(max_length=200, min_length=1)

    @model_validator(mode="after")
    def _one_runs(self) -> TraceStep:
        """Only the top of the stack (the last frame) runs: every live frame
        below it is waiting on the one above, whatever the writer said; a
        returned frame keeps its value. A top frame said to be waiting runs."""
        *below, top = self.frames
        for frame in below:
            if frame.state == "running":
                frame.state = "waiting"
        if top.state == "waiting":
            top.state = "running"
        return self


#: A line tag ("base case", "recursive step") is a short label.
LINE_TAG_MAX = 24
#: At most this many lines of a piece of code carry a tag.
LINE_TAGS_MAX = 6


def _as_dict(value: Any) -> dict:
    """Tags in any other shape are no tags (a nicety never fails an artifact)."""
    return value if isinstance(value, dict) else {}


def _line_tags(tags: dict, lines: int) -> dict[str, str]:
    """The tags that name a real line ("0".."lines-1") with a non-empty label,
    in line order, at most LINE_TAGS_MAX, each clipped to LINE_TAG_MAX. A tag
    the code cannot hold is dropped, never an error: tags are a nicety."""
    out: dict[int, str] = {}
    for key, label in (tags or {}).items():
        try:
            line = int(str(key).strip())
        except ValueError:
            continue
        text = " ".join(str(label or "").split())[:LINE_TAG_MAX].strip()
        if 0 <= line < lines and text:
            out[line] = text
    return {str(k): out[k] for k in sorted(out)[:LINE_TAGS_MAX]}


class TraceBody(BaseModel):
    """Code run one step at a time, with its call stack after each step."""

    code: str = Field(max_length=2000, min_length=1)
    steps: Annotated[list[TraceStep], _items(16, "trace.steps")] = Field(min_length=2, max_length=16)
    # 0-based line -> what that line is ("base case"), shown beside the code
    tags: Annotated[dict[str, Any], BeforeValidator(_as_dict)] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _lines_exist(self) -> TraceBody:
        lines = self.code.split("\n")
        if len(lines) > TRACE_CODE_LINES_MAX:
            raise ValueError(f"code has {len(lines)} lines; keep it to {TRACE_CODE_LINES_MAX}")
        bad = [s.line for s in self.steps if s.line >= len(lines)]
        if bad:
            raise ValueError(f"step lines {bad} are past the code's last line ({len(lines) - 1})")
        self.tags = _line_tags(self.tags, len(lines))
        return self


#: A cell's place name ("2^3", "bit 7", "i=2") is a short label.
CELL_INDEX_MAX = 8


def _cell_index(value: Any) -> str | None:
    """A place name as a short label; anything else (or nothing) is none."""
    if value is None or isinstance(value, bool):
        return None
    text = " ".join(str(value).split())[:CELL_INDEX_MAX].strip()
    return text or None


class Cell(BaseModel):
    """One box: `label` is the VALUE it holds (a digit, a number, a name);
    `index` the name of its place, shown under it ("2^3", "bit 7"), when the
    writer gives one; `on` is whether the value changed at this step, which
    `Track` computes (never the writer's word)."""

    label: str = Field(max_length=12)
    index: Annotated[str | None, BeforeValidator(_cell_index)] = None
    on: bool = False


class DiagramStep(BaseModel):
    cells: Annotated[list[Cell], _items(12, "diagram.cells")] = Field(min_length=1, max_length=12)
    caption: Annotated[str, _prose(160, "diagram.caption")] = Field(max_length=160, min_length=1)


def _index_from(value: Any) -> str:
    """Which end a track's positions are numbered from: "right" for bits
    (most significant on the left, bit 0 on the right), else "left"."""
    return "right" if isinstance(value, str) and value.strip().lower() == "right" else "left"


class Track(BaseModel):
    label: str = Field(max_length=40, min_length=1)
    steps: Annotated[list[DiagramStep], _items(10, "diagram.steps")] = Field(min_length=1, max_length=10)
    # where position 0 is when a cell names no `index`: "right" numbers bits from the right
    index_from: Annotated[Literal["left", "right"], BeforeValidator(_index_from)] = "left"

    @model_validator(mode="after")
    def _changed(self) -> Track:
        """`on` is exactly the cells whose value differs from the same place one
        step before (a place the step before did not have counts as changed);
        the first step changes nothing. Computed, never the writer's word."""
        before: list[str] | None = None
        for step in self.steps:
            for i, cell in enumerate(step.cells):
                cell.on = before is not None and (i >= len(before) or cell.label.strip() != before[i])
            before = [c.label.strip() for c in step.cells]
        return self


def _rows_fit(columns: list[str], rows: list[ComparisonRow]) -> list[ComparisonRow]:
    """The comparison rows that have one cell per column; none without columns."""
    if len(columns) < 2:
        return []
    return [r for r in rows if len(r.cells) == len(columns)]


#: The comparison table's title, written by the writer ("Range of each format").
TABLE_TITLE_MAX = 60


class DiagramBody(BaseModel):
    """Tracks of cells stepped through together, then (optionally) a table
    comparing them under the writer's own `table_title`."""

    tracks: Annotated[list[Track], _items(3, "diagram.tracks")] = Field(min_length=1, max_length=3)
    columns: Annotated[list[str], _items(3, "diagram.columns")] = Field(default_factory=list, max_length=3)
    rows: Annotated[list[ComparisonRow], _items(6, "diagram.rows")] = Field(default_factory=list, max_length=6)
    table_title: Annotated[str, _prose(TABLE_TITLE_MAX, "diagram.table_title")] = Field(
        default="", max_length=TABLE_TITLE_MAX)

    @model_validator(mode="after")
    def _fit(self) -> DiagramBody:
        self.rows = _rows_fit(self.columns, self.rows)
        if not self.rows:
            self.columns = []
            self.table_title = ""
        return self


class Trap(BaseModel):
    title: str = Field(max_length=120, min_length=1)
    fix: Annotated[str, _prose(320, "sheet.fix")] = Field(max_length=320, min_length=1)


#: A cheat sheet's template is a short skeleton, not a program.
TEMPLATE_CODE_LINES_MAX = 16


class Template(BaseModel):
    """The skeleton a student starts from on the exam (a recursive function's
    shape), with its lines tagged as a step-through's are."""

    title: str = Field(max_length=80, min_length=1)
    code: str = Field(max_length=1200, min_length=1)
    tags: Annotated[dict[str, Any], BeforeValidator(_as_dict)] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _fits(self) -> Template:
        lines = self.code.split("\n")
        if len(lines) > TEMPLATE_CODE_LINES_MAX:
            raise ValueError(f"template code has {len(lines)} lines; keep it to {TEMPLATE_CODE_LINES_MAX}")
        self.tags = _line_tags(self.tags, len(lines))
        return self


def _traps_source(value: Any) -> str:
    """Where the traps came from; anything but "mistakes" is "general"."""
    return "mistakes" if isinstance(value, str) and value.strip().lower() == "mistakes" else "general"


class SheetBody(BaseModel):
    """One page for an exam: takeaways, a comparison and the traps."""

    takeaways: Annotated[list[str], _items(6, "sheet.takeaways")] = Field(min_length=1, max_length=6)
    columns: Annotated[list[str], _items(3, "sheet.columns")] = Field(default_factory=list, max_length=3)
    rows: Annotated[list[ComparisonRow], _items(6, "sheet.rows")] = Field(default_factory=list, max_length=6)
    traps: Annotated[list[Trap], _items(4, "sheet.traps")] = Field(default_factory=list, max_length=4)
    # "mistakes": the traps are the student's own quiz mistakes; "general": the
    # usual ones. The writer says which; the maker keeps "mistakes" only when it
    # gave the writer mistakes (services/tutor_artifacts/generation.py).
    traps_source: Annotated[Literal["mistakes", "general"], BeforeValidator(_traps_source)] = "general"
    template: Template | None = None

    @field_validator("takeaways", mode="after")
    @classmethod
    def _short(cls, takeaways: list[str]) -> list[str]:
        out = [t.strip() for t in takeaways if t and t.strip()]
        if not out:
            raise ValueError("at least one takeaway")
        return [t if len(t) <= 240 else t[:239].rstrip() + "…" for t in out]

    @model_validator(mode="after")
    def _fit(self) -> SheetBody:
        self.rows = _rows_fit(self.columns, self.rows)
        if not self.rows:
            self.columns = []
        if not self.traps:
            self.traps_source = "general"
        return self


BODIES: dict[str, type[BaseModel]] = {
    "example": ExampleBody, "trace": TraceBody, "diagram": DiagramBody, "sheet": SheetBody,
}

#: A title the writer gives the artifact; the topic stands in when it gives none.
TITLE_MAX = 80


def json_object(text: str) -> dict:
    """The first JSON object in the writer's text: a fenced one, or the first
    `{` that starts a whole object. ValueError when there is none."""
    start = text.find("{")
    while start != -1:
        try:
            value, _end = json.JSONDecoder().raw_decode(text, start)
        except json.JSONDecodeError:
            start = text.find("{", start + 1)
            continue
        if isinstance(value, dict):
            return value
        start = text.find("{", start + 1)
    raise ValueError("no JSON object in the answer")


def parse_artifact(kind: str, text: str, *, fallback_title: str) -> tuple[str, dict]:
    """(title, body) from the writer's answer for `kind`. ValueError (with a
    message the writer can act on) when the answer does not fit the shape."""
    if kind not in BODIES:
        raise ValueError(f"unknown kind {kind!r}")
    raw = json_object(text)
    title = str(raw.pop("title", "") or "").strip()[:TITLE_MAX] or fallback_title[:TITLE_MAX]
    raw.pop("kind", None)
    try:
        body = BODIES[kind].model_validate(raw)
    except ValidationError as exc:
        problems = "; ".join(f"{'.'.join(str(p) for p in e['loc']) or 'body'}: {e['msg']}" for e in exc.errors()[:6])
        raise ValueError(problems) from None
    return title, body.model_dump(exclude_none=True)


# ── Made in a chat: the reference kinds (docs/design/tutor-artifacts-in-chat.md) ──
#
# A deck of flashcards, a practice set and a study guide the Tutor makes in a
# conversation live in their own features (the `flashcards` rows, the quiz the
# pane runs on concept ids, the `study_guides` row). The `tutor_artifacts` row
# of one is a REFERENCE: it ties the thing to the session that asked for it
# (the pane's "This session" list, the card in the conversation after a
# reload) and holds nothing but where it is.

RefKind = Literal["flashcards", "practice", "guide"]
REF_KINDS: tuple[str, ...] = get_args(RefKind)
# Every kind a `tutor_artifacts` row may hold is the artifact registry's
# (`services/tutor_artifacts/kinds.py::STORED`; a test pins KINDS + REF_KINDS to it).


class FlashcardsRef(BaseModel):
    """A deck made in a chat: the `flashcards` rows of `topic` (the pane's
    deck key, `cards:<topic>`), how many this request made, and those cards'
    ids (the few the chat shows to flip and rate in place)."""

    topic: str = Field(min_length=1, max_length=300)
    count: int = Field(ge=0, le=50)
    card_ids: list[str] = Field(default_factory=list, max_length=50)


class PracticeRef(BaseModel):
    """A practice set made in a chat: a short quiz on these graph concepts
    (the course's `graph_nodes` ids; ids travel unchanged with an account
    copy), taken in the chat, and once it has started the quiz attempt it is
    (`quiz_attempts.id`, linked by `references.link_practice_attempt`)."""

    concept_ids: Annotated[list[str], _items(4, "practice.concept_ids")] = Field(min_length=1, max_length=4)
    concept_name: str = Field(default="", max_length=200)
    attempt_id: str | None = Field(default=None, max_length=64)


class GuideRef(BaseModel):
    """A study guide made in a chat: the `study_guides` row the Study guide
    section's own maker created (Study lists it too; its reader writes it when
    it is first opened). Row ids travel unchanged with an account copy."""

    guide_id: str = Field(min_length=1, max_length=100)


REFS: dict[str, type[BaseModel]] = {"flashcards": FlashcardsRef, "practice": PracticeRef, "guide": GuideRef}


class PracticeAttemptBody(BaseModel):
    """PUT /api/learn/artifacts/{id}/attempt: the quiz a chat's practice set started."""

    user_id: str = Field(min_length=1, max_length=128)
    attempt_id: str = Field(min_length=1, max_length=64)


#: What a student may ask the Tutor for in a chat: every kind it makes.
ChatKind = Literal["example", "trace", "diagram", "sheet", "flashcards", "practice", "guide"]
CHAT_KINDS: tuple[str, ...] = get_args(ChatKind)
