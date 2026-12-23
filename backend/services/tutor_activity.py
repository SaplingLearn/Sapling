"""The Tutor's activity trail (docs/design/tutor-activity-trail.md).

What the tutor did while it answered one turn, as quiet rows above its reply:
it checked today's plan, remembered a past mix-up, read the course description
and course passages (or could not reach them), checked what the student has
mastered, checked their answer, searched their files, looked up related
concepts, decided what to make and made it, or thought before writing. A row
is only ever for work that ran this turn. Every
label comes from a FIXED table here, keyed on the tool or the artifact kind;
nothing the model wrote becomes a label. The items under a row (a document's
name, an artifact's title) are the student's own data, and the reasoning text
is the model's, so the persisted trail is 🔒 (`messages.activity_json`).

One `TurnActivity` per turn collects the rows in the order they happened. The
streamed path sends each row as a `tool` event when it starts and again when
it ends (same `id`: the client replaces it); the JSON path builds the same
rows after the run (`from_messages`). A row found before the run (the
passages the turn's plan put in its prompt) waits in `drain`. `rows()` is what `done.activity`, the
JSON answer's `activity` and the persisted trail carry: finished rows only.

A row: {id, kind, status, label, count, detail, items, text?, latest?}
  - kind: `plan` | `mistake` | `course` | `passages` | `files` | `mastery` |
    `answer` | `artifact` | `thinking`
  - status: `running` | `done`
  - count / detail: how many came back, and the muted words for it
    ("3 passages", "No results"); None when the row has no count
  - items: what it can expand to — `{kind: "material", id, name, detail}` (one
    of the student's own documents, which the client can open),
    `{kind: "source", name, detail}` (class material that is not theirs: shown,
    never opened), `{kind: "concept", name, detail}` (a concept and the
    student's level on it, "Developing"), `{kind: "artifact", id, artifact_kind, name}`
  - text: the model's reasoning (`thinking` rows only)
  - latest: while a `thinking` row runs, the last line of its reasoning so far
    ("" while that may not be shown); never stored
"""
from __future__ import annotations

import logging
import math
from collections.abc import Callable, Iterable
from typing import Any

from db.connection import pg_quote_value, table
from learning.bkt import LEVEL_WORDS, band
from services.agent_events import SaplingEvent
from services.tutor_artifacts import artifact_noun

logger = logging.getLogger(__name__)

RUNNING, DONE = "running", "done"
#: The SSE event of one row (`step` names the trail, not a tool).
EVENT_TYPE, EVENT_STEP = "tool", "activity"
#: At most this many items under one row, and this much reasoning text.
MAX_ITEMS = 12
MAX_THINKING_CHARS = 6000
#: The running thinking row's latest line, at most this long.
MAX_LATEST_CHARS = 160

#: tool wire name -> (row kind, running label, done label, (one, many)).
_TOOLS: dict[str, tuple[str, str, str, tuple[str, str]]] = {
    "search_course_materials": (
        "files", "Searching your course files", "Searched your course files", ("file", "files"),
    ),
    "read_graph_neighborhood": (
        "mastery", "Looking up related concepts", "Looked up related concepts",
        ("concept", "concepts"),
    ),
}

_PASSAGES_LABEL = "Read your course files"
_PASSAGES_FAILED_LABEL = "Couldn't reach your course files"
_CLASS_MATERIAL = "Class material"
_NO_RESULTS = "No results"


def _counted(n: int, words: tuple[str, str]) -> str:
    return _NO_RESULTS if n == 0 else f"{n} {words[0] if n == 1 else words[1]}"


def _row(row_id: str, kind: str, status: str, label: str, *, count: int | None = None,
         words: tuple[str, str] | None = None, items: list[dict] | None = None,
         detail: str | None = None) -> dict:
    return {
        "id": row_id,
        "kind": kind,
        "status": status,
        "label": label,
        "count": count,
        "detail": _counted(count, words) if count is not None and words else detail,
        "items": (items or [])[:MAX_ITEMS],
    }


def event_of(row: dict) -> SaplingEvent:
    """The `tool` SSE event that carries `row`."""
    return SaplingEvent(type=EVENT_TYPE, step=EVENT_STEP, message=row["label"], data=row)


# ── Tool calls ─────────────────────────────────────────────────────────────


def tool_started(call_id: str, tool_name: str) -> dict | None:
    """A tool call's running row, or None for a tool the trail does not show."""
    spec = _TOOLS.get(tool_name)
    if spec is None or not call_id:
        return None
    kind, running, _done, _words = spec
    return _row(f"tool-{call_id}", kind, RUNNING, running)


