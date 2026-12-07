# Quiz v2 — the build manual

**This is the only instruction document. Do not read the others.**

Lives at `docs/design/quiz-v2-build.md`, beside the design source it points at.
(`design-handoff/` is Jack's local unpacked copy and is gitignored — never cite a
path under it; nobody else's checkout has one.)
Written 2026-12-07, from `cdf1f050f`.

---

## 0. Why this file exists

Before today, starting work on quiz v2 meant reading and reconciling **7,934
lines across seven documents** — `quiz-v2.md`, `quiz-v2-takeover.md`,
`quiz-v2-read-log.md`, `quiz-v2-handoff.md`, `quiz-v2-rollout.md`,
`quiz-v2-implementation-plan.md`, `HANDOFF.txt` — which the takeover brief §3
ranked in an *order of authority*, so conflicts had to be adjudicated before any
code was written. On top of that, §1b required proving you had read the 11.7 MB
handoff by writing a read log; that log is 1,743 lines and cost a full session.

That was the waste. Not the browser testing — that came second. An agent spent
most of a budget deciding what it was allowed to believe.

**Every one of those documents is superseded by this one** (§7). Conflicts are
already resolved here. There is no precedence to work out and no read-log gate.
Read this file, then build.

---

## 1. The ten rules

1. **This file is the instruction set.** If it does not answer your question,
   the design source does (rule 2). If neither does, it is a question for Jack —
   add it to §6 and keep going. Do not go reading the superseded docs for a
   ruling.

2. **Never open `sapling-quiz-handoff.html`.** It is 11.7 MB and will consume
   your context before you write a line. It is a *container*, already unpacked.
   The real design source is nine readable files:

   ```
   docs/design/quiz-v2-reference/
     Quiz Simulation.dc.html     220 KB   the session, all 26 types, retry, summary
     Quiz Launcher 7.dc.html     133 KB   the Builder, frames 7.1–7.13
     Quiz Setup.dc.html           52 KB   Setup, the type picker
     Study Hub v3.dc.html         45 KB   hub entry, resume card, progress update
     Quick Reviews.dc.html        39 KB   review card, review done
     Study Guide v2.dc.html       37 KB   quiz additions
     Knowledge Tree.dc.html       21 KB   quiz additions
     Settings v2.dc.html          10 KB   quiz additions
     SideNav.dc.html               7 KB   shell
     support.js                   69 KB   the runtime
     qtype-previews.js            29 KB   the 26 type previews
   ```

   These are **real CSS and real markup** — exact hex values, exact keyframes
   (`qs-shake`, `qs-float`, `qs-burst`, `qs-pop`), the actual woff2 fonts in
   `assets/`. Porting a frame is reading its CSS and writing the same values.
   Read the one file for the frame you are on. Never all nine.

3. **One frame, end to end, then the next.** Pick a row from §5. Finish it —
   markup, styles, motion, the data it needs, its unit test. Commit it. Then the
   next. Do not start three and finish none, and do not do a "pass" across all
   frames.

4. **Do not run full test suites.** Not vitest-all, not pytest-all, not
   `make e2e`. The named commands in §4 are the whole verification budget for a
   frame. The full suites are a gate Jack runs before a flag goes on, and CI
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
   §5 or §6 of this file. Nothing else.

9. **Do not edit `docs/design/quiz-v2.md` or `quiz-v2-handoff.md`.** They are the
   owner's contract. The spec was rewritten across **57 commits** to reach 1,675
   lines — the feature was renegotiated more often than it was built. If you
   believe the spec is wrong, put the question in §6 and keep building to it.

10. **Test the frame, not the universe.** This branch carries **32,772 lines of
    unit tests against 53,365 lines of source — 61%**. A frame needs the tests
    that would catch it breaking, usually under 100 lines: what renders, what the
    states do, what the one piece of logic returns. Do not write a test per
    style value — the design source is the record of those, and `vitest` in jsdom
    applies no stylesheet anyway.

---

## 2. Hour one — make it visible before you judge it

Most of what looks unbuilt is built and unfed. Do this first, in order, before
forming any opinion about what is missing.

**a. Merge `main`.** 37 commits behind, conflicts in exactly two files:
`frontend/src/app/(shell)/quiz/page.tsx` and
`frontend/src/components/study/StudyHub.tsx`.

**b. Turn on the flags FIRST — before seeding. Order matters.**

The seeder writes quiz v2 rows *only for an account that already has the
`quiz_v2` flag on* (`backend/services/account_seed/seeder.py`, the comment above
`quiz_v2_sessions`). Seed first and you get an account with no quiz at all,
which looks exactly like a broken feature and will cost you an afternoon.

Both flags live in the admin UI — sign in as an admin and open **`/admin` →
Feature flags** (`frontend/src/components/screens/admin/FeatureFlags.tsx`):

- **`quiz_v2`** — per user. Add a target of type `user` with your own user id,
  variant `on`. Without it the whole `/api/quiz/v2` router 404s and you are
  looking at the OLD quiz.
- **`mastery_xp`** — set the **global** variant to `on`, not a user target. It
  resolves globally (`flag_on(FLAG, None)`), so a per-user target does nothing
  and `/api/flags` reporting `on` is misleading. With the global off every XP
  element renders dark.

API equivalents, if you prefer curl (both need an admin session and a recent
re-auth): `PUT /api/admin/flags/quiz_v2/targets` with
`{"target_type":"user","target_id":"<you>","variant":"on"}`, and
`PATCH /api/admin/flags/mastery_xp` for the global variant.

**c. Then seed — this is how you see all 26 types with no API keys.**

`/admin` → **Account tools** → Seed, major **`biology`** (the BI 108 course is
the one that declares `quiz_v2`). By API:
`POST /api/admin/accounts/{user_id}/seed` with `{"major":"biology","confirm":"SEED"}`.

Seeding **wipes the account's study data first**, so use a throwaway account,
never one with work you want. Re-seeding replaces.

`backend/services/account_seed/packs/biology_quiz_v2.py` is 2,183 lines of
static, hand-checked quiz v2 content — "no model anywhere". It writes real rows
through `POST /api/admin/accounts/{user_id}/seed`:

| Session | Status | Items | Makes reachable |
|---|---|---|---|
| `in_progress_skipped` | in_progress | 12 | focus mode mid-way, skipped item returning, leave dialog, shortcuts, drawer, per-type answer states |
| `ready_preview` | ready | 5 | session start preview |
| `retry_offered` | in_progress | 8 | retry intro |
| `retry_round_midway` | retry | 7 | retry mode, "Retry 2 of 2" |
| `finished_mixed` | completed | 14 | summary, history detail with keys |
| `quick_review_done` | completed | 5 | review done |

**51 items covering all 26 types**, including `calc`, `steps`, `label`,
`passage` and `highlight` — the five the planner cannot generate. They are
blocked only through *generation*. From seeded rows they render fine.

**d. Run it. Use the venv's interpreter explicitly.** The global Python on this
machine has pydantic-ai 1.90.0 and `requirements.txt` needs >=1.107.7, so a bare
`python` dies at import with `AnthropicModelProfile.__init__() got an unexpected
keyword argument 'anthropic_supports_forced_tool_choice'`. That is the wrong
interpreter, never a code break.

```bash
cd backend  && venv/Scripts/python.exe main.py --reload   # :5000 (venv/bin/python on POSIX)
cd frontend && npm run dev                                # :3000
```

**e. Walk every seeded session and write down what you see**, frame by frame,
into §5's "what's needed" column. **That walk is the plan.** Until it happens,
nobody — including whoever wrote this — knows the real split between "wrong
design" and "no data". Budget two hours and do not skip it.

Known before you start, so you do not chase them:

- **The Gemini embeddings key returns HTTP 402, credits depleted.** It blocks
  *generation only*: writing questions from a student's own files, and real
  source chips. Every item will read "General practice". It does **not** block
  any of the work in §5 — the seed pack is why. Do not "fix" the material gates
  in `backend/services/quiz_v2/fit.py`; a substituted type under a dead key is the system working.
- **Frame 7.10, the diagnostic, is not missing** — the owner hid it
  deliberately. Do not build it.

---

## 3. What is actually left, in three buckets

Sort every gap you find in §2e into one of these. The bucket decides who does it.

### A — Needs a backend feed. The component is built and correct; nothing sends it data.

This is the biggest bucket and the one that reads as "unfinished UI". Example,
from `frontend/src/components/quizV2/setup/ExamPlan.tsx`'s own header comment:

> *Every word of both is the SERVER's... **Setup has no endpoint that serves
> them yet**, so the card draws only what it is handed: with nothing handed in
> it is not drawn.*

`frontend/src/components/quizV2/QuizV2Summary.tsx` is the same — the whole "What you learned" section is built,
defaults to `learned = []`, and no field in `backend/services/quiz_v2/` produces it.

**Porting these frames again changes nothing.** They need endpoints. Known
members: the exam plan and countdowns, prerequisites, "Where you stand",
plain-language `/builder/interpret`, map edges, "What you learned", the summary
`heading`, most of the hub update (week-goal days, readiness, tier counts, decay,
the Quick Reviews bump), several Practice controls (closeness, coverage, number
of sets, "Mixed", "Practice exam", reading percentage), and the Review-done
screen's "when each comes back".

Note: **the Builder calls no API at all.** `frontend/src/components/quizV2/builder/QuizV2Builder.tsx`
is presentational, taking `BuilderCourse` props, and `POST /builder/interpret` is
one of the two genuinely missing endpoints (§4b). Its concept tiles, though, are
`GET /setup` — the handoff calls that `/plan`.

**Correction, 2026-12-07:** an earlier draft of this file put "Practice from your
files" in this bucket. That was wrong — it is built, as `/source-sets` (§4b).
Check §4b before adding anything here; this bucket is smaller than it looks.

### B — Needs design work. The frame does not match its source.

Real porting work: read the `.dc.html`, fix the component. This is what §4's loop
is for. Its true size is unknown until §2e — the port was done against the
handoff's literal measurements (the hardcode ratchet records 199 Tailwind
arbitrary values across 48 files, the signature of real measurement), so expect
clustered differences — one wrong token repeated in forty places — rather than
hundreds of independent bugs.

