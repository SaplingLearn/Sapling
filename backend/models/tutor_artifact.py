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


class Cell(BaseModel):
    label: str = Field(max_length=12)
    on: bool = False


class DiagramStep(BaseModel):
    cells: Annotated[list[Cell], _items(12, "diagram.cells")] = Field(min_length=1, max_length=12)
    caption: Annotated[str, _prose(160, "diagram.caption")] = Field(max_length=160, min_length=1)


class Track(BaseModel):
    label: str = Field(max_length=40, min_length=1)
    steps: Annotated[list[DiagramStep], _items(10, "diagram.steps")] = Field(min_length=1, max_length=10)


def _rows_fit(columns: list[str], rows: list[ComparisonRow]) -> list[ComparisonRow]:
    """The comparison rows that have one cell per column; none without columns."""
    if len(columns) < 2:
        return []
    return [r for r in rows if len(r.cells) == len(columns)]


class DiagramBody(BaseModel):
    """Tracks of cells stepped through together, then what each one costs."""

    tracks: Annotated[list[Track], _items(3, "diagram.tracks")] = Field(min_length=1, max_length=3)
    columns: Annotated[list[str], _items(3, "diagram.columns")] = Field(default_factory=list, max_length=3)
    rows: Annotated[list[ComparisonRow], _items(6, "diagram.rows")] = Field(default_factory=list, max_length=6)

    @model_validator(mode="after")
    def _fit(self) -> DiagramBody:
        self.rows = _rows_fit(self.columns, self.rows)
        if not self.rows:
            self.columns = []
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


class SheetBody(BaseModel):
    """One page for an exam: takeaways, a comparison and the traps."""

    takeaways: Annotated[list[str], _items(6, "sheet.takeaways")] = Field(min_length=1, max_length=6)
    columns: Annotated[list[str], _items(3, "sheet.columns")] = Field(default_factory=list, max_length=3)
    rows: Annotated[list[ComparisonRow], _items(6, "sheet.rows")] = Field(default_factory=list, max_length=6)
    traps: Annotated[list[Trap], _items(4, "sheet.traps")] = Field(default_factory=list, max_length=4)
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