def _materials_items(content: Any) -> list[dict]:
    items: list[dict] = []
    for m in content if isinstance(content, list) else []:
        doc_id = getattr(m, "document_id", None)
        name = getattr(m, "file_name", None)
        if doc_id and name:
            items.append({"kind": "material", "id": str(doc_id), "name": str(name), "detail": None})
    return items


def _field(obj: Any, name: str) -> Any:
    return obj.get(name) if isinstance(obj, dict) else getattr(obj, name, None)


def mastery_word(mastery: Any, tier: Any) -> str | None:
    """A concept's mastery as the row shows it, in the level words the rest
    of the Tutor uses (`learning.bkt.LEVEL_WORDS`, the frontend's
    `lib/levels.ts`): "Not started" for an unexplored concept, else its
    band's word ("Developing"). None (no words) when the read carried no
    number, never a stand-in level. A trail stored before this read "42%";
    the client shows whatever words a stored item carries."""
    if tier == "unexplored":
        return "Not started"
    try:
        p = float(mastery)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(p):
        return None
    return LEVEL_WORDS[band(min(max(p, 0.0), 1.0))]


def concept_item(name: str, mastery: Any, tier: Any) -> dict:
    return {"kind": "concept", "name": name, "detail": mastery_word(mastery, tier)}


def _result_count(tool_name: str, content: Any) -> tuple[int, list[dict]]:
    if tool_name == "search_course_materials":
        items = _materials_items(content)
        return len(content) if isinstance(content, list) else 0, items
    concepts = _field(content, "concepts")
    if not isinstance(concepts, list):
        return 0, []
    items = [
        concept_item(str(name), _field(c, "mastery"), _field(c, "mastery_tier"))
        for c in concepts if (name := _field(c, "concept_name"))
    ]
    return len(concepts), items


def tool_finished(call_id: str, tool_name: str, content: Any) -> dict | None:
    """A tool call's finished row: its fixed label and how much came back.
    `content` is the tool's return value (a failed call — a retry prompt —
    passes None and reads as no results)."""
    spec = _TOOLS.get(tool_name)
    if spec is None or not call_id:
        return None
    kind, _running, done, words = spec
    count, items = _result_count(tool_name, content)
    return _row(f"tool-{call_id}", kind, DONE, done, count=count, words=words, items=items)


# ── The passages a turn's prompt carried ───────────────────────────────────


def _owned_documents(doc_ids: list[str], user_id: str) -> dict[str, str]:
    """{document id: file name} for the ids that are the student's own live documents."""
    if not doc_ids:
        return {}
    in_ids = f"in.({','.join(pg_quote_value(d) for d in doc_ids)})"
    rows = table("documents").select(
        "id,file_name",
        filters={"id": in_ids, "user_id": f"eq.{user_id}", "deleted_at": "is.null"},
    ) or []
    return {r["id"]: r.get("file_name") or "" for r in rows if r.get("id")}


def _chunk_documents(chunk_ids: list[str]) -> dict[str, str | None]:
    in_ids = f"in.({','.join(pg_quote_value(c) for c in chunk_ids)})"
    rows = table("course_chunks").select("id,doc_id", filters={"id": in_ids}) or []
    return {r["id"]: r.get("doc_id") for r in rows if r.get("id")}


def passages_row(chunks: Iterable[dict], user_id: str) -> dict:
    """"Read your course files · N passages": the course passages this turn's
    prompt carried, grouped by document. A passage from one of the student's
    own documents names it (the client opens it beside the chat); one from a
    classmate's shared upload or the catalog is "Class material", never its
    owner's file name. Reads two small lists (sync: the turn's plan runs off
    the event loop); a read that fails leaves the passages unnamed."""
    ids = [str(c["id"]) for c in chunks if c.get("id")]
    groups: dict[str, int] = {}
    names: dict[str, str] = {}
    try:
        by_chunk = _chunk_documents(ids) if ids else {}
        owned = _owned_documents(sorted({d for d in by_chunk.values() if d}), user_id)
    except Exception:  # noqa: BLE001 — naming the passages never fails the turn
        logger.warning("activity: could not name this turn's passages", exc_info=True)
        by_chunk, owned = {}, {}
    for cid in ids:
        doc = by_chunk.get(cid)
        key = doc if doc in owned else ""
        groups[key] = groups.get(key, 0) + 1
        if key:
            names[key] = owned[key]
    items = [
        {"kind": "material", "id": key, "name": names[key], "detail": _counted(n, ("passage", "passages"))}
        if key else
        {"kind": "source", "name": _CLASS_MATERIAL, "detail": _counted(n, ("passage", "passages"))}
        for key, n in groups.items()
    ]
    # the student's own files first, class material last
    items.sort(key=lambda item: item["kind"] != "material")
    return _row("passages", "passages", DONE, _PASSAGES_LABEL,
                count=len(ids), words=("passage", "passages"), items=items)


