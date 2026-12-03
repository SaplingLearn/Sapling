# Audit 12-03: run state

The run's memory. Reread this and the `phase-*.md` files after any compaction,
before doing anything else. The brief is `PROMPT.md` (Trov handoff #43).

- Branch: `sec/overnight-audit-1203`, from main `df727b1d1`
- Worktree: `/home/andresl/Projects/sapling-sec-audit` (the primary checkout is
  on another branch with uncommitted work and is not touched)
- Started: 2026-12-03 09:47 UTC
- Trov: organization SaplingLearn, as @andres; handoff #43 claimed

## Phase status

| Phase | Status | Output |
|---|---|---|
| 0 setup | done | this file, PROMPT.md |
| 1 PostgREST filter sweep | not started | phase-1-postgrest-filters.md |
| 2 auth and session | not started | phase-2-auth-session.md |
| 3 isolation map | not started | phase-3-isolation-map.md |
| 4 confirm on the range | not started | phase-4-range.md |
| 5 uploads and parsers | not started | phase-5-uploads-parsers.md |
| 6 Clov prompt injection | not started | phase-6-clov-injection.md |
| 7 wrap | not started | REPORT.md, draft PR, Trov handoff |

## What's next

Phase 1.

## Decisions (made for the owner while they slept)

1. **Worktree, not the primary checkout.** The primary tree is on
   `feat/landing-look-switcher` with 46 uncommitted files, so the audit runs in
   its own worktree off `origin/main`.
2. **Audit docs go in the repo, not Trov.** A standing rule (2026-11-25) sends
   doc content to Trov, but the brief names `docs/security/audit-1203/`
   explicitly and is newer, so the brief wins for this run.
3. **Tests run with the primary checkout's venv** from the worktree's
   `backend/` (a fresh worktree has none), with dummy values for the seven
   required env vars. No `.env` is copied into the worktree.

## Suspect list (for phase 4 to confirm or kill)

None yet.

## Findings so far

None yet.

## Range

Not booted (phase 4).

- Sandbox id:
- Backend URL:
- Frontend URL:

## Model spend

$0.00 of the $9.00 cap (phase 6 only).

## Blocked

Nothing.

## How to run a test here

```
cd /home/andresl/Projects/sapling-sec-audit/backend
env ANTHROPIC_API_KEY=dummy GEMINI_API_KEY=dummy \
  ENCRYPTION_KEY=$(printf '0%.0s' $(seq 64)) SESSION_SECRET=$(printf 's%.0s' $(seq 48)) \
  SUPABASE_URL=http://localhost:54321 SUPABASE_KEY=dummy SUPABASE_SERVICE_KEY=dummy \
  /home/andresl/Projects/sapling/backend/venv/bin/python -m pytest tests/<file> -q
```

Do NOT export `SAPLING_MODEL_MODE` for the hermetic suite. Do NOT run anything
marked `integration` locally: that lane truncates whatever database
`backend/.env` names.
