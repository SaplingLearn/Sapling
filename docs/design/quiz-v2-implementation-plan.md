> **SUPERSEDED (2026-12-07). Do not work from this file.**
> The one instruction document for quiz v2 is `design-handoff/BUILD.md`.
> This file is kept for history only; parts of it are known to be wrong
> (notably the component inventory, which lists built components as missing).

# Quiz v2 — implementation plan for Claude Code

> **SUPERSEDED (2026-12-06).** This file predates the design handoff and is kept only
> for history. The current brief — state, slices, decisions, what is left — is
> `docs/design/quiz-v2-takeover.md`. It also references two files that were deleted
> in slice 0. Do not plan work from this document.

Read `docs/design/quiz-v2.md` first; it is the spec. This file is the order of work.
The visual reference is the "Sapling Quiz Design Handoff" artifact (`project/Quiz Simulation.dc.html`
and friends), exported into `docs/design/quiz-v2-reference/` before Phase 3 so the frontend can be
matched 1:1.

**Every UI step below is specified by that folder, not by the spec prose.** Before building any
screen, open its frames there and work from them; where the reference and the spec disagree about
a layout, a word on a button or a motion, the reference wins. `docs/design/quiz-v2-design-inventory.md`
lists every frame in every file, what it is, and whether it is built — read it before starting a
UI step and update it when one lands. The first pass at Phase 3 was built from the spec alone:
every behaviour worked, five panels were missing entirely, and nothing looked like the design,
because a spec-driven checklist has no row for a surface the spec never mentions.

## Ground rules