def passages_failed_row() -> dict:
    """"Couldn't reach your course files": the turn's retrieval failed, and it
    answered without the course's passages."""
    return _row("passages", "passages", DONE, _PASSAGES_FAILED_LABEL)


def attached_row(items: list[dict]) -> dict | None:
    """"Read your attached files · 2 files": the files the student attached to
    this message, each a `material` item (services/tutor_attachments.py);
    None when none was read."""
    if not items:
        return None
    return _row("attached", "files", DONE, "Read your attached files",
                count=len(items), words=("file", "files"), items=items)


def screenshots_row(items: list[dict]) -> dict | None:
    """"Looked at your screenshots · 2 screenshots": the screenshots the
    student attached to this message, each a `screenshot` item
    (services/tutor_screenshots.py); None when none was read. A separate row
    from `attached_row` because it is a different thing to have done — the
    turn SAW these, where a file it only read passages of."""
    if not items:
        return None
    return _row("screenshots", "image", DONE, "Looked at your screenshots",
                count=len(items), words=("screenshot", "screenshots"), items=items)


# ── What the turn read before the model ran (its plan, its context) ───────


def plan_row(concept: str) -> dict:
    """"Checked today's plan · Recursion": the plan concept this teach turn is on."""
    return _row("plan", "plan", DONE, "Checked today's plan", detail=concept or None)


def mistake_row() -> dict:
    """"Remembered a past mix-up": a mix-up recorded on this concept shapes the turn."""
    return _row("mistake", "mistake", DONE, "Remembered a past mix-up")


def course_row() -> dict:
    """"Read the course description": the course catalog's text was in the prompt."""
    return _row("course", "course", DONE, "Read the course description")


def mastery_row(concepts: Iterable[dict]) -> dict:
    """"Checked what you've mastered · 12 concepts": the student's concepts the
    prompt carried, each with their mastery."""
    found = [c for c in concepts if c.get("concept_name")]
    items = [concept_item(str(c["concept_name"]), c.get("mastery"), c.get("mastery_tier")) for c in found]
    return _row("mastery", "mastery", DONE, "Checked what you've mastered",
                count=len(found), words=("concept", "concepts"), items=items)


def answer_row() -> dict:
    """"Checked your answer": the grader marked the student's answer this turn."""
    return _row("answer", "answer", DONE, "Checked your answer")


def context_rows(assembly: dict, user_id: str, *, plan: str | None, mistake: bool) -> list[dict]:
    """The rows of what a planned turn read before the model ran, in the order
    the prompt carries them: the plan's concept, a past mix-up, the course
    description, the course passages (or the failed retrieval), the student's
    concepts. `assembly` is the context assembly's report (services/loop/context.py)."""
    rows: list[dict] = []
    if plan:
        rows.append(plan_row(plan))
    if mistake:
        rows.append(mistake_row())
    if assembly.get("course"):
        rows.append(course_row())
    if assembly.get("retrieval") == "failed":
        rows.append(passages_failed_row())
    elif "passages" in assembly:
        rows.append(passages_row(assembly["passages"], user_id))
    if assembly.get("concepts"):
        rows.append(mastery_row(assembly["concepts"]))
    return rows


# ── An artifact the student asked for ──────────────────────────────────────


def artifact_deciding() -> dict:
    """The running row while the chooser reads the message (a model run)."""
    return _row("artifact", "artifact", RUNNING, "Deciding what to make")


def artifact_decided(asked: bool) -> dict | None:
    """The chooser's finished row when nothing is made now: it decided to just
    answer, or it asks which one to make (None: a make follows)."""
    if asked:
        return _row("artifact", "artifact", DONE, "Asked which one to make")
    return _row("artifact", "artifact", DONE, "Decided to just answer")



def artifact_started(making: dict) -> dict | None:
    """The running row while the asked-for artifact is made (`{kind, label}`)."""
    noun = artifact_noun(str(making.get("kind") or ""))
    return _row("artifact", "artifact", RUNNING, f"Making {noun}") if noun else None


def artifact_finished(payload: dict | None) -> dict | None:
    """The finished row of a made or failed artifact; None for "which one?"."""
    if not payload:
        return None
    noun = artifact_noun(str(payload.get("kind") or ""))
    status = payload.get("status")
    if noun is None or status not in ("made", "failed"):
        return None
    if status == "failed":
        return _row("artifact", "artifact", DONE, f"Couldn't make {noun}")
    item = {
        "kind": "artifact",
        "id": str(payload.get("id") or ""),
        "artifact_kind": str(payload.get("kind")),
        "name": str(payload.get("title") or payload.get("label") or ""),
    }
    return _row("artifact", "artifact", DONE, f"Made {noun}", items=[item] if item["id"] else [])


