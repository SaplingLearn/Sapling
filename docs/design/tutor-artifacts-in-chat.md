# The Tutor makes artifacts when asked in a chat

Owner's intent (2026-12-05):

- Making artifacts happens in the conversation. In a chat (`just_ask`) or a
  plan session the student asks in plain words ("make me a cheat sheet on
  recursion", "flashcards for linked lists", "walk me through how merge sort
  runs", "quiz me on stacks") and the tutor makes it. The artifacts pane no
  longer makes anything (its "Make something" tiles are gone).
- "Artifacts are components that are designed and we make the UI; they can
  just be configured, and the AI chooses what to use." The set is fixed and
  registered; each component has a typed config the frontend renders. The
  model only chooses a component and fills its config, never free-form
  HTML or markup.

Backend: built (this file's contract). Frontend: built. The contract is in
`frontend/src/lib/api.ts` + `lib/loopStatusTypes.ts` + `lib/chatArtifactEvents.ts`;
the conversation's side is `learn/tutor/useChatArtifacts.tsx` (state and the
three seams LoopLearn calls), `tutor/chatArtifacts.ts` (placing a card, the
copy) and `tutor/TurnArtifacts.tsx` (the placeholder, the cards, the chips);
the adapter is `chat/artifacts/useCourseArtifacts.ts` (`withDeckRefs`,
`practiceRefOf`, `artifactIdOf`). Journeys: `frontend/e2e/tutor-artifacts.spec.ts`
(the kinds opened beside the chat) and `frontend/e2e/tutor-in-chat.spec.ts` (the
kinds answered in it, and the plan's practice exam).

## The kinds and the component registry

Every kind the Tutor shows (made or not) is one registry,
`backend/services/tutor_artifacts/kinds.py::KINDS` (2026-12-06, "Tutor
artifacts: what goes where"): its label, noun, icon, places (`chat`, `panel`,
`page`), the `hide_<feature>` flag that hides it (`/api/learn/artifacts`
neither lists nor makes a hidden kind; the mistake log 404s under
`hide_quiz`), and whether the Tutor makes it (`yes` or `no`). The frontend twin `frontend/src/lib/artifactKinds.ts` is pinned
to it by `backend/tests/test_artifact_kinds_frontend_twin.py`, as are the
activity trail's nouns, the session list's line and the table's CHECK
constraint. The pane no longer makes artifacts directly: there is no
`POST /api/learn/artifacts`; only the chat makes them.

The makers are `backend/services/tutor_artifacts/components.py::REGISTRY`
(labels and flags read from `KINDS`). An entry is `kind`, `label`, `asks` (what the student asks for to get it, as the
chooser reads it), `config` (the Pydantic schema of what its
`tutor_artifacts` row holds), `make` (an existing maker; nothing is
generated twice), `hidden_by` (the `hide_<feature>` nav flag that takes it
away) and `limit` (its feature's own abuse budget).

| kind | label | config (stored `content`) | maker | hidden by | extra budget | frontend renderer |
|---|---|---|---|---|---|---|
| `sheet` | Cheat sheet | `models/tutor_artifact.py::SheetBody` | `tutor_artifacts.generation.make_artifact` (the `tutor_artifact` writer over the course's passages, mistakes for the traps) | | | `SheetView` |
| `example` | Worked example | `ExampleBody` | `make_artifact` | | | `ExampleView` |
| `trace` | Step-through | `TraceBody` | `make_artifact` | | | `TraceView` |
| `diagram` | Diagram | `DiagramBody` | `make_artifact` | | | `DiagramView` |
| `flashcards` | Flashcards | `FlashcardsRef {topic, count, card_ids}` | `services.flashcards.generate_topic_cards` (the Flashcards page's `generation.generate`, 6 cards), then a reference row | `hide_study` | `FLASHCARD_GENERATE` | in the chat: `ChatCards` (the real Review) on the made cards; beside: `FlashcardsView` on the deck `cards:<topic>` |
| `practice` | Practice set | `PracticeRef {concept_ids, concept_name, attempt_id}` | no model: a reference row on the resolved course concept; the chat's quiz writes the quiz and links it | `hide_quiz` | (the quiz's own limits, when run) | in the chat: `ChatQuiz`; beside: its record (`PracticeView`) |
| `guide` | Study guide | `GuideRef {guide_id}` | the Study guide section's own maker (`services.study_guides.aget_options` + `acreate_guide`, via `tutor_artifacts.guides.make_guide`): a normal `study_guides` row, then a reference row | `hide_study` | (Study's own hourly create limit; its generation limit and claim when the reader writes it) | `GuideView` (the real `GuideReader`, embedded) on `guideId` |

Every in-chat make is also charged `abuse_limits.TUTOR_ARTIFACT` (10 a
minute), the pane's old make budget.

`flashcards`, `practice` and `guide` rows are REFERENCES
(`models/tutor_artifact.py` `REF_KINDS`): the deck's cards are the student's
`flashcards` rows, the practice set is the quiz the pane runs, and the guide
is a `study_guides` row. The row exists so the thing is the session's: listed
by `GET /api/learn/artifacts/{user}?course_id=` with its `session_id`, counted
by `akinds_by_session` (the session lists' kinds; a kind hidden from the
student is left out, as the list leaves it out), and re-attached to the
conversation after a reload, a wrapped-up session's read-only transcript
included. Migrations `20261206030413_tutor_artifact_reference_kinds.sql` and
`20261206095212_tutor_artifact_guide_kind.sql` widen the table's kind CHECK
to the seven stored kinds.

A study guide (2026-12-06, phase 2) is made by the Study guide section's own
maker, never a second generator: `make_guide` asks Study for the class's
options (`aget_options`), decides what the guide is for (below) and creates it
(`acreate_guide`, with its checks and its hourly create limit). The guide is a normal `study_guides` row, listed on the Study
page; it is written by Study's own generation run (its limit and claim) the
first time the reader opens it, here the embedded `GuideReader` in the panel.
The reference row holds only the guide's id. A class with no readable
material is a failed artifact (`no_materials`).

What a guide is for (`guides._achoose`, issue #1032): no topic named is the
whole course, and an exam's or assignment's title is that one, both with the
materials the New study guide modal pre-selects. The course's own name, or an
exam it does not list, is the whole course and the note tells the tutor to say
so. Any other topic is a guide on that topic: from the student's own documents
that cover it (`grounding.covers` over each one's summary, key concepts and
closest passages, never the syllabus), stored with `GuideContent.topic`, with
no plan (a plan has a section for every concept of its materials), so the
outline agent sections it inside the topic. When no document covers it, no
guide is made (`off_topic`) and the note offers a cheat sheet or a worked
example instead. A read that failed is `error`, never "nothing covers it".

### Written from the course, or not

A lesson (`sheet`, `example`, `trace`, `diagram`) is written from the course's
passages only when they cover the topic (`generation._passages`,
`grounding.covers`: one passage at 0.70 similarity or more, or one naming more
than half of the topic's words). Otherwise the writer gets no passages, and
the artifact is written from general knowledge. The course is searched for the
topic as the student named it (`MakeRequest.asked`), not for the concept it
was matched to. The content's `source` (`"course"` | `"general"`, set by the
maker, missing on older rows) says which; the note tells the tutor to say so,
and the pane shows it under the title.

Practice is not generated in the turn either: a quiz is a multi-question
model run with its own gates (A145) and limits, and the pane already runs one
on concept ids when the student opens it. The turn makes the reference only.

## How the AI chooses

Two steps before the tutor's own reply (`services/tutor_artifacts/chat.py`,
called from `services/loop/teach.py::_artifact_step`):

1. **`decide`**. A word gate (`might_ask`), tuned for recall: a message that
   names a component ("cheat sheet", "flashcards", "diagram", "quiz me",
   "walk me through", …), asks for something solved, worked through, summed
   up, shown visually or drilled ("solve", "example", "summary", "one page",
   "show me", "visually", "draw", "test me", "drill", …) or asks for
   something to be made ("make", "create", "put together", "give me", "can
   I get", …). Plain questions ("what is two's complement?", "why does
   flip-and-add-one work?") stop here at no cost; the table of asks and
   questions, and every component's advertised ask, are pinned in
   `tests/test_tutor_artifacts_in_chat.py`. A gated
   message goes to the `artifact_request` agent (`agents/artifact_request.py`,
   slot `artifact_request`: Haiku 5.5 at `low` effort, fallback
   gemini-2.5-flash-lite, 60 s), which answers a flat typed choice
   `ArtifactAsk {asks, kind, topic, choices}`. `kind` is a closed Literal
   (`models/tutor_artifact.py::ChatKind`); a model word outside it (or an
   alias: "cheat_sheet", "quiz", "deck") is mapped in a before-validator,
   and an unknown word becomes `null`, never a retry. The prompt lists only
   the components this student may have (Sapling's text) and carries, inside
   the untrusted envelope, the conversation's concept, the tutor's last reply
   (600 chars), the course's concept names and the message. `asks: false`
   (a question, "explain", a reply to the tutor) or a chooser failure means
   no artifact: one is never made unasked. The topic comes back as the
   course concept's NAME when the ask is about one (`resolve_topic`: the
   chooser is told to, and `match_concept` maps a near miss onto it), else
   a short clean noun phrase (`clean_topic`: at most 6 words, Title Case),
   never the student's sentence. That is what the artifact is stored and
   listed under (`topic`; a deck's key `cards:<topic>`); its `title` stays
   the writer's. The lesson writer also reads the student's message word for
   word (`request`), so "convert -37" is the problem it solves.
2. **`respond`**. With a kind: refuse a hidden component (`unavailable`); run the integrity guard on the message and the topic
   (A125; a message quoting an open check makes nothing); resolve the course
   concept (`match_concept`: same name, a name the topic contains or that
   contains it, or half the words; an empty topic takes the conversation's
   concept); charge the budgets; run the maker. Without a kind (the student
   asked for "something"): make nothing and ask which (`status: "ask"`).

Why a pre-step and not a tool on the tutor's agent: the loop tutor's run is a
structured turn under strict request limits (`LOOP_LIMITS`), with tools
switched off whenever an unreleased check is in view (`tool_choice="none"`),
a leak guard on everything it writes, a #646 tool-less continuation and a
streamed path whose tokens are scanned as they go. A 5–20 s artifact write
inside that run would sit under all of it, and the model could call it
unasked. A small typed choice before the run keeps the tutor's run as it was,
is deterministic in function mode, and lets the decision ("never unasked")
be tested on its own. The tutor still writes the reply: it is told what
happened.

### What the tutor is told

`respond` returns Sapling's note, set as the turn's `instruction` (trusted
server text placed before the student's enveloped words,
`agents/loop_tutor.py::assemble_turn_message`). It carries only fixed words
and the registry label, never the topic, a title or anything a model or the
student wrote:

- made: say in one line it is ready ("I made you a worked example: it's
  under this message"), without repeating it; never say it can't or won't be
  made, solved, shown or summed up; then answer every other part of the
  message, each question in turn;
- failed: say plainly it could not be made and why (fixed reasons, below),
  then help in the chat;
- ask: make nothing, ask which they want (the offered labels).

A turn that carries an artifact is never graded as the reply to the tutor's
open question (`_LoopTurn._answer_check_due`). Chat checks, the plan, its
cursor and the session's progress are untouched: the turn is an ordinary
teach turn otherwise.

## The turn contract

Where: `POST /api/learn/loop/chat` and `/chat/stream`, the legacy
`/api/learn/chat(/stream)` that delegate to them, and a just-ask chat's
first message on `/start-session(/stream)` (the first turn's answer, `turn`).
The `/action` turns are server text and never make one.

**JSON**: the turn's body gains `artifact` (present only when the message
asked for one).

**SSE**: before the reply's events (`phase`, `status`, `token`…):

1. `progress` with `step: "artifact"` and `data: {kind, label}`, only when
   something will be made (not for `ask` or a refused kind), sent before
   the make starts. The stream's 15 s pings cover the make.
2. `artifact` with `step: "artifact"` and `data` = the artifact.

`done.data.artifact` repeats it. A replayed turn (#761) has no `artifact`
(the row is listed with the session).

`artifact` (TypeScript `LoopTurnArtifact`):

```ts
| { status: 'made'; kind; label; id; title; topic;
    concept: { node_id; name } | null;   // the course concept it was made on, when one matched
    row: ChatArtifactRow;                  // the tutor_artifacts row, as the list endpoint returns it
    check_help?: { rung; checks } }        // A156: made while a check was open
| { status: 'failed'; kind; label; reason; detail }
| { status: 'ask'; choices: { kind; label }[]; topic }   // topic: what a chip names, "" for none
```

`reason`: `limited` (a budget), `full` (the course's shelf of 60), `refused`
(the message quotes an open check), `withheld` (the artifact stated an open
check's key), `unavailable` (hidden by a flag), `off_topic` (a study guide on a topic none of the course's files covers), `elsewhere` (a study guide),
`no_concept` (practice on no course concept, or no topic at all),
`not_enrolled`, `budget` (the day's AI allowance), `error`. `detail` is a
plain sentence the UI may show.

Fields the lesson bodies gained (2026-12-05, real-model fixes; frontend
mirror `chat/artifacts/model.ts`):

- `sheet.traps_source`: `"mistakes"` (the traps are the student's own quiz
  mistakes) or `"general"`; missing on an older row means `"general"`. Only
  `"mistakes"` may say "From your own answers".
- `diagram.table_title`: the comparison table's title, the writer's ("" with
  no table, or on an older row: the view's own fallback).
- `diagram.tracks[].index_from`: `"left"` (default) or `"right"` (bits:
  most significant on the left, position 0 on the right): which end a
  cell's position number counts from.
- `diagram...cells[].index`: optional place name shown under the cell
  ("2^3", "bit 7", at most 8 chars); the cell's `label` is its value.
- `diagram...cells[].on`: now computed (the value differs from the same
  place one step before; step 1 has none), never the writer's word.
- `trace...frames[].state`: only the last frame (top of the stack) runs;
  every frame below it that was "running" is "waiting".

Practice the student asked for: the chat's quiz on a `made:` practice set
sends `explicit_concept: true` on `POST /api/quiz/generate`, which quizzes
that concept as asked (no W7.6 weak-prerequisite redirect; default false
for every other caller).

## Answered in the chat (2026-12-06, "what goes where" phase 2)

A kind whose registry `places` has `chat` and that the Tutor makes is drawn
IN the conversation under the reply that made it, not as an "Open beside"
card (`lib/artifactKinds.ts::answeredInChat`, read by
`tutor/TurnArtifacts.tsx::TurnArtifactCards`); every other kind keeps its card.

- **Practice set** (`tutor/inChat/ChatQuiz.tsx`, `ChatArtifacts.tsx::ChatPractice`):
  the quiz's own session (`useQuizSession`, embedded) on the set's concept,
  at most 5 questions (`CHAT_QUIZ_MAX`), each a check-like tutor turn
  ("✓ Quiz · concept · 2 of 5", the stem, the options or kit, How sure? and
  Submit). A written question is answered in the conversation's composer
  (`inChat/composerClaim.ts`: the open question claims it, LoopLearn's
  `composerOf` reads the claim). Each answer stays as its record with quiet
  lines ("Right" / "Not quite — the answer is C." and the why); then one
  summary turn ("You got 2 of 3 right.", "Review in Quiz" to `/quiz?concept=`).
  Made on this screen it starts at once; the quiz it writes is linked to the
  row (`PUT /api/learn/artifacts/{id}/attempt` → `PracticeRef.attempt_id`,
  `references.link_practice_attempt`: the student's own attempt on the set's
  concept, set once, 409 for another), so after a reload an unfinished quiz
  resumes and a finished one shows its score. An older set never started
  offers "Start the quiz"; a transcript shows only a finished one. The pane
  no longer runs a chat-made set (one renderer per kind): it shows its record.
- **Flashcards** (`ChatArtifacts.tsx::ChatCards`): the cards that turn made
  (`FlashcardsRef.card_ids`, at most 6) in Flashcards' own Review, flipped and
  rated in place; "Open the whole deck" opens the deck beside the chat. A deck
  whose made cards are not read (yet, or deleted) is its card.
- **The plan's practice exam** (`tutor/inChat/ChatExam.tsx`): in the probe
  phase of a `practice_exam` session `/probe/next` answers
  `{done: false, exam: {concept_ids, questions: 5}}` (the goal's sample
  concepts, at most 5) instead of a check-in item; the chat runs one quiz per
  concept (`examPlan`: the 5 questions spread over them), verdicts held to the
  end, no hints, practice mode (mastery moves); then the score per concept and
  "See your plan", which posts `/probe/exam-done` with the quizzes'
  `attempt_ids` (the probe ends with `stop_reason: practice_exam`, phase →
  plan, and keeps each quiz's `{concept_id, score, total}` as
  `probe.exam_results`). The results stay in the chat under the session's
  greeting (`ChatExam.tsx::ExamResults`): after "See your plan" from the
  exam-done answer, and on a reopen (or a transcript) from the resume's
  `session.practice_exam_results`; the approved plan is the row after them.
  The session's greeting is the exam's own template, stored when the plan's
  session starts (`services/loop/probe.py::practice_exam_greeting`). Under
  `hide_quiz` there is no exam: the session opens on the check-in's greeting
  and the probe ends as `check_in_skipped`. A reload mid-exam starts it again.

A failure to make it never fails the turn: `respond` catches every error into
a `failed` artifact (logged), and an error in the step itself (the chooser, a
read) is logged and leaves an ordinary turn with no `artifact`. The artifact
is stored before the reply runs, so a reply that then fails (502, a budget
pause 429) leaves it in the pane's list.

## Limits and safety

- Crisis screening: the route's `_screened("loop_chat", "message")` (and the
  start's `"message"`) runs before anything; a crisis message never reaches
  the chooser.
- Budgets: the turn's own `TUTOR_TURN` and A20 limit, then per make
  `TUTOR_ARTIFACT` and the component's feature limit (`FLASHCARD_GENERATE`).
  A chooser run is bounded by `TUTOR_TURN` and recorded in `llm_usage`
  (`feature="tutor_artifact"`, `task="artifact_request"`).
- Integrity (A125/A156): the guard on the message and topic before any make;
  the lesson writer's own guard on what it wrote; the flashcard path's guard
  on each card; a lesson made while a check is open is charged as help on it
  (`check_help`), as from the pane.
- Untrusted input: the chooser reads the conversation inside the envelope with
  `DOCUMENT_INPUT_GUARD_PROMPT`; the lesson writer reads the course's passages
  inside the envelope as before.
- Encryption: reference rows go through `tutor_artifacts/store.py` like the
  lesson rows (title, topic, content 🔒, AAD-bound to the row id).

## Function mode (E2E)

`agents/function_handlers_e2e.py` registers `artifact_request`: it reads the
STUDENT'S message only (`agents/artifact_request.py::student_message`) and
picks by the first trigger phrase found, in order: "cheat sheet" → sheet,
"flashcard" → flashcards, "worked example" → example, "walk me through" /
"step-through" → trace, "diagram" → diagram, "quiz me" → practice, "study
guide" → guide; "make me something" → asks with no kind (choices sheet,
flashcards, example); anything else → no ask. The topic is the words after
the last " on " / " about " / " for ", trailing punctuation dropped. The made
lesson is `E2E_TUTOR_ARTIFACTS[kind]` (titles start `[e2e-function-model]`),
a deck is `E2E_FLASHCARDS`. A journey types e.g. "Make me a cheat sheet on
Gradient Descent" (a seeded concept, so practice resolves it too). Pinned by
`backend/tests/test_e2e_function_handlers.py`.

## Frontend wiring

The contract is in place: `LoopTurnResult.artifact`, `StreamChatHandlers`
`onArtifactMaking` / `onArtifact` (`lib/chatArtifactEvents.ts`), and the
types `LoopTurnArtifact`, `ChatArtifactRow`, `ChatArtifactKind`,
`ChatArtifactFailure`, `LoopArtifactMaking` (`lib/loopStatusTypes.ts`,
re-exported from `@/lib/api`).

1. **Adapter** (`learn/chat/artifacts/useCourseArtifacts.ts`): `lessonOf(row)`
   already turns the four lesson rows into `Artifact`s. Add the two
   references: `flashcards` → the deck `cards:<content.topic>` from the
   course's cards (`decksOf`), titled `row.title`; `practice` →
   `{kind: "practice", id: "made:<row.id>", title: row.title, conceptIds:
   content.concept_ids, attempts: <the course's attempts on them>}`. Give both
   a `sessionId` (`model.ts` adds `sessionId?: string | null` to the
   flashcards and practice members) so `isSessionArtifact` puts them in "This
   session". No new renderer: `SheetView`, `ExampleView`, `TraceView`,
   `DiagramView`, `FlashcardsView` (the real Review), `PracticeRun` (the real
   quiz) by kind.
2. **While it is made** (`onArtifactMaking`): a placeholder card under the
   student's message, "Making a cheat sheet…" (the label), testid
   `artifact-making` with `data-kind`. It is replaced by the card or removed
   on `onArtifact`/`done`/error.
3. **Made** (`status: "made"`): under the tutor's reply, the existing
   `ArtifactCard` with `beside` ("<kind> / title / what is in it", "Open
   beside ›"), testid `artifact-card-{id}` where `id` is the adapter's id
   (`made:<row.id>`, or `cards:<topic>` for a deck). It is added to the
   pane's This session list at once (no list refetch needed: `row` is the
   list's row), then the course list is refreshed so a deck's cards load.
   Opening it opens the pane on it (the chat's pane, board 6). `check_help`:
   no UI (the check's hint ladder already reflects it).
4. **Failed**: no card; the reply says why. Optionally a muted line
   `artifact-failed` with `detail` under the reply.
5. **Ask** (`status: "ask"`): chips under the reply, one per choice, testid
   `artifact-ask-{kind}`, label = the choice's label; a chip sends "Make me a
   <label lowercased>" + (the student's topic, when the frontend has it) as
   the next message.
6. **After a reload**: the transcript does not store the card. Re-attach it:
   each listed row whose `session_id` is the open session goes under the
   first assistant message whose `created_at` ≥ the row's `created_at`
   (the row is written before the reply).
7. **The pane**: lists the session's made artifacts under "This session"
   (by `sessionId`), the rest under "From your course", as today. It no
   longer makes anything.
8. **Testids**: add `artifact-making`, `artifact-ask-{kind}` (`artifact-failed`
   is not built: the owner wants nothing extra on a failure)
   to `docs/frontend-testids.md` beside `artifact-card-{artifactId}`.
9. **E2E journey** (`e2e/tutor-artifacts.spec.ts`; the loop student's CS 101
   concepts are Binary Numbers, Bitwise Operators and Two's Complement, so the
   journey asks on Two's Complement, not Gradient Descent): in a just-ask chat on the seeded course, type
   "Make me a cheat sheet on Gradient Descent"; expect
   `artifact-card-made:<id>` under the reply titled
   `[e2e-function-model] Recursion cheat sheet`, open it beside (`artifact-sheet`),
   and the DB row in `tutor_artifacts` with the session's id
   (`support/db.ts`).

## Files

- `backend/services/tutor_artifacts/components.py` — the registry.
- `backend/services/tutor_artifacts/chat.py` — `decide` / `respond` / `making`.
- `backend/services/tutor_artifacts/references.py` — the flashcards and practice makers.
- `backend/agents/artifact_request.py` — the chooser (slot `artifact_request`).
- `backend/models/tutor_artifact.py` — `REF_KINDS`, `STORED_KINDS`, `FlashcardsRef`, `PracticeRef`, `GuideRef`, `ChatKind`.
- `backend/services/loop/teach.py` (`_artifact_step`), `runner.py` (`prepare`), `turn.py` (`artifact`).
- `backend/services/agent_events.py` — the `artifact` event type.
- `backend/db/migrations/20261206030413_tutor_artifact_reference_kinds.sql`.
- `backend/tests/test_tutor_artifacts_in_chat.py`, `tests/test_e2e_function_handlers.py`.
