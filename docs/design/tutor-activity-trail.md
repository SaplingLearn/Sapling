# The Tutor's activity trail

While the Tutor answers, quiet rows above its reply say what it is doing, and
they stay there after: "Checked today's plan · Recursion", "Read your course
files · 3 passages ›", "Checked what you've mastered · 8 concepts ›", "Made a
cheat sheet ›", "Thought for 4s ›". Before the first word a live "Thinking…"
row with a small moving mark takes the place of the old typing dots; while the
model reasons, its row reads "Thinking…" with the latest line of its reasoning
beside it, muted, on one line. A chat's first message streams like any other
turn (its start is one stream, below), so all of this shows from the first
message.

## What a row is

Every row is built on the server (`backend/services/tutor_activity.py`) from a
fixed table: the label never comes from the model. A row is only ever for work
that ran this turn: nothing is shown for what a turn skipped.

| id | kind | when | label (running → done) | detail | items |
| --- | --- | --- | --- | --- | --- |
| `plan` | `plan` | a teach turn on a plan's concept | "Checked today's plan" | the concept | none |
| `mistake` | `mistake` | a recorded mix-up on the concept shapes the turn (PKG-10's confrontation line) | "Remembered a past mix-up" | | none |
| `course` | `course` | the course catalog text was in the prompt | "Read the course description" | | none |
| `passages` | `passages` | the turn's course-material retrieval ran | "Read your course files" | "N passages" / "No results" | the documents the passages came from |
| `passages` | `passages` | that retrieval FAILED (spec §13 A128) | "Couldn't reach your course files" | | none |
| `mastery` | `mastery` | the prompt carried the student's concepts (the graph block) | "Checked what you've mastered" | "N concepts" | each concept with its level in the Tutor's words ("Developing", "Not started"; `learning.bkt.LEVEL_WORDS`, the twin of `lib/levels.ts`) |
| `answer` | `answer` | the grader marked the student's answer (a check's feedback turn) | "Checked your answer" | | none |
| `tool-{call id}` | `files` | the model called `search_course_materials` | "Searching your course files" → "Searched your course files" | "N files" / "No results" | the documents found |
| `tool-{call id}` | `mastery` | the model called `read_graph_neighborhood` | "Looking up related concepts" → "Looked up related concepts" | "N concepts" / "No results" | each concept with its mastery |
| `artifact` | `artifact` | the message might ask for an artifact, so the chooser (a model run) read it | "Deciding what to make" → "Made a cheat sheet" / "Couldn't make …" / "Decided to just answer" / "Asked which one to make" | | the artifact made |
| `thinking-{n}` | `thinking` | the model returned reasoning | "Thinking…" (+ `latest`) → "Thought for Ns" | | none; `text` is the reasoning |

The context rows (`plan` … `mastery`) come from the turn's own planning and
context assembly (`services/loop/turn.py::_plan` → `tutor_activity.context_rows`,
from what `services/loop/context.py::_context_blocks` reports in its `out`:
`course`, `passages`, `retrieval`, `concepts`); `services/graph_context.py`
reports the concepts its block kept (`kept=`), so the row lists exactly what
the prompt carried. A message the word gate (`tutor_artifacts.chat.might_ask`)
rules out runs no chooser and gets no `artifact` row.

