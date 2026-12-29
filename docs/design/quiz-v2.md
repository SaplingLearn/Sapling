> **Still current, but as a LOOKUP only.** Start from `docs/design/quiz-v2-build.md`;
> come here for the data model, mastery and evidence.

# Quiz v2 — design (Phase 1 of 3)

**Status:** approved by the owner (2026-12-03) and built on `feat/quiz-v2` (PR #985). The
learning-system changes must pass §21 before they are switched on.
**Branch:** `feat/quiz-v2`, cut from the AI learning system branch (PR #866, `feat/learning-loop-reland`), not from `main`.
**Flag:** none. Quiz v2 is the quiz at `/quiz` (a clean swap, owner decision 2026-12-08). It sits
under the `hide_quiz` nav gate like the rest of Quiz.
**Learning system:** everything about belief, evidence, review and misconceptions is the learning
loop's (`backend/learning/**`, `docs/learning-loop/**`). This quiz is a new *surface* on that system,
not a second brain. §19 is the integration; §8 is how mastery works through it. The connection
is one constant, `services/quiz_v2/wire.py::LEARNING_SYSTEM`. PR #985 shipped it `False` (no
evidence written, learner state read as empty); `feat/quiz-v2-learning-system` (#1015) turned it
on, so it is `True` today, and added the journal columns of §3.6 and the format profile (§19.4, Q6).
**Look:** the house design system is the authority for how the quiz looks: the app shell, the
components in `frontend/src/components/ui/` and the app's tokens (owner decision, 2026-12-09). The
design handoff (`docs/design/quiz-v2-reference/`, `Quiz Simulation.dc.html` and the files beside
it) is the old prototype. Its sizes and its layout are not a requirement and nothing is measured
against it. Where this doc and the prototype disagree on *behaviour*, this doc wins.

**As built, where it differs from the sections below.** The sections were written before the
build and some describe screens that were later cut. What a student gets today:

- One quiz home at `/quiz` (`components/quizV2/launcher/`): start a quiz, review what is due, past
  quizzes, and an Advanced panel. It replaced the Builder, Setup, the session preview, the
  "Practice from your files" steps and the Quick Reviews screen (owner decision, 2026-12-08).
- A session has its own page, `/quiz/session/{id}`, inside the app shell (§10).
- No stopwatch and no time anywhere (owner decision, 2026-12-07; §9.5).

Phases:

1. **This doc.** Data model, endpoints, the 26 question types, generation, grading, mastery math,
   every user action and failure. Sign-off gate.
2. **Backend.** Migrations, `services/quiz_v2/`, agents, routes, tests (unit + function-mode E2E
   handlers). Old quiz untouched.
3. **Frontend.** `components/quizV2/**` on the house design system, wired to the backend, Playwright
   journeys.
4. **Replacement.** A separate follow-up PR deletes the old quiz engine (§14, §18). The old `/quiz`
   screen is already gone; `/api/quiz` and `components/quiz/` remain for the Tutor's in-chat quiz.

Phases 2 and 3 ship in **one PR** (`feat/quiz-v2`, many commits, no flag). Phase 4 is its own PR.

---

## 0. Decisions already made (owner, 2026-12-03)

| Topic | Decision |
|---|---|
| Rollout | No flag: quiz v2 replaces the `/quiz` screen in one swap (owner, 2026-12-08, which withdrew the `quiz_v2` flag plan of 2026-12-03). A follow-up PR deletes the old engine. |
| Mastery | Extend the existing engine — which, with PR #866, is the learning system's learner model: BKT `p_known` per (student, concept) with per-channel guess/slip, FSRS-6 decay and review, written only through `apply_graph_update` with `Evidence`. One source of truth; the quiz adds observations, never its own math. |
| Delivery | Claude Code builds Phases 2–3 in one PR on `feat/quiz-v2` (base `feat/learning-loop-reland`, or `main` once #866 merges), many commits, all authored by the owner's git identity, no AI attribution. Phase 4 is a separate PR after the flag reaches 100%. |
| Mode | Practice only. No Exam Twin (PR #866's `exam_twin` path is removed in Phase 4). No stopwatch and no countdown (owner, 2026-12-07, which withdrew the on/off stopwatch). |
| Home | One quiz home with one Advanced panel; a session is build, answer, summary (owner, 2026-12-08, which withdrew the Builder, Setup and preview screens). A link with `?start=1` opens the quiz without stopping at the home. |
| Answer categories | Use only the learning system's existing channels; no new ones (owner, option B). |
| Learning-system rule changes | The owner (Jack) approves the §19.4 amendments himself; they are recorded as A-rows and do not wait on another reviewer. |
| Spec approval | The owner approved this spec (2026-12-03). The learning-system changes it makes must still be **checked and tested** before rollout (§21). |
| Retry | At most 5 questions, chosen by value (§9.3); the rest are left to the learning system's review queue. |
| XP | **None.** Quiz v2 awards no XP and shows none. An answer moves mastery, and the mastery change is what the quiz shows after every answer. Stated confidence, hints and attempts act only through mastery. Details §9.4. |
| Models | Haiku 5.5 for every quiz_v2 agent slot, including "Best for next exam" (no Sonnet escalation). Env-overridable like every slot. The learning loop's own slots (grader, `quiz_check`) keep their configured models. |
| Dictation | Browser speech only (Web Speech API). Unsupported browser → the mic button is hidden; no server transcription. |
| Label diagrams | Always drawn: the Anthropic model generates a diagram **as typed data** (never raw SVG), drawn by our own renderer and verified before serving; unverifiable → the type is substituted. A curated template is a list of parts that guides and checks the drawing, never artwork. Details §4.16. |
| PR #846 migration | Unknown whether it was applied; it affects only Phase 4. Claude Code asks the owner to check before Phase 4 (§22); it does not block Phases 2–3. |

---

## 1. Goals and non-goals

**Goals**

- 26 question types (§4), each with a stored shape, an answer shape, a grader, partial credit, and a
  "couldn't check" path.
- Questions generated **from the student's own library** when it has relevant material, with a visible
  citation; otherwise **general practice, AI-optimised**, labelled as such. Never pretend.
- Works for any course and concept (science, math, humanities, CS, languages).
- Every action recorded per item (answer, hint, skip, wager, time, retry), idempotent and resumable.
- Mastery that moves for good reasons, can reach **100%** under a clear rule, can **go down**, and
  goes **stale** with time (§8).
- A UI drawn with the house design system, inside the app shell (§10).

**Non-goals (v2)**

- Timed exam mode, countdowns, proctoring.
- Grading handwriting/photos (Sketch is graded from the drawn polyline, §4.17).
- Multiplayer/class quizzes.
- Replacing flashcards or study guides (they keep reading mastery as today).

---

## 2. Glossary

- **Session** — one quiz run (`quiz_sessions` row). Has a plan, items, a retry round.
- **Item** — one question instance in a session (`quiz_items`). Holds the encrypted payload and key.
- **Response** — one answer submission to an item (`quiz_item_responses`); attempt 1, attempt 2
  ("try again" after a wrong answer), and retry-round attempts are separate rows.
- **Evidence** — the per-item, per-concept credit fed to mastery (§8.2).
- **Source** — where an item came from: `material` (cited passage in the library), `catalog`
  (course catalog / syllabus text), `general` (no relevant material; AI-optimised).
- **Blueprint** — an extracted description of an uploaded exam/homework question used to make a
  "twin" (Practice from your files, §6.8).

---

## 3. Data model

All new tables are per-user study data: they go in `services/account_wipe.py` (wiped), in
`services/account_bundle.py` (bundled), and under the purge rules (`tests/test_account_wipe.py`,
`tests/test_account_purge.py` enforce this). RLS on, service-role writes only, like `quiz_attempts`.
Free text (prompts, options, answers, feedback, transcripts) is **encrypted** with
`services/encryption.py` (AAD = table + row id), same as `quiz_attempts.questions_json` today.

### 3.1 `quiz_sessions`

| column | type | notes |
|---|---|---|
| id | text pk | `qs_` + uuid |
| user_id | text fk users | |
| course_id | text fk courses | abstract course id (resolved via `services/academics`) |
| entry | text | `hub_up_next` \| `builder` \| `study_guide` \| `tree` \| `quick_review` \| `files` \| `notes` \| `dashboard` |
| status | text | `generating` → `ready` → `in_progress` → `retry` → `completed`; or `abandoned`, `failed` |
| plan_json | jsonb 🔒 | concepts (ids, focus sections), length, preset, types, prereq warm-up, source mode |
| length | text | `quick` (5) \| `standard` (12) \| `deep` (20) |
| preset | text | `ai_next_exam` \| `exam_style` \| `learn` \| `concept` \| `calc` \| `recall` \| `custom` |
| types | text[] | the enabled type keys (§4) |
| stopwatch_on | bool | not written since the stopwatch was removed (§9.5) |
| elapsed_ms | int | not written since the stopwatch was removed (§9.5) |
| budget_ms | int | Σ recommended time of the served items (§4 table) |
| generation_json | jsonb | step statuses, counts, model ids, `request_id` (plaintext, no student text) |
| created_at / started_at / completed_at / abandoned_at | timestamptz | |

Index `(user_id, status, created_at desc)` for resume and history.

### 3.2 `quiz_items`

| column | type | notes |
|---|---|---|
| id | text pk | `qi_` + uuid |
| session_id | text fk | on delete cascade |
| position | int | 0-based order in the main round |
| type | text | one of the 26 keys |
| variant | text null | the form the item came out as, read off the stored payload (`catalog.variant_of`): `mc.single` \| `mc.multi` \| `mc.tf_calc`, `tf.calc`, `sequence.time` \| `sequence.rank`, `fill.single` \| `fill.multi`; null for a type with no variants (§4) |
| concept_node_id | text fk graph_nodes | the primary concept (mastery target) |
| secondary_concept_ids | text[] | evidence also flows here at 0.3 weight (§8.2) |
| difficulty | text | `easy` \| `medium` \| `hard` |
| payload_json | jsonb 🔒 | what the student sees (§4) |
| key_json | jsonb 🔒 | answer key, accepted answers, rubric, model answer; **never** sent before feedback |
| hints_json | jsonb 🔒 | 3 graded hints, last one near-solution |
| source_json | jsonb | `{kind, doc_id?, doc_title?, locator?, chunk_ids?, relevance}` (titles are the student's own, encrypted if they are elsewhere) |
| question_hash | text | `services/quiz/identity.py::question_hash` reused, for repetition guard |
| recommended_ms | int | from the type table (§4) |
| is_prereq_warmup | bool | |
| group_id | text null | items that share one scenario (§4.0); null for standalone items |
| group_position | smallint null | 1-based position inside the group |
| returning | bool | re-served at the end after a skip |
| generation_meta | jsonb | usefulness score `U` and its parts, Bloom level, affordances used, substitution note (§16); plaintext enums/numbers only |
| created_at | timestamptz | |

### 3.3 `quiz_item_responses`

| column | type | notes |
|---|---|---|
| id | text pk | |
| item_id | text fk | cascade |
| round | text | `main` \| `retry` |
| attempt | smallint | 1 or 2 within a round |
| answer_json | jsonb 🔒 | type-specific answer (§4) |
| outcome | text | `correct` \| `partial` \| `wrong` \| `ungraded` \| `skipped` |
| credit | real | 0..1 (partial credit, §5) |
| wager | text null | `unsure` \| `fairly` \| `certain` (main round only) |
| hints_used | smallint | 0..3 at time of answer |
| time_ms | int | time on this item until Check |
| grader | text | `deterministic` \| `ai` \| `self` |
| grader_confidence | real null | AI grader only |
| feedback_json | jsonb 🔒 | verdict text, per-part marks, misconception tag, rubric marks |
| answered_at | timestamptz | |

`UNIQUE (item_id, round, attempt)` = idempotency (a retried POST returns the stored row).

### 3.4 `quiz_item_events` (plaintext, analytics only)

One row per action. Four are written today: `hint`, `skip`, `report`, `dialogue_turn`. Columns: `id, item_id,
session_id, type, at, meta jsonb` (counts and enums only). Feeds `events_service` mirrors.

### 3.5 `quiz_source_sets` and `quiz_blueprints` (Practice from your files)

- `quiz_source_sets`: `id, user_id, course_id, kind (exam|homework|study_guide), document_ids text[],
  status (reading|ready|failed), created_at`.
- `quiz_blueprints`: `id, set_id, position, type, concept_node_id, points, skill, stem_summary 🔒,
  include bool`. A twin item carries `source_json.kind = 'material'` and `blueprint_id`.

### 3.5b `chunk_profiles`

One row per `course_chunks` row: `chunk_id pk/fk, affordances jsonb (enum list with concept_ids, section, locator, level), excerpt 🔒 (optional), profiled_at, model`. Written by the `quiz_v2.profile_chunk` job (§16.1); deleted with the chunk. Shared chunks follow `chunk_visibility`.

### 3.6 No new mastery columns

Belief lives in the learning system: `learner_state` (BKT `p_known`, FSRS stability / difficulty / last
review, strong-observation counts), the append-only journal `node_mastery_events` and the
`graph_nodes.mastery_score` mirror, all written only by `apply_graph_update` (learning-loop invariant
1). The quiz adds nothing to those tables; it adds **observations** (§8) and two plaintext columns to
`node_mastery_events` through a learning-loop amendment (§19.4): `surface_type` (the quiz type key) and
`part_index`. Staleness, decay and "mastered" are read from the learner model (§8.4–8.5).

### 3.7 Migrations

One file per concern, UTC-prefixed, append-only (`db/migrations/README.md`):
`…_quiz_v2_sessions.sql`, `…_quiz_v2_items_responses.sql`, `…_quiz_v2_events.sql`,
`…_quiz_v2_sources.sql`, `…_chunk_profiles.sql`, and `…_quiz_v2_flag.sql`, which seeds a `quiz_v2`
flag row that nothing reads since the flag was withdrawn. Each with RLS + grants per
`20261108094129_rls_policies.sql` conventions. The journal columns of §19.4
(`…_mastery_events_quiz_surface.sql`) are not in PR #985; they come with the learning-system
connection (#1015). Later files on this branch add the event table's text id and, for §15.16 to
§15.19, the "Skip anytime" setting, `is_spare`, the hub snapshot, and `version` with the draft.

---

## 4. Question types

26 keys. "Recommended" is the time a question of the type is expected to take (the simulation's
`AIM`). With the stopwatch gone its one use on screen is the home's "about N min" estimate
(`launcher/launcherModel.ts::minutesFor`); it is still stored per item (`recommended_ms`) and summed
into the session's `budget_ms`. "Grader": **D** deterministic server code, **AI** rubric grader agent (§5.3),
**D+AI** deterministic parts plus an AI-graded text part.

| # | key | name in UI | group | recommended | grader | partial credit |
|---|---|---|---|---|---|---|
| 1 | `mc` | Multiple choice | Recall | 45 s | D | multi-select only |
| 2 | `tf` | True or false | Recall | 30 s | D | no |
| 3 | `fill` | Fill the gap | Recall | 45 s | D (AI fallback) | per blank |
| 4 | `short` | Short answer | Recall | 75 s | D, then AI | AI |
| 5 | `data` | Data & graphs | Exam-style | 90 s | D | per part |
| 6 | `passage` | Passage & sources | Exam-style | 210 s | D | per part |
| 7 | `design` | Design a study | Exam-style | 120 s | D | per role |
| 8 | `scenario` | New scenario | Exam-style | 120 s | AI | rubric |
| 9 | `why` | Answer + reason | Exam-style | 75 s | D | answer right, reason wrong = 0.5 |
| 10 | `case` | Case study | Exam-style | 180 s | D (+AI if a part is written) | per part |
| 11 | `explain` | Explain | Concepts | 150 s | AI | rubric |
| 12 | `connect` | Connect | Concepts | 75 s | D | per pair |
| 13 | `compare` | Compare | Concepts | 105 s | D (cells from options) / AI (free cells) | per cell |
| 14 | `flaw` | Spot the flaw | Concepts | 75 s | D (line) + AI (fix) | line right, fix wrong = 0.5 |
| 15 | `dialogue` | Dialogue | Concepts | 150 s | AI | rubric |
| 16 | `label` | Label | Visual | 75 s | D | per label |
| 17 | `sequence` | Sequence (incl. rank variant) | Visual | 60 s | D | Kendall-based |
| 18 | `sketch` | Sketch | Visual | 75 s | D (key points) | per key point |
| 19 | `sort` | Sort | Visual | 75 s | D | per item |
| 20 | `highlight` | Highlight | Visual | 60 s | D | F1 over spans |
| 21 | `position` | Position | Visual | 60 s | D | order + tolerance |
| 22 | `calc` | Calculate | Calculate & apply | 105 s | D | unit wrong = 0.5 |
| 23 | `steps` | Worked problem | Calculate & apply | 150 s | D | per step |
| 24 | `manip` | Manipulate | Calculate & apply | 60 s | D | no |
| 25 | `predict` | Predict & reveal | Calculate & apply | 60 s | D | no |
| 26 | `build` | Build | Calculate & apply | 60 s | D | no (exact sequence) |

Variants (not separate types): `mc.single`, `mc.multi` ("Select all that apply"), MC/TF worded as a
calculation when the Calculation preset is on (`mc.tf_calc`, `tf.calc`); `sequence.time` and
`sequence.rank` (rank = order by amount, e.g. "most variation first"); `fill` single or multi-blank.

Variants are planned on purpose; the type picker never offers them. The planner counts the slots of
each type in plan order and asks for the alternate form on the second of every three
(`catalog.planned_variant`, `VARIANT_EVERY = 3`): `mc.multi` for `mc`, `sequence.rank` for
`sequence`. Under the `calc` preset the other `mc` slots are `mc.tf_calc` and every `tf` slot is
`tf.calc`. `fill` is not planned: one gap or several is the sentence's own shape. The writer's brief
names the variant and its rule (`agents/quiz_v2_writer.py::VARIANT_RULES`), the server sets the
payload flag the variant stands for (`catalog.VARIANT_FLAGS`: `multi`, `rank`, `calculation`), and
the form the item came out as is stored in `quiz_v2_items.variant` (`catalog.variant_of`, read off
the stored payload, not the plan). A retry spare keeps its original's variant.

### 4.0 Shared scenarios across consecutive items (from PR #846)

Two or three **consecutive** items may share one scenario: a lab setup, a dataset, a case, a source.
Each item keeps its own type (e.g. `data` → `why` → `design` on the same experiment), is graded and
counted on its own, and must be answerable on its own: if a later item needs an earlier result, its
prompt states that result ("The drug-X cells stall at metaphase. Why…?"), so a wrong earlier answer
never blocks the next one and nothing is leaked by order.

- Payload: `group: {id, stem, position, of, chart?}` on each member; the stem (and chart, if any) is
  shown above every member; the chart is drawn on the member that needs it.
- Planning: allowed only when the concept's material has an `experiment`, `dataset`, `example` or
  `argument` affordance (§16.1), at most one group per 6 items, members count toward the length, and
  members never span two concepts unless it is an A141 multi-concept item.
- Checking: the group is gated as a whole (concept check + blind solve on each member with the stem);
  a dropped member drops the group's dependent members, never a member that stands alone.
- Evidence: each member is its own observation (§8.2); members are interleaved with no other items.
- Retry isomorphs for a group member re-use a *new* scenario (a different surface), never the same stem.

For each type below: **payload** (sent to client), **key** (server only until feedback), **answer**
(client → server), **grading**. All payloads share:

```jsonc
{ "prompt": "string", "stem": "string?", "concept": {"id","name"}, "source": {...}, "media": [...]?, "group": {...}? }
```

### 4.1 `mc`
payload `{options: string[2..6], multi: bool}` · key `{correct: int | int[]}` · answer `{selected: int | int[]}`.
Single: exact. Multi: `hit = |sel∩key|`, `extra = |sel−key|`; correct if hit=|key| and extra=0;
partial `credit = max(0, (hit − extra)/|key|)` when hit≥1 and extra≤1; else wrong.

### 4.2 `tf`
payload `{statement}` · key `{value: bool}` · answer `{value: bool}`. Exact. Calculation variant puts a
computed claim in `statement` ("Each cell has 3.2 pg of DNA after meiosis II").

### 4.3 `fill`
payload `{segments: (string | {blank: id, width?})[]}` · key `{blanks: {id: {accepted: string[], numeric?: {value, tol}}}}` ·
answer `{blanks: {id: string}}`. Per blank: normalised match (case, whitespace, punctuation, Unicode
quotes, leading articles), numeric parse (§5.2), else **AI equivalence check** for that blank only
(synonym/spelling, `confidence ≥ 0.8` to accept). `credit = right/total`.

### 4.4 `short`
payload `{max_words?: int}` · key `{accepted: string[], keywords: string[][], model_answer, rubric?}` ·
answer `{text}`. Deterministic accept first (normalised match to `accepted`), else AI grader with the
model answer + keyword groups → `correct | partial | wrong`.

### 4.5 `data`
payload `{chart: {kind: bar|line|table|scatter, title, series:[{name, values}], categories:[], units?}, parts?: [...] , options?: string[]}` ·
key `{correct}` or per-part keys · answer `{selected}` or `{parts:{…}}`. Chart is rendered client-side
from data (no images), with an accessible text description (`aria`).

### 4.6 `passage`
payload `{source_label, sentences: string[], paragraph_starts: int[], parts: [{kind:'choice', prompt, options} | {kind:'evidence', prompt}]}` ·
key `{parts: [{correct: int} | {sentence: int, also_accept?: int[]}]}` · answer `{parts: {i: int}}`.
Evidence part: exact sentence = 1, an `also_accept` sentence = 0.5. Passage length 150–400 words,
2–4 paragraphs, written or adapted from library material when available (cite the document); when
general, labelled "Written for practice". UI: passage left / parts right, each column scrolls, the page
does not (§10.4).

### 4.7 `design`
payload `{stem, roles: [{key: 'iv'|'dv'|'control'|'constants'|'hypothesis'|'sample', prompt, options}]}` ·
key `{roles: {key: int}}` · answer `{roles: {key: int}}`. `credit = right/roles`.

### 4.8 `scenario`
payload `{stem, prompt, dictation: bool}` · key `{model_answer, rubric: [{criterion, weight}], keywords}` ·
answer `{text, dictated: bool}`. AI grader (§5.3). Min 6 words before Check enables.

### 4.9 `why`
payload `{options, reasons}` · key `{correct, reason}` · answer `{answer, reason}`.
Both right = 1; answer right + reason wrong = 0.5 (`partial`, feedback "right answer, wrong reason");
answer wrong = 0.

### 4.10 `case`
payload `{stem, parts:[{prompt, options} | {prompt, written:true}]}` · key per part · answer per part.
Choice parts D, written parts AI; `credit = mean(part credits)`.

### 4.11 `explain`
payload `{prompt, dictation: true}` · key `{model_answer, rubric}` · answer `{text, dictated}`. AI grader.
Min 3 words.

### 4.12 `connect`
payload `{left: string[], right: string[]}` (right shuffled) · key `{pairs: int[]}` ·
answer `{pairs: {leftIndex: rightIndex}}`. `credit = right/len`; ≥ half = partial.

### 4.13 `compare`
payload `{columns: [string,string], rows: string[], cell_options?: string[]}` · key `{cells: [[a,b]...], accepted?}` ·
answer `{cells}`. Option cells D; free-text cells normalised match then AI equivalence.

### 4.14 `flaw`
payload `{lines: string[]}` · key `{wrong_line: int, fix_model, fix_keywords}` · answer `{line, fix}`.
Wrong line → 0. Right line + fix accepted by AI = 1; right line + fix rejected = 0.5.

### 4.15 `dialogue`
payload `{persona, opening}` · server-side turn loop (§7.3) · answer `{transcript}` at Finish.
AI grader over the whole transcript with the rubric "did the student correct the misconception,
accurately, with a reason". Max 6 student turns; Finish enables after 1.

### 4.16 `label`
payload `{diagram: {kind:'generated', spec}, slots:[{id,x,y}], chips: string[], drawn_by: 'ai'}` ·
key `{slots: {id: chipIndex}}` · answer `{slots}`.

(`{kind:'template', id}` with `drawn_by:'library'` is a retired shape: it still parses, so a stored
row can be read and graded, and `validate_item` refuses it for anything new.)

Every diagram is DRAWN. The handoff described a library of vetted SVG templates and never delivered
one, so a served template was an empty box with numbered pins on it.

1. **What a curated template knows** (`services/quiz_v2/diagram_templates.py`, 20: animal cell, plant
   cell, heart, neuron, mitochondrion, DNA, flower, eye, ear, kidney nephron, simple circuit, cell
   membrane, atom, water cycle, rock cycle, plate boundary, supply/demand axes, free-body block,
   right triangle, Earth layers), matched on the concept's name: the PARTS such a diagram labels,
   and nothing else. No artwork, no coordinates. A match makes the concept plannable with no course
   material (`profiles.material_for_concept`, `has_diagram`); the parts go to the drawer as guidance
   ("label these, unless the material shows the concept is about something else") and into the text
   the labels are checked against in step 3, where they stand in for material a course has not
   indexed.
2. **Drawn** for every `label` slot, template or not. Agent
   `agents/quiz_v2_diagram.py`, slot `quiz_v2_diagram` (Haiku 5.5, existing Anthropic key), returns a
   **typed spec**, never SVG or HTML: `{viewbox:[w,h], shapes:[{id, kind:'rect'|'ellipse'|'polygon'|'path'|'line'|'arrow', geometry (numbers only), fill_token, stroke_token}], slots:[{id, x, y, anchor_shape_id, answer}]}`.
   `path` geometry is a restricted command list (`M L Q C Z`, numbers only); colours are design-token
   names, not CSS. The frontend `GeneratedDiagram` renderer draws it with React SVG elements (no
   `dangerouslySetInnerHTML`), so nothing the model writes can execute. The drawer's own ids are
   replaced (`a1…` for shapes, `s1…` for slots) before the spec goes anywhere: it names a slot after
   its answer, and that name would reach the blind solve and the student's page. The renderer lays a
   fixed-size numbered pin over each slot and draws a line from it to its anchor shape, which is how
   the student (and the solver, who is told the anchor) knows which part a pin names.
3. **Verification before serving** (fail-closed, per the learning loop's W4 visual-pipeline spike):
   schema valid; geometry sane (viewbox between 1:1 and 2:1, every slot inside it and anchored to a
   shape, slots at least 12% of the width apart so two pins never overlap on a phone, 3–8 slots,
   every shape visible and non-degenerate: `types/label.py::undrawable`, twin of the renderer's
   `drawable`); no label on two slots; the labels are parts named in the cited material, the concept
   name or the template's part list; and a **blind solve** on the independent `quiz_check` slot
   (given only the shapes with geometry and colours, each slot with the shape it points at, and the
   chips, it must place every chip correctly).
   A fault a redraw can fix (geometry, a repeated label, a failed blind solve) → regenerate once,
   told what was wrong → still failing → the slot is written as another type the student chose, with
   the preview note (§16.4), or dropped when there is none. Generated diagrams are labelled
   "AI-drawn diagram (simplified)". A generated `label` item is evidence only when this verification
   and the §6.5 gates pass.
4. **One diagram per concept per session.** Two drawings of one structure name the same parts, which
   is one question asked twice (and the repeat guard drops the second). The first `label` slot on a
   concept is drawn; its others take another chosen type. A session of only `label` on one concept
   therefore has one question, which is below the floor (§11): the student is told to add a type or
   a concept.
5. No visual structure and no template → the planner never emits `label`.
6. **Never a blank.** If a stored payload has nothing the renderer can draw, the question shows its
   slots with "This diagram could not be drawn" instead of an empty frame.

### 4.17 `sequence`
payload `{items: string[]}` (shuffled) · key `{order: int[]}` · answer `{order}`.
`credit = 1 − (discordant pairs / total pairs)` (Kendall distance); 1 = correct, ≥ 0.5 partial, else wrong.
Rank variant identical, prompt says "most … first".

### 4.18 `sketch`
payload `{axes: {x_labels, y_label}, key_points_hint?}` · key `{points: [{x, y, tol}], shape: 'step'|'curve'}` ·
answer `{strokes: [[x,y]...]}` (normalised 0..1). Server resamples the polyline, checks each key point
within tolerance. `credit = hit/points`. Graded locally only; never sent to a model.

### 4.19 `sort`
payload `{buckets: string[], items: string[]}` · key `{bucket_of: int[]}` · answer `{bucket_of}`.

### 4.20 `highlight`
payload `{tokens: string[] | sentences: string[]}` · key `{spans: int[]}` · answer `{spans}`.
F1 between selected and key; F1 = 1 correct, ≥ 0.5 partial.

### 4.21 `position`
payload `{scale: {min_label, max_label}, markers: string[]}` · key `{order: int[], values?: number[], tol?}` ·
answer `{positions: number[]}` (0..1). Order correct = 1 (+ within tolerance if values given); first
marker correct = partial.

### 4.22 `calc`
payload `{units: string[], allow_work: true}` · key `{value, tol_abs?, tol_rel?, unit, sig_figs?}` ·
answer `{value: string, unit, work?: string[]}`. Number parsed (§5.2); value right + unit right = 1;
value right + unit wrong = 0.5; otherwise 0. Work lines are stored, shown back, not graded.

### 4.23 `steps`
payload `{steps: [{label, placeholder}]}` · key `{steps: [{value, tol, show, why}]}` · answer `{steps: string[]}`.
Each step graded independently; `credit = right/steps`. Feedback marks the first wrong step with
"Answer: x. why".

### 4.24 `manip`
payload `{control: {kind:'slider', stops: string[]}, render: 'cells'|'bar'|...}` · key `{stop: int}` · answer `{stop}`.
The simulated result (e.g. "?" cells) is hidden until feedback.

### 4.25 `predict`
payload `{options}` · key `{correct}` · answer `{selected}` then a reveal animation (client).

### 4.26 `build`
payload `{blocks: string[]}` (includes decoys) · key `{sequence: int[]}` · answer `{sequence}`. Exact.

---

## 5. Grading

### 5.1 Outcome rules (all types)

`credit ≥ 0.999 → correct`, `0 < credit < 0.999 → partial`, `credit = 0 → wrong`.
`ungraded` when the grader could not decide (§5.4). `skipped` when the student skipped and never
answered the returning copy.

Attempt 2: after a wrong or partly right main-round answer the student may **Try again** once
(design handoff §6.2; §15.16).
Attempt-2 credit drives the score; for mastery it is the learning system's same-session recheck
(§8.2), with no extra multiplier.

### 5.2 Deterministic parsers

- **Numbers:** `1/2`, `0.5`, `50%`, `1,200`, `3.2e-3`, `−4`, mixed fractions `1 1/2`. Tolerance:
  `tol_abs` or `tol_rel` from the key, default `max(1e-9, 0.005·|value|)`; integer answers exact.
- **Text:** NFKC, casefold, collapse whitespace, strip surrounding punctuation and articles
  (`a/an/the`), straight quotes. Reuses `services/quiz/grading.py` helpers.
- **Copy check (from PR #846), written types only** (`short`, `fill` free blanks, `explain`, `scenario`,
  `flaw` fix, `case` written parts, `dialogue` turns): an answer that holds a run of at least
  `LEAK_PROVENANCE_MIN_TOKENS` consecutive tokens of any text the student was **shown** for this item
  (its stem, the group stem, the passage, a hint-2 excerpt, the Study-guide section opened during it)
  is marked `copied`, detected with the learning system's own primitives (`answer_guard.normalise`,
  `checks.answer_tokens`, `leak.py`'s lemma-run match; the same rule `stem_match.py` uses) — no new
  tuned threshold. The answer is still graded and scored; for evidence a copied correct answer counts as
  **assisted** (half weight), and the feedback says "Try putting it in your own words." Text the student
  never saw (the model answer before feedback) cannot be "copied".
- **Units:** canonical table (`pg/ng/µg`, `m/cm/mm`, `s/ms`, `mol/L`…) with aliases (`ug`→`µg`).

### 5.3 AI grader

The learning loop's grader (`agents/grader.py`, with its second opinion and `grade_checkpoint`), called
through an adapter `services/quiz_v2/grading/ai.py` that supplies the v2 rubric. Input: prompt, key
(model answer, rubric criteria with weights, keyword groups), student text (≤ 2,000 chars, injection
guarded with `INJECTION_GUARD_PROMPT`). Output (flat schema):

```jsonc
{ "criteria": [{"id": "c1", "met": true, "note": "short"}], "verdict": "correct|partial|wrong",
  "credit": 0.0-1.0, "confidence": 0.0-1.0, "feedback": "1-2 sentences, addressed to the student",
  "misconception": "string|null" }
```

Server recomputes `credit = Σ weight·met / Σ weight` and the verdict from it (the model's verdict is
advisory). `confidence < 0.6` → treat as `ungraded` (§5.4). Grades are cached by
`(item_id, sha256(normalised text))` so a retried POST never pays twice.

### 5.4 "Couldn't check"

Triggers: grader timeout (8 s), provider error after the resilience retries, schema failure, low
confidence, empty/garbage input the parser rejects (e.g. non-number in `calc` → that is **wrong**, not
ungraded, with feedback "That isn't a number").
Behaviour: outcome `ungraded`, show the model answer and "We couldn't check this one. Compare with the
model answer:" + **I got it** / **I missed it** buttons. Self-assessment stored with `grader='self'`
for the score and calibration only. It is never evidence (§8.2), so it moves no mastery. A background job re-grades ungraded responses once (job `quiz_v2.regrade`); a later
verdict updates the response and, if the session is still open, the summary.

### 5.5 Misconceptions (through the learning system)

Distractors, rubric criteria and AI-grader notes carry misconception **keys** — reused from the
concept's vetted check-item keys where they exist (`services/quiz_learning.py::generation_plan`, A144),
new ones otherwise (`MISCONCEPTION_KEY_MAX_CHARS`). After the evidence write, exactly as A146 does
today: a **"Sure"** wrong answer on a verified item whose chosen distractor (or failed criterion) has a
key records it (`learning/misconceptions.py`, item id `quiz:<question_hash>`); a correct, unassisted,
first answer on a verified item closes the keys it lists (`resolve_after_grade`, surface `quiz`). The
Tutor's learner brief, its close and the review interleave then see them (§19.2).

## 6. Generation

### 6.1 Pipeline (`POST /api/quiz/v2/sessions`, then `GET /sessions/{id}/events`)

**The session comes first, the questions after** (design handoff §10.3; decision 15 in §15).
`POST /sessions` plans the quiz (§6.3, no model), writes the session row with its whole plan and
answers `{session_id, wanted}`. The questions are written after that response, a batch at a time:
each batch is written, gated, checked and stored on its own, at the slot position it was planned
for, so the first question exists long before the last. The session turns `ready` when its first
question is stored, and the student may start then.

`GET /sessions/{id}/events` is an SSE stream of what the generation has recorded — read off the
session row (`generation_json`: `state`, `steps`, `served`, `wanted`, `beat`) and the item rows,
never off the process doing the writing, so it says the same thing after a reload, in a second tab
and on another replica. Every frame is one JSON object with its `event` name inside it.

Status events mirror the loading screen ("Building your quiz", four steps) and the tips:

1. **Reading** — resolve course, concepts, focus sections; retrieve material (§6.2). `{"step":"read","detail":"42 slides"}`
2. **Finding key concepts** — choose the per-item concept/type plan (§6.3). `{"step":"concepts","detail":"3 concepts"}`
3. **Writing questions** — batched generation, in parallel (§6.4). `{"step":"write","detail":"12 questions"}`
4. **Checking answers** — validation + verifier (§6.5). `{"step":"check","detail":"All verified"}`
→ `{"event":"ready","session_id":…,"items":…,"short":…}` or `{"event":"error","code":…,"retryable":…}`.

While step 3 runs its detail counts up (`"3 of 12"`), and each stored question is announced:
`{"event":"question_ready","item_id":…,"position":…,"ready":…,"wanted":…}`. The client fetches
the new rows from `GET /sessions/{id}/items`.

A generation whose row has not been touched for two minutes (the process writing it was
restarted) is marked `failed` by its reader and reported as a retryable error.

Tips during loading are client-side (simulation's `TIPS` list), plus up to 3 course tips the server
adds from the plan (`{"event":"tip","text":…}`) — e.g. a misconception the student has.

### 6.2 Grounding: deciding what the material is

For each planned concept (+ focus section):

1. **Retrieve** from `course_chunks` (existing RAG: `services/quiz/grounding.py::_course_material`,
   visibility via `chunk_visibility`), query = concept name + section + its graph neighbours' names + the intents "explanations,
   worked examples, practice problems" (from PR #846),
   top-k 8, per-document cap 3.
2. **Score relevance** with the existing embedding similarity plus a cheap rerank (decision slot
   `quiz_v2_relevance`, Haiku, low effort, one call for all chunks of a session): each chunk gets
   `on_topic ∈ {high, partial, off}` and the sub-skill it supports (definition, mechanism, example,
   data, procedure, argument).
3. **Pick source mode per concept:**
   - ≥ 2 `high` chunks → `material`. Items must be answerable from those chunks; each item cites
     `doc_id`, `doc_title`, `locator` (page/slide/section) and `chunk_ids`.
   - only catalog/syllabus text → `catalog`.
   - nothing relevant → `general`: the generator uses its own knowledge, constrained to the course
     level (course code, title, syllabus topics, the student's other concept names) and labelled
     "General practice · AI-optimised" in the UI.
4. **Never mix silently:** an item's `source.kind` is what was actually used. The UI chip shows
   "Lecture 7, slide 5" (material), "Course syllabus" (catalog) or "General practice" (general).

### 6.3 Planning (deterministic, no LLM)

Input: selected concepts + mastery, focus sections, length, preset/types, prereq warm-up, upcoming
exam (Study hub data). What the student was asked before is not a planner input: it goes to the
writer and the check (§6.4, §6.5 step 4).

- **Variants:** which slots are a type's alternate form is decided here, by count (§4).

- **Concept split:** proportional to need: `need = (1 − mastery) + 0.3·stale + 0.4·misconception`,
  at least 1 item per selected concept, prereq warm-ups first (max 2) when the switch is on and a
  prerequisite is below Learning.
- **Type assignment:** cycle through the enabled types, weighted by preset, filtered by fit:
  - `label` only when the concept has visual structure or a diagram template names it (§4.16); `sketch` only for quantities over a
    process; `calc`/`steps` only when the material/concept is quantitative (detected from chunks or the
    course subject); `passage` needs ≥ 150 words of relevant prose material **or** a humanities/social
    course (general passages allowed there); `dialogue` max 1 per session; long types (`passage`, `case`,
    `scenario`, `explain`, `dialogue`, `steps`) capped at 30% of items.
  - A type that does not fit is replaced by the next enabled type that does; if none fits, `mc`.
- **Difficulty by mastery:** < 0.45 easy/medium, 0.45–0.75 medium, ≥ 0.75 medium/hard;
  Best for next exam skews to exam-style types and hard.
- **Preference learning:** per-student `quiz_type_prefs` (rolling counts of chosen types, skips,
  "report", and accuracy per type) nudges type weights ±20% inside the enabled set. Never adds a type
  the student did not enable.

### 6.4 Writing

Agent `agents/quiz_v2_writer.py`, slot `quiz_v2_write` (Haiku 5.5, effort medium, for every session
and preset, env-overridable; owner decision: no Sonnet escalation). One call per **batch of ≤ 4
items of compatible types**, run concurrently (bounded `asyncio.Semaphore(4)`), each with:

- the per-item spec (type, variant, concept, section, difficulty, source mode, the chunk texts with ids),
- the type's JSON schema (flat: one `items` list of a discriminated union by `type`; per-type schemas
  live in `services/quiz_v2/types/*.py` and generate the Pydantic models and the TS types),
- quality rules (below), `INJECTION_GUARD_PROMPT`, the do-not-repeat block: the prompts this student
  was already asked on the slot's concept, up to 15, newest first (`wire._recently_asked`, the same
  list §6.5 step 4 refuses from). A writer that is shown a question writes another; one that is not
  told has its repeat dropped by the check and the slot costs a rewrite.

Quality rules (in the system prompt, and checked in §6.5):

1. Test understanding, not recall of trivia; at least 50% of items need reasoning/application.
2. One unambiguous best answer; distractors are plausible, each tied to a real misconception, similar
   length/grammar to the key, no "all of the above".
3. Stay inside the course's level and the cited material; no facts the chunks contradict.
4. Prompts ≤ 35 words (stem/passage excluded), plain student language, no "Which of the following".
5. Every item carries: explanation (1–3 sentences), 3 hints (nudge → narrower → near-solution),
   `misconception` tags on distractors/criteria, and the citation it used.
6. Calculation items carry a worked solution; numbers are recomputed in §6.5.

### 6.5 Checking

Per item, in order (drop or repair, never serve broken):

1. **Schema/shape validation** (per-type validators: option counts, key indices in range, unique
   options, sentence indices valid, steps ≥ 2, buckets ≥ 2, etc.). Two things happen first, so that
   a sound item is not lost to its form:
   - **A bound is clipped, never the reason an item is dropped** (`types/base.py`). The writer's
     model cannot enforce a length, a count or a range while it writes, so over-long prose is cut at
     a word boundary (`clip_prose`), a list that is too long keeps its first N entries (`clip_list`)
     and a number out of range moves to the nearest end (`clamp`). A prompt over 400 characters
     keeps its last sentence, the question, and gives what came before it to the stem. Each of
     these is logged. Structure is
     never repaired: an unknown field, a wrong type, a missing field, too FEW entries or a key that
     points outside its list still drops the item, and a cut list is still checked against its key.
   - **A slip with one reading is repaired** (`types.repair`, a per-type hook run before
     validation). It changes only the form of something whose meaning is fixed and returns its input
     when unsure. Two types have one today: `compare` turns a key cell written as an option's text
     into that option's index, and `connect` removes spare right-hand entries no pair uses.
2. **Deterministic recompute** for `calc`/`steps`/`tf.calc` (evaluate the worked solution's arithmetic
   with the safe parser from `services/quiz/algebra.py`; mismatch → drop).
3. **Learning-system gates** (`learning/quiz_gates.py`, slot `quiz_check`, independent of the writer):
   concept check + blind key solve on **every** item; `dropped` never served, `verified` is evidence,
   `practice` is served but never evidence (A145). Plus `item_lint` on choice-based items (A132).
   One rule is the quiz's own (`gating.METHOD_TYPES`, today `design`): a question about a method
   tests the method on a concept it uses as its setting, so the concept check answers "none of
   these" for a sound item. For those types "none" is read as unverified, which makes the item
   `practice` and not `dropped`. Naming a DIFFERENT listed concept still drops it, as for any type.
4. **Repetition guard.** An item whose `question_hash` is among the student's recent questions is
   dropped (`recently_asked`). The list is by concept, up to 15 each, newest first
   (`wire._recently_asked`): quiz v2's own items first (`store.recent_questions`: the student's own
   sessions, spares and `label` items left out, since a diagram of a concept is the same diagram
   every time), then the old quiz's attempts (`shared/repetition.py`). Items already accepted in
   the same session count too. A failed read plans a quiz with no repeat protection, never an error.
5. **Top-up:** dropped slots are regenerated once (one extra batch); still short → serve fewer items and
   say so in the preview ("11 questions"), never fail the whole session for a few drops.

### 6.6 Function mode / E2E

Each agent gets a deterministic handler in `agents/function_handlers_e2e.py`, so Playwright journeys
run with no LLM. The writer's handler reads the slots back and returns one item per slot, of the
type and variant the slot asked for, from the fixtures the unit suite grades against
(`tests/quiz_v2_fixtures.py`: `ITEMS`, one per type for all 26, and `VARIANT_ITEMS` for `mc.multi`,
`sequence.rank`, `mc.tf_calc` and `tf.calc`). Each prompt is numbered for its slot ("(question 3)"),
and takes the next unused number when the slot's do-not-repeat block already holds it: the same
fixture in two slots was one `question_hash`, so a session of one type served one question.

Function mode has no retrieval (embeddings are off), so the planner is told nothing about a
concept's material. `calc`, `steps`, `passage` and `highlight` therefore cannot be planned there
(`fit.py::_never`), and `label` can only on a concept whose name matches a curated diagram template
(`diagram_templates.match`). There the scripted drawer is handed the template's parts and draws them
(a real figure for the rich seed's "Cell Membrane", a box per part for any other list), so the lane
walks the drawing stage real mode does; one diagram per concept, so a scripted `label` question is
reached beside a second type. Those types are covered by the unit suite and by the harness in §12.

### 6.7 Cost and limits

Reuse `services/quiz/limits.py` (daily spend cap, `QUIZ_GENERATE_RATE_LIMIT`), counted per session.
Grader calls have their own hourly limit (120/h) and fall back to "couldn't check" when exceeded.

### 6.8 Practice from your files (twins)

`POST /api/quiz/v2/source-sets` with document ids (exams, homework, study guides already in the
library, or new uploads through the existing upload pipeline). A blueprint agent extracts each
question → `{type, concept, points, skill, stem_summary}` (the "Blueprint" screen; student can
untick items). Generation then makes **twins**: same type and skill, new numbers/organism/context,
citing the original ("Twin of Midterm 1, Q4"). Twins are `source.kind = 'material'`.

---

## 7. Endpoints

All under `/api/quiz/v2`, `require_self`. There is no flag; the router is mounted under the
`hide_quiz` nav gate, with `GET /resume` exempt because the Study hub's resume card calls it. Thirty
handlers (`backend/routes/quiz_v2.py`). Errors use the #540 envelope
`{error: {code, message, retryable}}`.

| method | path | purpose |
|---|---|---|
| GET | `/config` | types (keys, names, groups, recommended ms, icons), presets, lengths |
| GET | `/setup?course_id&concepts[]&from` | the quiz home's data: concept tiles (tier, flags, %, sections), related suggestions, AI preset reasons |
| GET | `/reviews?course_id` | what is due to be tested again, for the home's "Due for review" card |
| POST | `/sessions` | plan + create; answers `{session_id, wanted}` and starts the generation (§6.1) |
| GET | `/sessions/{id}/events` | the generation, replayed and followed (SSE: `status`, `tip`, `question_ready`, then `ready` or `error`) |
| GET | `/sessions/{id}/items` | the questions written so far (payloads, no keys) |
| GET | `/sessions/{id}` | full session for render/resume (payloads, no keys for unanswered items) |
| POST | `/sessions/{id}/start` | marks `in_progress`, sets `started_at` |
| POST | `/items/{id}/answer` | grade one attempt → verdict, credit, feedback, key reveal; commits this answer's evidence and returns the mastery change |
| POST | `/items/{id}/hint` | returns hint n (1..3); records event; idempotent per n |
| POST | `/items/{id}/skip` | allowed after 3 hints (simulation rule); moves item to the end as `returning` |
| POST | `/items/{id}/self-assess` | for `ungraded`: `{got_it: bool}` |
| POST | `/items/{id}/dialogue` | one turn: `{text, transcript?}` → `{reply, turn, remaining, can_continue}`; ≤ 6 turns, counted by the server (§15.21) |
| POST | `/items/{id}/report` | "Report a problem": `{reason: wrong_key|unclear|off_topic|other, note?}`; item excluded from mastery |
| GET | `/items/{id}/source` | the material the question was written from, for the study-guide drawer |
| GET / PATCH | `/prefs` | the student's own quiz settings: "Skip anytime" (§15.16) |
| POST | `/sessions/{id}/retry` | computes the retry set (§9.3) → `{items, missed, more_saved, saved_to_quick_review}` |
| PATCH | `/sessions/{id}/progress` | keeps the answer being written: `{item_id, draft, wager?, version?}`; read back as `session.draft` (§15.19) |
| GET | `/sessions/{id}/hub-delta?tz_offset_min` | what a finished quiz changed on the Study hub (§15.18) |
| POST | `/sessions/{id}/hub-delta/seen` | the hub has played that update |
| POST | `/sessions/{id}/complete` | finalises: stamps the session and returns the summary payload (evidence was already written per answer; claim-once) |
| POST | `/sessions/{id}/abandon` | leave dialog "Leave" (progress kept, resumable 7 days) |
| GET | `/resume?course_id` | the newest resumable session (Study hub "Resume quiz" card) |
| GET | `/history` / `/history/{id}` | past sessions + per-item review |
| POST / GET | `/source-sets` | Practice from your files (§6.8): make a set from library documents; list the student's sets |
| GET / PATCH | `/source-sets/{id}` | one set's blueprint rows; which of them to practise |

Answer request (shared envelope):

```jsonc
POST /items/{id}/answer
{ "round": "main|retry", "attempt": 1, "answer": { /* §4 per type */ },
  "wager": "unsure|fairly|certain|null", "hints_used": 0, "time_ms": 41250, "dictated": false,
  "client_request_id": "uuid" }
→ 200 { "outcome": "correct|partial|wrong|ungraded", "credit": 0.5,
        "feedback": {"verdict": "...", "explanation": "...", "parts": [...], "misconception": "..."},
        "key": { /* revealed */ },
        "mastery": {"moved": true, "unmoved_reason": null,
                    "concepts": [{"concept_id": "…", "name": "Photosynthesis", "before": 0.52, "after": 0.638}]},
        "can_try_again": true }
```

Status codes: 400 malformed answer for the type (client bug, not a wrong answer); 404 not your item;
409 already answered this `(round, attempt)` → returns the stored result with 200 instead when the
`client_request_id` matches (the same shape as a first answer; its `mastery` is
`{"moved": false, "unmoved_reason": "replayed", "concepts": []}`, because the first request wrote the
evidence and this one wrote none); 410 session abandoned/expired; 422 wager missing in the main round
(simulation requires a wager before Check); 429 grader rate limit → `ungraded`; 503 never for grading
(degrades to `ungraded`).

---

## 8. Mastery (through the learning system's learner model)

### 8.1 Principles (the learning loop's, unchanged)

- **Only graded answers are evidence** (loop invariant 2). Hints, chat, dialogue turns before Finish,
  self-explanations and stated confidence never move belief.
- **One writer** (invariant 1): every quiz observation goes through `apply_graph_update` as an
  `Evidence` (`backend/learning/evidence.py`), in one evidence transaction **per graded answer**
  (`learning/evidence_transaction.py`, operation receipt keyed by the `quiz_item_responses.id`, so a
  retried answer POST never double-counts). Committing per answer is what lets the quiz show the
  mastery change live.
- **Belief changes only by the model's arithmetic** (invariant 3): BKT with the observation's channel
  guess/slip, weights derived in code from flags (assisted, recheck, low grader confidence,
  multi-part), one-hop asymmetric propagation along prerequisite edges, FSRS rating per observation.
- **The quiz is never a post-test** and serves no check item (A145); it borrows vetted misconception
  keys only.

### 8.2 From a v2 response to `Evidence`

Each v2 type maps to one of the learning system's **existing** channels (no new channels, owner
decision) by **how guessable** it is:

| channel | guess/slip source | v2 types |
|---|---|---|
| `mc` | `CHANNELS["mc"]` | `mc` (single), `tf`, `predict`, `manip`, `data` (single choice), MC/TF calculation variants |
| `mc_reasoned` | `CHANNELS["mc_reasoned"]` (strong) | `why`, `mc.multi`, `design` roles, `passage` choice and evidence parts, `case` choice parts, and the structured types: `sequence`, `sort`, `connect`, `label`, `build`, `compare` (option cells), `highlight`, `position`, `sketch` |
| `free_response` | `CHANNELS["free_response"]` (strong) | `fill`, `short`, `calc`, `steps` (per step), `scenario`, `flaw` fix, `case` written parts |
| `teachback_llm` | `CHANNELS["teachback_llm"]` | `explain`, `dialogue` |

Known trade-off (accepted): `tf` is easier to guess than four-option MC, so it earns slightly more
credit than it should; the structured types are harder to guess than `mc_reasoned` assumes, so they earn
slightly less. §19.5 measures both from data; changing it later is a learning-system constant change.

Correctness and weight:

- **Single-answer items:** one observation, `correct = (outcome == correct)`.
- **Multi-part items** (`case`, `passage`, `design`, `steps`, `data` with parts, `why`): one observation
  **per part** on the part's channel, each carrying `part_of = n` so `evidence_weight` gives it
  `1/n` of a full observation (amendment, §19.4). A `why` with the right answer and wrong reason is two
  observations: `mc` correct + `mc_reasoned` wrong.
- **Near-correct structured answers** (`sequence`/`sort`/`connect`/`label`/`highlight`/`position`/`sketch`
  with credit ≥ 0.8 but < 1): `correct = true` with the `near` flag → half weight; below 0.8 →
  `correct = false`. Partial credit still drives score and feedback as in §5.
- **Help:** quiz hints are ladder rungs (§19.3): hint 1 = H1, hint 2 = H2 (cited passage), hint 3 = H3.
  The grade carries the **help floor** (`learning/help_ledger.py::max_help`): correct after H1–H3 →
  assisted, half weight, FSRS Hard; a Study-guide open on the concept during the item counts as H2.
- **Try again** (attempt 2) is a same-session recheck (`WEIGHT_SAME_SESSION_RECHECK`); the key is not
  shown until after attempt 2.
- **AI-graded items:** the grader's `confidence < GRADER_LOW_CONFIDENCE` halves the weight (existing
  rule); "couldn't check" + self-assessment is **never evidence** (only a graded answer is).
- **Stated confidence** ("How sure?": Guessing / Fairly sure / Sure) is stored as
  `student_confidence` for calibration (A127) and misconceptions (A146) — **never a weight**.
- **Exclusions:** an item the gates did not verify (A145), one carrying an evidence-excluding lint flag
  (A132), a reported item, or a farm-guard-blocked concept (A100, rolling 24 h) is scored and shown
  but not evidence; the summary states why (`mastery_unmoved` reasons, `services/quiz/unmoved.py`).
- **Retry round:** re-serving the same (revealed) item is never evidence. The retry round therefore
  serves **isomorphs** — same concept, type and difficulty, different surface (`learning/surface.py`
  cue familiarity, A140) — generated in the main batch as spares; those count like any first answer.

### 8.3 What "goes up" and "goes down" means

All arithmetic is `learning/bkt.py::update`: a correct observation raises `p_known` more on strong,
hard-to-guess channels; a wrong one lowers it, more when the slip rate is low. Wrong answers also
add a wrong observation to direct dependents (propagation), so missing a prerequisite question
lowers what is built on it. Between sessions belief decays toward the prior along the FSRS curve
(`bkt.decayed_p`, computed at read, never written on a timer). That is the whole of "subtracted".

### 8.4 When is a concept 100%

The learning system's definition, unchanged: **mastered** = `p_known ≥ 0.98` **and** at least three
strong unassisted observations (`BKT_MASTERED`, `BKT_MASTERED_MIN_STRONG`, `bkt.is_mastered`). The
quiz's strong channels (`mc_reasoned`, which includes the structured types, and `free_response`) can
supply them; `mc` (incl. `tf`) and `teachback_llm` alone cannot. The UI shows 100% and the Mastered check only when `is_mastered`
holds; otherwise the decayed percentage. Tiers are the learner model's (`bkt.tier_for`).

### 8.5 Staleness and review

"Going stale" = FSRS retrievability below the retention target (0.90; 0.95 within 14 days of an exam;
0.85 for very large sets, `fsrs.retention_target`). Due concepts are what the quiz Setup proposes first
(A143) and what the review queue serves. Every quiz observation also updates FSRS (`rating_for`), with
`MC_STABILITY_GAIN_CAP` keeping easy multiple choice from inflating stability.

### 8.6 Rollups

Unit / exam / course readiness = mean of decayed `p_known` over the scope, mastered concepts at 1.0,
weighted by exam coverage where the Study hub has it. "Course fully mastered" = every in-scope concept
`is_mastered`. "Exam ready" = every exam concept proficient (`≥ 0.95` decayed) and none due.

## 9. Session behaviour (every user action)

### 9.1 Flow

Quiz home (`/quiz`) → **Start** → `/quiz/session/{id}`: building → questions → retry round (if
anything was missed) → summary. Every start is one `POST /sessions`; there is no preview to confirm
on and no screen between the main round and the retry round (owner decision, 2026-12-08). A link
from elsewhere in the app with `?start=1` (the Study hub's Up next, a study guide, a concept)
opens the quiz without stopping at the home, with defaults. The one exit in the top bar returns to
where the student came from (`?from=`, read in `lib/quizV2/entry.ts`).

### 9.2 Per item

| action | rule |
|---|---|
| Wager | required before Check in the main round (`unsure`/`fairly`/`certain`, keys 1–3). Not in retry. |
| Check | enabled when the type's "answered" rule holds (§4). Enter = Check. |
| Hint | up to 3, H key. They are ladder rungs H1–H3 (§19.3); a correct answer after any hint is assisted (half weight), so it earns less mastery. |
| Skip | unlocked after 3 hints, or always with the student's "Skip anytime" setting (§15.16); item returns at the end once (`returning`). Not offered in the retry round or on the last question. |
| Try again | once, after a wrong or partly right main-round answer (attempt 2, a same-session recheck). The first attempt's response carries the verdict only: the key, the explanation and the per-part marks come with the final attempt (§15.16). A quick review's questions get one attempt (design handoff §6.2). |
| How to answer (?) | a popover beside the prompt with the type's preview (`previews/`). |
| Study guide | opens the material the question was written from in a drawer (`GET /items/{id}/source`). |
| Report a problem | from the feedback card; the item is excluded from mastery. |
| Leave (×) | dialog: Leave (session `abandoned`, resumable) / Keep going. |
| Dictation | not built. |
| Mastery | after each Check the feedback card shows the concept's change ("Photosynthesis 52% → 64%"). No XP is shown anywhere in the quiz. |

### 9.3 Retry round

Picks up to **5** of the main-round **wrong** items:

1. score = 3 (wager certain) / 2 (fairly) / 0 + concept weakness (`1 − mastery`, ×1.5) − 1.5 for long
   types (`passage`, `case`, `scenario`, `design`, `steps`, `explain`, `dialogue`);
2. greedy: ≤ 2 per concept and distinct types first, then ≤ 2 per concept, then anything;
3. the rest are left to the review queue: their concepts already carry the wrong observation, so FSRS
   makes them due. Nothing on screen says so: the retry questions follow the main round directly,
   under a "Retry N of M" progress line, with "Skip to results" always offered.

Retry items are **isomorphs** of the missed items (same concept, type, difficulty; a surface the student has not met), so they are real evidence (§8.2). They are written one per miss, when the miss happens, and not with the main batch (§15.17). The rest are handed to the learning system's review queue, not a separate list (§19.2).

### 9.4 The mastery a student sees (and no XP)

**Shown mastery.** `shown_mastery(node)` is the 0..1 number the quiz shows for a concept: 1.0 when
`bkt.is_mastered` holds, otherwise the decayed belief, and 0 for a concept with no graded answer of
its own ("Not started", never the BKT prior). It lives in one pure function,
`learning/shown_mastery.py::shown_mastery`, which the launcher's concept tiles, the session view and
the readiness rollups all call, so they cannot disagree. It reads learner state and never writes it
(not a second writer).

**No XP.** Quiz v2 has no XP of its own. There is no XP ledger, no XP column on a session or a
response, no XP flag, and nothing in the quiz shows an XP number. Completing a quiz v2 session awards
no activity XP, streak or achievement either: `POST /sessions/{id}/complete` stamps the session and
returns the summary. The app's activity XP (`xp_events`, `award_xp`, levels, the leaderboard, the daily
goal) is unchanged and is not part of this design.

**Not a weight.** Stated confidence (wager), hints, attempt number, retry round, self-assessment and
reports matter only through the evidence they produce. An excluded item (§8.2) moves no mastery and the
feedback says why.

### 9.5 Time

There is no stopwatch (owner decision, 2026-12-07): no clock on a question, no time on the summary
and no `/stopwatch` endpoint. The client still sends `time_ms` with each answer, and the columns of
§3.1 remain. Time does **not** affect mastery directly. It feeds the loop's genuine-attempt timing
only as a signal for help-abuse reporting (A133), never as a weight.

### 9.6 Resume

`GET /resume` returns sessions `in_progress`/`retry`/`abandoned` < 7 days old. Answered items keep their
responses; the student lands on the first unanswered item, with the answer they were writing
restored (§15.19).

---

## 10. Frontend (Phase 3)

### 10.1 Structure

`frontend/src/components/quizV2/`. Two pages, both inside the app shell (`app/(shell)/quiz/`):

- `/quiz`, the quiz home: `QuizRoute` → `launcher/QuizLauncher`. Start a quiz (subject, style,
  length), "Due for review", mastery, the concept map, past quizzes, and one Advanced panel (pick
  concepts and files, or copy an exam's format). "Question mix" is labelled "Style" on the page.
- `/quiz/session/{id}`, one session: `QuizSessionRoute` → `QuizV2Root` → `QuizV2Screen`, whose
  states are `opening | loading | session | summary | error` (`data-screen`).

`types/` holds the renderers for the 26 types under one contract (`types/contract.ts`):

```ts
interface TypeProps { payload; draft: Draft; onDraft(value): void;
  locked?: boolean; result?: { outcome; parts?; key? } | null; onAsk? };
// plus a per-type "answered" predicate, which drives the Check button
```

State machine in `lib/quizV2/machine.ts` (a reducer with selectors, no network and no timers).
Phases: `loading → building → answering ⇄ feedback → retry-wait → summary`, and `error`. `building`
and `retry-wait` end by themselves; neither is a screen the student confirms.

### 10.2 Look: the house design system

The quiz is one part of Sapling, not its own web app (owner decision, 2026-12-09). Its screens are
drawn with the app's components (`frontend/src/components/ui/`), at the app's sizes and tokens, in
the app's shell. The design handoff's pixel sizes are not a requirement and nothing measures them.
This reverses the earlier rule that the simulation wins on look, and the screenshot comparison
against the prototype that went with it is deleted (§12).

Two unit tests hold the rule: `components/quizV2/designContract.test.tsx` (the screens use the
shell and the house components, and the old full-viewport session markup is gone) and
`types/houseContract.test.tsx` (the 26 renderers).

### 10.3 The session screen

Every session state is drawn in one frame, `SessionLayout.tsx::QuizFrame`, inside the shell's
`<main>` with the side nav where it always is:

- **Top bar.** The house `TopBar`: "Quiz" over the quiz's title, then the keyboard-shortcuts
  button, then the one way out. While a session is live the exit opens the Leave dialog; once it
  is finished or failed it is a plain link back to where the student came from.
- **Column.** One centred column, 800px at most, shared by all five states, so the title, the exit
  and the column's edges do not move between them.
- **Question.** A progress line ("Question N of M", or "Retry N of M", over a thin bar) and the
  concept, then the question as one card: the prompt, the "How to answer" button and the type's
  renderer. The progress line stays put between questions and only the card slides.
- **Action bar.** Stuck to the bottom of the scrolling page, the same width as the column. The
  verdict on a marked answer stands directly above the action row, inside the same bar, so it is
  next to Continue however long the question is. The row reads left to right: "How sure?" (Unsure /
  Fairly sure / Certain, keys 1 to 3), then Hint and Skip, and the primary button (Check, then
  Continue) last.

The 26 renderers share one layout (`types/shared.tsx`): one root column (`TypeRoot`), two inner
containers (a quiet tint for material to read, an edged box for a region to act in), three kinds of
text, the house answer row for every list of options (`ChoiceGroup`), and one way to show the right
answer (`Reveal`). `types/tone.tsx` is the one verdict map: right, wrong and partly right are one
house colour each wherever they land, never colour alone, and only ever chosen from a graded
result. Dropdowns are the house `CustomSelect` (`compare` cells, the `calc` unit); there is no
native `<select>`.

**Summary.** A plain stack in the same column: the heading "Quiz complete"; one result line over
the answer squares (for example "9 correct · 1 partly · 2 missed", main round only; the retry
round's squares follow after a divider); two figures, hints used and questions skipped and returned
to; the mastery rows, before and after, when there are any; the hand-offs the server chose ("What
next");
and one primary, "Run it again". There is no time, no time chart, no "What you learned" list, no
percent score, no XP and no confetti.

### 10.4 Layout rules

- The page scrolls; nothing inside a question has its own scrollbar. The one exception is a long
  explanation in the verdict slot, which scrolls within the action bar.
- Passage: the source and its parts sit side by side where the card is wide enough and stack on a
  phone.
- The answer squares on the summary wrap.

---

## 11. Errors and edge cases

| case | behaviour |
|---|---|
| generation fails entirely | SSE `error` (`generation_failed`, retryable) → loading screen shows "Couldn't build your quiz" + Try again / Back; rate limit refunded (`refund_rate_limit`) |
| partial generation | serve what passed (≥ 3 items); the progress line shows the real count |
| < 3 items after top-up | `error` `not_enough_items` with "Try a different mix" |
| no material at all | allowed; every item labelled General practice |
| concept deleted mid-session | items keep a frozen concept name; mastery write skipped for that node |
| answer POST lost | client retries with the same `client_request_id`; server returns the stored result |
| double tab | both read the same session; answers idempotent; complete is claim-once (like `submit_quiz`'s claim) |
| grader slow | spinner on Check up to 8 s, then ungraded path |
| a request fails on the network | said once, above Check; the answer stays on screen and Check can be pressed again |
| account deletion | sessions/items/responses wiped and purged with the account |
| prompt injection in library text | `INJECTION_GUARD_PROMPT`, chunks quoted as data, verifier blind-solves |
| inappropriate generated content | `services/prompt_safety` checks + report button |

---

## 12. Tests

- **Unit:** each type's validator and grader (correct/partial/wrong/ungraded/garbage), number/unit
  parser, Kendall credit, sketch key points, retry picker, and the **response → Evidence mapping** for every type
  (channel, per-part `part_of`, `near`, help floor, recheck, exclusions, self-assessed = no evidence),
  asserted against `learning/bkt.py` outcomes (wrong lowers, strong-channel correct raises more, three
  strong unassisted observations reach mastered). The learning loop's own invariant suite
  (`tests/test_learning_loop_invariants.py`) must stay green, with the new modules added to its pure /
  single-writer lists.
- **Agents:** schema states test (like `tests/test_quiz_schema_states.py`) per batch schema; function
  handlers for all 26 types.
- **API:** every endpoint × success, 400, 404, 409 replay, 410, 422, 429.
- **Data:** wipe/bundle/purge coverage tests updated; RLS tests.
- **E2E (function mode):** full session through every type the planner can reach there (§6.6);
  retry round; resume after leave; ungraded path. Specs: `frontend/e2e/quiz-v2-types`, `-learning`,
  `-report`, `-a11y`, `-motion`, `-viewports`. There is no screenshot comparison against the
  prototype: `quiz-v2-design.spec.ts`, `e2e/support/designDiff.ts` and `e2e/design/` were deleted
  when the house design system became the authority for the look (§10.2).
- **Real-model harness:** `backend/scripts/quiz_v2_generate_all_types.py`. From `backend/`, with
  `ANTHROPIC_API_KEY` in `.env`: `venv/bin/python -m scripts.quiz_v2_generate_all_types`. It skips
  the planner and asks the real writer for one slot of each of the 26 types plus `mc.multi` and
  `sequence.rank` (and, as extras, the two calculation wordings, a second `data` slot and a
  generated `label` diagram), then runs the server's own gates, checks, one top-up and the
  deterministic graders on what came back. No database. `--types calc,steps,mc.multi` narrows it,
  `--fixtures` runs the same path with no model. Exit 0 when every required row has an item that
  passed checking and graded as expected, 1 when one does not, 2 when the run could not start.
  Besides the unit suite, this is the only place the four types function mode cannot plan are run.
- **Eval (live, manual gate):** 50 sessions across BIO/MATH/ENG/CS seed courses scored by a rubric
  (relevance to material, correctness, ambiguity, level) before rollout.

---

## 13. Observability

Events: `quiz_v2.session_created`, `.ready`, `.item_answered` (type, outcome, credit, grader, ms, hints,
wager), `.ungraded`, `.reported`, `.completed`, `.abandoned`; LLM usage via `record_agent_usage` with
`request_id` per session. Admin analytics gets per-type accuracy, drop rate, report rate.

---

## 14. Rollout and replacement

The goal is a **complete replacement**: when Phase 4 merges, no code path, route, table writer or test
of the old quiz remains, and every screen that used to open the old quiz opens the new one.

There is no flag and no staged rollout (owner decision, 2026-12-08, which withdrew the `quiz_v2`
per-user flag): merging the Phases 2–3 PR makes quiz v2 the quiz at `/quiz` for everyone, so its
lanes pass before that merge. The §21.4 gate belongs to the learning-system connection (#1015);
PR #985 writes no evidence. Phase 4 (a separate PR) then performs the §18 checklist,
deletes the old code and archives the old tables, and a final migration drops the archived tables
after 90 days. `docs/design/quiz-v2-rollout.md` is the runbook.

## 15. Owner decisions (all resolved, 2026-12-03)

1. **Channels:** existing channels only (`tf` → `mc`, structured types → `mc_reasoned`).
2. **Label diagrams:** always a verified generated diagram; a curated template supplies the parts (§4.16).
3. **Dictation:** browser speech only.
4. **Models:** Haiku 5.5 for all quiz_v2 slots, including "Best for next exam".
5. **Amendments:** the owner approves them; each §19.4 row is an A-row "approved by owner".
6. **XP:** none. The quiz shows the mastery change per answer and awards no XP (§9.4; the
   2026-12-03 "XP = mastery" decision was withdrawn by the owner).
7. **Phase 4:** separate PR after 100% rollout.
8. **PR #846 migration:** check before Phase 4 (§22).

New questions found during implementation are added here as they are answered by the owner.

### Decided by Claude Code during implementation (pending owner review)

9. **`returning` is a reserved word in Postgres**, so `quiz_v2_items` names that column
   `is_returning`, matching its neighbour `is_prereq_warmup`. §3.2's table still reads `returning`;
   the column is `is_returning`.
10. **Rollups (§8.6) live in `services/quiz_v2/rollups.py`, not in `learning/`.** A rollup is a mean
    of numbers `shown_mastery` and `fsrs` already decided, over a scope the Study hub already knows:
    no new writer, no new belief arithmetic, so it is not a §19.4 learning-system change.
11. **The `ws` npm advisory (GHSA-37g9-w4hg-h9qr) is left alone.** `npm audit` fails the Security
    workflow on a high-severity transitive production dep. It is inherited: this branch's
    `frontend/package.json` and `frontend/package-lock.json` are byte-identical to its base
    (`feat/learning-loop-reland`), whose own Security runs fail the same way. Bumping a transitive
    dependency inside a quiz PR is a scope the owner should choose, and `npm audit fix` on a
    transitive dep can cascade through the lockfile; it is recorded as an inherited baseline failure
    in the PR body instead.
12. **§19.4 Q8 (remove `exam_twin`) is deferred to Phase 4.** Q8 removes a mode of the OLD quiz,
    which is the live one while `quiz_v2` ships off. Doing it in this PR would change what today's
    students see with both flags off, which the handoff's hard rules forbid; §14 puts the old quiz's
    removal in Phase 4, and Q8 belongs with it. The A-row is not written yet for the same reason: an
    amendment is a statement about what the system DOES. Everything Q8 needs is already true —
    `learning/quiz_session_mode.py` is untouched, and quiz v2 has no session mode at all, so it is
    practice-only by construction rather than by deletion.
13. **The design handoff's `data-key` is allowlisted in `.gitleaks.toml`.** Every exported reference
    page carries one UUID that its local open-from-disk runtime uses to find the matching bundle; it
    authenticates nothing. The entry is scoped to that directory AND to that exact value, so a real
    key pasted into one of those pages is still caught. gitleaks scans full history, so an allowlist
    was the only fix available without rewriting history.
14. **The static seed writes quiz v2 state only for an account with `quiz_v2` on** (2026-12-06).
    *No longer true: the flag was withdrawn on 2026-12-08, and the seeder now writes quiz v2 rows
    for any account whose pack course declares them (`account_seed/quiz_v2_rows.py`). The
    `learner_state` caveat below still holds.*
    The brief asks for a seed pack for "test and review accounts only", and nothing enforced that:
    `POST /api/admin/accounts/{id}/seed` runs on every environment against any account.
    `seeder.seed_account` now reads the per-user flag; with it off the seed is exactly what it was.
    The reason it matters beyond tidiness: to make a concept DUE the seed has to write
    `learner_state` rows itself, with a backdated last review. Nothing else outside the evidence
    transaction writes that table, and these rows have no evidence-journal rows behind them, so an
    evidence replay would not reproduce them. That is acceptable for an account a reviewer opted in
    and is re-seeded at will; it is not for a real student. Consequence for reviewers: switch
    `quiz_v2` on for the account BEFORE seeding it. The alternative (a dedicated `review_account`
    flag) was not taken because it adds a flag for one caller.
15. **Generation is create-first and per-question** (2026-12-06; design handoff §10.2, §10.3,
    takeover §5c). §6.1 and §7 above are rewritten to match. Four choices inside it are mine:
    - *The background work is a task in the API process, not a `jobs` row.* The queue only runs
      with the `jobs_queue` flag on and a worker deployed, and a quiz that waits for a worker
      nobody started is worse than one tied to its replica. What a restart costs is covered: the
      generation stamps its row every 15 s, and a reader that finds it quiet for two minutes
      marks it failed (retryable). Moving it onto the queue later changes `wire._launch` only.
    - *The events stream is read from the database by polling* (every 0.5 s while a generation
      runs), not pushed from the generating process, so a reload, a second tab and another
      replica all see the same thing.
    - *A question's position is its plan slot.* A slot nothing passed for is a gap in the
      numbers, not a renumbering; a skipped question returns past every planned slot.
    - *The minimum to serve is the handoff's `max(3, 0.6 × requested)`* after the one rewrite
      round, **but a student who has already started is never failed**: they keep the questions
      they have and the session is served short.
    The writer's three hints are now stored with each question (they were dropped before the
    store, so Hint answered "not available" on every generated item).

16. **Try again after a partly right answer; the answer is held back until the last attempt;
    "Skip anytime"** (2026-12-06; design handoff §1.4, §6.1, §6.2, §6.5). Decided by Claude Code
    during the takeover, pending owner review.
    - §5.1 and §9.2 allowed a second attempt after a WRONG answer only, because a partial answer's
      feedback says which parts were right and resubmitting against it turns the feedback into the
      answer. The handoff gives a partly right first attempt a second one too ("Almost there ·
      Attempt 1 of 2"). Both hold once the cause is removed: a first attempt that can be tried
      again is answered with the verdict and the credit ONLY. The key, the explanation, the
      per-part marks with their expected values and the named misconception are left out of the
      response body, not merely off the screen. They were all in it before, for a wrong first
      attempt as well, which contradicted invariant 6 for anyone who opened the network tab. The
      stored row keeps the whole feedback; the final attempt and the summary show it.
    - Evidence is unchanged: the first attempt is still evidence and the second is still a
      same-session recheck (§8.2). What changed is the announcement. The first attempt's
      mastery movement is not shown; the final attempt shows the concept's mastery from where
      it stood before the first attempt (handoff §6.1).
    - "Skip anytime" is the student's own setting (`user_settings.quiz_skip_anytime`, default
      off; `GET`/`PATCH /api/quiz/v2/prefs`; Settings → Quiz → "Hints and skip"). A column on
      `user_settings` and not a flag, because it is a preference every student has, not a gate.
      The skip endpoint reads it when Skip is pressed, so the lock is the server's.
    - A skipped question is moved to the end of the client's list as well as the server's. It
      used to be passed over and never asked again.

17. **Retry spares are written per miss, not with the main batch** (2026-12-06; §9.3, design
    handoff §6.7, §10.3). Decided by Claude Code during the takeover, pending owner review.
    - §9.3 had the spares written alongside the main batch. Generation moved to one question at
      a time (handoff §10.3) and the spares did not move with it: nothing wrote any, so the retry
      round was always empty and every miss went to Quick Reviews.
    - A final wrong answer in the main round now starts ONE spare for that question, in the
      background, written, gated and checked like any other item (`services/quiz_v2/spares.py`).
      The retry request writes whatever is still missing and waits at most 20 seconds; a miss
      with no spare by then goes to Quick Reviews, as every miss did before. Writing a spare for
      every question up front would double the writer's cost for the questions nobody misses.
    - A `label` question has no spare: its diagram is drawn and verified by its own stage. It
      goes to Quick Reviews.
    - A spare takes its original's position plus 10,000, so the two can be matched and no
      main-round or returning position can collide with it. The retry round's answers are
      recorded on the spare's row; completion and a finished session's read list them on the
      question they fixed, which is what the summary counts as "fixed on retry".
    - Items now store the difficulty their slot was planned at (they were all stored `medium`),
      because the retry round matches on it.
    - The retry response gains `missed` (the questions the round fixes, each with its concept,
      prompt, type and why it was picked: `sure` for a Fairly sure or Certain wager, `weak` for a
      concept under 30% shown mastery) and `more_saved` (questions, where
      `saved_to_quick_review` counts concepts).

18. **The Study hub's progress update reads a snapshot** (2026-12-06; design handoff §8.6).
    Decided by Claude Code during the takeover, pending owner review.
    - `GET /sessions/{id}/hub-delta` answers the session as a Recent activity row, each practised
      concept `before` and `after`, today's minutes `before` and `after`, and `reviews_added`.
      404 unless the session is the student's and completed.
    - `before` is the plan's recorded starting mastery. `after` is read once, when the quiz ends,
      and kept on the session (`hub_delta_json`: concept ids and numbers, no text). Read live it
      would drift with decay and with the next quiz, and a link opened later would animate a
      change this quiz did not make. A session from before the snapshot is answered from its
      plan against mastery now.
    - `hub_seen_at` is stamped by `POST .../hub-delta/seen`; the hub then draws the end state.
    - Finished quiz v2 sessions now count as quiz time in the daily minutes
      (`services/study/daily.py`), by their own stopwatch when it ran. They were not counted, so
      a quiz v2 session never moved the daily goal. That one read degrades on failure.
    - Not served, and so not in the update: week-goal days, readiness, tier legend counts, the
      next Up next card, decay since the last visit.

19. **Stale tabs and drafts** (2026-12-06; design handoff §3.6, §6.9, §9.2, §10.2). Decided by
    Claude Code during the takeover, pending owner review.
    - `quiz_v2_sessions.version` counts the answers and skips a session has taken. Answer and
      skip responses carry it; a write that sends an older number is refused with 409
      `QUIZ_V2_STALE` before anything is graded. A write that sends none is not checked, so an
      older client keeps working.
    - The check-then-count is two statements, not one transaction. Two writes inside the same
      few milliseconds can both pass; the duplicate-answer guard (`client_request_id`, the
      attempt rule) still refuses the second answer to one question. The version exists to
      tell a second tab it is stale, not to serialise writes.
    - `PATCH /sessions/{id}/progress` keeps one draft per session, for the current question
      (`draft_json`, encrypted and bound to the session row). It is restored only on the
      question it names, while that question is unanswered, and cleared at completion. Saving
      a draft does not move `version`.
    - Hints already shown are not restored on a refresh yet; the wager and the draft are.

20. **What the first real-model run of the writer changed** (2026-12-07; §6.4, §6.5, §16.3).
    Decided by Claude Code during the takeover, pending owner review. One slot of every type
    (bar `label`) was written by the real writer model from two concepts' passages and run
    through the server's own checks. Nothing was stored.
    - The writer's schema called `slot` a 0-based index while the brief numbers a slot by its
      plan position. The model answered 0 to 3 for slots 1 to 4 and the whole batch failed the
      type check: the first batch of a session was dropped, silently. The schema now asks for
      the SLOT number back unchanged, and the server reads a batch's numbers three ways (as
      given, as an index, one less) and takes the one that fits the most types.
    - §6.5's arithmetic check stripped words as units, so "square root of 0.09 = 0.3" was read
      as "0.09 = 0.3" and a correct item was dropped. A side that names an operation in words,
      or carries a percent sign, is now left unchecked rather than disproved.
    - §16.3's relevance is read off the passages an item was written from. A catalog or
      general item has none and was scored 0, which is the wrong question's score: a
      `remember` item could never reach the 0.45 floor, and a student past two-thirds mastery
      with no uploads had every question dropped. Unmeasured relevance now scores 0.5, the
      same neutral value an unknown `objective` gets. General still ranks below material
      through `grounding`.
    - A passage's 150 to 400 words is checked in code, so the shape handed to the writer never
      said it, and the model wrote 95. A type can now state such a rule beside its shape
      (`WRITER_RULES`).
    - After these, 25 of 25 types came back written and servable in one run (about 45 seconds
      for seven batches).
    - Written answers were never graded. The request handed to the rubric grader read a
      rubric line's sentence from `text` (the types call it `criterion`) and had nothing for
      the types with no rubric lines, so explain, scenario, dialogue, a flaw's fix, a case
      study's written part and a near-miss blank were all answered "we couldn't check this
      one" with no grader call. Each type's pending part is now read by its own function
      (`grading/ai.py::request_for`). A part with a right answer and no rubric lines is
      graded on one stand-in criterion against that part's reference answer and accepted
      phrasings; a written part left empty is wrong without a call.
    - **Open, for the owner:** §5.4's 8 second grader limit is close to what the real grader
      takes on a correct answer. Eighteen correct answers, limit lifted: median 5.4 s, 90th
      percentile 7.2 s, longest 7.3 s, with dialogue and case at 6.4 to 7.3 s every time. In
      the runs before that, one correct dialogue answer hit the 8 s limit and was left
      unchecked, and a short answer took 7.8 s. A wrong answer comes back in 1 to 2 s, so the
      limit falls almost only on right answers. The limit was left at 8 s.
    - The grader does not always give its own model answer full marks: across those runs a
      scenario's model answer scored 0.8 twice and a flaw's fix was rejected once.

    - **The item gates dropped most sound questions.** Gating the same twenty-five with the
      real checker: 1 verified, 9 practice, 15 dropped. Three causes, all fixed:
      both checks were handed `payload.prompt` alone, which for most types is the instruction
      and not the question, so the concept check named no concept (a drop); the blind solve
      was asked about every type with nothing but that prompt, answered "unsolved", and
      unsolved was read as grounds to drop because the item cited material, although the
      quiz's solve is never handed that material; and a solved answer was compared to the key
      by exact string equality. The checks now read the whole question
      (`gating.reads`, never the explanation, the concept tag or the source). The solve is
      asked only where its answer can be compared: `mc`, `tf` (as A True / B False),
      `predict`, a one-question `data` (a letter) and `calc` (a number within the key's
      tolerance). After the fix, twice: 5 verified, 18 or 19 practice, 1 or 2 dropped, the
      drops being a sort and a position question that had drifted off their concept.
    - **Open, for the owner:** an item is evidence only when the gates verify it (A145), and
      the blind solve can verify five types (six with `label`, which has its own solve).
      Every other type is served as practice: answering it moves no mastery.
      That is the rule as written in `gating.py` before this work ("anything else returns
      None rather than being guessed at"), but it had never run against a real checker, and
      it means a real session of mixed types moves mastery on a minority of its questions.
      Widening it needs a way to compare a blind solve with a rubric, an ordering or a
      matching, which is a decision about what counts as verified.

21. **The dialogue type's classmate** (2026-12-07; §4.15, design handoff §9.1). Decided by
    Claude Code during the takeover, pending owner review.
    - The classmate never replied: the server's reply was a stub that returned nothing and the
      client never asked for one. It is now its own agent on the `quiz_v2_dialogue` slot
      (Haiku, low effort, 20 s), one reply per student turn.
    - It is given who it is, its opening line and the belief it wrongly holds (the key's
      `held_belief`, per the handoff's "seeded with the question's misconception"). It is
      never given the model answer or the rubric. Everything the student typed reaches it
      inside the untrusted envelope, earlier turns included, since they come back from the
      browser.
    - The reply is checked against the model answer with the loop's leak detector at its
      strictest rung. A reply that gives the answer away, or comes back empty, is replaced
      by "I'm still not sure I follow. Can you explain it another way?". A provider failure
      is an empty reply: the student's turn stands and they can still answer.
    - The six-turn limit is now the server's. It counted turns off the stored answer, which
      holds none until the question is over; it counts the recorded `dialogue_turn` events.
    - The student's line goes into the answer when it is sent, so Check is available while
      the classmate is typing. The handoff holds Check until the classmate has finished.
      Holding it would need a field in the draft the server's answer model refuses.
    - Against the real model: it asked a question back after a partial explanation, stayed
      confused when asked for the answer, ignored an instruction to drop the role, said it
      made sense after a complete explanation, and replied in 1 to 2 seconds.

22. **The rerank, and why no question was ever written from a student's files**
    (2026-12-07; §6.2). Decided by Claude Code during the takeover, pending owner review.
    - §6.2 step 2 was never wired. The slot and its scripted handler existed, but no agent
      and no call: every retrieved passage kept the default `partial`, a concept needs two
      `high` passages to be `material`, and so every question was general or catalog
      practice whatever the student had uploaded. The lanes could not show it: in function
      mode embeddings are off, so retrieval returns nothing either way.
    - It is now `agents/quiz_v2_relevance.py`, called from `wire._ground` between the
      retrieval and the source decision. Verdicts are numbered, so a list that comes back
      short or reordered still names its passages; a passage the model skipped, and every
      passage when the call fails, stays `partial`.
    - **One call per concept, not one per session** as §6.2 says. A session is up to eight
      passages for each of up to twenty concepts, and one answer list that long is where a
      model loses track of which verdict is whose. The calls are small and run side by
      side, and one that fails costs one concept its material and not the whole session.
    - The quiz now composes the shared retrieval itself (`wire._retrieve_sync`), where it
      borrowed the old quiz's `_course_material`. That read returns five passages, not the
      eight §6.2 asks for, and drops each passage's similarity, which is the `relevance`
      part of usefulness (§16.3): a material question would have scored 0 there.
    - Against the real model, three runs over seven hand-written passages for one concept:
      the three that teach it `high`, a week outline, an office-hours notice and a passage
      on another concept `off`, a neighbouring idea `partial`, in 1 to 2 seconds.
    - **Not verified:** the retrieval itself. The embeddings key has no credit, so no real
      passage has been retrieved and no session has been written from real material.
    - **Open:** a `material` item's citation carries its chunk ids only. The retrieval
      returns no document id, title or page, so the chip cannot say "Lecture 7, slide 5"
      (§6.2 step 4). Filling it needs a read by chunk id, and a decision on whether a
      classmate's shared file is named to the student who was served from it.

23. **The material profiler and the paper reader, against the real model** (2026-12-07;
    §16.1, §6.8). Decided by Claude Code during the takeover, pending owner review.
    - The profiler (`quiz_v2_profile`) needed nothing: a passage of ordered stages came back
      `process`, a worked example `quantity` and `example` on the right concept, and an
      office-hours notice with no affordance, each in 1 to 2 seconds.
    - The paper reader (`quiz_v2_blueprint`) read a five-question exam and got three things
      wrong, all from what it was told. It was told four type keys and so used four: a
      true-or-false question was `mc` and a put-in-order question `steps`. It is now told
      the thirteen ways a paper is set (`PAPER_TYPES`). It left out every mark although one
      was printed beside each question; the field now says what a printed mark looks like.
      It named concepts in its own words, and a row is tied to the graph by exact name, so
      no row had a concept; it is now shown the course's concept names and asked to copy
      one when it fits.
    - About one read in eight came back broken: the paper as a single question, the rest of
      the output written inside its summary. That read passes the schema. It is now
      detected (`looks_broken`) and the document read once more; a document that is broken
      twice is skipped, as an unreadable one already was.
    - The document reached the reader unquoted. It is a student's upload and now goes in
      the untrusted envelope like every other, cut at 60,000 characters.
    - A question's origin was numbered across the whole set, so the first question on a
      second file read "Homework 3, Q6". It is numbered within its own paper.
    - After the changes, twelve reads of the same exam: every type, mark and concept name
      right, 2 to 3 seconds each.
    - Twins of those five rows, written by the real writer: all five written in their
      paper's type and all five passed the checks. The calculation came back with new
      numbers (2,000 beetles and 320 became 400 and 64). The two recall questions came back
      as the same fact reworded, because a one-fact question has nothing else to vary and
      its summary names the fact. **Open:** whether a recall question's twin should move to
      a neighbouring fact of the same concept.

---

## 16. Material requirements per type, and how usefulness is judged

The student picks question types; the AI decides **what content each type is built from** and
**whether that content is worth asking about**. A type is only served when the material can support
a question that tests something the student needs. Otherwise it is substituted and the preview says so.

### 16.1 Material profiling (once per document, not per quiz)

At index time a job `quiz_v2.profile_chunk` (slot `quiz_v2_profile`, Haiku, low effort) reads each
`course_chunks` row and stores `chunk_profiles` (plaintext enums + counts; any text excerpt encrypted):

| affordance | what is extracted | example |
|---|---|---|
| `definition` | term → meaning | "Haploid: one set of chromosomes" |
| `process` | ordered stages (≥ 3) | prophase → metaphase → anaphase → telophase |
| `quantity` | formula, variables, units, worked numbers | DNA mass halves each division |
| `dataset` | table/figure values with labels and units | % of cells per stage, control vs drug |
| `experiment` | question, variables, control, result | drug X blocks anaphase |
| `argument` | claim + evidence + limitation (prose ≥ 150 words) | study abstract, primary source |
| `comparison` | two entities × shared attributes (≥ 3) | mitosis vs meiosis |
| `structure` | named parts of a system + diagram tag | chromosome: centromere, chromatid |
| `category` | ≥ 2 groups with members | meiosis-only vs mitosis-only features |
| `cause_effect` | mechanism links | pairing → crossing over → variation |
| `misconception` | a stated or implied common error | "sister chromatids separate in meiosis I" |
| `example` | concrete case that can be transferred | trisomy 21 |

Each affordance carries `concept_ids` (matched to graph nodes), `section`, `locator`, `level` (intro /
core / advanced). Profiles are refreshed when a document is re-indexed. Library-less courses have none.

### 16.2 What each type needs

"Material" = at least one profiled affordance on the item's concept (and focus section if chosen).
"General ok" = the type may be generated from model knowledge when the library lacks it.

| type | needs (any one row satisfies) | general ok | never serve when |
|---|---|---|---|
| mc, tf | definition, cause_effect, misconception, quantity | yes | — |
| fill | definition or process with key terms | yes | the missing word is trivial (article, unit only) |
| short | definition / cause_effect with a precise answer | yes | answer has many acceptable phrasings without a rubric |
| build | a definition or principle expressible as 4–8 blocks | yes | — |
| data | dataset, or quantity that can produce a realistic dataset | yes (synthetic data, labelled "Example data") | concept has no measurable variable |
| passage | argument (prose ≥ 150 words) | humanities/social sciences, or written-for-practice passage clearly labelled | the passage would only restate a definition |
| design | experiment, or cause_effect with a testable variable | yes | concept is purely definitional/historical |
| scenario | cause_effect or process that transfers to a new case | yes | — |
| why | cause_effect, misconception (answer + reason pair) | yes | — |
| case | example + ≥ 2 linked sub-questions | yes | — |
| explain | cause_effect, process, argument | yes | — |
| connect | ≥ 4 definition or cause_effect pairs | yes | pairs are synonyms of each other |
| compare | comparison (2 entities × ≥ 3 attributes) | yes | only one entity exists in the course |
| flaw | process or quantity with ≥ 3 steps, or argument | yes | — |
| dialogue | misconception (+ cause_effect to correct it) | yes | max 1 per session |
| label | structure with nameable parts (anatomy, apparatus, circuit, map, cycle, axes) | yes: a verified generated diagram, guided by a curated part list where one matches (§4.16) | no visual structure (pure definitions, dates); verification fails twice |
| sequence | process (≥ 3 ordered stages) or an ordinal ranking (rank variant) | yes | order is arbitrary |
| sketch | quantity that changes over a process/time | yes | no graphable variable |
| sort | category (≥ 2 groups, ≥ 6 items) | yes | — |
| highlight | argument or process text where specific sentences answer the prompt | material only | no source text |
| position | ordinal or continuous property across ≥ 3 items | yes | — |
| calc | quantity with a formula and units | yes (course must be quantitative) | non-quantitative course |
| steps | quantity needing ≥ 2 dependent steps | yes (quantitative courses) | single-step arithmetic |
| manip | quantity/process with a parameter that changes an outcome | yes | — |
| predict | cause_effect with a discrete outcome | yes | — |

### 16.3 Usefulness score (every item, before it is served)

After writing (§6.4) and checking (§6.5), each item gets a usefulness score `U ∈ [0, 1]`:

```
U = 0.30·relevance + 0.20·objective + 0.15·level + 0.15·need + 0.10·novelty + 0.10·grounding
```

| component | how it is computed |
|---|---|
| relevance | embedding similarity of the item (prompt + key) to the selected concept + focus section, rescaled; verifier must agree the item is about that concept |
| objective | overlap with syllabus learning objectives / exam coverage (Study hub exam tags, past-exam blueprints); 0.5 when unknown |
| level | Bloom level from the writer (`remember` 0.3, `understand` 0.6, `apply/analyze` 1.0, `evaluate/create` 0.9); exam presets need ≥ 0.6 average |
| need | how much the student needs this: `1 − mastery`, + stale bonus, + misconception match |
| novelty | 1 − max similarity to items the student saw in the last 30 days (`question_hash` + embedding) |
| grounding | material = 1.0, catalog = 0.7, general = 0.5 (general is allowed, just ranked lower when material exists) |

Rules: `U < 0.45` → dropped and regenerated once; the session keeps the highest-`U` items when there
are more than needed; the session average must be ≥ 0.6 or the planner relaxes type fit and retries.
`U` and its parts are stored on `quiz_items.generation_meta` for analytics and the "Why this question?"
popover (§16.5).

### 16.4 How the student's choices steer content

- **Concepts and focus sections** are hard constraints: every item's primary concept is one of them
  (prereq warm-ups excepted, labelled "Warm-up").
- **Types** are hard constraints on the *set*: the planner never adds an unselected type. When a
  selected type has no supporting material and is not "general ok", it is substituted by the closest
  selected type and the preview lists it: "Label isn't available for these concepts, so we used
  Sequence instead."
- **Preset "Best for next exam"** reads past-exam blueprints (§6.8) and the syllabus to weight types
  and topics the way the exam does; without them it falls back to Exam-style weights and says so.
- **Practice from your files** forces `material` source and twin structure.
- **Length** scales items, never lowers `U` thresholds.
- **Learned preferences** (§6.3) only reorder within the selected set.

### 16.5 Telling the student where a question came from

Every item shows a source chip, and a "Why this question?" popover on the feedback card:

- **From your materials** — "Lecture 7, slide 5" (opens the document at that locator). Shown when the
  item was built from profiled library chunks.
- **From your syllabus** — catalog/syllabus text only.
- **General practice · AI-optimised** — no relevant library material; written from course-level
  knowledge and checked by the verifier. Passages written this way say "Written for practice".
- **Twin of …** — Practice from your files.
- Popover: the concept, why it was chosen (weak / stale / on Midterm 2 / you missed this before), and
  the source excerpt when there is one.

---

## 17. Student scenarios (all must work)

| scenario | expected behaviour |
|---|---|
| New course, empty library | General practice for every item, labelled; Setup shows "Add lecture notes for questions from your own materials". |
| Library has slides for some concepts only | Mixed sources per item, each labelled correctly. |
| Only a syllabus uploaded | `catalog` items; objectives drive relevance. |
| Student picks only Calculate in a history course | Calculate unavailable (non-quantitative) → substituted by the closest selected type; if none, preview explains and offers Setup. |
| Student picks only Label | Every diagram is generated and verified, one per concept; a slot that can't be drawn or verified takes the same substitution path, and with no other type chosen a single-concept quiz falls below the floor and says so. Never a broken, blank or unverified diagram. |
| One concept from the Study page, Quick length | 5 items on that concept (+ ≤ 1 warm-up), default preset, preview first. |
| Many concepts (10+) | Each gets ≥ 1 item up to the length; Deep recommended in Setup. |
| Focus on one section | Items limited to that section's chunks; general items still stay in the section's scope. |
| Concept already fully mastered | Allowed; harder items; mastery can still drop. |
| Student answers nonsense / blank | Check disabled until answered; nonsense graded wrong, never ungraded. |
| Student pastes a huge text | Clipped at 2,000 chars with a counter. |
| Student skips everything | Returning copies at the end; never answered = skipped; small negative evidence. |
| Student leaves mid-quiz, comes back days later | Resume card; decay not applied mid-session. |
| Student retakes the same concept right away | Repetition guard gives new items; mastery gain smaller (η on low N, same E). |
| Wrong answer key reported | Item excluded from mastery, counted for analytics, regenerated from then on. |
| AI grader down | "Couldn't check" path; self-assess; background regrade. |
| Provider fully down at generation | Error screen with retry; nothing charged. |
| Two devices at once | Idempotent answers; one completion. |
| Screen reader / keyboard only | Every type operable by keyboard (drag types have arrow/move buttons), labels on every control. |
| Different languages in materials | Items in the material's language; UI chrome stays English. |
| Very long or math-heavy material | Chunks capped per item; LaTeX rendered with KaTeX in prompts/options. |

---

## 18. Replacement checklist (Phase 4)

Every place that depends on the old quiz today (`grep` at 2026-12-03), and what it becomes:

| file | change |
|---|---|
| `backend/routes/quiz.py`, `backend/services/quiz/**`, `backend/services/quiz_*.py` aliases, `backend/agents/quiz.py`, `backend/agents/quiz_planned.py`, `backend/agents/quiz_context.py` | deleted; shared helpers (grading normalisers, `identity.question_hash`, `repetition`, `algebra`, `limits`, `unmoved`, `interaction` sanitisers) moved into `services/quiz_v2/` first, in Phase 2 |
| learning-system quiz modules from PR #866: `services/quiz_learning.py`, `learning/quiz_plan.py`, `learning/quiz_gates.py`, `learning/quiz_evidence.py` | **kept** and extended (§19.1); their callers switch from the old routes to `services/quiz_v2/` |
| `learning/quiz_session_mode.py` (Exam Twin) | removed (§19.4 Q8) |
| `backend/agents/tools/quiz_history.py` | reads `quiz_sessions`/`quiz_item_responses` |
| `backend/main.py` | old router unmounted; `/api/quiz/v2` becomes `/api/quiz` with a 301 shim for one release |
| `backend/models/__init__.py` | old quiz bodies removed |
| `backend/routes/notes.py` (`generate-quiz` action) | creates a v2 session from the note's concepts with `entry='notes'` and source = that note |
| `backend/routes/gamification.py`, `services/gamification_service.py`, `services/achievement_service.py` | XP/achievements read v2 completions (quiz count, perfect sessions, streak) |
| `backend/services/study/daily.py` | study minutes from `quiz_sessions` elapsed time |
| `backend/services/study_guides/answers.py`, `services/tutor/course.py`, `services/tutor/run.py`, `services/tutor_sessions.py` | quiz-mistake reads move to `quiz_item_responses` |
| `backend/services/course_context_service.py`, `services/exam_proximity.py`, `services/prompt_dimensions.py`, `services/tool_signals.py`, `services/timestamps.py` | point at v2 tables/events |
| `backend/services/account_wipe.py`, `account_bundle.py`, `account_summary.py`, `account_seed/seeder.py`, `db/backfill_encryption.py`, `services/encryption.py` AADs | v2 tables only; old tables removed after archive |
| `backend/db/local_study_data/quizzes.py`, `seed_local_rich.py`, `seed_local_study.py`, `db/e2e_checks/quiz.py`, `e2e_oracles/gather.py`, `db/e2e_staging_http.py` | seeds and oracles produce/verify v2 sessions |
| `backend/scripts/bench_quiz_*.py`, `benchmark_quiz.py`, `llm_outage_drill.py`, `prune_junk_concepts.py` | rewritten for v2 or deleted |
| `backend/services/feature_flags.py` | `quiz_v2` removed; `hide_quiz`/nav entry unchanged |
| `frontend/src/app/(shell)/quiz/page.tsx` | renders the v2 root only |
| `frontend/src/components/quiz/**`, `frontend/src/lib/quiz/**` | deleted |
| `frontend/src/app/(shell)/notetaker/page.tsx` | note → quiz opens v2 Setup with the note's concepts |
| `frontend/src/components/dashboard/ConceptCard.tsx`, `TodayColumn.tsx`, `screens/Dashboard.tsx` | quiz links → v2 Setup / preview |
| `frontend/src/components/graph/concept/conceptModel.ts`, `useConceptActions.ts` | "Quiz this concept" → v2 Setup (`from=tree`) |
| `frontend/src/components/study/StudyHub.tsx`, `hubModel.ts`, `useStudyData.ts` | Up next → v2 preview; resume card from `/resume`; recent activity from v2 history |
| `frontend/src/components/screens/admin/AccountToolsDialog.tsx` | v2 counts |
| tests: `backend/tests/test_quiz*`, `frontend/e2e/quiz*.spec.ts`, `lib/quiz/*.test.ts` | replaced by the v2 suites; the `#393` journey is retired with a note |

Done means: the learning-loop invariant suite passes unchanged except for the §19.4 amendments, and `grep -rn "quiz_attempts\|services/quiz/\|components/quiz/\|lib/quiz/" backend frontend/src`
returns only archived migrations, and the full CI suite plus the v2 E2E journeys pass.

---

## 19. Integration with the AI learning system (PR #866)

PR #866 already made the old quiz a client of the learner model (A143–A147: concept plan, planned
questions, item gates, misconceptions, results routing; W7.x: focus shell, interaction kit stubs,
skill chip, meta chips, handoffs). v2 **keeps every one of those seams and widens them**: the old quiz
UI and one-format generation are replaced; the learning modules it calls are reused and extended.

### 19.1 What v2 reuses as-is

| learning-system piece | file | v2 use |
|---|---|---|
| Concept ranking | `learning/quiz_plan.py::rank_concepts` | Setup's suggestions and order: FSRS-due first, then open misconceptions, then the ready fringe. No second ranking anywhere. |
| Question specs | `services/quiz_learning.py::generation_plan`, `quiz_plan.question_specs` | Per-item difficulty from the decayed band and at most one misconception target per item; v2 adds the **type** to each spec (§6.3). |
| Item gates | `learning/quiz_gates.py`, slot `quiz_check` (independent of the writer) | Concept check + blind key solve on every item; verdicts `verified` / `practice` / `dropped` exactly as A145. Replaces the generic verifier as §6.5 step 3. |
| Lint | `learning/item_lint.py`, `learning/quiz_evidence.py` | Evidence-excluding flags (correct option longest, duplicates, negative stem, …) on every choice-based item. |
| Single writer | `services/graph_service.py::apply_graph_update`, `learning/evidence_transaction.py` | All quiz evidence, one transaction per commit with an operation receipt. |
| Help floor | `learning/help_ledger.py` | Quiz hints recorded as served rungs; grades carry the floor. |
| Farm guard | A94 / A100 | A concept already quizzed into evidence in the last 24 h is scored but not re-counted. |
| Misconceptions | `learning/misconceptions.py` | Record on "Sure" wrong, resolve on clean correct (A146). |
| Grader | `agents/grader.py` (+ second opinion), `learning/grade_checkpoint.py` | AI-graded types use the loop's grader and its crash-safe checkpoint instead of a new grader agent; v2 supplies the rubric. Replaces my §5.3 agent. |
| Answer guard / leak | `learning/answer_guard.py`, `learning/leak.py` | Dialogue persona and hint text are leak-checked against the item's key before they are shown. |
| Surfaces / isomorphs | `learning/surface.py` | Every item gets a representation + scenario; pickers prefer unfamiliar surfaces; retry isomorphs (§8.2). |
| Calibration | `learning/calibration.py` | Stated confidence vs correctness per channel (admin KPI) now covers every v2 type. |
| Item stats | `learning/item_stats.py` | p-value and discrimination per quiz type feed the usefulness score's prior and staff flags. |
| Budget | `services/ai_budget.py::check` | Before every generation, grading and profiling call (loop invariant 10). |
| Results routing | A147 `results_block`, `services/quiz/unmoved.py` | Summary's mastery bars = the skill meters that moved; "why unchanged" reasons; next step. |
| Handoffs | `frontend/src/lib/learningHandoffs.ts` | Every exit uses the shared copy and builders (Due on Study, Continue in Tutor, See on your map, Quiz this concept). |
| Skill / meta chips | `lib/quiz/skillChip.ts`, `w7-meta-chips.md` | Bloom chip and Returning / exam-distance pips extended to all 26 types. |
| Interaction kit | `services/quiz/interaction.py` | Its 12 sanitised kinds become the first v2 type modules; the `short_answer` wire workaround is retired. |

### 19.2 What the quiz gives the learning system (new)

1. **Many more, richer observations.** Today the quiz writes only `mc`. v2 writes strong observations
   (`mc_reasoned` for the structured and reasoned types, `free_response`) from 26 formats, so concepts can actually reach
   *mastered* (three strong unassisted observations) from quiz practice, and BKT sees transfer
   (`scenario`, `case`, `design`) instead of recognition only.
2. **Misconception discovery at scale.** Every tagged distractor, failed rubric criterion and AI-grader
   note is a candidate key. Confident errors open misconceptions the Tutor's next session confronts
   (`MISCONCEPTION_CONFRONT_MIN_RUNG`), so a quiz mistake changes what the tutor teaches tomorrow.
3. **Format profile for the planner.** Per student, per type: first-unassisted accuracy and calibration
   (§19.5). The loop's `practice_formats` choice and the learner brief read it ("strong at recall, weak
   at transfer: prefer teachback"), and the quiz's own planner reads it back.
4. **Reasons as diagnosis.** The "Because…" half of `why`, the fix in `flaw` and the dialogue transcript
   are stored like W2.3 reason-before-submit (encrypted, never evidence) and feed the brief's
   description of how the student reasons, not just whether they were right.
5. **Review queue feed.** Missed concepts become FSRS-due through their evidence; the retry intro and the
   summary send the student to **Due on Study** instead of keeping a separate quiz list.
6. **Item-economy signals.** Reports go through `learning/item_reports.py` (two reporters → quarantine);
   high-usefulness, verified, low-report quiz items can be **proposed** to staff as check-item seeds
   for the concept's bank (new surfaces for `varied_isomorphs`), never auto-promoted (A145: the quiz
   serves no check item; the bank stays curated).
7. **Better library understanding for everyone.** `chunk_profiles` (§16.1) are a shared asset: check-item
   drafting uses the same affordances to pick passages, and the ladder's H2 "point at the passage"
   picks the chunk whose affordance matches the item, not just the nearest embedding.

### 19.3 What the learning system gives the quiz (new)

1. **In-session adaptivity.** After each graded answer the session reads the concept's updated
   `p_known` and the loop's band controller (`policy.band_verdict`) and swaps the next planned item for
   an easier or harder spare on the same concept, keeping success inside `PRACTICE_TARGET_LO..HI`
   (0.65–0.85): desirable difficulty, not a fixed list.
2. **Hints that are real teaching.** Hint 1 = H1 focus question, hint 2 = H2 the cited passage
   (deterministic content from the item's `source_json.chunk_ids`), hint 3 = H3 leading question, each
   leak-checked. The quiz finally gets the ladder W7.5 deferred, without a loop session: a quiz-scoped
   leak-checked hint endpoint (`POST /items/{id}/hint`) that calls `ladder.deterministic_content` and the
   H1/H3 prompts with the item as context.
3. **Prerequisite repair.** If the planner sees wheelspin signals (`policy.wheelspin`) or a wrong answer
   whose propagation lands on a non-proficient prerequisite, the next item becomes a warm-up on that
   prerequisite ("Warm-up: Mitosis") instead of another miss on the apex.
4. **Personal context without leaking.** The learner brief (bounded, structured) gives the writer the
   student's course, level, recent closes and open misconceptions; scenarios and cases are set in the
   student's own course contexts.
5. **Exam-aware retention.** Within 14 days of an exam the retention target rises to 0.95; Setup's
   "Best for next exam" leans on due + exam-tagged concepts and past-exam blueprints (§6.8).
6. **Tutor ↔ quiz loop closing.** The summary's next step is the loop's: a concept that went down opens
   **Continue learning: {name}** in the Tutor, which starts on a worked example of an isomorph of the
   missed item (A122 worked-example-first) and confronts the recorded misconception; the Tutor's close
   offers **Quiz this concept** with the concept and the mistake pre-selected.
7. **Multi-concept items.** When every component of a combination is proficient (`multi_concept.gate_open`),
   `case` and `scenario` items may combine an apex with its prerequisites (A141, half-weight apex
   observation): the quiz tests connected understanding, not isolated facts.
8. **Interleaving.** Confusable partners (`learning/interleave.py::confusable_partners`, e.g. mitosis /
   meiosis) are interleaved inside a session and preferred for `compare`, `sort` and `why`.

### 19.4 Amendments the learning system needs (new §13 A-rows)

| # | change | files | invariant check |
|---|---|---|---|
| Q1 | `part_of` flag on `Evidence` → weight `1/part_of` (min 1/4), multiplicative with the existing halvings | `learning/evidence.py::evidence_weight` | weight derived in code, never from the caller |
| Q2 | `near` flag (structured credit 0.8–<1 counts correct at half weight) | same | same |
| Q3 | `surface_type` + `part_index` plaintext journal columns | migration on `node_mastery_events`, `apply_graph_update` | journal stays append-only; no student text |
| Q4 | Quiz-scoped leak-checked hint endpoint (H1–H3 only, never H4+) | `services/quiz_v2/hints.py` over `learning/ladder.py`, `leak.py` | answer withheld until earned (invariant 6); help floor recorded |
| Q5 | Isomorph spares for the retry round (generated + gated with the batch) | `services/quiz_v2/retry.py`, `surface.py` | revealed items never evidence |
| Q6 | Format profile read by the learner brief and `practice_formats` | `learning/learner_brief.py`, new `learning/format_profile.py` (pure) | structured data only; never steers the grader (invariant 8) |
| Q7 | Staff "propose as check-item seed" from quiz items | admin review queue | quiz still serves no check item |
| Q8 | Remove `exam_twin` (v2 is practice-only) | `learning/quiz_session_mode.py`, route, UI | farm guard semantics unchanged for practice |
| Q10 | One function for the mastery number the quiz shows (§9.4): 1.0 when mastered, else the decayed belief, 0 with no graded answer of its own. Derived from learner state, read-only. No XP is shown in the quiz, so W7.D1's "no XP in the session top bar" holds here too | `learning/shown_mastery.py` (pure) | no new writer to `learner_state`; the shown number never feeds belief |
| Q9 | A `copied` written answer (§5.2) counts as assisted: `Evidence.assisted` derived from the copy check, never from the caller | `learning/evidence.py` derivation + `services/quiz_v2/grading/copy_check.py` (pure, over `stem_match`/`leak` primitives) | weight derived in code; no new threshold (reuses `LEAK_PROVENANCE_MIN_TOKENS`) |

No new channels are added (owner decision): every v2 observation uses an existing channel, so
`learning/params.py::CHANNELS` and the journal's channel CHECK are untouched.

Each row lands as its own commit with its tests, following `docs/learning-loop/contributing.md`, and is
recorded as an A-row approved by the owner.

### 19.5 Learning-system data the quiz now produces (and how it is used)

- **Per-type item statistics** (p-value, discrimination, report rate, drop rate) → usefulness prior
  per type and course; types that discriminate poorly for a course are weighted down by the planner.
- **Channel fit check** → compare first-unassisted accuracy on `tf` vs four-option `mc`, and on the
  structured types vs other `mc_reasoned` items. If they differ a lot, the owner can later decide to add
  channels (a deliberate constant change, never automatic).
- **Learning gain hooks** → quiz evidence is excluded from the delayed post-test and learning-gain
  measures (the quiz is practice), but the post-test report can segment students by quiz usage to
  measure whether v2 practice raises delayed unassisted success (`learning/learning_gain.py`).

---

## 20. Learning-loop invariants: how v2 complies

| invariant (`docs/learning-loop/invariants.md`) | v2 rule |
|---|---|
| 1 One writer | Only `apply_graph_update`; v2 modules never write `learner_state`, `graph_nodes` mastery or the journal. Added to the single-writer test list. |
| 2 Only an explicit answer is evidence | Check button submissions only; hints, Study guide, dialogue turns, self-assessment never. |
| 3 Belief by the model's arithmetic | No v2 math touches `p_known`; only Evidence flags (channel, part_of, near, help, recheck). |
| 4 Void instead of delete | A retired/reported-bad quiz item voids its evidence through `evidence_void.py`; nothing is deleted. |
| 5 Held items served to no one | `dropped` and held items never served; `practice` items served but never evidence. |
| 6 Answer withheld until earned | Keys only in feedback; hints leak-checked; Try again shows no key. |
| 7 Help floor | Every grade carries the max rung served on that item (ledger). |
| 8 Student words never steer | Student text reaches the grader only as quoted data under `INJECTION_GUARD_PROMPT`; never the planner. |
| 10 Models: budget first, function seam | `ai_budget.check` before each call; every agent has a function-mode handler. |
| 12 Migrations ship before code | Phase 2 migrations merge and apply before the code that uses them. |
| 13 Encrypt at the boundaries | Payloads, keys, answers, feedback, reasons, transcripts encrypted. |
| 14 No student text in events | Events carry enums and numbers only. |

---

## 21. Checking and testing the learning-system changes (required before rollout)

The owner approved the spec; the **learning-system changes it makes (§19.4 Q1–Q9, the evidence
mapping §8.2, gates/hints/adaptivity §19.3) must be proven correct before any student sees them**.
The loop's own warning applies: a wrong number crashes nothing — it silently gives or withholds credit
or leaks an answer (`docs/learning-loop/contributing.md`). So every change follows that checklist, and
the quiz adds the checks below.

### 21.1 Per change (in the same commit as the change)

| change | must be tested by |
|---|---|
| Q1 `part_of` weight | `evidence_weight` table test: 1, 2, 3, 4, 6 parts; combined with assisted / recheck / low confidence / multi-concept; floor at 1/4; caller-passed weight still replaced |
| Q2 `near` flag | correct-at-half-weight; never applied to a wrong answer; never on non-structured types (validator refuses) |
| Q3 journal columns | migration replay on real Postgres; `apply_graph_update` writes them; journal still append-only; no student text (invariant 14 scan) |
| Q4 quiz hints | for every type fixture: hint text never contains the key, final answer or stem run (`leak.detect_leak` on all three hints); help ledger records rungs; correct after a hint is assisted (half weight, FSRS Hard) |
| Q5 retry isomorphs | an isomorph has a different `question_hash` and an unfamiliar surface; a revealed item is never evidence; retry answers are evidence only when the isomorph is gate-verified |
| Q6 format profile | pure module in the invariant suite's PURE_MODULES; learner brief stays under `LEARNER_BRIEF_MAX_CHARS`; never read by the grader prompt (invariant 8 test) |
| Q7 propose-as-seed | staff-only route; never changes `check_items` without approval; quiz still serves no check item (A145 test) |
| Q8 remove Exam Twin | no `session_mode` path left; farm-guard tests for practice unchanged |
| Q9 copy check | homoglyph / zero-width / re-punctuated pastes of the stem, passage and hint text are all caught; paraphrases and a shared opening phrase are not; copied correct → assisted weight; text never shown → never `copied` |
| §4.0 shared scenarios | each member graded alone; a later member states earlier results; group gated as a whole; retry isomorph gets a new scenario |
| §9.4 shown mastery | a mastered node shows exactly 1.0; belief alone is never mastered; an unmastered node shows its decayed belief; a node with no graded answer of its own shows 0; a corrupt belief is clamped; `shown_mastery.py` in the invariant suite's PURE_MODULES / no-writer scans |
| §4.16 generated diagrams | schema rejects raw SVG/HTML/CSS strings; geometry checks reject out-of-box and overlapping slots; blind-solve failure → dropped + substituted; renderer test: no `dangerouslySetInnerHTML`, only allow-listed elements; unverified diagram is never evidence |
| §8.2 mapping | one test per type: response → exact list of `Evidence` (channel, correct, part_of, near, help, recheck); excluded cases produce none and the right `mastery_unmoved` reason |

### 21.2 Learner-model outcome tests (new file `tests/test_quiz_v2_learning_outcomes.py`)

Drive real `bkt.update` / `fsrs.next_state` through the mapping (no mocks of the math) and assert:

1. A correct `mc_reasoned` / `free_response` answer raises `p_known` more than a correct `mc`/`tf` one.
2. Wrong answers lower `p_known`; a wrong answer adds a wrong observation to direct dependents only.
3. Three strong, unassisted, correct quiz answers can reach `is_mastered`; any number of `mc`/`tf`
   answers alone cannot.
4. Correct after hint 1–3 earns half weight; Try-again correct earns recheck weight; self-assessed
   "I got it" earns nothing.
5. A five-part `case` with all parts right moves belief about as much as one full observation, not five.
6. A gate-`practice` item, a lint-excluded item, a reported item and a farm-blocked concept move nothing.
7. Stated confidence never changes the weight (same answer with Guessing vs Sure → identical `p_known`).
8. Replaying a session's journal (`learning/evidence_replay.py`) reproduces `learner_state` exactly.
9. A retried answer POST writes its evidence once (operation receipt per response); completing the session twice writes nothing new.
10. A voided quiz item recomputes state as if it were never answered (`evidence_void.py`).

### 21.3 Lanes that must pass on the quiz v2 PR and the Phase 4 PR

- **Unit:** `cd backend && python -m pytest tests/ -q`, including `tests/test_learning_loop_invariants.py`
  with the new v2 modules added to its pure / single-writer / no-student-text scans.
- **Integration (real Postgres):** `supabase start`; migrate; then
  `SAPLING_MODEL_MODE=function SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e RUN_INTEGRATION=1 python -m pytest -m integration -q`
  — new cases: v2 evidence transaction, concurrent answer + complete, void + recompute, migration replay.
- **E2E (function mode):** `make e2e` with new journeys `frontend/e2e/quiz-v2-learning.spec.ts`
  (all 26 types → evidence written; hint → assisted; retry isomorph → evidence; misconception recorded
  then resolved; summary skill meters match `learner_state`) alongside the loop's existing
  `learn-loop.spec.ts` journey, which must stay green.
- **Real model:** `scripts/quiz_v2_generate_all_types.py` (§12), for a change to the writer, a type's
  shape, the gates or the checks.
- **Oracles:** `python -m e2e_oracles` plus a new `--check quiz_v2` judge: every graded v2 response has
  matching evidence or a recorded exclusion reason; no evidence from a `practice`/held/revealed item;
  `graph_nodes` mirror equals `learner_state`; no key in any served hint.
- **Accessibility:** `npx playwright test e2e/a11y.spec.ts` extended to every v2 type.

### 21.4 Gate before the learning-system connection reaches students

1. All lanes above green on the quiz v2 PR (Phases 2–3).
2. **Simulation report**: a script (`backend/scripts/quiz_v2_learning_sim.py`) runs 1,000 simulated
   students (known true mastery, BKT-consistent answer behaviour) through v2 sessions and reports
   how often `is_mastered` is reached by students who truly know vs don't know the concept (target:
   < 2% false mastery, matching the loop's existing quiz path), and the average `p_known` error.
3. **Staging check**: `make promote ARGS="--verify-only"` on staging plus the release verifier; 20 real
   sessions by staff across BIO/MATH/ENG/CS with the live models; every session's evidence audited by
   the oracle.
4. **Live eval** (§12) of question quality on the same courses.
5. Owner sign-off on the simulation and staging reports, recorded in the PR.

---

## 22. Prior work this replaces: PR #846

PR #846 ("multipart quizzes, retries, graphs, skips, worked solutions", lpcooper-arch, WIP, last
updated 2026-11-16) improved the **old** quiz before the learning system (PR #866) rewrote it. It is
superseded by this spec and should be closed with a link here, not merged: it edits the files Phase 4
deletes, its retries re-serve revealed questions (never evidence under the loop's rules), and its last
commit re-syncs ~1,300 files from `main`.

What v2 carries forward from it:

| #846 idea | v2 |
|---|---|
| Shared context across consecutive parts | §4.0 shared scenarios, now across different types |
| Graph from data | `data` type (§4.5), charts from data |
| Retry with a hint | Try again (recheck), hints H1–H3, retry isomorphs (§8.2, §9.3) |
| Skip | Skip after 3 hints, returning at the end (§9.2) |
| Worked solutions | explanation on every item; worked solution in `steps`/`calc` feedback |
| Grounding query (explanations, worked examples, practice problems) | §6.2 retrieval query includes these intents |
| Copying the reference in written answers | §5.2 copy check (Q9) |
| Better math rendering | KaTeX in prompts, options and feedback (§17) |

Before Phase 4 (not blocking Phases 2–3): the owner checks whether
`20261114010000_quiz_practice_retries.sql` (adds `quiz_responses.retry_correct`) was applied to staging or
production (for example `select version from supabase_migrations.schema_migrations where version =
'20261114010000';` in each project's SQL editor). If it was, Phase 4's archive migration renames the
table with that column as-is (migrations are immutable); if not, nothing to do. Record the answer in the
Phase 4 PR.
