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
| 2 auth and session | done | phase-2-auth-session.md, backend/tests/test_aud1203_p2_auth_session.py |
| 3 isolation map | not started | phase-3-isolation-map.md |
| 4 confirm on the range | not started | phase-4-range.md |
| 5 uploads and parsers | not started | phase-5-uploads-parsers.md |
| 6 Clov prompt injection | not started | phase-6-clov-injection.md |
| 7 wrap | not started | REPORT.md, draft PR, Trov handoff |

## What's next

Phase 3 (isolation map, code only). Two leads handed over from phase 2: the
browser-held realtime JWT is a `role=authenticated` credential at PostgREST
(suspect P2-S6), and `app_auth.chunk_in_reader_school` trusts `p_reader`
whenever `app_auth.uid()` is NULL, which it is for that token.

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

8. **Phase 2 files a "needs a sibling subdomain" issue as a low finding, not
   a maybe (AUD-P2-02).** The repo's own sec2 M1 work (host-only cookies, the
   Origin check) names that attacker as in scope, so a cookie left out of it
   is a gap against the stated threat model.
9. **One phase 2 xfail contradicts an existing passing test.**
   `test_a_public_hostname_over_plain_http_is_a_deployment` asks for the
   opposite of `test_config_validation_failclosed.py::test_local_or_plain_http_frontend_is_not_a_marker[http://staging.saplinglearn.com]`.
   Both are left as they are; the fix for AUD-P2-01 has to change the old one.
