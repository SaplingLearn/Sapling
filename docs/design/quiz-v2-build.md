# Quiz v2 — the build manual

**This is the only instruction document. Do not read the others.**

Lives at `docs/design/quiz-v2-build.md`.
(`design-handoff/` is Jack's local unpacked copy and is gitignored — never cite a
path under it; nobody else's checkout has one.)
Written 2026-12-07, from `cdf1f050f`. Brought in line with the code on 2026-12-09,
after the quiz home replaced the Builder and Setup (2026-12-08) and the owner made
the house design system the authority for the look (2026-12-09).

---

## 0. Why this file exists

Quiz v2 used to take **7,934 lines across seven documents**, ranked in an order
of authority you had to adjudicate before writing code, plus a mandated
1,743-line read log. Measured on this branch: **23,713 lines of documentation —
20% of everything added**, the spec rewritten across 57 commits, and 32,772
lines of unit tests against 53,365 of source.

All of it is superseded by this file (§7). Conflicts are pre-resolved; there is
no precedence to work out and no read-log gate. Read this, then build.

## 1. The eleven rules

1. **This file is the instruction set.** For how the quiz LOOKS, the authority
   is the house design system: the app shell, the components in
   `frontend/src/components/ui/` and the app's tokens (owner decision,
   2026-12-09). The design handoff is not. For what the quiz DOES, the spec is
   the lookup (`docs/design/quiz-v2.md`). If neither answers it, it is a
   question for Jack: add it to §6 and keep going. Do not go reading the
   superseded docs for a ruling.

2. **Never open `sapling-quiz-handoff.html`.** It is 11.7 MB and will consume
   your context before you write a line. It is a container, already unpacked
   beside it as nine `.dc.html` files in `docs/design/quiz-v2-reference/`
   (`Quiz Simulation`, `Quiz Launcher 7`, `Quiz Setup`, `Study Hub v3`,
   `Quick Reviews`, `Study Guide v2`, `Knowledge Tree`, `Settings v2`,
   `SideNav`). They are the old prototype. Nothing is measured against them
   any more, their pixel sizes are not a requirement, and several of the
   screens they draw (the Builder, Setup, the session preview, Quick Reviews)
   no longer exist.

3. **One screen, end to end, then the next.** Finish it —
   markup, styles, motion, the data it needs, its unit test. Commit it. Then the
   next. Do not start three and finish none.

4. **Do not run full test suites.** Not vitest-all, not pytest-all, not
   `make e2e`. The named commands in §4 are the whole verification budget for a
   frame. The full suites are a gate Jack runs before the merge, and CI
   already runs them on every push — read `gh pr checks 985`, never a log.

