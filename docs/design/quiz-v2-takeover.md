# Quiz v2 — takeover brief

**For Andres.** Written 2026-12-05, at the point the work changed hands. Branch
`feat/quiz-v2`, PR #985 (draft), worktree `~/Desktop/vscode/Sapling-quizv2`.

Everything below is either verified or flagged as unverified. Where I am guessing, it
says so.

---

## 1. Where it stands in one paragraph

The quiz works end to end. Builder → Setup → generation → preview → questions →
feedback → summary, driven in a browser against a real backend. All 26 question types
render and can be answered. Quick reviews (§16) are **half built** — the card and the
endpoint work, the done screen does not exist. What is left is mostly
**visual**: inside the 26 type renderers, roughly two-thirds of the surfaces are still
flat bordered boxes where the reference has raised keys, and two per-type states
(`revealed`, `disabled`) have no React equivalent at all. There is one feature still
unbuilt (self-explanation, §13 A139) and a handful of wiring jobs.

**Do not mark the PR ready and do not merge.** Those are the owner's.

---

## 2. The one thing to understand before you touch anything

Today I found **eight question types that could not be answered at all** in
production. Every one shipped with a completely green test suite.

The reason is the same in all eight cases, and it is worth internalising because it
will happen again:

> The frontend tests invented their own answer shapes. The backend tests only ever
> passed Python dicts. **Nothing compared the two**, and nothing sent an answer
> through JSON — which is the only way an answer ever actually arrives.

Concretely: `mc`'s answer is `selected: list[int]` on the wire, and the renderer sent a
bare index. `dialogue` sent `role`, the field is `speaker`. Five types declared
`dict[int, …]` under `strict=True` — and a JSON object key is *always* a string, so no
client that has ever existed could satisfy them. Each of these was a 400 or a 500 on
every Check, and the suites were green throughout.

**The check that catches this class** — run every type's own client-side `answered()`
against the fixture answers the server actually grades:

```ts
// scratch test, not committed — see §7 "Decisions I'd revisit"
import FIXTURES from "./__fixtures.json";   // exported from tests/quiz_v2_fixtures.py
import { RENDERERS } from "./index";
for (const r of Object.values(RENDERERS)) {
  const fx = FIXTURES[r.type];
  expect(r.answered(fx.right, fx.payload), r.type).toBe(true);
}
```

It found `mc` and `dialogue` after I had already fixed `compare`, `steps` and `sketch`
by hand. All 26 agree now. **I deleted it rather than committing it** — see §7.

There is a committed backend half of the same idea:
`backend/tests/test_quiz_v2_answers_over_the_wire.py` sends every type's right and
wrong answer through `json.dumps`/`json.loads` before parsing. That one line is the
difference between what the tests were doing and what a browser does.

---

## 3. What is done

Verified by walking it in a browser unless marked otherwise.

| Area | State |
| --- | --- |
| Generation (SSE, 4 steps) | works; CRLF frame parsing fixed |
| Builder, Setup, preview, loading | works |
| Session chrome, footer, wager, hints, skip | works |
| All 26 renderers | render; all 26 answer shapes agree with the server |
| Feedback card | works, incl. explanation + "why mastery didn't move" copy |
| Summary | works, incl. "What next" exits (§19.3.6) |
| Retry round | built; **not walked in a browser** |
| Quick reviews (§16) | `16-review-card` + `GET /reviews` + session start, walked. **`16-review-done` not built** — a review ends on the generic "Session complete" summary |
| Practice from your files (§6.8) | `pe-upload`/`pe-uploaded`/`pe-reading`/`pe-blueprint` built over real twin generation; **not walked today** |

### Today's commits (newest first)

```
16f594d59 feat(quiz-v2): quick reviews
3238cfa62 fix(quiz-v2): make a concept able to be due at all
06624bcc7 fix(quiz-v2): let a student answer an mc or a dialogue question
404f984ec feat(quiz-v2): offer the summary's "What next"
372bbed52 fix(quiz-v2): let a student answer a steps or a sketch question
d63b1f868 fix(quiz-v2): send a compare answer as the grid the server reads
ed41f1f59 fix(quiz-v2): say why mastery didn't move, instead of printing the code
8aa0f899e fix(quiz-v2): two things a student reads after Check
c1c771490 fix(quiz-v2): let a browser answer case, connect, data, passage and sort
3d905d800 test(quiz-v2): prove a model can write every one of the 26 types
d54bc5e75 fix(quiz-v2): substitute a label slot when no diagram can be drawn
1aaf145da fix(quiz-v2): draw the bar chart a data question is asking about
0647b2f10 fix(quiz-v2): don't call the quiz missing before the config has answered
9045fc47f fix(quiz-v2): read the CRLF frames the generation stream actually sends
bb419f3fe fix(quiz-v2): score usefulness on the student, not on defaults
```

Every commit message explains the bug, not just the change. Read them — they are the
densest available record of why the code looks the way it does.