10. **The sliding session renewal (PR #984) was not reviewed.** It is not on
    this branch (`df727b1d1`): a session here is 7 days absolute. The checks
    it needs are listed in the phase 2 file, section 2.
11. **A possible calendar-connect break is recorded, not verified.** Since
    the session cookie became host-only on the frontend host, the calendar
    state cookie is set there, while the documented `GOOGLE_REDIRECT_URI` is
    on the API host. Checking it needs a deployed environment, which this run
    never touches. It is a note under AUD-P2-02 for the owner.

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

### From phase 2 (auth and session)

The range signs in with `POST /api/auth/test-login {"user_id": ...}`, which
answers `token`, `handoff_token`, `signin_nonce` and sets the plain
`sapling_session` cookie (http). Most of these are negative confirmations.
"Forge" below means signing a session with the range's own `SESSION_SECRET`
(read it from the sandbox's `backend/.env`), which is fair on the range and
is not an attack.

- **P2-S1, a handoff is not a session.** As `sec-user-outsider`: take
  `handoff_token` from test-login and send it as the cookie
  `sapling_session=<handoff_token>` to `GET /api/auth/me`. Safe: 401
  `Invalid session token`. A 200 is a finding.
- **P2-S2, the handoff is single use and bound (and maybe M1).** As
  `sec-user-outsider`: `POST /api/auth/handoff/exchange
  {"token": <handoff_token>, "nonce": "<43 chars of your own>"}`. Safe: 401.
  Then the same token with the real `signin_nonce`: 200 `{"user_id"}` (this
  shows M1: the wrong-browser try did not spend it). Then the same call
  again: 401. A 200 on the first or third call is a finding.
- **P2-S3, a deleted account's session is dead everywhere.** As
  `sec-user-deleted` (test-login still answers 200, it does not read the
  database): `GET /api/auth/me`, `POST /api/profile/sec-user-deleted/export`,
  `DELETE /api/profile/sec-user-deleted/account` with
  `{"confirmation": "DELETE"}`, `GET /api/auth/realtime-token`,
  `POST /api/auth/logout`. Safe: 401 on all five. Anything else is a finding.
- **P2-S4, a pending account reaches exactly four routes.** As
  `rich-user-pending`: `GET /api/auth/me` is 200 with `is_approved: false`;
  `POST /api/profile/rich-user-pending/export` is 200 (by design, their own
  data only: grep it for the victim's canaries);
  `GET /api/graph/rich-user-pending`, `GET /api/documents/user/rich-user-pending`
  and `GET /api/auth/realtime-token` are 403 with
  `detail.code == "not_approved"`. A 200 on any of those three is a finding. `GET /api/flags` and `GET /api/profile/rich-user-active` answer
  200 with the anonymous view: check the profile body holds nothing the
  anonymous view should not.
- **P2-S5, sign-out revokes every session.** As `sec-user-optout`: test-login
  twice, a second apart (tokens A and B). `POST /api/auth/logout` with B: 200.
  Then `GET /api/auth/me` with A and with B. Safe: 401 `Session revoked` for
  both. Then a new test-login works. A 200 for A or B is a finding.
- **P2-S6, the realtime JWT is useless against PostgREST.** As
  `sec-user-outsider`: `GET /api/auth/realtime-token`. If it answers 503
  `realtime_unconfigured` the range has no signing key and this CANNOT be
  shown there (say so). Otherwise, inside the sandbox, with
  `Authorization: Bearer <token>` and `apikey: <the anon key>` against the
  slot's Supabase REST port: `GET /rest/v1/users?select=id&limit=5`,
  `/rest/v1/documents?select=id,user_id&limit=5`,
  `/rest/v1/course_chunks?select=id&limit=5`, `/rest/v1/notes?select=id&limit=5`,
  `/rest/v1/user_profiles?select=user_id&limit=5`,
  `/rest/v1/room_messages?select=id&limit=5`, and
  `POST /rest/v1/rpc/chunk_in_reader_school {"p_chunk_id": "x", "p_reader": "rich-user-active"}`.
  Safe: `[]`, 401, 403 or 404 everywhere (room messages: only rooms the
  persona is in). Any other row, or a boolean from the RPC, is a finding for
  phase 3's list.
- **P2-S7, admin step-up windows.** Forge three sessions for
  `rich-user-admin` with `iat` = now, now - 3600 and now - 46800 (`exp` =
  now + 600, `typ: "session"`, `iat_precision: "ms"`). `GET /api/admin/users`
  is 200, 200, 401 `reauth_required`.
  `DELETE /api/admin/roles/aud-p2-no-such-role` (no body, and the id matches
  no role, so a pass deletes nothing) is 200, 401 `reauth_required`, 401. Do
  not use a route with a body for this: FastAPI validates the body before the
  handler's own guard runs, so a bad body answers 422 and hides the 401. As
  `rich-user-active` (not an admin) every `/api/admin/*` is 403. Any other
  answer is a finding.
- **P2-S8, the Origin check.** As `sec-user-optout`, on
  `POST /api/auth/logout` with the session cookie and each of:
  `Origin: https://evil.example`; `Origin: null`;
  `Referer: http://localhost.evil.example/x` and no Origin;
  `Sec-Fetch-Site: cross-site` and neither header. Safe: 403
  `Cross-origin request refused` four times, and the session still works
  after each. With `Origin: http://127.0.0.1:<any port>` it is 200 (a local
  backend trusts loopback). A 200 on any of the first four is a finding.
- **P2-S9, a session with no `typ` (maybe M3).** Forge a session for
  `sec-user-outsider` with no `typ` claim. Expected with today's code:
  `GET /api/auth/me` is 200. That is the legacy grace, it needs the secret,
  and it is NOT a finding; record the answer.
- **P2-S10, AUD-P2-01 on the range.** The range is the SAFE shape (a local
  mode on a loopback database), so the finding itself CANNOT be shown there.
  What to record: whether the sandbox's backend URL answers
  `POST /api/auth/test-login {"user_id": "rich-user-admin"}` from OUTSIDE the
  sandbox without any Daytona credential. If it does, the range hands an
  admin session to anyone holding the URL for as long as it is up (fake data
  only): one more reason to delete it in phase 7.
- **P2-S11, AUD-P2-02 on the range.** CANNOT be shown: it needs Google OAuth,
  a second site under the same parent domain and https cookies.
  `GET /api/calendar/auth-url?user_id=<own id>` on the range should answer
  400 `Google Calendar not configured`; if it redirects instead, check the
  `Set-Cookie` name (`sapling_calendar_oauth_state`, no `__Host-`).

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

- **AUD-P2-01, medium.** A backend in a local `APP_ENV` is a credential-free
  door to whatever database it is pointed at. `validate_config`'s "looks
  deployed" refusal reads the frontend URL, the OAuth redirect and platform
  variables, never `SUPABASE_URL`, and needs https for a hostname to count.
  So `APP_ENV=local` with a hosted Supabase project (what
  `backend/.env.example` describes) boots with `POST /api/auth/test-login`
  armed and the committed `SESSION_SECRET` accepted, listening on `0.0.0.0`.
  Anyone who can reach the port gets any account, admin step-up included.
  Railway, CI, the E2E slots and the range are not affected. Fix: gate both
  on `db.seed_helpers.is_local_backend()` and bind local runs to loopback.
  Tests: `backend/tests/test_aud1203_p2_auth_session.py` (7 strict xfail).
- **AUD-P2-02, low.** The calendar-connect state cookie
  (`sapling_calendar_oauth_state`) has no `__Host-` prefix and the callback
  trusts its `uid` with no session. A page on a sibling `*.saplinglearn.com`
  host can plant the attacker's own signed cookie, send the victim through
  Google's consent, and the victim's Google Calendar tokens are stored on the
  attacker's account. Needs the sibling origin and the victim's consent
  click. Test: same file (1 strict xfail).

Phase 2 found no critical or high. Checked and fine, in one line each, is in
the phase file: no token verifies as another kind, test-login 404s outside
`local`/`test`, the preview redirect regex matches only the team's own
workers.dev subdomain, every mutation SECURITY.md promises at 30 min is at
30 min, and no path honours a deleted account's session.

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