5. **Every claim cites a file.** "The summary matches" is not a result; "`npx
   vitest run src/components/quizV2/QuizV2Summary` — 14 passed" is. If you cannot
   name the file or the command output, do not make the claim. This is the rule
   that stops confident wrong answers; it is structural, not a matter of care.

6. **Git:** never `git add -A`, never stage from a `diff --name-only` sweep —
   sibling worktrees run concurrent sessions and a sweeping commit has already
   absorbed someone else's work on this repo. Stage the paths you wrote. Do not
   merge PR #985 and do not mark it ready for review.

7. **Blocked means write it down and move on.** Add the line to §6, carry on
   with the next frame. Never stall waiting for an answer, and never invent one.

8. **Write no new documents.** No slice reports, no read logs, no plans, no
   design notes. This feature already produced **23,713 lines of documentation —
   20% of everything added to the branch** — and that prose is the single
   largest measured cost on it. If something must be recorded, it is a line in
   §6 of this file. Nothing else.

9. **Do not edit `docs/design/quiz-v2.md` or `quiz-v2-handoff.md`.** They are the
   owner's contract. The spec was rewritten across **57 commits** to reach 1,675
   lines — the feature was renegotiated more often than it was built. If you
   believe the spec is wrong, put the question in §6 and keep building to it.

10. **Enumerate every call site BEFORE you change anything.** On a change that
    touches more than one file, start with one grep of every identifier
    involved, work that list in a single pass, then verify once. Do not change
    a component and let `tsc` tell you what you broke: it is a 99-second loop,
    grep is instant, and the compiler only finds type errors — it is silent on
    dead prose, orphaned API clients and unused icons.

    Measured on the timer removal (2026-12-07): worked component-first, it took
    **seven passes**. The surface had already been measured at 19 frontend
    files and 7 backend modules before the first edit; walking that list would
    have been one. Later passes found real code, not cosmetics — a state-machine
    action, an API client still POSTing to a deleted route, and `time_ms` still
    being sent on every answer.

11. **Test the frame, not the universe.** This branch carries **32,772 lines of
    unit tests against 53,365 lines of source — 61%**. A frame needs the tests
    that would catch it breaking, usually under 100 lines: what renders, what the
    states do, what the one piece of logic returns. Do not write a test per
    style value — the house components are the record of those, and `vitest` in jsdom
    applies no stylesheet anyway.

---

## 1b. THE THREE OVERRIDES — these beat the handoff

Owner decision, 2026-12-07. On these three points **this file wins and
the handoff is wrong.** On 2026-12-09 the owner went further: the handoff is
no longer the source of truth for layout, sizes or structure either (rule 1).
The handoff is NOT edited — it stays byte-identical to what the owner shipped.

If you find yourself about to add a raised shadow, a stopwatch or an
`apply_graph_update` because "the design says so" — stop. Read this section.

### The PR stack

```
PR #985               quiz v2, FLAT, no timers, no flag, learning system STUBBED
   └─ #1015  feat/quiz-v2-learning-system   turned the connection on (it is on today)
        └─ #1016  feat/quiz-v2-3d           the 3D style, on the house buttons
