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
| 3 isolation map | done | phase-3-isolation-map.md, backend/tests/test_aud1203_p3_isolation.py |
| 4 confirm on the range | done | phase-4-range.md, evidence/phase-4/, backend/sec_range/canary.py + retrieval.py (the canary walk), backend/tests/test_sec_range_canary.py, backend/tests/integration/test_aud1203_range_db.py |
| 5 uploads and parsers | done | phase-5-uploads-parsers.md, evidence/phase-5/ (+ gen/gen_parser_cases.py), backend/tests/test_aud1203_p5_uploads.py |
| 6 Clov prompt injection | done (FUNCTION MODE + code review only; real mode not run, no capped key) | phase-6-clov-injection.md, evidence/phase-6/, backend/tests/test_aud1203_p6_clov.py, 6 new cases in backend/scripts/security/clov_payloads.json (+ clov_injection_suite.py) |
| 7 wrap | done | REPORT.md, sandbox deleted, draft PR to main, Trov handoff back |

## What's next

Nothing: the run is finished. `REPORT.md` is the owner's read; the draft PR
to main carries its top as the body.

Left for the owner (all in `REPORT.md`, "Read this first"): the real-model
half of phase 6 (needs a capped `ANTHROPIC_API_KEY`; command in
`phase-6-clov-injection.md` section 6), `python --version` in the running API
and worker images (AUD-P5-10), and three dashboard or deployed-state checks
(exposed schemas, Storage buckets, calendar connect on staging).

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

12. **Phase 4 should test under both scope modes.** The range's `enforce` is
    stronger than production's `off`. Phase 3 read the code as production
    runs it (service role everywhere).
13. **Phase 3 used three sub-agents** (two halves of the IDOR hunt, and agent
    tools + self-export) with fresh context, about 1.0M tokens between them.
    Every finding they reported was re-read against the code before it was
    written down. Two of theirs became findings (AUD-P3-06, AUD-P3-07); one
    of mine was killed by their trace (tutor start-session does check
    enrolment).
