# Quiz v2 — implementation plan for Claude Code

Read `docs/design/quiz-v2.md` first; it is the spec. This file is the order of work.
The visual reference is the "Sapling Quiz Design Handoff" artifact (`project/Quiz Simulation.dc.html`
and friends), exported into `docs/design/quiz-v2-reference/` before Phase 3 so the frontend can be
matched 1:1.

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