```

**The bulk of #985 is the quiz, not the learning system.** #985 stubbed the
connection at the seam; #1015 turned it on.

### Override 1 — flat, on the repo's own design system

**Do not build the handoff's raised 3D style in this PR.** `frontend/src/components/ui/`
is the house design system — `Button`, `Chip`, `Badge`, `AnswerOption`, `Field`,
`SearchField`, `SegmentedControl`, `Popover`, `Sheet`, `PanelModal`,
`ProgressDots`, `InlineBanner`, `FilterPills`, `Toggle`, `Tooltip`, `Menu`. Each
has stories and tests. Use them.

This is done: 26 of the 51 quiz v2 component files import `@/components/ui`
directly (it was 3 of 61). Nothing is kept "as the handoff draws it" any
more: the verdict banner, the concept chip (`Chip`), the wager (a
`SegmentedControl`) and the progress bar are drawn with house components and
tokens too.
Two unit tests hold it: `components/quizV2/designContract.test.tsx` and
`components/quizV2/types/houseContract.test.tsx`.

**The session is a page in the app shell.** The full-viewport focus mode is
gone. Every session state is drawn in `SessionLayout.tsx::QuizFrame`: the
house `TopBar` with one exit, one centred column, the question as one card,
and a sticky action bar with the verdict above the action row and the primary
button last. The 26 renderers share `types/shared.tsx` and `types/tone.tsx`.

#### What is left for the 3D PR (#1016)

The raised style has one seam: `kit.tsx::Raised`, a thin layer over the house
`Button`, and the one class it carries, `.raised` in `quizV2.module.css`.
`--quiz-lift`, `--quiz-lift-sm` and `--quiz-press` are still defined there, and
the `--raise-*` tokens are still in `styles/tokens.css` (aliased in
`styles/theme.css`). Leave those; do not "clean them up".

### Override 2 — the timer is gone, entirely

Not hidden, not defaulted off, not behind a flag. **Removed.** There is no
stopwatch, no per-question timer, no "recommended seconds", and no time anywhere
in the summary. Both timers in the question interface go.

This is done: the stopwatch, the per-question time, the "show a stopwatch"
toggle, the summary's time parts and `POST /sessions/{id}/stopwatch` are all
removed.

**`recommended_ms` stays.** It is a positional argument on all 26
type rows in `backend/services/quiz_v2/catalog.py` and it feeds `budget_ms`, which
is a stored column. Its one use on screen is the quiz home's "about N min"
estimate (`launcher/launcherModel.ts::minutesFor`).

**The database columns stay.** `quiz_v2_sessions.stopwatch_on` and `elapsed_ms`,
and the `stopwatch_pause` / `stopwatch_resume` / `stopwatch_hide` event
types, go DORMANT — nothing writes them. Migrations here are
append-only, and a column on its way out is listed in
`services/account_bundle.py::RETIRED_COLUMNS` before any migration drops it. Do
not write that migration in this PR.

Handoff sections now void: §5.4 (timers and clocks), §5.5 (recommended seconds
per type), and the time parts of §6.8 (summary contents).

### Override 3 — the learning system was STUBBED in #985; #1015 turned it on

**One constant does it:** `backend/services/quiz_v2/wire.py::LEARNING_SYSTEM`,
`False` in #985. `feat/quiz-v2-learning-system` (#1015) flipped it to `True`
and every real implementation is reached again. Nothing else in
`services/quiz_v2/` knows the difference.

**Since #1015 the constant is `True`.** The table below describes
#985 as it shipped, and what a test that sets the constant to `False` still
gets: today evidence and mastery flow (there is no XP), and the two tests
named at the end of this section run.

It stubs as **a student with no learner state** — a path the system already
handles everywhere, because a brand-new student is exactly that. So no pure
module was touched and no neutral value was invented: `read_states` answering
`{}` makes `shown_mastery(None)` return `UNMEASURED_SHOWN`, `_band_verdict`
return `None`, and the planner build the quiz it builds for someone it knows
nothing about.

| Seam | Stubbed to |
|---|---|
| `_commit_evidence` | `[]` — nothing reaches `apply_graph_update` |
| `_void_evidence` | `False` — nothing was written, so nothing to void |
| `read_states` (4 sites, via `_read_states`) | `{}` |
| `open_for` (misconceptions) | `set()` |
| `_preferences` (the planner's format preferences) | `{}` |

**NOT stubbed: `get_graph`.** That is the concept graph — names, node ids,
course structure — not learner state, and a quiz with no concepts is no quiz.

Measured, and much smaller than this section first claimed: `planner.py`,
`usefulness.py` and `retry.py` import **nothing** from `learning` (they are
pure and take mastery as an argument), and `adaptivity`, `isomorphs`,
`misconceptions`, `hints` and `checking` read no learner state at all. Modules
importing `learning.params`, `learning.ladder`, `learning.evidence` or
`learning.surface` are importing CONSTANTS and pure helpers, not learner
state — leave them alone.

**What the branch above un-skips:** `tests/test_quiz_v2_session_view.py`'s
`test_each_concept_carries_the_number_the_graph_shows` and
`test_stale_is_the_learning_systems_own_due`. Only those two assert the
connection — that is how clean the seam is.


---

## 2. Hour one — make it visible before you judge it

Most of what looks unbuilt is built and unfed. Do this first, in order, before
forming any opinion about what is missing.

**a. Merge `main`.** 37 commits behind, conflicts in exactly two files:
`frontend/src/app/(shell)/quiz/page.tsx` and
`frontend/src/components/study/StudyHub.tsx`.

**b. There is no `quiz_v2` flag.** Owner decision, 2026-12-08: quiz v2 is a
clean swap. `/quiz` is always quiz v2, `/api/quiz/v2` is always mounted, the
old `/quiz` screen is deleted, and the seeder writes a pack's quiz v2 rows for
any account. `/api/quiz` and the old question engine remain only because the
Tutor's in-chat quiz, its practice exam and the chat Practice pane run on
them.

No flag is left for the quiz. Mastery XP and its `mastery_xp` flag were
removed: the quiz shows the mastery change and no XP.

**c. Then seed — this is how you see all 26 types with no API keys.**

`/admin` → **Account tools** → Seed, major **`biology`** (the BI 108 course is
the one that declares `quiz_v2`). By API:
`POST /api/admin/accounts/{user_id}/seed` with `{"major":"biology","confirm":"SEED"}`.

Seeding **wipes the account's study data first**, so use a throwaway account,
never one with work you want. Re-seeding replaces.

`backend/services/account_seed/packs/biology_quiz_v2.py` is 2,146 lines of
static, hand-checked quiz v2 content — "no model anywhere". It writes real rows
through `POST /api/admin/accounts/{user_id}/seed`:

| Session | Status | Items | Makes reachable |
|---|---|---|---|
| `in_progress_skipped` | in_progress | 12 | a session mid-way, skipped item returning, leave dialog, shortcuts, drawer, per-type answer states |
| `ready_preview` | ready | 5 | a built quiz not yet started (there is no preview screen: it opens on its first question) |
| `retry_offered` | in_progress | 8 | the end of a main round with misses, so the retry round follows |
| `retry_round_midway` | retry | 7 | retry mode, "Retry 2 of 2" |
| `finished_mixed` | completed | 14 | summary, history detail with keys |
| `quick_review_done` | completed | 5 | a finished quick review in the history |

**51 items covering all 26 types**, including the ones the planner cannot
plan without retrieval: `calc`, `steps`, `passage` and `highlight`, and
`label` unless a curated diagram template names the concept. That is the
case in function mode and under a dead embeddings key. They are blocked only
through *generation*. From seeded rows they render fine.

**d. Run it. Use the venv's interpreter explicitly.** The global Python on this
machine has pydantic-ai 1.90.0 and `requirements.txt` needs >=1.107.7, so a bare
`python` dies at import with `AnthropicModelProfile.__init__() got an unexpected
keyword argument 'anthropic_supports_forced_tool_choice'`. That is the wrong
interpreter, never a code break.

```bash
cd backend  && venv/Scripts/python.exe main.py --reload   # :5000 (venv/bin/python on POSIX)
cd frontend && npm run dev                                # :3000
```

**e. Walk every seeded session and write down what you see**, screen by
screen. **That walk is the plan.** Until it happens,
nobody — including whoever wrote this — knows the real split between "wrong
design" and "no data". Budget two hours and do not skip it.

Known before you start, so you do not chase them:

- **The Gemini embeddings key returns HTTP 402, credits depleted.** It blocks
  *generation only*: writing questions from a student's own files, and real
  source chips. Every item will read "General practice". It does **not** block
  frontend work — the seed pack is why. Do not "fix" the material gates
  in `backend/services/quiz_v2/fit.py`; a substituted type under a dead key is the system working.

---

## 3. What replaced the three buckets

This section sorted the gaps between the handoff's frames and the code. Most
of those frames are gone: the quiz home (`components/quizV2/launcher/`)
replaced the Builder, Setup, the session preview, the "Practice from your
files" steps and Quick Reviews (owner decision, 2026-12-08), and the summary
parts that no endpoint ever fed ("What you learned", the server's `heading`)
were deleted with the percent score and the confetti. What is still open is
in §6.

---

## 4. The loop for one change

```bash
# 1. Build it with the house components (`frontend/src/components/ui/`) and
#    tokens, inside the app shell. Apply the three overrides in 1b: flat,
#    NO timer, NO learning system.