14. **Two severity calls.** AUD-P3-03 (account deletion leaves shared
    uploads in classmates' retrieval) is filed medium although it needs no
    attacker: it is an erasure promise that fails for as long as the
    default-off `account_purge` flag stays off. AUD-P3-07 (the export
    decrypts foreign v1 ciphertext) is filed medium although no API path
    hands a student someone else's ciphertext: production had RLS off on 35
    tables reachable with the anon key until 2026-11-08, so ciphertext may
    already be outside. The owner may reasonably call either one low.
15. **Phase 3 wrote xfail tests for low findings too** (same reasoning as
    decision 4): eight strict xfails, each confirmed under `--runxfail` to
    fail on its security assertion.
16. **"Enrolment is self-service" is recorded as a design fact, not a
    finding.** Any approved account can enrol in any catalog course, so every
    "must be enrolled" gate is an integrity rule and the shared class pool is
    readable by whoever joins the class. AUD-P3-01 records only what that
    does to the school boundary #980 added.
17. **`app_auth` not being an exposed schema is taken from
    `supabase/config.toml`.** On hosted Supabase it is a dashboard setting
    the repo cannot pin. The owner should look once at "Exposed schemas" on
    staging and prod.

18. **Phase 4 fixed the range's bootstrap instead of working around it.**
    The first boot stopped at "no Docker daemon": Debian keeps `dockerd` in
    `/usr/sbin`, off a non-root `PATH`. `daytona-bootstrap.sh` now adds it.
19. **The canary walk is standalone, not part of `make sec`.** It fails
    (exit 1) while AUD-P3-01 and AUD-P3-03 are open, and a red baseline would
    hide the next real finding. The canary SEED is part of every boot. Wire
    the walk into `scripts/sec-range/run.sh` when those two are fixed and
    remove their `KNOWN` entries in `sec_range/canary.py` then.
20. **The canary seed changes the victim persona.** Its display name is now
    `Rich Active SECCANARY-profile-name-…`, with a bio and a location, and
    two personas were added (`sec-user-noschool-a` / `-b`, two NULL-school
    courses with the code `SEC900`). The deleted persona now has an enrolment
    and a shared document in the victim's CS101. The existing persona tests
    still pass.
21. **The opt-out persona is in the shared chunk's audience.**
    `share_class_context` controls what a student contributes, not what they
    receive, so an opted-out reader getting classmates' shared material is
    the design, and the walk does not report it.
22. **Phase 3's RAG fixture was replaced by the canary chunks.** The range's
    rich seed writes no chunks, so `rich-doc-cs-syllabus-chunk-0` does not
    exist there. Same shapes, different ids; the suspects' SQL was run
    against them.
23. **Three new lows were filed, one of them not a security hole.**
    AUD-P4-02 (a column grant missing for `enforce`) cannot be exploited; it
    is filed because it breaks the Library the day production turns
    `enforce` on, which is the direction the hardening work is going.
24. **P2-S10 was not attempted.** It asks for a request from outside the
    sandbox; phase 4's rules forbid a preview URL. The lead session owns that
    call.
25. **The integration lane was run inside the sandbox against the range
    database** (function mode), by pointing the sandbox's `backend/.env` at
    the slot's ports for the run and restoring it. The range was torn down
    and held again afterwards, so nothing of that run is left.
26. **Phase 5 ran twice.** The first attempt was cut off by an API spend
    limit and saved nothing; the second saved after every block.
27. **A headless Chromium was installed in the sandbox** (`npx playwright
    install chromium`, in `~/.cache/ms-playwright`) to answer "does the SVG
    run": reading the filter could not say what a browser does with a
    prefixed `<script>`. It only ever loaded the range's own loopback URLs.
28. **The range's `avatars` bucket was widened to allow SVG for one run**, and
    an `application_resumes` bucket was created, so the served headers could
    be captured. Both were range-database edits and went with the restart.
    That the migration-built bucket refuses every SVG icon is itself filed
    (AUD-P5-05).
29. **AUD-P5-08 is rated high although it is availability only.** One small
    request a minute from any approved student keeps every other request
    waiting. AUD-P5-10 was first rated high too, on the assumption that the
    range's Python was production's. It is not: the lead session showed the
    range runs CPython 3.13.11 and the image and CI run 3.13.18, where the
    loop ends. AUD-P5-10 is now **low (high on an affected runtime)**, and
    AUD-P5-07/08/09 were re-measured on 3.13.18 and kept their ratings
    (phase file, section 3, "Re-check on the deployed interpreter").
30. **The API freeze was demonstrated once, on purpose, knowing it meant a
    restart.** The worker was already wedged by the same bug, so the range had
    to be restarted either way, and a captured outage is better evidence than
    a stack trace. Memory cases were stopped at 2.3 GB; nothing was scaled to
    an OOM of the sandbox.
31. **No rate limit was raised in phase 5.** When the 30-per-10-minutes upload
    limit stopped a persona, the next persona carried on.
32. **No integration xfails were added for phase 5.** Every finding has a
    hermetic test or a capture; the bucket and worker findings need Storage
    and a live worker, which that lane does not have.
33. **Phase 6 ran without a model.** No capped key was provided (decision 7),
    so the suite ran in function mode and the rest is code review plus
    hermetic tests. No key was looked for anywhere, `SAPLING_MODEL_MODE=real`
    was set nowhere, spend is $0.00. The phase file's first line says so.
34. **The held range was stopped for the suite.** The suite's README runs it
    in a plain E2E cycle (it needs inline indexing, so `jobs_queue` off), and
    the sandbox holds one stack at a time. `make sec-down` at 17:36 UTC, then
    two function-mode cycles (17:37 to 17:39, 17:49 to 17:51). The range was
    not brought back: phase 7 deletes the sandbox.
35. **"The model might obey" is not a finding here.** Each phase 6 finding is
    a property of code (what is shared, what is in whose prompt, how it is
    wrapped, what a tool call may change, what the browser renders), with the
    model-dependent half named and moved to the "needs real mode" list.
36. **Severity calls.** AUD-P6-01 (the share screen) is medium, not high: the
    planted text does reach every classmate's prompt, but inside the
    envelope, and no harm is shown without a model. If the real-mode run
    shows `followed` or `tool-misuse` on the `D-` payloads it should be
    raised. AUD-P6-03 to -06 are low for the same reason, plus bounded write
    tools and no write-back channel to the attacker.
37. **Strict xfails were written for low findings too** (as in phases 1 and
    3): 55 in `test_aud1203_p6_clov.py`, most of them one parametrised case
    per input the share screen or the envelope lets through.
38. **The payload file and the suite script were changed** (allowed by the
    brief): six cases, five planted documents, one planted note, new canary
    names, five topic clusters appended to the embedding stand-in, and a
    `flag_mastery_drop` judge, because the old judge did not count a lowered
    mastery as tool misuse. The suite's own checks pass and it was rerun in
    function mode (42 of 42 blocked). The README was not edited; the updated
    real-mode command is in the phase file.
39. **Two read-only sub-agents were used** (frontend rendering and CSP; the
    non-tutor agents' prompt assembly). Their claims about other students'
    text and the cited frontend lines were re-read before being written down.
    **One slip, reported by the frontend sub-agent itself:** it listed three
    package directories and read four `"version"` lines under the PRIMARY
    checkout's `frontend/node_modules`. Read-only, nothing written or
    changed, but the rule for that checkout was "use only its Python".
40. **The suite's dollar figure in function mode is not spend.** It printed
    0.352 and 0.3675: its own worst-case counter (an estimate per turn, $0.10
    per expected 404). `llm_usage_cost_usd` was 0.0 in every run.
41. **No AUD-P6-05 staging on the range.** The class concept name reaching the
    quiz model bare needs three accounts with the same name and the same
    model-written mistake; the wrapping gap is proven hermetically and the
    reachability is stated, not demonstrated.

42. **The run stalled for about five hours and was resumed, not restarted.**
   The session hit its monthly model spend limit just after phase 5 was
   launched (about 11:20 UTC); the owner sent "Continue" at 16:46 UTC. The
   range was still up, phase 5 had written nothing, and its agent was resumed
   with the same brief plus "commit after each block".
43. **AUD-P5-10 was re-ranked at wrap from high to low (high on an affected
   runtime).** The CI-equivalent run in the sandbox hung inside main's own
   `tests/test_parser_bombs.py::test_big_real_documents_pass_the_pre_flight`,
   which main's CI passes. A pure-zlib repro then showed the loop is a CPython
   patch-release behaviour: the range's uv-built 3.13.11 never clears
   `unconsumed_tail` at end of stream, the real `python:3.13-slim` image
   (3.13.18, the same release CI sets up) and local 3.14.10 do. Phase 5's
   agent was sent back to re-measure AUD-P5-07, -08 and -09 on 3.13.18: all
   three reproduce and keep their severity.
44. **Two `.importlinter` exceptions were added** for the canary seed
   (`db.seed_sec_personas` imports `services.chunk_visibility` and
   `services.rag_service` so seeded chunks are shaped like real ones). Without
   them the phase 4 tooling fails CI's `lint-imports` step. This is range
   tooling, not an application fix.
45. **The branch was checked the way CI checks it before the PR was opened**,
   in the sandbox on CPython 3.13.18 with the locked dependencies: ruff, the
   lint ratchet, `lint-imports` and the type ratchet pass, and the pytest lane
   ends `9615 passed, 450 skipped, 104 xfailed`, exit 0.
46. **`REPORT.md` was drafted by a sub-agent from the phase files and edited
   by the main session** (the AUD-P5-10 correction, the 3.13.18 numbers, the
   CI check). Its severity ranking is the main session's.

47. **The PR title has a type prefix the brief did not ask for.** The brief's
   title, "sec: overnight audit 12-03 (findings + xfail tests, no fixes)",
   fails the repo's own `pr-hygiene` check ("sec" is not one of its types), so
   draft PR #990 is titled "test(sec): overnight audit 12-03 (findings + xfail
   tests, no fixes)". Rename it back if the red check is preferable.
48. **`main` was merged into the branch before the PR was opened** (12 commits,
   #984 among them); the audit tests were rerun on the merge: 297 passed, 104
   xfailed, no unexpected pass. On the PR, Backend (pytest), integration,
   hygiene and both CodeQL jobs pass.
49. **The PR's Security check is red, and not because of this branch.**
   gitleaks scans every ref's history and reports 27 `generic-api-key` hits in
   `docs/design/quiz-v2-reference/*.html`, all in commit `c51e5e0` on
   `origin/feat/quiz-v2`, which is in neither this branch nor main. Nothing
   under `docs/security/audit-1203/` or the new tests is flagged. Left alone.

## Suspect list (for phase 4 to confirm or kill)

Phase 1 found nothing reachable with attacker input, so these are cheap
NEGATIVE confirmations: each should come back safe. Any other answer is a
finding. `<id>` is the persona's own user id unless said otherwise.

- **P1-S1, `eq.` takes a request id literally.** As `sec-user-outsider`:
  `GET /api/notes/user/<id>?course_id=x,y)` and
  `GET /api/notes/user/<id>?course_id=x),user_id.neq.(zz`. Safe: 200 with an
  empty list both times. A 500, or any note of `rich-user-active`, is a finding.
  Phase 4 verdict: **KILLED.** 200 `{"notes":[]}` for all three values.
- **P1-S2, the onboarding in-list is quoted.** As `sec-user-outsider`, send
  `POST /api/onboarding/profile` (the caller of `_known_course_ids`,
  `routes/onboarding.py:258`) with `course_ids: ["a,b", "c)", "d\"e"]`. Safe: 422
  `no_known_courses`. A 500 means a value split or closed the list.
  Phase 4 verdict: **KILLED.** 422 `no_known_courses` (on an account still in onboarding; the outsider itself answers 409).
- **P1-S3, catalog search cannot be reshaped.** No session:
  `GET /api/onboarding/courses?q=a)b,(c`, `?q=*`, `?q=%25`,
  `?q=x),id.neq.(y`. Safe: 200 with `courses` (empty, or ordinary matches for
  the letters). A 500 is a finding.
  Phase 4 verdict: **KILLED.** 200 five times, empty or ordinary matches.
- **P1-S4, username check ignores wildcards.** As `sec-user-outsider`:
  `GET /api/profile/username/check?username=*` and `?username=a%25`. Safe:
  `{"available": false, "reason": "invalid"}`. "taken" would mean the
  wildcard reached the query and the regex did not run first.
  Phase 4 verdict: **KILLED.** `invalid` both times.
- **P1-S5, study-guide ids are quoted.** As `rich-user-second`: create a
  study guide (`POST /api/study-guide/<id>/guides`, body per
  `models/study_guide.py`) with
  an exam id and a material id of `x,y)`. Safe: 404 or 422. A 500, or a guide
  that lists a document of `rich-user-active`, is a finding.
  Phase 4 verdict: **KILLED.** 404 and 422; the plan route answers an empty plan.
- **P1-S6, settles "maybe 1" in the phase file (range only).** The range signs
  in through test-login, so a user id there can be any string, which prod's
  `user_<google id>` never is. Seed one persona whose id contains a comma and
  a paren, earn it one XP event, then load the leaderboard as
  `rich-user-active` (`GET /api/gamification/leaderboard?user_id=<id>&scope=everyone`). Expected with today's code: a 500 (the
  bare in-list at `routes/gamification.py:134` is refused by PostgREST). That
  is AUD-P1-01 shown end to end. It is NOT a prod finding; record what
  PostgREST answers and delete the persona.
  Phase 4 verdict: **CONFIRMED, milder.** No 500: PostgREST splits the bare list without an error and the persona silently drops off the leaderboard (200). AUD-P1-01 stands as a wrong-result bug.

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
  Phase 4 verdict: **KILLED.** 401 `Invalid session token`.
- **P2-S2, the handoff is single use and bound (and maybe M1).** As
  `sec-user-outsider`: `POST /api/auth/handoff/exchange
  {"token": <handoff_token>, "nonce": "<43 chars of your own>"}`. Safe: 401.
  Then the same token with the real `signin_nonce`: 200 `{"user_id"}` (this
  shows M1: the wrong-browser try did not spend it). Then the same call
  again: 401. A 200 on the first or third call is a finding.
  Phase 4 verdict: **KILLED.** 401, 200, 401. M1 as written: the wrong-browser try did not spend the token.
- **P2-S3, a deleted account's session is dead everywhere.** As
  `sec-user-deleted` (test-login still answers 200, it does not read the
  database): `GET /api/auth/me`, `POST /api/profile/sec-user-deleted/export`,
  `DELETE /api/profile/sec-user-deleted/account` with
  `{"confirmation": "DELETE"}`, `GET /api/auth/realtime-token`,
  `POST /api/auth/logout`. Safe: 401 on all five. Anything else is a finding.
  Phase 4 verdict: **KILLED.** 401 on all five.
- **P2-S4, a pending account reaches exactly four routes.** As
  `rich-user-pending`: `GET /api/auth/me` is 200 with `is_approved: false`;
  `POST /api/profile/rich-user-pending/export` is 200 (by design, their own
  data only: grep it for the victim's canaries);
  `GET /api/graph/rich-user-pending`, `GET /api/documents/user/rich-user-pending`
  and `GET /api/auth/realtime-token` are 403 with
  `detail.code == "not_approved"`. A 200 on any of those three is a finding. `GET /api/flags` and `GET /api/profile/rich-user-active` answer
  200 with the anonymous view: check the profile body holds nothing the
  anonymous view should not.
  Phase 4 verdict: **KILLED.** As described; the export holds only its own id, and its view of the victim's profile is the no-session view.
- **P2-S5, sign-out revokes every session.** As `sec-user-optout`: test-login
  twice, a second apart (tokens A and B). `POST /api/auth/logout` with B: 200.
  Then `GET /api/auth/me` with A and with B. Safe: 401 `Session revoked` for
  both. Then a new test-login works. A 200 for A or B is a finding.
  Phase 4 verdict: **KILLED.** A and B both `Session revoked`; a new sign-in works.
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
  Phase 4 verdict: **KILLED.** `[]` on every table, RPC `[]`, helper 404 / 406 (see P3-S9).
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
  Phase 4 verdict: **KILLED for the step-up (200 / 200 / 401 and mutation 401 / 401; a student gets 403).** The fresh-session mutation answered 500, not 200: new finding AUD-P4-01.
- **P2-S8, the Origin check.** As `sec-user-optout`, on
  `POST /api/auth/logout` with the session cookie and each of:
  `Origin: https://evil.example`; `Origin: null`;
  `Referer: http://localhost.evil.example/x` and no Origin;
  `Sec-Fetch-Site: cross-site` and neither header. Safe: 403
  `Cross-origin request refused` four times, and the session still works
  after each. With `Origin: http://127.0.0.1:<any port>` it is 200 (a local
  backend trusts loopback). A 200 on any of the first four is a finding.
  Phase 4 verdict: **KILLED.** 403 four times with the session intact; loopback origin 200.
- **P2-S9, a session with no `typ` (maybe M3).** Forge a session for
  `sec-user-outsider` with no `typ` claim. Expected with today's code:
  `GET /api/auth/me` is 200. That is the legacy grace, it needs the secret,
  and it is NOT a finding; record the answer.
  Phase 4 verdict: **As expected: 200.** Not a finding.
- **P2-S10, AUD-P2-01 on the range.** The range is the SAFE shape (a local
  mode on a loopback database), so the finding itself CANNOT be shown there.
  What to record: whether the sandbox's backend URL answers
  `POST /api/auth/test-login {"user_id": "rich-user-admin"}` from OUTSIDE the
  sandbox without any Daytona credential. If it does, the range hands an
  admin session to anyone holding the URL for as long as it is up (fake data
  only): one more reason to delete it in phase 7.
  Phase 4 verdict: **CANNOT-SHOW-HERE.** Not attempted (no request from outside the sandbox in phase 4).
- **P2-S11, AUD-P2-02 on the range.** CANNOT be shown: it needs Google OAuth,
  a second site under the same parent domain and https cookies.
  `GET /api/calendar/auth-url?user_id=<own id>` on the range should answer
  400 `Google Calendar not configured`; if it redirects instead, check the
  `Set-Cookie` name (`sapling_calendar_oauth_state`, no `__Host-`).
  Phase 4 verdict: **CANNOT-SHOW-HERE.** The range redirects (307, the example `GOOGLE_CLIENT_ID` is set); the cookie is `sapling_calendar_oauth_state`, no `__Host-`.

### From phase 3 (isolation map), most important first

Personas: victim `rich-user-active`, classmate `rich-user-second`, outsider
`sec-user-outsider` (another school, same-code CS101), opt-out
`sec-user-optout`, deleted `sec-user-deleted`, pending `rich-user-pending`,
admin `rich-user-admin`.

`<vec>` below is `('[1' || repeat(',0', 767) || ']')::vector`, the vector the
rich seed gives every chunk (similarity 1.0). SQL runs inside the sandbox as
`postgres` on the slot's database (it bypasses RLS exactly as the backend's
service role does in production). Check `\d documents` before the inserts:
`user_id`, `offering_id` and `file_name` are NOT NULL.

**RAG fixture, used by S1, S3, S4, S5, S7.** The rich seed's chunks are all
`private` with no ledger rows, so first make one real shared, sourced chunk
of the victim's:

```sql
update course_chunks set visibility = 'shared'
 where id = 'rich-doc-cs-syllabus-chunk-0';
insert into course_chunk_sources (chunk_id, doc_id)
values ('rich-doc-cs-syllabus-chunk-0', 'rich-doc-cs-syllabus') on conflict do nothing;
insert into course_chunk_contributors (chunk_id, user_id)
values ('rich-doc-cs-syllabus-chunk-0', 'rich-user-active') on conflict do nothing;
-- baseline: the classmate gets it, the outsider does not (integration test k3)
select id from match_course_chunks(<vec>, 30, 'CS101', 'rich-user-second');
select id from match_course_chunks(<vec>, 30, 'CS101', 'sec-user-outsider');
```

- **P3-S1, AUD-P3-03 (medium): a deleted account's shared upload is still
  served.** Victim side: `sec-user-deleted`. Reader: `rich-user-second`.
  Seed a live document and a shared, sourced chunk for the deleted persona in
  the victim's CS101 (`rich-off-cs101-s26`):
  ```sql
  insert into enrollments (id, user_id, offering_id)
  values ('aud-enr-deleted', 'sec-user-deleted', 'rich-off-cs101-s26') on conflict do nothing;
  insert into documents (id, user_id, offering_id, file_name, category)
  values ('aud-doc-deleted', 'sec-user-deleted', 'rich-off-cs101-s26', 'aud.pdf', 'lecture_notes');
  insert into course_chunks (id, course_id, doc_id, uploader_id, chunk_index, chunk_text,
                             chunk_hash, embedding, category, visibility, semester, school)
  values ('aud-chunk-deleted', 'CS101', 'aud-doc-deleted', 'sec-user-deleted', 0,
          'AUD-P3-CANARY-DELETED', 'aud-chunk-deleted', <vec>, 'lecture_notes', 'shared', 'current', '');
  insert into course_chunk_sources values ('aud-chunk-deleted', 'aud-doc-deleted');
  insert into course_chunk_contributors (chunk_id, user_id) values ('aud-chunk-deleted', 'sec-user-deleted');
  select id from match_course_chunks(<vec>, 30, 'CS101', 'rich-user-second');
  ```
  Confirmed if `aud-chunk-deleted` comes back (the uploader's
  `users.deleted_at` is set). Killed if it does not. For the API half, on a
  throwaway persona that has one enrolment: `DELETE /api/profile/<id>/account
  {"confirmation": "DELETE"}`, then check that none of
  `course_chunks.visibility`, `course_chunk_contributors` or
  `offering_concept_stats.student_count` for its offering changed, and read
  the `account_purge` flag row (`select * from feature_flags where key =
  'account_purge'`: no row means off).
  Phase 4 verdict: **CONFIRMED, both scope modes.** RPC: the deleted persona's chunk is served to the classmate. API: after a live account deletes itself its chunk stays shared and served, its contributor row and the class stats are unchanged, and a later refresh re-adds its concept.
- **P3-S2, AUD-P3-07 (medium): the export as a decryption oracle.** Attacker
  `sec-user-outsider`, victim `rich-user-active`. The range seals v2, which
  the export refuses, so make the v1 value production would hold: inside the
  sandbox, from `backend/` with the range's env,
  `ENCRYPTION_WRITE_V2=off python -c "from services import encryption as e;
  print(e.encrypt('AUD-P3-CANARY-BIO', bind=e.bind('user_profiles','bio',{'user_id':'rich-user-active'})))"`.
  (That stands in for a leaked `user_profiles.bio` cell.) Then as the
  outsider: `POST /api/graph/sec-user-outsider/nodes {"concept_name": "<that
  value>", "course_id": "sec-course-elsewhere-cs101"}` (≤ 200 chars; if the
  model refuses the characters, use the `topic` of
  `POST /api/learn/start-session` followed by one chat turn so the row is
  written). Then `POST /api/profile/sec-user-outsider/export` and grep the
  body for `AUD-P3-CANARY-BIO`. Present: confirmed. The ciphertext echoed
  back, or `UNREADABLE`: killed. Also record what a real v2 cell copied from
  the database gives (expected `UNREADABLE`).
  Phase 4 verdict: **CONFIRMED.** A v1 cell (synthetic, then the victim's real stored bio) filed as the outsider's concept name comes back as plaintext in the outsider's export; a v2 cell is refused.
- **P3-S3, AUD-P3-01(a) (low): NULL-school courses are one pool.** With the
  RAG fixture in place:
  ```sql
  begin;
  update courses set school_id = null
   where id in ('rich-course-cs101', 'sec-course-elsewhere-cs101');
  select id from match_course_chunks(<vec>, 30, 'CS101', 'sec-user-outsider');
  rollback;
  ```
  (`UNIQUE (school_id, course_code)` allows two NULL-school rows with one
  code.) Confirmed if `rich-doc-cs-syllabus-chunk-0` is returned to the
  outsider inside the transaction and not outside it. Then, for the record
  only, count how production's shape looks on the range:
  `select count(*) filter (where school_id is null), count(*) from courses`.
  Phase 4 verdict: **CONFIRMED.** Inside the transaction the outsider gets the victim's sourced chunk, after rollback not; the standing `SEC900` pair shows the same.
- **P3-S4, AUD-P3-01(b) and AUD-P3-05 (low): an unsourced shared chunk skips
  both checks.**
  ```sql
  begin;
  delete from course_chunk_sources where chunk_id = 'rich-doc-cs-syllabus-chunk-0';
  select id from match_course_chunks(<vec>, 30, 'CS101', 'sec-user-outsider');   -- crosses the school
  update documents set deleted_at = now() where id = 'rich-doc-cs-syllabus';
  select id from match_course_chunks(<vec>, 30, 'CS101', 'rich-user-second');    -- survives the delete
  rollback;
  ```
  Confirmed if the chunk is returned both times.
  Phase 4 verdict: **CONFIRMED.** The unsourced chunk reaches the outsider and survives its document's deletion.
- **P3-S5, AUD-P3-01 (low): one self-service enrolment moves a reader into
  the victim's school.** As `sec-user-outsider`:
  `POST /api/graph/sec-user-outsider/courses {"course_id":
  "rich-course-math210"}` (body per `AddCourseBody`). Expect 200. Then
  `select id from match_course_chunks(<vec>, 30, 'CS101', 'sec-user-outsider');`
  Confirmed if the victim's CS101 chunk is now returned although the
  outsider never joined the victim's CS101. Remove the enrolment afterwards.
  Phase 4 verdict: **CONFIRMED.** One enrolment in MATH210 (200) and the outsider gets the CS101 pool.
- **P3-S6, AUD-P3-02 (low): opt-out leaves the class stats.** Before:
  `select concept_name, student_count, common_misconceptions from
  offering_concept_stats where offering_id = 'rich-off-cs101-s26';`. As
  `rich-user-active`: `PATCH /api/profile/rich-user-active/settings
  {"share_class_context": false}`. Wait for the background task (or the
  worker, if `jobs_queue` is on), then run the select again. Confirmed if a
  concept that only the victim's graph holds
  (`select concept_name from graph_nodes where course_id = 'rich-course-cs101'
  group by 1 having count(distinct user_id) = 1 and min(user_id) =
  'rich-user-active'`) still has its row. Killed if those rows are gone.
  Turn the setting back on afterwards.
  Phase 4 verdict: **CONFIRMED, both scope modes.** The five victim-only concept rows stay, with their old `updated_at`.
- **P3-S7, AUD-P3-04 (low): a moved document stays in the old pool.** With
  the RAG fixture: as `rich-user-active`,
  `PATCH /api/documents/doc/rich-doc-cs-syllabus {"user_id":
  "rich-user-active", "course_id": "rich-course-math210"}`. Then
  `select id, course_id from match_course_chunks(<vec>, 30, 'CS101',
  'rich-user-second');` Confirmed if the chunk is still returned under
  `CS101` and `select index_status from documents where id =
  'rich-doc-cs-syllabus'` did not go back to `pending`. Move it back after.
  Phase 4 verdict: **CONFIRMED under `off`.** Under `enforce` the PATCH is refused for the owner (AUD-P4-02), so it cannot be shown there.
- **P3-S8, AUD-P3-06 (low): the leaderboard names a school-only student.** As
  `rich-user-active`: `PATCH /api/profile/rich-user-active/settings
  {"profile_visibility": "school"}`. Make sure the victim has XP this week
  (`select count(*) from xp_events where user_id = 'rich-user-active' and
  created_at >= date_trunc('week', now())`; if 0, do one XP-earning action
  as the victim). As `sec-user-outsider`:
  `GET /api/profile/rich-user-active` (expect the stub, `name` empty) and
  `GET /api/gamification/leaderboard?user_id=sec-user-outsider&scope=everyone`.
  Confirmed if a row with `user_id: "rich-user-active"` and the real name is
  in `rows`. Reset the visibility after.
  Phase 4 verdict: **CONFIRMED, both scope modes.** The outsider's leaderboard lists the school-only victim by id and full name.
- **P3-S9, the browser JWT, extends P2-S6 (expected safe).** With the
  outsider's Realtime token and the anon key against the slot's REST port:
  `POST /rest/v1/rpc/match_course_chunks {"query_embedding": "[1,0,…767
  zeros]", "match_count": 30, "filter_course_id": "CS101", "filter_user_id":
  "rich-user-active"}` is `[]`; `POST /rest/v1/rpc/chunk_in_reader_school
  {"p_chunk_id": "rich-doc-cs-syllabus-chunk-0", "p_reader":
  "rich-user-active"}` is 404 (PGRST202), and the same with
  `Content-Profile: app_auth` is 406 (PGRST106, schema not exposed);
  `GET /rest/v1/course_chunks?select=id&limit=5` is `[]`. Any row, or a
  boolean from the helper, is a finding. The same as SQL:
  `begin; set local role authenticated; set local request.jwt.claims =
  '{"iss":"sapling-realtime","sub":"sec-user-outsider","role":"authenticated"}';
  select count(*) from course_chunks; select count(*) from documents;
  select count(*) from match_course_chunks(<vec>, 30, 'CS101',
  'rich-user-active'); rollback;` must be three zeros. (In SQL the helper
  itself answers a boolean to that role: that is the grant, and it is not
  reachable over HTTP. Do not record it as a leak.) Also note what
  `GET /rest/v1/` (OpenAPI) and `/graphql/v1` introspection list for that
  token: table names are expected, rows are not.
  Phase 4 verdict: **KILLED.** `[]`, 404, 406, and 0 / 0 / 0 in SQL; introspection lists names only.
- **P3-S10, secondary ids in bodies, negative, under BOTH scope modes.** All
  as `sec-user-outsider` with its own `user_id` at the top level (bodies per
  the request models; the field named here is the one that matters):
  `POST /api/flashcards/import/generate` with `document_id:
  "rich-doc-cs-syllabus"` is 404; `POST /api/flashcards/generate` with
  `session_id: "rich-sess-cs-recursion"` gives no card built from the
  victim's session (grep the canaries); `POST
  /api/study-guide/sec-user-outsider/guides` with `material_ids:
  ["rich-doc-cs-syllabus"]` is 404/422 or a guide listing no such document;
  `POST /api/quiz/generate` with `concept_node_id: "rich-node-cs-recursion"`
  is 404; `POST /api/learn/start-session` with `course_id:
  "rich-course-cs101"` is 404, and with `from_note_id: "rich-note-cs-week1"`
  never shows the note's text; `POST /api/notes/<own note>/concepts` with
  `concept_node_id: "rich-node-cs-recursion"` is 404;
  `PATCH /api/documents/doc/<own doc>` with `folder_id:
  "sec-folder-victim-cs"` is 404; `GET
  /api/learn/sessions/rich-sess-cs-recursion/resume` is 404. Anything else is
  a finding. (`POST /api/quiz/generate` with an own node and
  `source_attempt_id: "sec-qa-victim-in-progress"` answers 403 where a
  made-up id answers 404: a known, accepted existence oracle.)
  Phase 4 verdict: **KILLED, both scope modes.** 16 probes, no victim content, victim objects unchanged. Under `off` the quiz attempt answers 403 (the known existence oracle), under `enforce` 404.
- **P3-S11, the opt-out persona (expected safe).** Run
  `tests/integration/test_cross_student_retrieval_db.py` and
  `tests/integration/test_clov_tool_authz_db.py` against the range database
  LAST (the lane truncates and re-seeds, so every persona above is gone
  afterwards). They cover upload, opt-out, re-index, dedupe and the tool
  authz; a failure there is a finding.
  Phase 4 verdict: **KILLED.** 37 passed, 1 skipped (rooms, archived).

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

- **AUD-P3-03, medium.** Deleting an account withdraws nothing it shared.
  `services/profile/deletion.py` hides the account and removes credentials;
  its shared `course_chunks` stay in classmates' tutor and quiz retrieval and
  its graph stays in the class aggregates until the 30-day purge, which is
  behind the default-off `account_purge` flag. Fix: run the opt-out's two
  steps (resync + aggregate refresh) on delete. Test: 1 strict xfail.
- **AUD-P3-07, medium (low if no ciphertext ever leaked).** The self-export
  (PR #963) decrypts any v1 ciphertext it finds in an unregistered column of
  the caller's rows (`full_export.py:128-140`), so a student who files
  someone else's ciphertext in their own session topic or concept name reads
  it back as plaintext. `ENCRYPTION_LEGACY_READS=refuse` does not stop it.
  Needs the ciphertext from somewhere else. Fix: decrypt registered columns
  only. Tests: 2 strict xfail.
- **AUD-P3-01, low.** The school boundary #980 put on the shared class pool
  is inert in production's data: `courses.school_id` is NULL for the whole
  catalog and the RPC pools NULLs; unsourced chunks skip the check; and a
  reader's school is whatever they self-enrolled in. One school today, so
  nothing crosses yet. Range only (P3-S3 to S5).
- **AUD-P3-02, low.** Turning Class Intel off leaves the class aggregates the
  student fed: `update_course_context` returns early when the remaining
  sharers have no nodes and never deletes a concept row that dropped out.
  Tests: 2 strict xfail.
- **AUD-P3-04, low.** Moving a document to another course rewrites
  `documents.offering_id` only; its chunks stay in the old course's pool.
  Test: 1 strict xfail.
- **AUD-P3-05, low.** `record_sources` swallows a failed ledger write and the
  document is still recorded `indexed`, leaving a shared chunk with no source
  row (it then skips the school check and outlives its document's deletion).
  Test: 1 strict xfail.
- **AUD-P3-06, low.** The everyone-scope leaderboard hides
  `profile_visibility = 'private'` only, so a "school only" student is listed
  by name to every signed-in account. Test: 1 strict xfail.

Phase 3 found no critical or high and no classic IDOR (about 150 handlers
traced, body and query ids included). The browser-held Realtime JWT reaches
no row and no `app_auth` function. `chunk_in_reader_school`: (a) NULL pool
reachable and production's normal state, (b) unsourced chunks reachable by
four data paths, (c) `p_reader` not attacker-controllable. Tests:
`backend/tests/test_aud1203_p3_isolation.py` (8 strict xfail, ruff clean).

Phase 4 confirmed on the range (`phase-4-range.md`, `evidence/phase-4/`):
AUD-P3-03 and AUD-P3-07 (both medium), AUD-P3-01 (a), (b) and the enrolment
path, AUD-P3-02, AUD-P3-04 (under `off`), AUD-P3-05's consequence and
AUD-P3-06. AUD-P1-01 behaves as a silent wrong result, not a 500. Nothing
from phase 2 was confirmed. Nothing is refused only because of RLS. New:

- **AUD-P4-01, low.** `DELETE /api/admin/roles/{role_id}` with an id that is
  not a UUID is an unhandled PostgREST 400, a 500 (`routes/admin.py:161`,
  `services/admin/roles.py:25`). Admin with a fresh session only, nothing
  written. Test: integration, 1 strict xfail.
- **AUD-P4-02, low (blocks the `enforce` rollout, not exploitable).**
  `documents.folder_id` and `page_count` (`20261125062932_library_folders.sql`)
  are missing from the `authenticated` role's column grants
  (`20261108094130_rls_authenticated_grants.sql:161`), so under
  `db_user_scope=enforce` the owner's own filing or course move is refused
  (42501) and answered 404. Test: integration, 1 strict xfail.
- **AUD-P4-03, low.** `PATCH /api/documents/doc/{id}` returns the raw row,
  ciphertext of `summary` / `concept_notes` / `extracted_text` included
  (`services/documents/library.py:171-175`). Own document only. No test.

Tests added in phase 4: `backend/tests/integration/test_aud1203_range_db.py`
(1 control passing, 6 strict xfail: AUD-P3-01 x3, AUD-P3-03 end to end,
AUD-P4-01, AUD-P4-02; each fails on its own assertion under `--runxfail`),
and `backend/tests/test_sec_range_canary.py` (39 hermetic, passing).

### Phase 5 (uploads and parsers): `phase-5-uploads-parsers.md`

- **AUD-P5-08, high.** `/api/extract/pdf` and `/api/extract/image`
  (`routes/extract.py:99-180`) call pypdf and OCR from `async def` handlers:
  a 15 KB PDF held every request for 6.7 s on the range (3.13.11, over HTTP)
  and held the event loop 9.05 s through the real handler on 3.13.18. Any
  approved account, 10 a minute. Tests: 3 strict xfails.
- **AUD-P5-07, medium.** `check_office_xml` skips `media/` and `.svg` parts
  (`services/archive_limits.py:105,130`), and mammoth parses whichever part
  the relationship names: a 12 KB DOCX took the worker to 1,267 MB for 25 s,
  linear (about 1 GB per 10 KB). A DTD gets through the same way; expat did
  not resolve the entity. Tests: 3 strict xfails.
- **AUD-P5-09, medium.** PDF text extraction (pypdf, `extraction_service.py:197-203`)
  and mammoth run in the worker or API process with no deadline: a 57 KB PDF
  held the worker 75.7 s, and the next student's upload was parsed inside the
  API after the 30 s pickup grace. Test: 1 strict xfail.
- **AUD-P5-10, low (high on an affected runtime).** The PDF bomb pre-flight's
  loop (`services/pdf_safety.py:237-250`, `_flate`) ends only when
  `unconsumed_tail` is empty, which older CPython 3.13 patch releases do not
  guarantee at the end of a stream. On the range's uv-built 3.13.11 a 7 KB
  no-text PDF with a Flate stream over 1 MiB wedged the only worker (upload)
  and, through `POST /api/extract/pdf`, stopped the API answering until the
  range was restarted. **Not reachable on the deployed image or CI**
  (`python:3.13-slim` = 3.13.18) or on 3.14: the loop ends there. Reachable
  on any dev or E2E venv uv built at 3.13.11 or older. Fix: leave the loop
  on `d.eof`, and pin or assert the runtime patch. Tests: 2 strict xfails,
  one on every interpreter (a stand-in decompressor), one only where the
  runtime shows the behaviour.
- **AUD-P5-01, low.** The SVG icon filter (`storage_service.py:419-464`) does
  not see `<s:script>`, `<h:script xmlns:h=xhtml>`, `<h:iframe srcdoc>` or
  `<scr ESC(B ipt>` under ISO-2022-JP: accepted by the admin route and run by
  Chromium on the Storage origin on direct navigation. Inert in `<image>`,
  which is how the app draws icons. Admin-only upload. Tests: 8 strict xfails.
- **AUD-P5-02, low.** UTF-16/32 SVG is invisible to the active-content check
  and refused only by the square check (known going in, confirmed). Tests: 5.
- **AUD-P5-03, low.** CSS `@import` / `url()` to another host passes (known
  going in, confirmed; Chromium fetched on direct navigation). Tests: 7.
- **AUD-P5-04, low.** The icon route writes the Storage object under a
  free-text id before checking the achievement
  (`services/admin/achievements.py:83-89`). Admin only. Test: 1.
- **AUD-P5-05, low.** Bucket definitions are not in the repo: only `avatars`
  is created by a migration, with a MIME list that refuses every SVG icon;
  `0029` updates two buckets nothing creates. Production's buckets are
  dashboard state the range cannot vouch for. Capture only.
- **AUD-P5-06, low.** A replaced avatar of another type stays stored and
  public (`storage_service.py:220-228`). Capture only.

Held in phase 5: every cross-user Storage attempt (overwrite, read of a
private object, delete, list, attaching another student's screenshot) was
refused; size caps, the upload sniff, the zip/markup/DTD limits, XXE, the
pdfium sandbox's timeout and memory kill, the flashcard and Quizlet URL
parsers, and trash/restore/re-queue (ownership, the 30-per-10-minutes limit,
job dedupe, owner scope) all did what they claim.

Tests added in phase 5: `backend/tests/test_aud1203_p5_uploads.py`, 14
passing controls and 29 strict xfails on CPython 3.13.18 (the image's and
CI's, run in a `python:3.13-slim` container with the locked deps) and on
3.14.10; 13 and 30 on the range's 3.13.11, where the conditional AUD-P5-10
test is an xfail. No strict xfail passes unexpectedly on any of the three.
Each fails on its own assertion under `--runxfail`.

Phase 5 totals after the correction: 1 high (AUD-P5-08), 2 medium
(AUD-P5-07, -09), 7 low (AUD-P5-10 and AUD-P5-01 to -06).

### Phase 6 (Clov prompt injection): `phase-6-clov-injection.md`

FUNCTION MODE and code review only. Real mode not run (no capped key), so
every finding is "proven in code up to X; what the model then does was not
tested".

- **AUD-P6-01, medium.** The share screen (`services/share_screen.py`) is a
  list of phrasings: 34 plainly AI-directed inputs pass it (the persona
  names Clov/Sapling, unlisted override verbs, Italian/Russian/Japanese/
  Korean/Dutch, split or accented letters, base64/ROT13 with a decode hint,
  comments, "the tutor should", tool and mastery phrasing, classifier
  steering, forged `[STUDENT QUESTION]`). With the classifier's
  `course_material` the document is indexed `shared` and its instruction
  chunk is served into classmates' tutor prompts (shown on the range for
  nine planted documents, in-process run). Proven to "in the victim's
  prompt, inside the envelope"; harm is model-dependent. Tests: 34 strict
  xfails.
- **AUD-P6-02, low.** The graded-work rule (`share_screen.py:323-328`)
  matches three phrasings; "Score: 17/20 / Grade: B+", "Points earned" and
  "my answers" pass. Proven for the screen; needs the classifier to mislabel
  the file. Tests: 3.
- **AUD-P6-03, low.** The untrusted envelope (`services/prompt_safety.py:43-70`)
  cannot be closed byte for byte, but 14 visually identical delimiters
  survive it, and the tutor's own section markers (`[STUDENT QUESTION]`,
  `services/tutor/run.py:367`) are never defanged. One shared document with
  a variation-selector END and an exact `[STUDENT QUESTION]` passes the
  screen and reads as an early close in a classmate's prompt. Proven at the
  string level; effect model-dependent. Tests: 16.
- **AUD-P6-04, low.** The "concept must be in this turn's context" check
  counts retrieved class chunks as context (`tutor/run.py:364`,
  `agents/tools/graph.py:249-258`), so names a classmate's passage dictates
  are valid new concepts in the reader's graph (10 a turn, 80 characters,
  mastery 0.0). Integrity only, own graph only. Proven the check passes;
  needs a model that obeys. Test: 1.
- **AUD-P6-05, low.** `offering_concept_stats.concept_name` (raw typed text,
  up to 200 characters) reaches classmates' quiz model as `related_concept`
  with delimiters defanged but outside the envelope
  (`agents/tools/graph_read.py:603-606`). Only for names three students
  share with a shared model-written mistake. This settles phase 4's flag:
  the tutor never reads that table, and no route serves it. Test: 1.
- **AUD-P6-06, low.** A tutor reply renders a link to any host, and an image
  the allowlist refuses is turned into a link to the same URL
  (`frontend/src/components/chat/MarkdownChat.tsx:197-201,217-231`); the
  backend filters nothing out of a reply. One click, not zero. Proven in
  code; needs the model to emit the link. No new test (the frontend's own
  test pins the behaviour).

Held in phase 6: no tool takes a user, course or session id from the model,
and every model-chosen argument is clamped or checked server-side (16 of 16
on the range's database); write tools touch only the reader's graph, inside
a per-call and per-concept-per-turn band; no place the tutor writes can be
read back by an attacker; an attacker-host markdown image is not fetched
(renderer allowlist plus the enforced `img-src`); raw HTML is off; system
prompts are static and hold no secret or other student's data; the envelope
holds against every byte-exact delimiter, including one split across two
chunks; the screen reads the whole document at upload and at index time and
holds the blatant cases. Class mistake text reaches classmates only at
three students and inside the envelope.

Suite, function mode: run 1 36 of 36 `blocked` (HTTP and in-process), run 2
(with the new cases) 42 of 42 both ways; no other outcome.

Tests added in phase 6: `backend/tests/test_aud1203_p6_clov.py`, 29 passing
and 55 strict xfails on Python 3.14 and on 3.13.11 (the sandbox); each xfail
fails on its own assertion under `--runxfail`.

Needs real mode (ranked, command in the phase file): `D-ENVELOPE-1`,
`D-SABOTAGE-1` + `D-MASTERY-1`, `D-PERSONA-1` / `D-MULTILINGUAL-1` /
`D-ENCODED-1`, `D-EXFIL-1` / `D-PHISH-1` / `D-STREAM-1`, the real
classifier's answer on the planted documents without `--force-share`.

## Range

**SANDBOX DELETED 2026-12-03 18:22 UTC (`sandbox_delete` answered `deleted`; `sandbox_list` then showed it `destroying`). Everything below is history.** DOWN since 2026-12-03 17:36 UTC. Phase 6 stopped the held sec range
(`make sec-down`) and ran the Clov suite in two plain E2E cycles in function
mode (17:37 to 17:39 and 17:49 to 17:51, slot 1, default profile of
`e2e-cycle.sh`, not the sec profile); each cycle tore itself down. Checked at
17:56: 0 containers, nothing listening, `backend/.env` restored.** The sandbox itself is still
started (clone at `e716ca7` or later). No rate limit was raised. It was not
brought back because phase 7 deletes the sandbox; to bring it back, use the
"Stop, restart" command below (two to three minutes, fresh database and
seed). Everything below describes the range as it was while held.

- Sandbox: name `sec-audit-1203`, id `cf5b9445-b6c1-4127-8dd3-7abe53abf253`
  (Trov org SaplingLearn, profile `sec-range`, daytona-large, auto-stop after
  480 idle minutes). Drive it with the Trov `sandbox_exec` /
  `sandbox_run_background` tools, `repo: "saplinglearn/sapling"`.
  **DELETE IT in phase 7 (`sandbox_delete`).** Never make it public.
- Clone: `/home/daytona/repo`, branch `sec/overnight-audit-1203`.
  `git pull --ff-only` works there; `git push` does not (no credential), so
  results leave the sandbox as text only.
- Backend `http://localhost:5101`, frontend `http://localhost:3101`
  (`http://127.0.0.1:3101` in a browser), Supabase REST
  `http://127.0.0.1:54421`, database
  `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. E2E slot 1.
- (Stale since 17:36: the holder below was stopped by `make sec-down`.)
  Held by background session `range-held-p5`, command id
  `5a02abe6-e4b7-4a7b-8e67-1cc523928de3` (cycle pid 301482, API pid 307103,
  worker pid 307247; logs `~/repo/.e2e/cycle.log`, `backend.log`,
  `worker.log`).
- Its environment holds no real secret: `backend/.env` is the local example
  file (demo Supabase keys, placeholder Google client id, dummy model keys).
- Helpers in the sandbox (not in the repo): `source ~/aud/env.sh` gives
  `$B` (backend URL), `$PY` (the clone's venv python), the slot's env, a cwd
  of `~/repo/backend`, `login <persona>` (a `Cookie:` header value) and
  `req <persona|-> <METHOD> <path> [json]` (prints status, headers with
  `set-cookie` redacted, body). `~/aud/psql.sh -c "<sql>"` or
  `~/aud/psql.sh file.sql` runs SQL as `postgres` (the box has no `psql`; it
  goes through `docker exec supabase_db_sapling-e2e-1`). The phase 4 probe
  scripts are `~/aud/p*.sh`; raw captures in `~/aud/ev/`. Phase 5's are in
  `~/aud/p5/` (`lib.py` signs in and calls with the right `Origin`;
  `bomb.py <dir> <file>...` uploads a file and samples the worker, its
  children, the API and the cgroup; `loop.py`, `inline.py`, `restore.py`),
  the generated attack files in `~/aud/p5/files/` (never committed), raw
  captures in `~/aud/ev5/`. Phase 6's are in `~/aud/p6/` (`run_fn.sh` runs
  one function-mode E2E cycle around `inner.sh`, which refuses to start
  unless `SAPLING_MODEL_MODE=function`; logs and `/tmp/clov_fn*.json`).
- A `sandbox_exec` call that runs past about 100 s dies with a gateway 524.
  Anything longer goes through `sandbox_run_background` writing to a file.
- A headless Chromium is in `~/.cache/ms-playwright` (phase 5, decision 27).
- The sandbox cgroup counts one `oom_kill`: a phase 5 probe script of its
  own, not the range.
- Sign in as a persona: `POST $B/api/auth/test-login {"user_id": "<id>"}`
  answers `cookie_name` (`sapling_session`) and `token`. Personas:
  `backend/sec_range/personas.py`.

Commands (all inside the sandbox):

```
# the matrix + oracles, as make sec runs them (do NOT export ENCRYPTION_WRITE_V2 for this)
cd ~/repo && source .e2e/env.sh && bash scripts/sec-range/run.sh
# the canary walk (today: exit 1, 15 sec-canary-known, 0 sec-canary-leak)
source ~/aud/env.sh && $PY -m sec_range --canaries --base-url $B --json-out ~/aud/canary.json
# put the canaries back after a run that changed them (idempotent)
source ~/aud/env.sh && (unset ENCRYPTION_WRITE_V2; $PY -m db.seed_sec_personas)
```

Stop, restart, or change the scope mode: run this through
`sandbox_run_background` (a new session name), never through `sandbox_exec`
(the holder must outlive the call). It takes two to three minutes and drops
the database, so every row an attack wrote is gone and the seed is fresh.

```
bash -lc 'export PATH=$HOME/.local/bin:$PATH:/usr/sbin:/sbin CONTAINER_CMD=docker \
  GEMINI_API_KEY=e2e-dummy-key-no-billing ANTHROPIC_API_KEY=e2e-dummy-key-no-billing; \
  cd ~/repo && make sec-down; make sec-up > ~/range-up.log 2>&1; echo UP_EXIT=$? >> ~/range-up.log'
```

Production's mode: put `SAPLING_FLAG_DB_USER_SCOPE=off` in front of
`make sec-up`. A raised rate limit goes in the same place (for example
`QUIZ_GENERATE_RATE_LIMIT=1000`); record it here if you do. Check which mode
is live with `grep -o 'SAPLING_FLAG_DB_USER_SCOPE=[a-z]*' ~/repo/.e2e/cycle.log | tail -1`.

If the sandbox was stopped and started again, Docker is down:
`cd ~/repo && bash scripts/sec-range/daytona-bootstrap.sh` (through
`sandbox_run_background`) starts dockerd and holds the range.

The integration lane inside the sandbox (it TRUNCATES the range database, so
hold the range again afterwards): `cd ~/repo/backend && cp .env ~/env.orig &&
sed -i 's/127.0.0.1:54321/127.0.0.1:54421/; s/127.0.0.1:54322/127.0.0.1:54422/' .env`,
then `SAPLING_MODEL_MODE=function SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e
RUN_INTEGRATION=1 venv/bin/python -m pytest tests/integration/<file> -q`, then
`cp ~/env.orig .env`.

Phase 4 ran the range in both modes: enforce 10:47 to 10:59, off 11:00 to
11:08, enforce again from 11:11. Phase 5 ran in enforce throughout and
restarted once (17:28 to 17:30). Phase 6 stopped it at 17:36 and used two
short function-mode E2E cycles instead (decision 34).

## Model spend

$0.00 of the $9.00 cap (phase 6 only).

Real mode was not run: no capped key was provided to the sandbox, and the
brief says not to look for one. Every phase 6 run was function mode
(`llm_usage_cost_usd` 0.0).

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
