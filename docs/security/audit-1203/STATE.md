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
| 1 PostgREST filter sweep | done | phase-1-postgrest-filters.md, backend/tests/test_aud1203_p1_postgrest_filters.py |
| 2 auth and session | not started | phase-2-auth-session.md |
| 3 isolation map | not started | phase-3-isolation-map.md |
| 4 confirm on the range | not started | phase-4-range.md |
| 5 uploads and parsers | not started | phase-5-uploads-parsers.md |
| 6 Clov prompt injection | not started | phase-6-clov-injection.md |
| 7 wrap | not started | REPORT.md, draft PR, Trov handoff |

## What's next

Phase 2 (auth and session, code only).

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
4. **Phase 1 wrote xfail tests for a LOW finding.** The brief asks for tests
   at medium and up, and phase 1 found nothing that high. AUD-P1-01 is the
   exact question the brief asked about three call sites, so it gets four
   strict-xfail tests on representative sites (they flip when a quoting
   in-list builder lands) rather than an empty test file.
5. **Phase 1 treats "the id was read from the database" as safe only after
   checking how that id is minted.** Id columns are `TEXT`, not `uuid`, so
   each chain was followed to a `uuid4()`, a content hash, a foreign key to
   one of those, or `user_<google id>`.

6. **The range boots from this branch, and is held, not `--run`.** The Trov
   `sec-range` profile clones main and runs `daytona-bootstrap.sh --run` (one
   `make sec`, then teardown). Phase 4 passes `branch:
   sec/overnight-audit-1203` so the range has tonight's tooling, then holds
   the range itself (`make sec-up`) after the boot step.
7. **No capped model key is provided** (checked read-only at 10:00 UTC: the
   `sec-range` profile sets no environment variables). Unless an
   `ANTHROPIC_API_KEY` that is clearly a capped range key turns up inside the
   sandbox at boot, phase 6 runs in function mode plus code review. No other
   key will be looked for.

## Suspect list (for phase 4 to confirm or kill)

Phase 1 found nothing reachable with attacker input, so these are cheap
NEGATIVE confirmations: each should come back safe. Any other answer is a
finding. `<id>` is the persona's own user id unless said otherwise.

- **P1-S1, `eq.` takes a request id literally.** As `sec-user-outsider`:
  `GET /api/notes/user/<id>?course_id=x,y)` and
  `GET /api/notes/user/<id>?course_id=x),user_id.neq.(zz`. Safe: 200 with an
  empty list both times. A 500, or any note of `rich-user-active`, is a finding.
- **P1-S2, the onboarding in-list is quoted.** As `sec-user-outsider`, send
  `POST /api/onboarding/profile` (the caller of `_known_course_ids`,
  `routes/onboarding.py:258`) with `course_ids: ["a,b", "c)", "d\"e"]`. Safe: 422
  `no_known_courses`. A 500 means a value split or closed the list.
- **P1-S3, catalog search cannot be reshaped.** No session:
  `GET /api/onboarding/courses?q=a)b,(c`, `?q=*`, `?q=%25`,
  `?q=x),id.neq.(y`. Safe: 200 with `courses` (empty, or ordinary matches for
  the letters). A 500 is a finding.
- **P1-S4, username check ignores wildcards.** As `sec-user-outsider`:
  `GET /api/profile/username/check?username=*` and `?username=a%25`. Safe:
  `{"available": false, "reason": "invalid"}`. "taken" would mean the
  wildcard reached the query and the regex did not run first.
- **P1-S5, study-guide ids are quoted.** As `rich-user-second`: create a
  study guide (`POST /api/study-guide/<id>/guides`, body per
  `models/study_guide.py`) with
  an exam id and a material id of `x,y)`. Safe: 404 or 422. A 500, or a guide
  that lists a document of `rich-user-active`, is a finding.
- **P1-S6, settles "maybe 1" in the phase file (range only).** The range signs
  in through test-login, so a user id there can be any string, which prod's
  `user_<google id>` never is. Seed one persona whose id contains a comma and
  a paren, earn it one XP event, then load the leaderboard as
  `rich-user-active` (`GET /api/gamification/leaderboard?user_id=<id>&scope=everyone`). Expected with today's code: a 500 (the
  bare in-list at `routes/gamification.py:134` is refused by PostgREST). That
  is AUD-P1-01 shown end to end. It is NOT a prod finding; record what
  PostgREST answers and delete the persona.

## Findings so far

- **AUD-P1-01, low.** 65 `in.(…)` filters in the request/worker path are
  built with a bare `','.join(ids)`. All are fed server-minted ids read back
  from the database, so none is reachable today; they are safe by convention
  only (ids are `TEXT`, `models.Id` checks length only, queries run as the
  service role). Fix is one quoting `in_list()` helper plus a source ratchet.
  Tests: `backend/tests/test_aud1203_p1_postgrest_filters.py` (4 strict xfail).

Phase 1 found nothing at medium or above. The owner's three sites
(`notes_service.py:348`, `academics.py:562` and `:576`) take DB ids only:
confirmed.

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