### C — Needs Jack. Listed in §6. Never guess one.

---

## 4. The loop for one frame

```bash
# 1. Read the frame's design source — the ONE file from rule 2, the frame's section.
#    grep for the frame's copy to find it, then read ±200 lines around it.
grep -n "Why these types" "docs/design/quiz-v2-reference/Quiz Setup.dc.html"

# 2. Write the component. Copy values literally — hex, px, ms, easing, copy text.
#    All copy is final. Do not rephrase labels, buttons, captions or messages.

# 3. Verify ONLY this frame:
cd frontend
npx vitest run src/components/quizV2/<the files you touched>   # measured: 38 s
# npx tsc --noEmit  -> 99 s whole-project, and it does not narrow.
# Run it ONCE PER BATCH of frames, not per frame.

# 4. Look at it once, in the running app, at 1440x900. Not a sweep — this frame.

# 5. Commit the named paths. Next frame.
```

That is the entire per-frame budget. No full suites, no e2e, no screenshot
sweeps, no reports between frames.

**Sample content is sample content.** BIO 201, Meiosis, Maya Ellis, Prof.
Alvarez, "Lecture 7, slide 9", Midterm 2 — all fixtures. Never hard-code one into
production code.

**Answers never reach the browser before the student submits.** The prototype
grades in the browser because it has no server; production grades on the server.
`backend/services/quiz_v2/reveal.py` is the one rule for what an open question is sent
as — do not route around it.