# ── Thinking ───────────────────────────────────────────────────────────────


def thinking_row(index: int, seconds: float | None, text: str) -> dict:
    """"Thought for 4s": a model request's reasoning, when the model produced
    any. `seconds` None (the JSON path, which cannot time it) reads "Thought"."""
    label = "Thought" if seconds is None else f"Thought for {max(1, round(seconds))}s"
    row = _row(f"thinking-{index}", "thinking", DONE, label)
    row["text"] = text[:MAX_THINKING_CHARS]
    return row


def latest_line(text: str) -> str:
    """The last line of reasoning written so far, cut to one short line."""
    lines = [line.strip() for line in (text or "").splitlines() if line.strip()]
    if not lines:
        return ""
    last = lines[-1]
    return last if len(last) <= MAX_LATEST_CHARS else last[: MAX_LATEST_CHARS - 1].rstrip() + "…"


def thinking_running(index: int, latest: str) -> dict:
    """"Thinking…" while a model request's reasoning streams, with its latest line."""
    row = _row(f"thinking-{index}", "thinking", RUNNING, "Thinking…")
    row["latest"] = latest
    return row


def thinking_text(parts: Iterable[Any]) -> str | None:
    """The reasoning in a model response's parts, or None when it has no
    thinking part. A redacted or omitted block reads as ""."""
    from pydantic_ai.messages import ThinkingPart

    found = [p for p in parts if isinstance(p, ThinkingPart)]
    if not found:
        return None
    return "\n\n".join(p.content for p in found if p.content).strip()


# ── One turn's trail ───────────────────────────────────────────────────────


class TurnActivity:
    """One turn's rows, in the order they started. `put` stores a row (a
    finished row replaces its running one) and returns its event; `rows` is the
    finished trail. `shown(text)` says whether reasoning text may be kept
    (the turn's leak check): a text it refuses is dropped, never shown
    altered, and the row keeps only its duration."""

    def __init__(self, shown: Callable[[str], bool] | None = None) -> None:
        self._rows: dict[str, dict] = {}
        self._outbox: list[SaplingEvent] = []
        self._thoughts = 0
        self.shown = shown

    def put(self, row: dict | None) -> SaplingEvent | None:
        if row is None:
            return None
        self._rows[row["id"]] = row
        return event_of(row)

    def add(self, row: dict | None) -> None:
        """`put` for a row found outside the stream (the turn's plan, off the
        event loop): its event waits in `drain` for the stream to send it."""
        ev = self.put(row)
        if ev is not None:
            self._outbox.append(ev)

    def drain(self) -> list[SaplingEvent]:
        out, self._outbox = self._outbox, []
        return out

    def rows(self) -> list[dict]:
        return [r for r in self._rows.values() if r["status"] == DONE]

    # The streamed run's hooks (services/chat_stream.py), each returning the event to send.

    def call(self, call_id: str, tool_name: str) -> SaplingEvent | None:
        return self.put(tool_started(call_id, tool_name))

    def result(self, call_id: str, tool_name: str, content: Any) -> SaplingEvent | None:
        return self.put(tool_finished(call_id, tool_name, content))

    def _showable(self, text: str) -> str:
        if self.shown is not None and text and not self.shown(text):
            return ""  # it states what the student may not see yet: never shown, not even in part
        return text

    def thinking(self, text: str) -> SaplingEvent | None:
        """The running row of the reasoning streaming now: its latest line, or
        none while the text so far may not be shown (checked whole, each time)."""
        return self.put(thinking_running(self._thoughts + 1, latest_line(self._showable(text))))

    def thought(self, seconds: float | None, text: str) -> SaplingEvent | None:
        self._thoughts += 1
        return self.put(thinking_row(self._thoughts, seconds, self._showable(text)))

    def from_messages(self, messages: Iterable[Any]) -> None:
        """The JSON path: the rows of a finished run's new messages (its tool
        calls and their results, its reasoning), as the stream would have sent
        them. Rows already held (a streamed run's) are kept as they are."""
        from pydantic_ai.messages import ModelRequest, ModelResponse, ToolCallPart, ToolReturnPart

        names: dict[str, str] = {}
        for message in messages:
            if isinstance(message, ModelResponse):
                text = thinking_text(message.parts)
                if text is not None:
                    self.thought(None, text)
                for part in message.parts:
                    if isinstance(part, ToolCallPart):
                        names[part.tool_call_id] = part.tool_name
            elif isinstance(message, ModelRequest):
                for part in message.parts:
                    if isinstance(part, ToolReturnPart) and f"tool-{part.tool_call_id}" not in self._rows:
                        name = names.get(part.tool_call_id, part.tool_name)
                        self.put(tool_finished(part.tool_call_id, name, part.content))