The retrieval failure used to be a once-a-session note in the log ("Your course
materials are temporarily unavailable…", `materials_unavailable`); the row
says the same thing on the turn it happened, so the note is gone. The loop
document still marks the concept (`retrieval_failed`), which tags the step its
next check opens (`zpd.step`'s `retrieval: "failed"`).

Shape: `{id, kind, status: "running"|"done", label, count, detail, items,
text?, latest?}`. An item is `{kind: "material", id, name, detail}` (one of the
student's own documents; opens `material:<id>` in the artifact pane), `{kind:
"source", name: "Class material", detail}` (a classmate's shared chunk or
catalog text: never named after its file, never opened), `{kind: "concept",
name, detail}` (a concept and the student's mastery; never opened) or `{kind:
"artifact", id, artifact_kind, name}` (opens its card's pane id). At most 12
items. Pages are not stored on `course_chunks`, so a document shows its passage
count, not page numbers.

A tool the table does not know makes no row.

## The wire

- Streamed turns: a `tool` event per row, sent when it starts (`status:
  "running"`) and again when it ends (`"done"`, same `id`, replacing it). The
  context rows are sent before the model runs; the artifact row around the
  artifact step; tool rows as the model calls them; a thinking row while the
  reasoning streams (its `latest` line, re-sent when it changes, at most every
  0.4 s) and once when it ends. `done.data.activity` carries the finished trail
  (running rows and `latest` are never kept).
- A chat's start: `POST /api/learn/loop/start-session/stream` with `origin:
  "just_ask"` and `message` opens the chat and answers that message on one
  stream (`frontend/src/lib/chatStart.ts`). Its first event is `session`
  (`data.session_id`: the chat, already materialised), before the artifact step
  and the turn; `done` also carries `session_id`. The JSON `POST
  /start-session` refuses a `message` (422): it stays for starts with no first
  message (a `?topic=` session, a goal session, the quiz's ask openers). A
  crisis-support answer is one `done` with the card and `session_id: null` (no
  chat opened).
- JSON turns: `activity` on the body, built from the run's messages after it
  ends.
- Resume: each assistant message of `/api/learn/sessions/{id}/resume` carries
  its `activity` when it has one.

## Persisted

`messages.activity_json` (🔒, migration `20261206045734_message_activity.sql`):
the done rows, sealed with `encrypt_json` and bound to the message row
(`ColumnSpec("messages", "activity_json", JSON)`, key `id`). NULL when the turn
did nothing. Messages are already wiped, bundled (the bundle derives its
encrypted columns from the registry) and purged as a table, so the column rides
all three. The ciphertext oracle samples it.

## Reasoning

Claude 5.x Haiku already thinks adaptively at the tutor's efforts when no
`thinking` is sent, but returns it as `display: "omitted"` (an empty block,
still billed). `agents/_providers.py::_ANTHROPIC_THINKING_SHOWN` asks the two
Haiku tutor slots (`loop_tutor_lite`, `loop_tutor`) for `{"type": "adaptive",
"display": "summarized"}`: a readable summary of the same thinking, at the same
price. Measured 2026-12-06, 10 loop-tutor eval cases per slot at the slot's
effort, without → with:

| slot (model, effort) | cost / turn | first text token (mean) | turns that thought | readable text |
| --- | --- | --- | --- | --- |
| `loop_tutor_lite` (Haiku 5.5, low) | $0.00044 → $0.00044 | 1.79 s → 2.54 s | 5/10 → 5/10 | none → ~390 chars avg |
| `loop_tutor` (Haiku 5.5, medium) | $0.00059 → $0.00049 | 3.26 s → 3.70 s | 8/10 → 8/10 | none → ~590 chars avg |
| `loop_tutor_deep` (Sonnet 5.5, low) | $0.00476 → $0.00467 | 0.59 s → 0.60 s | 0/10 → 0/9 | none |

The bound was cost +25% and first token +1.5 s with readable text back; both
Haiku slots meet it (the cost difference is noise; the latency is the summary
streaming before the text). The deep slot thought on none of the cases, so it
gets nothing (no `budget_tokens` cap exists on these models; Sonnet 5.5 cannot
turn thinking off).

The reasoning text is shown only when `leak_spans` finds nothing of the open
check item's answer in it (the rule the reply passes): checked on the whole
text so far each time the live line is sent, and on the finished text. A
thought that fails it shows its time only, and no live line from then on.

## Function mode

A message carrying `E2E_ACTIVITY` makes the function-mode tutor return
`E2E_ACTIVITY_THINKING` as a `ThinkingPart` and call `search_course_materials`
once (`agents/function_handlers_e2e.py`), so the E2E lane sees "Thought for 1s"
and "Searched your course files · 1 file" (the thought arrives whole there, so
its running form with a latest line is covered by unit tests).
Function mode skips retrieval (`Retrieval.skipped`), so it never shows a
"Read your course files" row.

## Frontend

`components/chat/ActivityTrail.tsx` draws the rows (`tutor-activity`,
`tutor-activity-row-{id}`, `tutor-activity-latest`, `tutor-activity-item-{id}`,
`tutor-thinking`); `learn/tutor/useTurnActivity.ts` is LoopLearn's seam (live
rows from `tool` events, the reply's saved trail); `learn/tutor/chatStart.ts`
runs a chat's start as a turn; `lib/tutorActivity.ts` is the wire shape.