- Branch `feat/quiz-v2` off the learning-system branch (PR #866, `feat/learning-loop-reland`), or off
  `main` once #866 has merged. Read `docs/learning-loop/README.md`, `invariants.md` and
  `contributing.md` first.
- **Phases 2 and 3 are one PR** (`feat/quiz-v2`). **Phase 4 is a separate PR** after `quiz_v2` reaches
  100%; it is not part of this work.
- **At least one commit per numbered step below** (split big steps). Messages follow the repo's
  Conventional Commits rule (`CONTRIBUTING.md`): `type(scope): imperative summary` under ~72 characters,
  plus a body saying why. Types: `feat`, `fix`, `test`, `refactor`, `docs`, `chore`. Scopes:
  `quiz-v2`, `learning`, `xp`, `db`, `frontend`. Examples:
  `feat(db): add quiz_v2 sessions table`, `feat(learning): part_of weight on Evidence (A-row Q1)`,
  `test(quiz-v2): learner-model outcome tests`.
- Follow `CLAUDE.md`: domain package (`services/quiz_v2/`), thin routes, `errors.py`, async DB twins in
  async handlers, migrations append-only with UTC prefixes (`date -u +%Y%m%d%H%M%S`), new per-user
  tables in wipe + bundle + purge, new agent slots in `agents/_providers.py` `_DEFAULTS` +
  `_ANTHROPIC_EFFORT` + `_GEMINI_FALLBACKS`.
- **Models:** every new quiz_v2 slot defaults to Haiku 5.5 (the same model id `_DEFAULTS` uses for the
  existing Haiku slots); no Sonnet escalation anywhere. Do not change the learning loop's slots.
- Everything new is behind the `quiz_v2` flag (and XP display behind `mastery_xp`). Do **not** change
  the old quiz's behaviour or its journeys.
- Checks per backend commit (from `backend/`): `ruff check .`, `python scripts/lint_ratchet.py`,
  `lint-imports`, `python scripts/type_ratchet.py`,
  `python -m pytest tests/ -q -k "quiz_v2 or wipe or bundle or purge or flags or learning or xp or gamification"`.
  Per frontend commit (from `frontend/`): `npx eslint . --max-warnings=0`, `npm run typecheck`,
  `npm test` (includes the complexity and file-size ratchets).
- Every learning-system change must be **checked and tested** per spec §21 in the same commit.
- Learning-system amendments (spec §19.4, Q1–Q10) are approved by the owner: record each as an A-row
  "approved by owner" in the learning-loop spec's §13 table and in `docs/learning-loop/amendments.md`
  in the same commit. Do not add channels.
- If something in the spec is impossible or contradicts the code, stop and ask the owner; record the
  answer in spec §15 in a `docs(quiz-v2)` commit.

## Phase 2 — backend

0. **shared helpers** — move the pieces of the old quiz that v2 reuses (text/number normalisers from
   `services/quiz/grading.py`, `identity.question_hash`, `repetition`, `algebra`, `limits`) into
   `services/quiz_v2/shared/`, and make the old modules import them from there (no behaviour change,
   old tests stay green). This is what lets Phase 4 delete the old package cleanly.
1. **flags** — register `quiz_v2` (per-user, client-visible, default off) and `mastery_xp` (client-visible,
   default off; turned on for everyone at once) in `services/feature_flags.py` REGISTRY + migration
   `…_quiz_v2_flag.sql` + `NAV_FEATURE_API` entry for `/api/quiz/v2`. Tests: flags listed, router 404s
   when off.
2. **migration: sessions** — `quiz_sessions` (spec §3.1), RLS + grants, indexes.
3. **migration: items/responses/events** — §3.2–3.4, UNIQUE `(item_id, round, attempt)`.
4. **migration: sources** — §3.5.
5. **migration: mastery XP** — `mastery_xp_events` + `users.mastery_xp` (spec §3.6b), RLS (own SELECT,
   service-only writes).
6. **wipe/bundle/purge** — add every new per-user table (sessions, items, responses, events, source
   sets, blueprints, `mastery_xp_events`) to `account_wipe`, `account_bundle` (recompute
   `users.mastery_xp` on import like `total_xp`), purge; update their tests.
7. **types package** — `services/quiz_v2/types/` one module per type (26): Pydantic payload, key,
   answer models + `validate(item)` + `answered(answer)`. Unit tests per type.
8. **parsers** — `services/quiz_v2/parse.py`: numbers, units, text normalisation (import the shared
   helpers, don't copy). Tests.
9. **deterministic graders** — `services/quiz_v2/grading/` per type, returning `{credit, outcome,
   parts, feedback}` per spec §4/§5.1. Table-driven tests: correct / partial / wrong / garbage.
10. **AI grading adapter** — `services/quiz_v2/grading/ai.py` over the loop's `agents/grader.py`
    (second opinion, `grade_checkpoint`), v2 rubrics, cache, timeout/low confidence → ungraded.
    Tests incl. timeout → ungraded and checkpoint recovery.
11. **amendments Q1–Q2** — `part_of` and `near` flags in `learning/evidence.py::evidence_weight`; tests.
11b. **copy check (Q9)** — `services/quiz_v2/grading/copy_check.py` (pure, over `stem_match` / `leak` /
    `answer_guard` primitives) + the `assisted` derivation in `learning/evidence.py`; §21.1 tests.
11c. **journal columns (Q3)** — `surface_type` / `part_index` on `node_mastery_events` +
    `apply_graph_update` pass-through.
11d. **evidence mapping** — `services/quiz_v2/evidence.py` (pure): response → list of `Evidence`
    (channel table §8.2, parts, near, help floor, recheck, exclusions); committed per graded answer in
    one evidence transaction keyed by the response id. Tests assert BKT outcomes, incl. three strong
    unassisted → mastered.
11e. **misconceptions** — record/resolve through `learning/misconceptions.py` for all v2 types (§5.5).
11f. **rollups + stale** — readiness/course rollups and stale flags from the learner model (§8.4–8.6).
12. **shown mastery + mastery XP (Q10)** — `learning/shown_mastery.py` (the graph's displayed number;
    switch the graph read to it), `learning/mastery_xp.py` (pure), `services/mastery_xp_service.py`
    (`sync`, the only writer of `mastery_xp_events`), `services/xp_source.py` seam (flag on → mastery
    ledger, ×10 level divisor and daily goal; flag off → existing ledger) wired into
    `gamification_service`, leaderboard, `/activity`, achievement readers `level` and `xp_in_day`;
    hourly sync on `/me`; `scripts/backfill_mastery_xp.py` (idempotent, `cause='baseline'`). Add the pure
    modules to the invariant suite's scans. Tests per spec §21.1 "§9.4 mastery XP".
12b. **retry picker** — `services/quiz_v2/retry.py` (§9.3). Tests.
12c. **chunk profiles** — migration for `chunk_profiles` (§3.5b), slot `quiz_v2_profile`, job
    `quiz_v2.profile_chunk` (registered in `worker/__main__.py::HANDLER_MODULES`), enqueued from
    `services/document_indexing.py` after a chunk is written, plus `scripts/backfill_chunk_profiles.py`.
    Function-mode handler. Tests.
13. **grounding** — `services/quiz_v2/grounding.py`: retrieval per concept/section on top of
    `services/quiz/grounding.py::_course_material`, relevance rerank (slot `quiz_v2_relevance`),
    source-mode decision (§6.2). Tests with fake chunks: material / catalog / general.
14. **planner** — `services/quiz_v2/planner.py` (§6.3): concept split, type fit, difficulty, prereq
    warm-ups, preference nudges (`quiz_type_prefs` in `user_settings` JSON). Tests.
15. **writer agent** — `agents/quiz_v2_writer.py` + slot `quiz_v2_write`, batched discriminated-union
    schema, quality rules prompt (§6.4), function-mode handler returning the simulation's questions.
    Schema-states test.
15a. **shared scenarios** — planner groups (§4.0), group payload, group gated as a whole, group-aware
    retry isomorphs. Tests.
15b. **type-fit rules** — `services/quiz_v2/fit.py`: the §16.2 table as code, with substitution notes
    for the preview. Table-driven tests incl. the §17 scenarios.
15c. **label diagrams** — curated template registry (ids + slot anchors, shared with the frontend as
    JSON), `agents/quiz_v2_diagram.py` + slot `quiz_v2_diagram` (typed spec, §4.16), validation
    (schema, geometry, label relevance), blind solve on `quiz_check`, regenerate-once, substitution.
    Function-mode handler. Tests per §21.1 "§4.16 generated diagrams".
16. **gates** — every v2 item through `learning/quiz_gates.py` (concept check + blind solve on
    `quiz_check`) and `item_lint`; verdicts drive serve / evidence (§6.5, §19.1).
16b. **checking** — `services/quiz_v2/checking.py`: validation, recompute, repetition guard, top-up
    (§6.5). Tests.
16c. **usefulness score** — `services/quiz_v2/usefulness.py` (§16.3): components, thresholds,
    regenerate-once, keep-best, session average gate; `generation_meta`; "Why this question?" payload
    (§16.5). Tests.
17. **session service** — `services/quiz_v2/sessions.py`: create (SSE generator with the four steps +
    tips), get, start (with `mastery_xp` decay sync), stopwatch heartbeat, abandon, resume, complete
    (claim-once: streak, completion achievements, summary), history.
17b. **adaptivity** — band-controller swap of the next item from spares (§19.3.1), prerequisite repair
    (§19.3.3), interleaving of confusable partners (§19.3.8).
17c. **hints (Q4)** — `services/quiz_v2/hints.py`: H1–H3 via `learning/ladder.py` + leak check; help
    ledger writes. Tests: no key ever in a hint.
17d. **retry isomorphs (Q5)** — spares per item, surface-aware picker, review-queue hand-off.
18. **item service** — answer (idempotent via `client_request_id`; grade → evidence transaction →
    `mastery_xp.sync` → response with mastery and XP), hint, skip/returning, self-assess, dialogue
    turns (≤ 6), report.
19. **routes** — `routes/quiz_v2.py` thin handlers, error envelope, mounted in `main.py` behind the flag.
    API tests for every endpoint × every status in spec §7.
20. **practice from your files** — source sets + blueprint agent + twin generation (§6.8). Tests.
20b. **learning-system feeds** — format profile (Q6, `learning/format_profile.py` pure + learner brief
    read), reasons stored like W2.3, item stats per type, calibration coverage, reports through
    `item_reports`, staff "propose as check-item seed" (Q7).
20c. **handoffs** — results next step and Tutor close CTAs through `learningHandoffs.ts` contracts
    (backend payload side).
21. **observability** — events (§13), `record_agent_usage` request ids, admin analytics rollup fields.
21b. **learning outcome tests** — `tests/test_quiz_v2_learning_outcomes.py` (§21.2, all ten cases against
    the real BKT/FSRS code), integration cases (§21.3), and the `quiz_v2` oracle judge.
21c. **learning simulation** — `scripts/quiz_v2_learning_sim.py` (§21.4 step 2) with a test on a small
    fixed seed; report pasted into the PR description.
22. **docs** — `CLAUDE.md` repo map, `docs/api.md` for `/api/quiz/v2`, `.env.example` + README for any
    new env var (slot overrides), the Q10 note in the W7 doc.

**Phase 2 checkpoint:** stop and report (see handoff §6).

## Phase 3 — frontend

1. **api + types** — `lib/quizV2/types.ts` (mirrors the Pydantic models), `lib/quizV2/api.ts`
   (SSE client, retries with `client_request_id`). Tests.
2. **machine** — `lib/quizV2/machine.ts` state machine + `useQuizV2Session`. Transition tests.
3. **chrome** — progress bar, stopwatch (on/off, pause, hide; same width when hidden/paused), keyboard +
   "?" buttons, wager bar, hint/skip, toasts, **XP chip** in the top bar (hidden when `mastery_xp` off).
4. **how-to previews** — port `qtype-previews.js` to `components/quizV2/previews/` (React, same
   keyframes and captions).
5. **types A** — mc (single/multi/calc variant), tf (incl. calc variant), fill, short (+ dictation hook,
   Web Speech API only, mic hidden when unsupported).
6. **types B** — data, passage (two scrolling columns, page fixed), design, scenario, why, case.
7. **types C** — explain, connect, compare, flaw, dialogue.
8. **types D** — label (curated templates + `GeneratedDiagram` renderer: React SVG elements from the
   typed spec, allow-listed shapes, token colours, no `dangerouslySetInnerHTML`, "AI-drawn diagram"
   tag), sequence/rank (drag + keyboard), sketch, sort, highlight, position.
9. **types E** — calc (+ work lines), steps, manip, predict, build.
10. **feedback states** — correct / partial / wrong / ungraded (+ self-assess) / try again / report, each
    with the mastery line and XP change (or the unmoved reason).
11. **setup screen** — concept tiles, sections, related, length, presets ("Best for next exam" simple
    button), type picker ("N out of 26 types chosen", hover previews), stopwatch + prereq switches,
    back link by `from`.
11b. **learning handoffs** — summary next step, Tutor close "Quiz this concept", Due on Study links, via
    `lib/learningHandoffs.ts`.
12. **builder + hub hooks** — Builder tray "Set up quiz", Study hub "Resume quiz" card, Up next → preview,
    roadmap "Quiz this concept" → Setup.
13. **preview + loading** — session preview, loading steps, rotating tips card (not a banner).
14. **retry + summary** — retry intro (max 5, reasons, review-queue line), summary (answers grid, stats,
    mastery bars incl. 100%, XP gained/lost this session, time chart, What you learned).
15. **resume, leave, errors** — leave dialog, resume, offline, generation error, not-enough-items.
16. **gamification display** — hero card, leaderboard and activity read the seam's numbers (backend
    already switched); level/daily-goal copy fits the ×10 scale; no level-down toast.
17. **route switch** — `/quiz` renders `QuizV2Root` when `useFlag('quiz_v2')`, else the old screen.
18. **learning journeys** — `frontend/e2e/quiz-v2-learning.spec.ts` (§21.3) beside `learn-loop.spec.ts`
    and `quiz-learning.spec.ts`, which must stay green.
19. **e2e** — full session through all 26 types (function mode), retry, resume, ungraded, files, flag
    off, `mastery_xp` on/off; visual specs against the reference frames at 1440×900.
20. **cleanup** — `docs/frontend-testids.md`, a11y pass (labels, focus, keyboard for every drag type).

### Phase 3b — the design handoff, frame by frame

Driven by `docs/design/quiz-v2-design-inventory.md`, which holds the full frame list and the
current status of each. In the order a student meets them:

21. **design foundations** — the raised surface, the 36px pill, the verdict badge and the twenty
    `qs-*` keyframes as one kit (`quizV2.module.css`, `kit.tsx`, the `--raise-*` tokens), so the
    same control cannot look different on three screens.
22. **session chrome** — the 76px header (leave, the 16px progress pill, the stopwatch cluster,
    the XP star and its float, the shortcuts button), the 52px meta row (concept, source,
    "Skipped earlier", "Retry round", time on this question, the wager chip), the 1000px body and
    the slide between questions.
23. **the panels** — the study-guide drawer (`G`), the keyboard-shortcut card, the toasts, the
    how-to-answer popover, why-this-question, the leave dialog.
24. **raised pass over all 26 renderers** — options, drag cards, diagram labels, sequence rows,
    Lock in, toolbars, slider thumbs; text inputs stay flat. Plus the per-type `revealed` and
    `disabled` states the component files show and React has no equivalent for yet.
25. **feedback to the design** — the three banners, Try again with its attempt counter, the
    reveal, the self-explanation prompt, Check's checking and error states, the stuck path.
26. **the summary** — banded layout, answers grid, mastery bars, time chart, "What you learned",
    confetti.
27. **Quick Reviews** — `16-review-card`, `16-review-done`.
28. **Practice from your files** (§6.8) — the `pe-*` frames: upload, reading, blueprint,
    settings, library.
29. **the launcher's Map view** and its course / focus menus.
30. **the app hooks** — Study Hub v3's up-next and roadmap ⋯ menu, Study Guide v2's two quiz
    links, the Knowledge Tree concept panel, Settings v2's "Hints before skip" / "Skip anytime".

**Phase 3 checkpoint:** stop and report. Then the §21.4 gate (the owner runs staging and live parts).

## Phase 4 — separate follow-up PR (not part of this work)

After `quiz_v2` is at 100%, a new branch from `main` and a new PR work through spec §18 top to bottom
(one commit per row group): switch every dependent to v2, delete the old quiz code and journeys, mount
v2 at `/api/quiz` with a one-release 301 shim, remove the `quiz_v2` flag and Exam Twin (Q8), archive the
old tables, retire old docs, and make the §18 "Done means" grep clean. Before starting it, the owner
answers whether `20261114010000_quiz_practice_retries.sql` was applied (§22).

## Before starting

- Close PR #846 with a link to the spec (§22) — the owner does this.
- Record baseline test results on the untouched branch.