---

## 4. What is left, in the order I would do it

### 4.1 The per-type surfaces (biggest visual win)

`src/components/quizV2/types/TypeC.tsx`, `TypeD.tsx`, `TypeE.tsx` have **7 flat
surfaces each** (21 total) using `rounded-sm border` / `border-border bg-bg-panel`
where the reference has raised keys. The shared surfaces are already correct —
`types/OptionRow.tsx` (the 60px raised answer row), `types/shared.tsx`'s `TextAnswer`
and `Stem`, and `kit.tsx`'s `Raised` / `quizStyles`. The per-type ones were never
converted.

Specifically: drag cards, diagram labels, sequence rows, "Lock in", the toolbars, the
slider thumbs.

Reference: `docs/design/quiz-v2-reference/Quiz Components 7.*.dc.html` — six files,
~30–37 frames each, every type in both examples and every state. `quiz-kit.js` in that
folder holds the styling the frames build from.

This is shallow but wide. Each surface is a known target with a frame to match.

### 4.2 `revealed` and `disabled` states

Every type's component file shows these two states. **React has no equivalent for
either.** This is not polish — they are missing states, and they are what the session
shows after an answer is locked and during a retry round.

### 4.3 Self-explanation prompt (§13 A139, frame `5-5-explain`)

The only remaining item that needs a **migration**, so the only one with real risk.
Pattern to copy: `backend/learning/self_explain.py` + `learning/self_explain_store.py`
(`learning_self_explanations` table) already exist for the *tutor* loop. The quiz needs
its own juncture rules and store. Note the table is 🔒 encrypted and service-only, and
a new per-user table must be added to **both** `account_wipe` and `account_bundle`
(or named in `KEPT_PER_USER` with a reason) or `tests/test_account_wipe.py` fails.

### 4.4 Wiring jobs (components exist, nothing calls them)

- **Launcher Map view** + course/focus menus — `onMap` prop exists on `QuizV2Builder`, unwired.
- **App hooks** — Study Hub v3 up-next card, Knowledge Tree panel, Settings v2 switches.
- **Exam Twin summary band** — the streak burst is done (`Confetti` is wired); the Exam Twin band is not.
- **`pe-settings` / `pe-library`** — 2 frames of §6.8.
- **`s-noexam`** — 1 Setup frame.

### 4.5 Two verification passes

- **Panels by keyboard** — G (study guide), ? (shortcuts), toasts, why-this-question, leave dialog. All built, **never driven by keyboard**. §13 A135 requires WCAG 2.1 AA on student surfaces; `frontend/e2e/a11y.spec.ts` runs axe over student surfaces and a new one must be added there.
- **Visual pass at 1440×900** against the reference frames. This is the pass that would make any estimate of "how done is the UI" trustworthy. I have not done it, so treat my "about three-quarters" as a guess.

---

## 5. How to run it

### Backend

```bash
cd backend
PORT=5050 SAPLING_MODEL_MODE=function \
  SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e \
  venv/Scripts/python.exe -m uvicorn main:app --host 127.0.0.1 --port 5050 --no-access-log
```

**Use `--no-reload`** (as above). `python main.py` runs uvicorn with `reload=True`, and
killing the supervisor orphans the worker, which keeps the socket — you then get a
stale backend answering on a port you think is free. The one-line diagnostic: curl a
route you just changed and look for a header or field only the new code sets.

To kill every one of them:

```powershell
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like '*uvicorn main:app*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

### Frontend

```bash
cd frontend
BACKEND_URL=http://127.0.0.1:5050 npm run dev     # :3000
```

### A session cookie for curl

The test-login route is local/test only. Cookies are host-scoped, so use
`localhost`, **not** `127.0.0.1`, or the cookie is not sent and everything 404s with
`QUIZ_HTTP_ERROR / Not found` (which looks like a routing bug and is not).

```bash
curl -s -c ck.txt -H 'Content-Type: application/json' -H 'Origin: http://localhost:5050' \
  -d '{"user_id":"user_101943847465851028450"}' \
  http://localhost:5050/api/auth/test-login
