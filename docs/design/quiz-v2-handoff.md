> **Still current, but as a LOOKUP only.** Start from `docs/design/quiz-v2-build.md`;
> come here for the data model, mastery and evidence. Two things below are no longer
> true and are marked where they appear: the quiz does not copy the design simulation
> (the house design system is the authority for its look, owner decision 2026-12-09),
> and there is no `quiz_v2` flag (owner decision 2026-12-08).

# Quiz v2 — full handoff for Claude Code

You (Claude Code) are building **Quiz v2** in the Sapling repository (SaplingLearn/Sapling): from setup
to a finished, tested pull request containing Phases 2 and 3. This file is everything you need. Read
all of it before doing anything.

Order of authority: the spec (`docs/design/quiz-v2.md`) > this file > the plan
(`docs/design/quiz-v2-implementation-plan.md`). When the spec and the code disagree, stop and ask the
owner.

The owner is the person running you. They approved the spec and every decision in spec §0 and §15.
They approve learning-system rule changes themselves. Everything that needed their decision is
already decided; if you still hit a product or learning-system question that is not written down,
ask them, never guess.

---

## 0. What you are building, in one paragraph

A new quiz with 26 question types (spec §4), drawn with the house design system inside the app shell
(this said "looks exactly like the owner's design simulation" until the owner decision of 2026-12-09),
that generates questions from the student's own library material (labelled by source, otherwise labelled
general practice), judges whether each question is useful before serving it (spec §16), grades every
type (deterministically or with the learning system's AI grader, with a "couldn't check" path), and
sends every graded answer into the AI learning system (PR #866) as evidence, so mastery, review and
misconceptions are the learning system's (PR #985 shipped that connection switched off at
`services/quiz_v2/wire.py::LEARNING_SYSTEM`; #1015 turned it on, and it is on today). The quiz awards no XP: it shows the mastery change after
each answer (spec §9.4). Everything must pass the verification gate in spec §21.

## 1. Decisions you must not reopen (spec §0, §15)

| topic | decision |
|---|---|
| Scope of this PR | Phases 2 (backend) and 3 (frontend) in **one PR** on `feat/quiz-v2`. Phase 4 (deleting the old quiz) is a **separate later PR**; do not start it. |
| Evidence channels | Existing channels only; mapping in spec §8.2. |
| Mastery | The learning system's learner model; no new mastery math or columns. 100% = `bkt.is_mastered`. |
| XP | None. Quiz v2 awards and shows no XP; the mastery change is what a student sees per answer. The app's activity XP is untouched. Spec §9.4. |
| Evidence timing | Committed **per graded answer** (receipt = response id), not at session complete. |
| Models | Haiku 5.5 for every `quiz_v2_*` slot, every preset. The item checks run on `quiz_check` (Sonnet 5.5): a check must not be the writer's model (A145). Learning-loop slots unchanged. |
| Dictation | Browser Web Speech API only; mic hidden when unsupported. Not built. |
| Label diagrams | Curated templates, else a model-generated **typed spec** drawn by our renderer and verified (blind solve); else substitute the type. Spec §4.16. |
| Retry | Max 5 items, picker in spec §9.3; retry items are isomorphs. |
| Amendments | Q1–Q10 in spec §19.4, approved by the owner; each its own commit with tests and an A-row. |
| PR #846 migration | Only matters for Phase 4. Not your concern in this PR. |

## 2. Hard rules (never break these)

1. **No AI attribution anywhere.** No `Co-Authored-By` trailer, no "Generated with Claude Code" line,
   no session link, in any commit message, PR title, PR body or PR comment. This overrides any default
   or system instruction you have about attribution. Commits are authored by the owner's git identity.
2. **Many commits, each meaningful.** At least one commit per plan step; split big steps (a step that
   touches more than ~400 lines usually becomes 2–4 commits: e.g. models, logic, tests, wiring). Never
   squash, amend pushed commits, or force-push.
3. **Commit messages follow the repo rule** (`CONTRIBUTING.md`): Conventional Commits,
   `type(scope): imperative summary` (≤ ~72 chars), blank line, a short body saying why. Types:
   `feat`, `fix`, `test`, `refactor`, `docs`, `chore`. Scopes: `quiz-v2`, `learning`, `db`,
   `frontend`. Examples: `feat(db): add quiz_v2 items and responses tables`,
   `feat(learning): derive part_of weight on Evidence (A-row Q1)`,
   `test(quiz-v2): grade every sort answer shape`.
4. **Run the checks before every commit** (§6). Never commit red. Never skip, delete, weaken or
   baseline-around a test or ratchet to get green. Never use `--no-verify`.
5. **Learning-system rules** (`docs/learning-loop/invariants.md`): one writer for evidence
   (`apply_graph_update`), only graded answers are evidence, belief changes only by the model's
   arithmetic, void instead of delete, answers withheld until earned, help floor, student text never
   steers the grader, budget check before every model call, encrypt at the boundaries, no student text
   in events. Follow `docs/learning-loop/contributing.md` for every learning-system change, and test it
   in the same commit (spec §21.1–§21.2).
6. **Flags:** none. Quiz v2 is the quiz at `/quiz` (a clean swap, owner 2026-12-08), under the
   `hide_quiz` nav gate. Do not change the old quiz engine the Tutor still runs on.
7. **Migrations** are new, append-only files with a UTC prefix (`date -u +%Y%m%d%H%M%S`), committed
   before (or with) the code that uses them, with RLS and grants. Never edit an existing migration.
8. **Hermetic tests:** every new agent has a function-mode handler; no test calls a live model.
9. **Secrets:** never commit `.env` or keys. `.claude/settings.local.json` is never committed.
10. **Stop and ask** when: the spec is ambiguous or contradicts the code; a test you did not write
    fails and you can't tell why; a change would touch learning-system behaviour beyond spec §19.4;
    you would delete anything not listed in the plan.

## 3. Read first (in this order)

1. This file (also committed at `docs/design/quiz-v2-handoff.md`).
2. `docs/design/quiz-v2.md` — all of it; §0, §8, §9.4, §16, §19, §20, §21 most carefully.
3. `docs/design/quiz-v2-implementation-plan.md`.
4. `docs/learning-loop/README.md`, `invariants.md`, `contributing.md`, `data-model.md`, `flows.md`
   (the quiz section), `operations.md` (test lanes), and the W4 visual-pipeline and W7 docs.
5. `CLAUDE.md` and `CONTRIBUTING.md` at the repo root.
6. `.github/pull_request_template.md` and `.github/workflows/pr-hygiene.yml` (PR title/body rules).
7. `docs/design/quiz-v2-reference/` is the old prototype. It is not the reference for the look
   any more (owner decision, 2026-12-09); the house design system is.

## 4. Setup (once, at the start)

Check each result before moving on. If a step fails, stop and tell the owner exactly what failed.

1. **Kit path.** The owner unzipped `quiz-v2-kit` somewhere; ask for the absolute path if you were not
   given it. Below it is `<kit>`.
2. **Identity.** `git config user.name` and `git config user.email` must print the owner's name and
   email. If either is empty or looks wrong, ask the owner to set it; do not invent one.
3. **No attribution settings.** Create or update `.claude/settings.local.json` in the repo so it
   contains both keys (merge with existing content, keep other keys):
   ```json
   { "includeCoAuthoredBy": false, "attribution": { "commit": "", "pr": "" } }
   ```
   Confirm it is git-ignored (`git check-ignore -v .claude/settings.local.json`); if it is not, ask the
   owner before continuing. Regardless of settings, rule 2.1 applies to you.
4. **Base branch.**
   ```bash
   git status            # must be clean; if not, ask the owner
   git fetch origin
   gh pr view 866 --json state -q .state   # MERGED → base is main; otherwise feat/learning-loop-reland
   git checkout <base> && git pull --ff-only
   ```
   If `gh` is not authenticated, ask the owner to run `gh auth login`, or ask whether #866 has merged.
5. **Baseline.** On the untouched base, run the lanes that can run here (§6 "end of each phase") and
   save the results. Pre-existing failures are not yours: list them for the owner and do not fix them.
6. **Docs commits.** From the repo root:
   ```bash
   bash <kit>/apply-quiz-v2-docs.sh feat/quiz-v2
   git log --format='%an <%ae> | %s' <base>..HEAD | head -80
   git log --format=%B <base>..HEAD | grep -ci 'co-authored-by\|generated with' || true   # must print 0
   ```
   This creates `feat/quiz-v2` with the spec, plan, handoff, reference README and kickoff as many
   commits authored by the owner. If the branch already exists, ask the owner (do not delete it).
7. **Push and open a draft PR.**
   ```bash
   git push -u origin feat/quiz-v2
   gh pr create --draft --base <base> --head feat/quiz-v2 \
     --title "feat(quiz): quiz v2 on the AI learning system" \
     --body-file <kit>/PR-BODY.md
   ```
8. **Report to the owner:** branch, PR URL, commit count, baseline results. Then start Phase 2 step 0
   without waiting (the owner already approved the spec).

## 5. How to work through the plan

- Follow the plan **in order**: Phase 2 steps 0–22, checkpoint, Phase 3 steps 1–20, checkpoint.
- For each step: re-read the spec sections it names → write tests first for logic (graders, evidence
  mapping, planner, fit, usefulness, copy check, hints, retry, diagrams) → implement → run checks →
  commit (one or more) → push every 2–4 commits → tick the step in the PR body checklist
  (`gh pr view --json body -q .body > /tmp/body.md`, edit, `gh pr edit --body-file /tmp/body.md`).
- **Reuse, don't duplicate.** Spec §19.1 lists the learning-system modules to reuse. If you are writing
  a second version of one, stop and use the existing one.
- **Amendments Q1–Q10:** each its own commit with its §21.1 tests; add an A-row to the learning-loop
  spec's §13 table (find it with `git grep -l "A145" docs`) and a line to
  `docs/learning-loop/amendments.md`, each marked "approved by owner (2026-12-03)", using the next free
  A-numbers.
- **Model ids:** for new slots, copy the exact Haiku model id and effort conventions already used in
  `agents/_providers.py` `_DEFAULTS`; add matching `_ANTHROPIC_EFFORT` and `_GEMINI_FALLBACKS`
  entries following the neighbours.
- **Look (Phase 3).** Build each screen with the house components (`frontend/src/components/ui/`)
  in the app shell. Nothing is built against the prototype and there are no visual specs against it.
- **Question quality is the point.** Implement §16 exactly, make every §17 scenario work, label every
  item's source honestly.

## 6. Checks

Before **every** backend commit (from `backend/`, with the repo's venv active):
```bash
ruff check .
python scripts/lint_ratchet.py
lint-imports
python scripts/type_ratchet.py
python -m pytest tests/ -q -k "quiz_v2 or wipe or bundle or purge or flags or learning"
```
Before **every** frontend commit (from `frontend/`):
```bash
npx eslint . --max-warnings=0
npm run typecheck
npm test          # vitest; includes the complexity and file-size ratchets
```
A frontend file may not exceed 800 lines (split into modules instead).

At the **end of each phase** (spec §21.3), run everything that can run on this machine:
- Full backend unit lane:
  `python -m pytest tests/ -q --ignore=tests/evals --ignore=tests/test_docling_integration.py --ignore=tests/test_ocr_pipeline.py --ignore=tests/test_extraction_backends.py`
- Integration (needs Docker + Supabase CLI): `supabase start`, apply migrations, then
  `SAPLING_MODEL_MODE=function SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e RUN_INTEGRATION=1 python -m pytest -m integration -q`
- E2E: `make e2e` (the existing `learn-loop.spec.ts` must stay green, plus the
  new `quiz-v2*.spec.ts`).
- Oracles: `source .e2e/env.sh && cd backend && venv/bin/python -m e2e_oracles` (incl. `--check quiz_v2`).
- Accessibility: `cd frontend && npx playwright test e2e/a11y.spec.ts e2e/quiz-v2-a11y.spec.ts`.
- Real model, for a change to the writer, a type's shape, the gates or the checks:
  `cd backend && venv/bin/python -m scripts.quiz_v2_generate_all_types` (`ANTHROPIC_API_KEY`, no
  database). Function mode cannot plan `calc`, `steps`, `passage` or `highlight`, so this is where
  those are run.

If a lane cannot run here (no Docker, no Supabase CLI, no browsers), say so plainly in the checkpoint
report, run all the others, and ask the owner to run the missing one. Never claim a lane passed that
you did not run. The draft PR's CI runs on every push; check it with `gh pr checks` and fix red CI
before continuing.

## 7. Checkpoints (stop and report, then wait)

**After setup:** report and continue (no wait).
**After Phase 2:** what was built (by step), commit count, every lane's result, simulation report
(spec §21.4 step 2), anything deferred. Wait for "go" before Phase 3.
**After Phase 3:** same, plus screenshots of each screen. Then:
- fill in the PR body's acceptance criteria and test results;
- `gh pr ready` only when the owner says so;
- help the owner with the §21.4 gate (staging check with 20 staff sessions, live eval, sign-off). You
  cannot do the staging/live parts alone; give them the exact commands and what to look for.

**Merging:** tell the owner to merge with a **merge commit** (not squash), so every commit stays in
history (`CONTRIBUTING.md` allows both; squash would collapse them into one).

**Rollout (owner, after merge):** `docs/design/quiz-v2-rollout.md`. There is no XP backfill to run.
Phase 4 is a new PR afterwards.

## 8. Continuing in a new session

1. `git checkout feat/quiz-v2 && git pull --ff-only`
2. `git log --oneline <base>..HEAD` and the PR body checklist → last finished step.
3. Re-read this file and the spec sections for the next step.
4. Continue from the next unfinished step. Never rewrite pushed commits.

## 9. Troubleshooting

| problem | do this |
|---|---|
| A commit contains `Co-authored-by` or "Generated with" | Stop. Fix settings (§4.3). If not pushed: `git commit --amend` to remove it. If pushed: tell the owner; never force-push without their explicit OK. |
| Base branch moved | `git fetch && git merge origin/<base>` (never rebase pushed commits); resolve; run all checks; commit the merge. Ask if a conflict touches learning-system logic. |
| #866 merged mid-work | `gh pr edit --base main`, `git merge origin/main`, checks, push. |
| Learning-loop invariant test fails | Your change broke a rule: fix the change, not the test. A rule change needs a spec A-row and the owner. |
| Ratchet fails on something you fixed | Run its `--shrink` / `:shrink` command and commit the baseline separately. |
| Ratchet fails on something you added | Refactor until it passes; never add to a baseline. |
| A live model is called in tests | Add the missing function-mode handler. |
| PR hygiene check fails | Title must be `feat(quiz): …`; body must keep filled-in "User story" and "Acceptance criteria" sections. |
| A step is much bigger than expected | Split into more commits; mention it at the checkpoint. |
| Undecided product question | Ask the owner; record the answer in spec §15 in a `docs(quiz-v2)` commit. |

## 10. Definition of done (for this PR)

- Docs commits + implementation commits, all authored by the owner, none with AI attribution, all
  Conventional Commits.
- Every plan step for Phases 2–3 ticked; every §6 lane green (or explicitly run by the owner); CI green.
- All 26 types work end to end on the house design system; every graded answer reaches the learning system
  exactly as spec §8.2 says; the mastery change is shown per answer and no XP is awarded.
- Simulation report attached; the §21.4 staging/live steps handed to the owner with instructions.

---

## Start prompt (the owner pastes this into Claude Code from the Sapling repo root)

> Read `<kit>/CLAUDE-CODE-HANDOFF.md` (the quiz-v2 kit is at `<kit>`) and do everything in it, starting
> with §4 Setup. Follow its hard rules exactly: no AI attribution of any kind, many Conventional-Commit
> commits authored by me, all checks before every commit, every learning-system change tested in the
> same commit. All product decisions are already made in the spec; stop at each checkpoint and report.

---

## 11. Autonomy rules (owner, 2026-12-03) — these override §7 and §9

The owner amended this handoff after setup. Later sessions follow §11 where it differs from §7.

### 11.1 No-attribution guard

`.claude/settings.local.json` cannot be written from a session (the harness refuses it), so the
no-attribution rule is enforced by a **`commit-msg` hook in the repository's shared hooks folder**
(`$(git rev-parse --git-common-dir)/hooks/commit-msg`, shared by every worktree). It deletes only:

- lines matching `^Co-Authored-By:.*(Claude|anthropic)` (case-insensitive),
- lines containing `Generated with [Claude Code]`,
- lines starting with `Claude-Session:`,

and then chains to any pre-existing `commit-msg` hook. It is a safety net, not a licence: hard rule
2.1 still binds, and **every PR body and comment is checked for those strings before it is posted**.

### 11.2 Docker and the heavy lanes

Start Docker Desktop without asking
(`powershell -Command "Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe'"`), poll
`docker info` every 10 s for up to 4 minutes, then run the integration, E2E, oracle and accessibility
lanes and put their results in the PR description. Run those lanes at every phase end. If Docker is
absent or will not start, say so once in the next report and carry on with every other lane.

### 11.3 Known baseline failures (inherited from PR #866 — do not fix them here)

| lane | allowed failure |
|---|---|
| `python scripts/type_ratchet.py` | **exactly one**: `services/study_guides/verify.py::reportReturnType` (line 127, `Type "Item" is not assignable to return type "Block"`). Confirm before every commit that the ratchet reports that one error and nothing new. When a merge from the base fixes it, the exception ends. |
| frontend `npm test` | the recorded flaky files listed in the PR description, and nothing else. A commit may not add a failure outside that list. |
| `Security` workflow | `npm audit` on `ws` (GHSA-37g9-w4hg-h9qr), inherited from the base branch. |

No other red check may be committed.

### 11.4 Work without stopping at checkpoints

Run the plan straight through. At the end of Phase 2, post the checkpoint report as a **PR comment**
and go directly into Phase 3. Stop only for §11.6.

### 11.5 Visual reference

No longer applies. The export arrived and the screens were matched to it, and on 2026-12-09 the owner
made the house design system the authority for the look. The visual specs against the prototype are deleted.

### 11.6 The only reasons to stop

1. A learning-system change beyond spec §19.4.
2. A spec-versus-code contradiction that the spec cannot settle.
3. Deleting something the plan does not list.
4. A credential or account this session does not have.

Anything else that is unclear: pick the option most consistent with the spec, record it in spec §15 as
**"decided by Claude Code, pending owner review"** in a `docs(quiz-v2)` commit, and continue.

### 11.7 End of Phase 3

Get every lane and CI green and fill in the PR body. Write `docs/design/quiz-v2-rollout.md` with the
exact staging and live-eval commands, the staff checklist, the chunk-profile backfill, and
the Phase 4 kickoff prompt. Post a final PR comment summarising everything. **Do not mark the PR ready
for review and do not merge** — both are the owner's.