# 2. Verify ONLY what you touched, plus the two contract tests:
cd frontend
npx vitest run src/components/quizV2/<the files you touched>
npx vitest run src/components/quizV2/designContract.test.tsx \
               src/components/quizV2/types/houseContract.test.tsx
# npx tsc --noEmit  -> 99 s whole-project, and it does not narrow.
# Run it ONCE PER BATCH, not per change.

# 3. Look at it once, in the running app. Not a sweep — this screen.

# 4. Commit the named paths. Next.
```

That is the entire budget. No full suites, no e2e, no screenshot
sweeps, no reports between changes.

A backend change to the writer, a type's shape, the gates or the checks has
one more step, because function mode cannot plan every type (§2c):

```bash
cd backend
venv/bin/python -m scripts.quiz_v2_generate_all_types --types calc,steps,mc.multi
```

It needs `ANTHROPIC_API_KEY` in `.env` and no database. It asks the real
writer for one slot of each type named (all 26 and the planned variants
without `--types`), runs the server's gates and checks, and grades each
item's own key. `--fixtures` runs the same path with no model.

**Sample content is sample content.** BIO 201, Meiosis, Maya Ellis, Prof.
Alvarez, "Lecture 7, slide 9", Midterm 2 — all fixtures. Never hard-code one into
production code.

**Answers never reach the browser before the student submits.** The prototype
grades in the browser because it has no server; production grades on the server.
`backend/services/quiz_v2/reveal.py` is the one rule for what an open question is sent
as — do not route around it.

### There is no measured check against the prototype

The capture harness (`frontend/e2e/design/`), `e2e/support/designDiff.ts` and
`e2e/quiz-v2-design.spec.ts` are deleted. Nothing replaces measuring the
prototype: the two contract tests in the loop above hold the house rules.

---

## 4b. The translation table — read this before you decide anything is missing

**This is the single most expensive thing about the handoff, and it is now fixed
here.** The handoff's §10.2 specifies the whole API the UI needs, precisely. But
the handoff subordinates its own §10 to the owner's spec ("the owner-approved
quiz v2 spec wins on data model and API"), and that spec renamed almost
everything and mounted it on a new router. The handoff also says "paths extend
the existing `/api/quiz` router", which the build did not do — it made
`/api/quiz/v2`.

So the design and the backend describe the same features in two vocabularies,
and nobody wrote the mapping down. Every frame therefore cost a discovery step,
and the discovery step is where the hours went — sometimes ending in the wrong
answer, "nothing serves this", when something did under another name.

| Handoff §10.2 says | The code actually has | |
|---|---|---|
| `GET /config` | `GET /config` | same |
| `GET /plan` | `GET /setup` | renamed |
| `POST /generate` | `POST /sessions` | renamed |
| `GET /attempts/{id}/events` | `GET /sessions/{id}/events` | renamed |
| `GET /attempts/{id}` | `GET /sessions/{id}` + `/sessions/{id}/items` | renamed, split |
| `PATCH /attempts/{id}/progress` | `PATCH /sessions/{id}/progress` | renamed |
| `POST /attempts/{id}/hint` | `POST /items/{item_id}/hint` | re-keyed to the item |
| `POST /attempts/{id}/answer` | `POST /items/{item_id}/answer` | re-keyed to the item |
| `POST /attempts/{id}/skip` | `POST /items/{item_id}/skip` | re-keyed to the item |
| `POST /attempts/{id}/retry` | `POST /sessions/{id}/retry` | renamed |
| `POST /submit` | `POST /sessions/{id}/complete` | renamed |
| `POST /attempts/{id}/abandon` | `POST /sessions/{id}/abandon` | renamed |
| `GET /attempts/{id}/hub-delta` | `GET /sessions/{id}/hub-delta` + `/hub-delta/seen` | renamed |
| `GET /reviews`, `POST /reviews/start` | `GET /reviews` | folded |
| **"Practice from your files"** (§8.3, frames `pe-*`) | **`/source-sets`** (POST, GET, GET/PATCH `{id}`), table `quiz_v2_blueprints`, `agents/quiz_v2_blueprint.py` | **renamed wholesale** — spec §6.8 calls it source sets. It is BUILT. Do not rebuild it. |
| `POST /setup/suggest` | — | **genuinely missing** |
| `POST /builder/interpret` | — | **genuinely missing** |

**Two endpoints are genuinely missing. Everything else exists under another
name**, and neither missing one is needed now that the Builder and Setup are
gone. Before you decide nothing serves a screen, check this table and
then grep `backend/routes/quiz_v2.py` (30 endpoints). Assume it is built under a
different word until you have looked.

---

## 5. Where each screen lives

The work orders that stood here listed the handoff's frames against
components that are mostly deleted (`QuizV2Preview`, `QuizV2RetryIntro`,
`setup/**`, `builder/**`, `practice/**`, `QuizV2Reviews`, `QuizV2ReviewDone`).
What exists now, under `frontend/src/components/quizV2/`:

| Screen | Component |
|---|---|
| Quiz home (`/quiz`): the Quizzes list page in the Study shell (`docs/design/study-redesign/list-pages-spec.md`): the proposed quiz, your scores, the resume card, past quizzes | `QuizRoute` → `list/QuizzesPage`, `PastQuizzes`, `useQuizPlan`, `useQuizStart`, `useQuizCourse` |
| Setup (the green block's Adjust): what the quiz is on, length, style, due for review | `list/SetupDialog` → `launcher/StartCard`, `DueCard` |
| Advanced panel: pick concepts and files, or copy an exam's format | `launcher/AdvancedPanel`, `ConceptPicker`, `FilePickers`, `useTwin` |
| Session (`/quiz/session/{id}`), every state | `QuizSessionRoute` → `QuizV2Root` → `QuizV2Screen`, drawn in `SessionLayout.QuizFrame` |
| Building your quiz | `QuizV2Loading` |
| Question, 26 types | `QuizV2Session`, `SessionChrome`, `SessionFooter`, `Feedback`, `types/*` |
| "How to answer" | `previews/HowToAnswer` |
| Study guide drawer, shortcuts | `panels.StudyGuideDrawer`, `panels.ShortcutsPanel` |
| Leave dialog, error state | `QuizV2States` |
| Summary | `QuizV2Summary`, `summaryParts`, `finishPanes` |
| Study hub resume card | `QuizV2ResumeRail` |

---

## 6. Not yours — send to Jack, then keep going

1. **The Gemini embeddings key is out of credit (HTTP 402).** Blocks generation
   from a student's files and real source chips. Top up the project, or move
   provider and re-embed `course_chunks`. Anthropic has no embeddings API.
2. **A first answer on a concept drops shown mastery 96%→80%.** Every existing
   student sees this once per concept. What is an unmeasured concept with a
   prior worth?
3. **Only 5 of 26 types can move mastery.** Widen the rule, or accept 20 types as
   practice-only?
4. **The 8 s written-grading limit** vs a measured median of 5.4 s, slowest 7.3 s
   — one correct dialogue answer already timed out.
5. ~~Wager stakes copy.~~ Resolved: the captions were dropped. The wager reads
   Unsure / Fairly sure / Certain, with no stake.
6. ~~The retry tag's gold-brown `#8a5a1c` has no token.~~ Resolved: the colour
   is gone; the retry round uses the house `state-progress` colour.

Also never yours: merging #985, marking it ready, or rebasing the base branch.

---

## 7. Superseded — do not read these

| File | Status |
|---|---|
| `docs/design/quiz-v2-takeover.md` | superseded. §5e is actively wrong. |
| `docs/design/quiz-v2-read-log.md` | superseded; delete the §1b read-log gate with it |
| `docs/design/quiz-v2-implementation-plan.md` | superseded |
| `design-handoff/PLAN.md` | superseded (local-only, gitignored) |
| `design-handoff/HANDOFF.txt` | superseded (local-only, gitignored) — the prose of the HTML container |
| `docs/design/quiz-v2.md` | **keep**, but only as a lookup when this file sends you there: it is the owner-approved contract for the data model, mastery and evidence |
| `docs/design/quiz-v2-handoff.md` | **keep** as a lookup, same reason |
| `docs/design/quiz-v2-rollout.md` | **keep** — it is for after the build, not during |

Put a one-line banner at the top of each superseded file pointing here, so a
future session that opens one bounces straight back.

**If this file is wrong, fix this file.** Do not write an eighth document.