curl -s -b ck.txt "http://localhost:5050/api/auth/me"
```

The cookie expires — if everything suddenly 404s, mint a new one before debugging
anything else. I lost ten minutes to this today.

### Flags

Both ship **off**. For the test user they are already on in `feature_flag_targets`:
`quiz_v2` (per-user), `mastery_xp` (global).

### Useful URLs

```
/quiz?from=hub                 Builder
/quiz?from=hub&reviews=1       Quick reviews
/quiz?from=hub&session=<id>    Resume a session (the fastest way back into a question)
```

---

## 6. Traps I hit, so you don't

**Function mode cannot generate a quick review.** There are no embeddings, so §16.3's
`relevance` term is 0 and a well-known due concept scores ~0.38 against a 0.45 floor.
With real embeddings a material-grounded item scores ~0.70. To test the flow locally,
use a **low-mastery** due concept — that clears the floor either way. This is an
environment artifact, not a shipping bug, but it will look like one.

**`is_due` was broken for everyone until today** (commit `3238cfa62`). It read a
`retrievability` attribute `LearnerState` does not have. If you see stale behaviour in
anything FSRS-related elsewhere in the app, that fix may have changed it — it also
feeds `Readiness.exam_ready`.

**Windows full-suite flakiness is real and recorded.** `npm test` fails ~11 files that
pass in isolation; the backend has ~13 cp1252 `UnicodeDecodeError`s including
`test_inv_17_rollup_not_a_tutor_tool`. Compare against
`scratchpad/vitest-baseline.txt` before chasing anything.

**`npm test` rewrites snapshot files with different line endings.** Check
`git status` after a suite run and `git checkout --` any snapshot whose diff is empty.
Three of them are not quiz v2 files and must not end up in a commit.

**There is no prettier in this repo.** No config, no dependency. `npx prettier` will
reformat to its own defaults and produce a huge diff.

**Never `git add -A`.** Other sessions work in this tree. Stage by explicit path.

---

## 7. Decisions I'd revisit, and things I'm not sure about

Being straight with you about the soft spots:

1. **I deleted the all-types shape check instead of committing it.** The user asked me
   to stop writing tests and work the plan, and I complied — but that check is the one
   thing that would have caught all eight unanswerable types, and it is ~12 lines. I
   think it should exist. The snippet is in §2; it needs the fixtures exported from
   `backend/tests/quiz_v2_fixtures.py` to JSON.

2. **My "UI is three-quarters done" estimate is a grep, not a comparison.** I counted
   flat vs raised class usages. Nobody has put a frame next to a screenshot at
   1440×900. Do that before you trust any number, including mine.

3. **The retry round and Practice-from-your-files are built but I did not walk them
   today.** Given that eight types were broken in ways no test caught, I would not
   assume either works until someone clicks through it.

4. **`sketch` now accepts a stated `shape` as a whole answer** (all the marks or none).
   That was my call, justified by §4.18's key naming a shape and A135 requiring a
   non-pointer path. It is defensible but it is a grading decision — worth the owner
   seeing it.

5. **Quick reviews reuse the ordinary session.** No review mode, no new table. I think
   this is right and §9.3 supports it, but it means a review is indistinguishable from
   a normal quiz in the data except for `entry='quick_review'`.

---

## 8. Rules that are not mine to change

Carried from the owner, in force for the rest of this PR:

- **No AI attribution of any kind** — no `Co-Authored-By:` naming Claude/Anthropic, no
  "Generated with", no `Claude-Session:` line, in any commit message, PR title, PR body
  or PR comment.
- Many small Conventional-Commit commits, authored `darkest-teddy <hel.jack14@gmail.com>`.
  **Never squash, amend pushed commits, or force-push.**
- All checks before every commit. **Never commit red.** Never skip, weaken or
  baseline-around a test. Never `--no-verify`.
- Every learning-system change tested in the same commit (`docs/learning-loop/contributing.md`).
- Migrations are new, append-only, UTC-prefixed, with RLS and grants. **Never edit an
  applied migration.**
- Hermetic tests: every new agent needs a function-mode handler; **no test calls a live model**.
- **Never commit a Gummi font file.** Never copy `assets/fonts/` out of the handoff.
- Secrets: never commit `.env` or keys. `.claude/settings.local.json` is never committed.
- Both flags ship **off**.
- **Follow the simulator** (`Quiz Simulation.dc.html` and the reference folder) where it
  and the spec prose disagree on look or copy.
- The owner's main checkout at `~/Desktop/vscode/Sapling` must not be touched.

### Permitted red checks (and nothing else)

- `type_ratchet`: **only** `services/study_guides/verify.py:127`
- The recorded flaky frontend vitest files
- Security CI: npm audit `ws` / `dompurify`

---

## 9. Where the authority lives

| Question | Read |
| --- | --- |
| What the quiz *does* | `docs/design/quiz-v2.md` |
| What it *looks like* | `docs/design/quiz-v2-reference/` — **the reference wins** |
| Which frames exist and which are open | `docs/design/quiz-v2-design-inventory.md` |
| The original plan | `docs/design/quiz-v2-implementation-plan.md` |
| Rollout | `docs/design/quiz-v2-rollout.md` |
| Backend module map | `backend/CLAUDE.md`, the `routes/quiz_v2.py` entry |
| Frontend styling rules | `frontend/CLAUDE.md` |

The design inventory (`quiz-v2-design-inventory.md`) is the file to keep current — it
is a frame-by-frame checklist and it exists because the first pass at Phase 3 was built
from the spec alone and looked nothing like the design.

---

## 10. If you read only one thing

The bugs that mattered today were all found by **using the product**, not by reading it
or by running its tests. Four thousand green assertions did not notice that five of the
twenty-six question types were unanswerable.

Boot it, click through it, and watch the network tab.
