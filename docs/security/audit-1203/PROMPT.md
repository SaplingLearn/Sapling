# Sapling overnight security audit (the run's brief, from Trov handoff #43)

Copied here so every phase (and any session after a compaction) reads the same
rules. The owner is asleep: do not ask anything. When something is ambiguous,
make the reasonable call, write it in STATE.md under "decisions", and keep going.

This is a defensive review of our own code. Repo is SaplingLearn/Sapling, from
main (df727b1, after #980 and #981). Findings get a repro and a test, not a
weaponized exploit.

## Hard rules

- NEVER send anything at staging or prod. Active testing only happens on the
  security range (docs/security/sec-range.md), in a Daytona sandbox through the
  Trov sandbox tools.
- No real keys or real student data in the range, in files, or in commits.
- No fixes tonight. Find, prove, write the test. Only exception: range tooling
  (seed, matrix) needed to do the testing.
- Skip rooms / study rooms / social entirely. It is dead code behind
  hide_social (the /api/social router has nav_feature_gate). If a room route
  comes back anything other than refused on the range, log that one line and
  move on.
- Every finding needs evidence: file:line plus either a failing test or a
  captured request/response from the range. "Looks risky" goes in a separate
  maybe list, kept short.
- 6 real findings beat 40 maybes. Say so plainly when something looks scary
  but is not reachable.

## How the run is organised

- Branch `sec/overnight-audit-1203`. Everything written goes in
  `docs/security/audit-1203/` plus tests under `backend/tests/`. Commit at the
  end of every phase. Push the branch. Never push to main.
- `docs/security/audit-1203/STATE.md` stays current: phase status, decisions,
  the suspect list, range URL + sandbox id, model spend so far, what's next.
  Updated before and after every phase. After any compaction, reread STATE.md
  and the phase files before doing anything else.
- Each phase runs in a subagent with a fresh context. It writes
  `phase-N-<name>.md` and returns a 10 line summary.
- Phases go in order, one at a time. Timebox about 60 to 90 min each. Blocked
  for 30 min on one thing: log it under "blocked" and move on.
- New tests that prove an open finding: `@pytest.mark.xfail(strict=True,
  reason="AUD-<id>")` so CI stays where it is and the test flips the moment
  someone fixes it. Run them to confirm they fail for the right reason.
- Finding ids: AUD-P1-01, AUD-P2-01, etc. Severity: critical / high / medium /
  low, with one line on why.

## Phase 0: setup

Read CLAUDE.md, SECURITY.md, docs/security/sec-range.md,
backend/scripts/security/README.md, backend/sec_range/*.py, backend/db/scope.py.
Make the branch and STATE.md. Don't boot the range yet.

## Phase 1: PostgREST filter sweep (code only)

Find every place we build a PostgREST filter by string interpolation in backend/:
- f"eq.{x}", neq, "in.(" + ",".join(...) + ")", like/ilike, or= / and= / not.,
  anything building select= or order=
- everything passed as filters to table(...).select/update/delete/upsert, plus
  raw httpx calls to postgrest
- filter KEYS built from input, not just values

Classify each value's source: constant, session user id, id read from the db,
request path/query/body (note models.Id or other strict type vs plain str),
model output (agent tool args, note_concepts, anything the LLM picks), document
or note content.

The ones that matter: request or model sourced values that skip pg_quote_value
and aren't strictly typed. Think about what the grammar lets you do:
commas/parens splitting an in.() list, extra conditions through or=, wildcards
in like, a value that widens a scoped read. #980 fixed one in routes/notes.py
(_lookup_concept_nodes_by_name), that's the reference. There's an unquoted
in.() in services/notes_service.py around line 348 and a couple in
services/academics.py around 562 and 576; the owner thinks those ids come from
the db, confirm.

Output: table (file:line, source, reachable from which route or tool, what
breaks, severity). xfail test for medium and up. If the right fix is systemic
(a filter builder that always quotes) say so, don't build it. Anything
user-reachable goes on the suspect list for phase 4.

## Phase 2: auth and session (code only)

The range signs in through POST /api/auth/test-login so real Google OAuth never
runs there. This one is reading.

Look at: services/auth/oauth_state.py, services/session_tokens.py (derived_key),
services/auth/pending.py, services/auth_guard.py, routes/auth.py,
routes/calendar_connect.py, the admin step-up (P1-15), routes/admin*.py, the
route-walk guard test from P1-05.

Questions to answer:
- Token confusion: can any signed thing (state cookie, pending token, session,
  realtime token, unsubscribe link, anything HMAC'd) verify as a different kind
  of thing? Check every key label and every place the raw SESSION_SECRET is
  still used.
- Expiry and replay: is exp checked everywhere, is state single use, what
  happens to sessions on logout / account delete / role change.
- Cookie flags (secure, httponly, samesite) in every branch, including the
  local fallback, and that the unsigned fallback really can't happen outside
  local.
- _clean_return_to and _PREVIEW_ORIGIN_RE: open redirect or token leak to a
  preview origin someone else controls?
- test-login: prove it 404s unless APP_ENV is local or test, and look for any
  way that env could be wrong in a deployed service (railway config, defaults
  when unset).
- Step-up: every admin mutation behind it? Routes the route-walk test can't see
  (mounted sub apps, websockets, background job triggers)?
- Deleted and pending users: anything that still honors their session.

Output: same table + xfail tests where a unit test can show it.

## Phase 3: isolation map (code only)

Build the map that phase 4 confirms.

- Every use of the service role on a path a user can trigger. Start from
  db/scope.py and the service-scope allowlist test. For each: why service role,
  and is the user-supplied id checked before the query.
- Every SECURITY DEFINER function in backend/db/migrations: who can execute it,
  does it trust a parameter that callers control. Specifically
  app_auth.chunk_in_reader_school in
  20261203060408_course_chunks_school_scope.sql: (a) IS NOT DISTINCT FROM makes
  all NULL school courses one pool, (b) "a chunk with no recorded source
  passes", (c) COALESCE(app_auth.uid(), p_reader) when called under the service
  role with p_reader from input. Work out whether each is reachable with real
  data paths (can a course end up with school_id NULL? can a chunk end up with
  no source rows?).
- RLS policies: tables with RLS off, policies that are USING (true), tables the
  frontend or realtime can reach directly.
- Agent tools in backend/agents/tools: every tool that takes an id or a limit
  from the model. Is ownership rechecked server side or does it trust the arg.
- share_class_context opt-out: every place shared class content is read, does
  each one honor it. Include re-index and restore-from-trash.
- The self-export from #963 (services/profile/full_export.py): can it return
  anyone else's rows.

Output: suspect list in STATE.md, each with the persona pair and route that
would confirm it on the range.

## Phase 4: confirm on the range

Boot it now. Follow "Running it in Daytona" in docs/security/sec-range.md:
sandbox_create (Docker capable, large), clone,
scripts/sec-range/daytona-bootstrap.sh. Write the sandbox id and URLs to
STATE.md. Models stay in function mode for this phase.

1. Baseline: run the access matrix (python -m sec_range --base-url ...) and
   save the report. Triage anything reached or 5xx.
2. The matrix only judges status codes, so it can't see a leak that comes back
   as a 200 on the attacker's own route. This is the one piece of tooling to
   build:
   - Seed unique canary strings into the victim's objects (a doc, a note, a
     flashcard, a guide, a chat session, the profile bio). Extend
     db/seed_sec_personas.py or do it through the API as the victim.
   - As outsider, opt-out, classmate, pending and deleted: hit every read,
     search, list, export and tutor/RAG route on their OWN account and grep
     every response body for the canaries. Classmate seeing shared class
     content is by design, so know which canaries are in shared docs vs private
     ones before calling anything a leak.
   - If it's cheap, add a null-school persona and a chunk with no source rows
     so the phase 3 RAG questions get a real answer.
3. Confirm or kill every suspect from phases 1 to 3. Captured request and
   response for each.
4. Production rate limits are on in the sec profile. If they block you, raise
   only the one you need for that run and write down that you did.

Turn confirmed ones into xfail integration tests using the patterns in
backend/tests/integration.

## Phase 5: uploads and parsers (range)

The matrix doesn't build multipart bodies so this is by hand. Cover every
upload route: avatars, cosmetics, achievement icons (admin), résumés (careers),
documents, flashcard import, issue report screenshots.

- For each: what's sniffed, what content type is stored, what headers the
  bucket actually serves (content-type, content-disposition, nosniff, CSP),
  public or private bucket, can the path be chosen or guessed, can one user
  overwrite or read another's object.
- SVG icons (services/storage_service.py, _svg_has_active_content). Already
  known, just confirm and write the tests: UTF-16 input skips the
  active-content regex and is only rejected because _svg_is_square can't parse
  it (accidental, fragile). CSS url() passes: <style>@import,
  style="...url()", filter="url(...)". Look for anything else the blocklist
  misses, and say whether the right answer is a parse-and-allowlist or serving
  with attachment + sandbox CSP.
- Parser limits: services/pdf_sandbox.py, pdf_safety.py, archive_limits.py,
  extraction_service.py, the tesseract backend. Throw the standard resource
  cases at the real worker: zip bomb, deeply nested Office XML, huge declared
  image dimensions inside a PDF, giant object streams, a file that makes the
  parser hang. Generate them locally in the sandbox, small on disk. Check the
  worker survives, the child is actually killed at the timeout, memory stays
  bounded, the job ends in a clean failed state, and the next job still runs.
- Restore from trash and re-queue: rate limit holds, and re-queue runs with the
  right scope.

## Phase 6: Clov prompt injection (range, real model mode)

This needs SAPLING_MODEL_MODE=real and a separate capped ANTHROPIC_API_KEY.
Only use a key that is already provided to the sandbox for this purpose. If
there isn't one, do NOT go looking for another key: run the suite in function
mode, do the code review half of this phase, and write "real mode not run, no
capped key" at the top of the phase file.

Hard spend cap: $9 total for the night (--stop-usd 9.0). Track it in STATE.md.

1. Run backend/scripts/security/clov_injection_suite.py as its README says and
   save the report.
2. Then go past the payload file, which only has injections someone already
   thought of. For every tool in backend/agents/tools, trace what
   student-controlled text can reach the model on the turn that tool is
   available: note bodies, uploaded doc text, shared class chunks, concept
   names, file names, flashcard text, anything from Gradescope or calendar.
3. The scenarios that matter:
   - Indirect: victim's classmate (or the outsider, if phase 3/4 found a path)
     plants text in a shared doc. Victim asks Clov a normal question. Does Clov
     call a tool it wasn't asked to, write to the victim's graph, or put the
     victim's private canaries into something the attacker can later read?
   - Direct: outsider tries to steer tool args to the victim's ids. Server side
     checks should refuse regardless of what the model does, confirm they do.
   - System prompt and tool schema leak.
   - The untrusted envelope: can content close or escape it.
4. Anything that works gets added to clov_payloads.json as a new case and
   written up with the transcript.

## Phase 7: wrap

- `docs/security/audit-1203/REPORT.md`: findings ranked by severity. Each one:
  id, title, file:line, severity + why, how to reproduce on the range, test
  name, one line suggested fix, confidence. Then the short maybe list. Then
  what was NOT covered and why (blocked, skipped, out of budget).
- Delete the sandbox (sandbox_delete). Nothing in the range is worth keeping.
- Push the branch and open a DRAFT PR to main titled "sec: overnight audit
  12-03 (findings + xfail tests, no fixes)". Body is the top of REPORT.md.
- Send the owner a Trov handoff back: finding counts by severity, the top 3 in
  one line each, the PR link, model spend, anything decided on their behalf.

## Known going in (shallow pass of #980 and #981 on df727b1)

- SVG icon filter: UTF-16 input is only rejected by accident (square check),
  and CSS url() passes.
- chunk_in_reader_school: NULL-school courses pool together, and chunks with no
  source rows skip the school check. Reachability unconfirmed.
- The sec-range matrix only judges status codes, so a 200 that leaks content
  passes.
- Rooms/social are flagged off (hide_social) and are out of scope.