### If you want a measured check instead of looking

Optional, not a gate. There is a capture harness that measures the prototype:

```bash
cd frontend
node e2e/design/capture-prototype.mjs --only <state-id>   # ~40 s, no model cost
```

It writes `e2e/design/out/prototype/<id>.png` and `<id>.json` — the computed
font, colour, background, border, radius, padding, margin, gap, shadow, width
and height of ~34 named parts. Use it when you want a number for one frame.
`manifest.json` lists every state id and the source lines it came from, which is
the fastest way to find a frame in the design source. Do not build a sweep across
all 209 states; that was the last plan and it is not this one.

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
name.** Before you write "nothing serves this frame" in §5, check this table and
then grep `backend/routes/quiz_v2.py` (30 endpoints). Assume it is built under a
different word until you have looked.

---

## 5. Work orders — one row, one frame, one commit

Fill the "needs" column from the §2e walk; the bucket letters are from §3. The
component column is the filesystem as of 2026-12-07 — **trust it over
`quiz-v2-takeover.md` §5e, which is stale and still lists built components as
missing.**

### Session (focus mode) — `Quiz Simulation.dc.html`

| Frame | Component | Bucket / needs |
|---|---|---|
| Session start | `QuizV2Preview` | |
| Building your quiz (loading ×5) | `QuizV2Loading` | |
| Question ×28 types × 6 states | `QuizV2Session` + `types/*` | B — the 26 renderers all exist; check states `revealed`/`disabled` per type |
| Study guide drawer | `panels.StudyGuideDrawer` | |
| Shortcuts popover | `panels.ShortcutsPanel` | |
| Leave dialog | `QuizV2States.QuizV2LeaveDialog` | |
| Notifications | `panels.QuizToast` | |
| Retry intro / retry mode | `QuizV2RetryIntro` | |
| Summary | `QuizV2Summary` | A — "What you learned", `heading` |

### Setup — `Quiz Setup.dc.html`

| Frame | Component | Bucket / needs |
|---|---|---|
| `s-concept` `s-added` `s-basket` `s-launcher` `s-types` `s-noexam` | `setup/**` | A — exam plan, dates, countdowns (`ExamPlan.tsx` is built, unfed) |
| Type picker + 26 previews | `setup/TypePicker`, `TypePreview`, `previews/` | |

### Builder — `Quiz Launcher 7.dc.html`, frames 7.1–7.13 less 7.10

| Frame | Component | Bucket / needs |
|---|---|---|
| By unit, map, search, course menu, focus menu, concept detail, tray | `builder/**` — `BuilderMap`, `BuilderMenu`, `ConceptDetail`, `BuilderShelf`, `BuilderTray`, `BuilderToolbar`, `BuilderHeader` all exist | **A — no `/builder/*` endpoint exists at all.** Needs concepts, map edges, `/builder/interpret` |
| 7.10 diagnostic | — | **Do not build.** Owner hid it. |

### Practice from your files — frames `pe-upload` … `pe-library`

| Frame | Component | Bucket / needs |
|---|---|---|
| Upload, blueprint, reading, settings, library | `practice/**` — all five steps exist | A — closeness, coverage, set count, "Mixed", "Practice exam", reading % |

### Quick Reviews, Hub, and the rest

| Frame | Component | Bucket / needs |
|---|---|---|
| `16-review-card`, `16-review-done` | `QuizV2Reviews`, `QuizV2ReviewDone` | A — "when each comes back" |
| `11-hub-resume` / `11-hub-no-resume` | `components/study/**`, `QuizV2ResumeRail` | A — most of the progress update |
| Study Guide v2, Knowledge Tree, Settings v2 | existing screens | quiz additions only |

---

## 6. Not yours — send to Jack, then keep going

1. **The Gemini embeddings key is out of credit (HTTP 402).** Blocks generation
   from a student's files and real source chips. Top up the project, or move
   provider and re-embed `course_chunks`. Anthropic has no embeddings API.
2. **`mastery_xp` global flag is off** — all XP renders dark.
3. **A first answer on a concept adds ~798 XP** and drops shown mastery 96%→80%.
   Every existing student sees this once per concept. What is an unmeasured
   concept with a prior worth?
4. **Only 5 of 26 types can move mastery.** Widen the rule, or accept 20 types as
   practice-only?
5. **The 8 s written-grading limit** vs a measured median of 5.4 s, slowest 7.3 s
   — one correct dialogue answer already timed out.
6. **Wager stakes copy** ("+10 if right, −5 if wrong") states the retired XP
   rules and is hidden. New copy, or drop the captions?
7. The retry tag's gold-brown `#8a5a1c` has no token.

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
| `docs/design/quiz-v2.md` | **keep**, but only as a lookup when this file sends you there: it is the owner-approved contract for the data model, XP, mastery, evidence and flags |
| `docs/design/quiz-v2-handoff.md` | **keep** as a lookup, same reason |
| `docs/design/quiz-v2-rollout.md` | **keep** — it is for after the build, not during |

Put a one-line banner at the top of each superseded file pointing here, so a
future session that opens one bounces straight back.

**If this file is wrong, fix this file.** Do not write an eighth document.
