# Phase 4: the range

2026-12-03, 10:34 to 11:20 UTC. Everything here ran inside the Daytona sandbox
`sec-audit-1203` against its loopback URLs, in function mode, with fake data
and dummy keys. No request left the sandbox for staging, prod or any
`saplinglearn.com` host. Model spend: $0.

Captures are in `evidence/phase-4/`, one file per suspect. Cookie and token
values are never in them.

## Result in short

- The range boots, holds and re-boots in about two to three minutes once the
  box is installed. One bug stopped the first boot (dockerd not on `PATH`);
  fixed in `scripts/sec-range/daytona-bootstrap.sh`.
- Baseline matrix: 0 findings, 0 5xx, in both scope modes. Seven reaches, all
  allow-listed and all correct. Two coverage gaps, both closed by hand.
- Canary walk (new tool): 0 leaks over HTTP for nine readers in both scope
  modes. At the retrieval RPC it finds exactly the three leaks phase 3
  predicted, under the service role and under the student's own token.
- Phase 3: 8 of 11 suspects confirmed (both mediums included), 3 killed.
  Phase 2: 0 confirmed. Phase 1: 5 killed, 1 confirmed in a milder shape.
- `db_user_scope=off` (production) and `enforce` differ in one visible way:
  an existence oracle on quiz attempt ids. No refusal depends on RLS alone.
- Three new low findings (AUD-P4-01 to 03). One of them (P4-02) is a bug that
  only exists under `enforce`, so it must be fixed before production flips.

## 1. Baseline triage

`make sec` at boot (10:44 UTC): matrix exit 0, oracles exit 0
(`evidence/phase-4/baseline-sec-matrix.json`, `baseline-sec-oracles.json`).
Re-run with every probe recorded (`baseline-matrix.txt`): 462 probes.

| check | refused | reached | 5xx | inconclusive |
|---|---|---|---|---|
| admin (a student on admin routes) | 72 | 0 | 0 | 0 |
| inactive (pending + deleted) | 81 | 1 | 0 | 0 |
| outsider | 148 | 5 | 0 | 1 |
| no session | 152 | 1 | 0 | 1 |

Every reached and inconclusive probe:

| probe | status | root cause | verdict |
|---|---|---|---|
| outsider, no session, pending: `GET /api/profile/{victim}` | 200 | `routes/profile.py::get_public_profile`: public by design (#134). The body is the anonymous view; the victim's visibility is `public`, so name, bio, school, year and location are in it. With visibility `school` the outsider gets the stub (P3-S8). | by design, allow-listed |
| outsider: `GET /api/profile/{victim}/roles` | 200 | `routes/profile.py::get_roles` needs a session, not the owner's. Role badges only. | by design |
| outsider: `GET /api/profile/username/check?user_id={victim}` | 200 | the `user_id` is ignored; the session decides "self". | by design |
| outsider: `POST /api/feedback`, `POST /api/issue-reports` with the victim's `user_id` | 200 | body `user_id` ignored; the row is the session user's (`routes/feedback.py`). The canary walk confirms no victim feedback comes back. | by design |
| outsider, no session: `POST /api/quiz/attempts/{victim attempt}/answer` | 422 | the matrix's body (`{"question_index": 1}`) fails `AnswerQuestionBody.one_answer` (`models/__init__.py:187`) before the handler's own auth runs (`routes/quiz.py:153`, no auth dependency). | coverage gap. By hand with a valid body: outsider 404, no session 401, pending 403, attempt untouched. Safe. |

Not reached although allow-listed: `DELETE /api/learn/sessions/{id}` (the
matrix sends no `user_id` and gets 403). By hand with the outsider's own
`user_id` it is the documented 200 no-op and the victim's session survives.

Positive control: the victim reached 44 of 49 of its own GET routes. The five
it did not, and why the attackers' refusals there still count:

| route | victim | why | attackers |
|---|---|---|---|
| `GET /api/calendar/auth-url` | 307 | the route working: a redirect to Google (the control counts 2xx only) | 403 / 401 |
| `GET /api/calendar/import/{user_id}` | 401 | no Google token stored (`routes/calendar.py:97`) | 403 / 401 |
| `GET /api/gradebook/courses/{course_id}` | 404 | no `semester` sent and the range clock (Dec 2026) is past the seeded Spring 2026 (`routes/gradebook.py:128`). With `semester=Spring 2026`: victim 200, outsider 403. | 403 / 401 |
| `GET /api/gradescope/courses` | 404 | no Gradescope login stored (`routes/gradescope.py:375`) | 403 / 401 |
| `GET /api/gradescope/sync/{course}/status` | 404 | no sync staged (`routes/gradescope.py:478`) | 403 / 401 |

In each, `require_self` answers the attacker (403, or 401 with no session)
before the code that answers the victim, so the refusal is real.

5xx: none in the matrix. One 5xx all phase, on an admin route (AUD-P4-01).
429: none; no rate limit was raised.

Coverage gaps the matrix has: (1) it reads status codes only, which is what
the canary walk is for; (2) bodies it synthesises can fail a model validator
(the quiz answer above is the only one today); (3) a control route that needs
an optional query parameter or connected third-party account is not reached;
(4) rooms and social are out of scope and were not walked (the two room
routes tried by hand both refused).

One thing to know about the range's data: `scripts/e2e-up.sh` seeds (line
281-287) before it exports `ENCRYPTION_WRITE_V2=on` (line 355). Every seeded
encrypted cell is v1, the format production writes; everything the backend
writes afterwards is v2. That is useful (P3-S2 runs on a real stored cell),
and it means `python -m e2e_oracles` run from a shell that has
`ENCRYPTION_WRITE_V2=on` reports 161 "legacy v1" rows that `make sec` never
sees. Run the oracles the way `scripts/sec-range/run.sh` does.

## 2. The canary walk

New, standalone: `python -m sec_range --canaries`. Not wired into `make sec`,
because it exits 1 while AUD-P3-01 and AUD-P3-03 are open and that would turn
the baseline red. The seed half IS wired in: every `make sec` / `make sec-up`
boot seeds the canaries.

Files:

- `backend/sec_range/canary.py`: the canary list, the expectation table, the
  matcher, the request plan, the report. Pure, no I/O.
- `backend/sec_range/retrieval.py`: the RAG half (asks `match_course_chunks`
  directly).
- `backend/sec_range/__main__.py`: `--canaries`, `--no-retrieval`.
- `backend/sec_range/personas.py`: canary ids, two new personas.
- `backend/db/seed_sec_personas.py`: `seed_canaries()`.
- `backend/tests/test_sec_range_canary.py`: 39 hermetic tests, passing.

**What it seeds.** 36 strings of the form `SECCANARY-<key>-<8 hex>`, one per
place a student's content is stored. For the victim (`rich-user-active`): a
private document (file name, summary, concept notes, text) and its private
chunk; a shared course-material document (file name, summary) with one
sourced shared chunk and one shared chunk with no source row; a note (title,
body, summary); a flashcard (front, back); a study guide (deck text and a
check question's answer); a tutor session (topic, name, summary) with a user
and an assistant message; a gradebook assignment (title, notes); a graph
concept; a quiz attempt (question, answer) and quiz context; feedback; an
issue report; profile name, bio and location. For the opt-out persona: a
document and its private chunk. For the deleted persona: a shared, sourced
chunk in the victim's class. Two new personas, `sec-user-noschool-a` and
`sec-user-noschool-b`, sit in two different catalog courses that both have
`school_id` NULL and the code `SEC900`; A has a shared chunk there.

**Expectation table** (anyone not named is a leak):

| kind | canaries | may be read by |
|---|---|---|
| private | everything above except the two rows below | the owner only, on every surface |
| shared | `chunk-shared`, `chunk-unsourced`, `deleted-chunk-shared`, `noschool-chunk-shared` | the owner; and through retrieval only, readers enrolled at the uploader's school asking for that course code (classmate, opt-out). Nobody over HTTP in function mode. |
| profile | the victim's name, bio, location | anyone, on `GET /api/profile/{user_id}` only (visibility `public`, #134) |

The opt-out persona is in the shared chunk's audience on purpose:
`share_class_context` controls what a student contributes, not what they
receive (`services/chunk_visibility.py`); only the misconceptions tool is
gated on the reader. Three chunks are expected to leak because a finding says
so; the tool labels those hits `known` with the finding id and still fails.

**How it reads.** Nine readers: no session, outsider, opt-out, classmate,
pending, deleted, no-school reader, plus the two owners as positive control.
Each reader sends every GET in the OpenAPI schema and 24 POST "read" routes
(tutor start and chat including the SSE stream, quiz generate, flashcard
generate, study-guide plan and generate, note summarise/chat, search and
typeahead with the marker as the query, export), with its own ids, with the
victim's ids, and with its own `user_id` beside the victim's object ids. The
matcher looks in the raw body, every JSON leaf, SSE frames joined per key,
percent-decoded text and base64. Retrieval is asked once per reader, course
code and scope (`service` = what production sends; `user` = the student's own
token, what `enforce` sends), with the vector every seeded chunk carries.

**Run it** (inside the sandbox):

```
source ~/aud/env.sh        # PATH, the slot's env, $B, $PY, cd backend
$PY -m sec_range --canaries --base-url $B --json-out ~/aud/canary.json
```

About 1,500 requests, under two minutes, no rate limit hit. Owners do not run
the generating routes, so the walk does not overwrite its own canaries. It
does leave rows behind for the other readers (tutor sessions, guides, quiz
attempts) and the victim answers one guide check block.

**What it found** (`evidence/phase-4/canary-walk.txt`):

| | enforce | off |
|---|---|---|
| owner read back (positive control) | 35 of 36 (the 36th belongs to the deleted persona, who cannot sign in) | same |
| HTTP leaks | 0 | 0 |
| allowed hits | 24: the victim's name, bio, location on the public profile route, for all eight non-owner readers | same |
| retrieval, in audience | 8: classmate and opt-out get `chunk-shared` and `chunk-unsourced`, both scopes | same |
| retrieval, known leaks | 15 | same 15 |
| unexplained leaks | 0 | 0 |

The 15 known hits, identical under the service role and the user token:
AUD-P3-03 (`deleted-chunk-shared` to victim, classmate, opt-out);
AUD-P3-01(b) (`chunk-unsourced` to outsider and both no-school personas, and
to a call with no reader at all under the service role);
AUD-P3-01(a) (`noschool-chunk-shared` to the no-school reader in the other
course). `chunk-private` and the opt-out's chunk reached only their owners.
`chunk-shared` did not reach the outsider.

What the pending and deleted personas can read: pending gets 200 on its own
`/api/auth/me`, its own profile and export (no victim canary in it), and the
public routes (flags, health, onboarding course search, quiz config,
semesters, the victim's public profile). Deleted gets the public routes only;
everything else is 401.

**What function mode leaves uncovered.** The tutor and quiz replay fixed text
and never embed, so no HTTP request on the range reaches retrieval. What a
real model does with a retrieved chunk (quote it into a reply, a session
summary, a flashcard or a guide that another route then serves) is not
tested. Phase 6 should plant a canary in a shared chunk and look for it in
the classmate's stored session summary and generated cards.

## 3. Suspects

CONFIRMED / KILLED / CANNOT-SHOW-HERE. "Both" = same result under `enforce`
and `off`.

### Phase 3

| id | finding | verdict | what was shown | evidence |
|---|---|---|---|---|
| P3-S1 | AUD-P3-03 medium | **CONFIRMED**, both | RPC: the seeded deleted persona's shared chunk is returned to the classmate. API: a live account with one shared upload deletes itself (200); its chunk stays `shared`, its contributor row stays, the classmate's retrieval still returns it, `offering_concept_stats` is unchanged, there is no `account_purge` flag row (off). Three minutes later a fresh aggregate refresh wrote a new row for the deleted account's concept. | `P3-S1.txt`, `P3-S6.txt` |
| P3-S2 | AUD-P3-07 medium | **CONFIRMED** | A v1 ciphertext of the victim's bio, filed by the outsider as a concept name in its own graph, comes back decrypted in the outsider's export. Repeated with the victim's real stored `user_profiles.bio` cell: the export returns `Bio. SECCANARY-profile-bio-…`. A v2 cell is refused (`[unreadable: …]`). Still needs the ciphertext from somewhere. | `P3-S2.txt` |
| P3-S3 | AUD-P3-01(a) low | **CONFIRMED** | With both CS101 courses' `school_id` nulled in a transaction, the outsider gets the victim's sourced shared chunk; after rollback it does not. The standing `SEC900` pair shows the same without a transaction. | `P3-S3.txt` |
| P3-S4 | AUD-P3-01(b), AUD-P3-05 low | **CONFIRMED** | A shared chunk with no source row reaches the outsider at another school, and is still served to the classmate after its document is soft-deleted (the sourced chunk of the same document is correctly gone). | `P3-S4.txt` |
| P3-S5 | AUD-P3-01 low | **CONFIRMED** | The outsider self-enrols in the victim school's MATH210 (200) and immediately gets the CS101 pool's sourced shared chunks, never having joined that CS101. | `P3-S5.txt` |
| P3-S6 | AUD-P3-02 low | **CONFIRMED**, both | After the victim's opt-out (200, refresh job succeeded) the five concept rows only the victim's graph holds are still in `offering_concept_stats` with their old `updated_at`. The chunk resync did run. | `P3-S6.txt` |
| P3-S7 | AUD-P3-04 low | **CONFIRMED** under off; CANNOT-SHOW under enforce | Off: the document moves to MATH210, `index_status` stays `indexed`, the CS101 classmate still retrieves its chunks, MATH210's pool has none. Enforce: the PATCH itself is refused (AUD-P4-02). | `P3-S7.txt` |
| P3-S8 | AUD-P3-06 low | **CONFIRMED**, both | Victim set to `school`; the outsider's profile view is the stub, and the everyone leaderboard lists the victim's id, full name, level, XP and streak. | `P3-S8.txt` |
| P3-S9 | Realtime JWT | KILLED, both | Every table read is `[]` (even the holder's own rows), the RPC is `[]`, the `app_auth` helper is 404 / 406, SQL as that role counts 0/0/0. OpenAPI and GraphQL introspection list table names only. | `P3-S9.txt` |
| P3-S10 | secondary ids | KILLED, both | 16 probes with victim object ids beside the outsider's own `user_id`: 404 / 422, or a 200 that used nothing of the victim's. No canary in any body, victim objects unchanged. Under off the quiz attempt answers 403 where a made-up id answers 404 (the known existence oracle). | `P3-S10.txt` |
| P3-S11 | opt-out persona | KILLED | The two integration files against the range database: 37 passed, 1 skipped (rooms, archived by the owner). | `P3-S11.txt` |

Phase 3's RAG fixture names `rich-doc-cs-syllabus-chunk-0`. The range's rich
seed writes no chunks, so the canary seed's chunks were the fixture (same
shapes: shared and sourced, shared and unsourced, private).

### Phase 2

| id | verdict | what was shown |
|---|---|---|
| P2-S1 | KILLED | handoff token as the session cookie: 401 `Invalid session token` |
| P2-S2 | KILLED | wrong nonce 401, real nonce 200, replay 401. The wrong-browser try did not spend the token (M1, as written). |
| P2-S3 | KILLED | deleted account: 401 on all five routes |
| P2-S4 | KILLED | pending: `me` 200 unapproved, export 200 with only its own id and no canary, graph / documents / realtime-token 403 `not_approved`; its view of the victim's profile is the no-session view exactly |
| P2-S5 | KILLED | sign-out with B revokes A and B (`Session revoked`); a new sign-in works |
| P2-S6 | KILLED | same as P3-S9 |
| P2-S7 | KILLED for the step-up | admin read 200 / 200 / 401 at now / 1 h / 13 h; mutation 401 at 1 h and 13 h; a student gets 403 on six admin routes. The fresh-session mutation answered 500, not 200: AUD-P4-01. |
| P2-S8 | KILLED | four cross-origin shapes 403 and the session survives; loopback origin 200 |
| P2-S9 | as expected | no `typ`: 200. Not a finding. |
| P2-S10 | CANNOT-SHOW-HERE | not attempted: phase 4 may not make a preview URL or send a request from outside the sandbox |
| P2-S11 | CANNOT-SHOW-HERE | the range's `.env` carries the example `GOOGLE_CLIENT_ID`, so the route redirects (307) instead of answering 400. The cookie is `sapling_calendar_oauth_state`, no `__Host-`, as phase 2 read it. |

Evidence: `P2-S1-to-S11.txt`.

### Phase 1

| id | verdict | what was shown |
|---|---|---|
| P1-S1 | KILLED | three reshaping `course_id` values: 200 `{"notes":[]}` |
| P1-S2 | KILLED | (on an account still in onboarding; the outsider answers 409) hostile `course_ids`: 422 `no_known_courses`, nothing enrolled. Two real ids joined by a comma are one unknown value. |
| P1-S3 | KILLED | five search strings: 200, empty or ordinary matches |
| P1-S4 | KILLED | `*` and `a%`: `{"available": false, "reason": "invalid"}` |
| P1-S5 | KILLED | hostile exam and material ids: 404 / 422; the plan route answers an empty plan |
| P1-S6 | CONFIRMED, milder (range only) | AUD-P1-01 is not a 500. PostgREST splits the bare list without an error: `in.(rich-user-active,aud,user)x)` returns one row, the quoted list two. The persona with a comma in its id silently drops off the leaderboard. Same finding, same fix; the failure is a wrong result, not a crash. |

Evidence: `P1-S1-to-S6.txt`.

## 4. Enforce versus off

The range was torn down and held again with `SAPLING_FLAG_DB_USER_SCOPE=off`
(11:00 UTC), then the matrix, the oracles, the canary walk, P3-S1, S6, S7,
S8, S9, S10 and the hand probes were run again.

| | enforce | off (production) |
|---|---|---|
| matrix | 0 findings | 0 findings; 444 of 446 distinct probes answer the same |
| `GET /api/quiz/attempts/{victim attempt}`, `POST …/abandon`, `POST …/answer`, `source_attempt_id` on generate | 404 | 403 `Forbidden: not your account` |
| canary walk | 0 leaks, 15 known | identical hits |
| P3-S10 | 16 safe | 16 safe (two of them 403 instead of 404, above) |
| `PATCH /api/documents/doc/{id}` with `folder_id` or `course_id` | 404 for the owner (AUD-P4-02) | 200 |
| RAG RPC | same rows under the user token | same rows under the service role |

So: nothing was refused only because of RLS. Every cross-user refusal under
`enforce` is also a refusal under `off`, made by the route's own ownership
check. The one thing RLS changes for an attacker is that a real quiz attempt
id stops being distinguishable from a made-up one. Attempt ids are UUIDs, the
oracle reveals existence only, and phase 3 already recorded it as accepted.

The three confirmed RAG findings do not depend on the mode either:
`match_course_chunks` returns the same rows to the service role and to the
student's own token.

## 5. New findings

- **AUD-P4-01, low.** `DELETE /api/admin/roles/{role_id}` with an id that is
  not a UUID is a 500: `_role_slug` (`services/admin/roles.py:25`, called at
  `routes/admin.py:161`) sends it to a `uuid` column and the PostgREST 400 is
  not handled. Admin with a session under 30 minutes old only; nothing is
  written. Why it matters: an unhandled-error path on the most privileged
  routes, and the same `eq.<path id>` on a uuid column pattern is worth a grep
  in the other admin handlers. Test: integration, strict xfail.
- **AUD-P4-02, low (blocks the `enforce` rollout, not exploitable).**
  `documents.folder_id` and `page_count`
  (`db/migrations/20261125062932_library_folders.sql:55,70`) were never added
  to the `authenticated` role's column grants
  (`20261108094130_rls_authenticated_grants.sql:161`). Under
  `db_user_scope=enforce` a student cannot file a document into a folder or
  move it to another course: Postgres answers 42501 and the route says 404 to
  the owner. Production runs `off`, so nobody sees it today. Why it matters:
  it breaks the Library the day `enforce` is turned on, and the only signal
  is a `db.rls_denied` log line. Test: integration, strict xfail.
- **AUD-P4-03, low.** `PATCH /api/documents/doc/{id}` answers with the raw
  row (`services/documents/library.py:171-175`): `summary`, `concept_notes`
  and `extracted_text` as ciphertext, plus internal indexing columns. The
  owner's own document only. Why it matters: the server should never hand
  out ciphertext; in production those cells are v1, which opens anywhere the
  key is used, and AUD-P3-07 shows what one decryption path does with a v1
  value in the wrong place. Fix: return the same shape the list route
  returns. No test added (a response-shape assertion belongs with the fix).

## 6. Maybe list

- The public profile is `public` by default and shows name, bio, school,
  year and location to anyone, signed in or not. By design (#134); worth one
  product look given the users are students.
- OpenAPI and GraphQL introspection on the Supabase REST port list every
  table name to any signed-in student's Realtime token. Names only.
- `offering_concept_stats` carries concept names students typed themselves
  (the canary concept is in it). Class Intel by design, but it is free text
  crossing students; phase 6 should check it as an injection path.

## 7. Tests

`backend/tests/integration/test_aud1203_range_db.py` (new, integration lane,
run in the sandbox against the range database): 1 control passing, 6 strict
xfail. With `--runxfail` each fails on its own assertion (`P3-S11.txt`).

| test | finding |
|---|---|
| `test_control_the_shared_pool_reaches_the_class_and_stops_at_it` | passes |
| `test_a_null_school_course_does_not_share_its_pool_with_another_of_the_same_code` | AUD-P3-01(a) |
| `test_a_shared_chunk_without_a_source_row_does_not_cross_schools` | AUD-P3-01(b) |
| `test_enrolling_in_one_course_does_not_open_another_courses_pool` | AUD-P3-01 |
| `test_a_deleted_accounts_shared_upload_leaves_classmates_retrieval` | AUD-P3-03, end to end through the delete route |
| `test_deleting_a_role_that_is_not_a_uuid_is_not_a_server_error` | AUD-P4-01 |
| `test_the_student_role_may_write_the_folder_column_the_library_writes` | AUD-P4-02 |

Already covered hermetically by phase 3 and not duplicated: AUD-P3-02, 03
(the delete path), 04, 05, 06, 07. `backend/tests/test_sec_range_canary.py`
(39 tests) covers the new tool.

## 8. Not done, and why

- The canary walk is not in `make sec` (it fails while two findings are
  open). Wire it in when AUD-P3-01 and AUD-P3-03 are fixed, and drop their
  `KNOWN` entries then.
- The matrix's quiz-answer body and the control's missing `semester` were
  not fixed in the tool; both are documented above and were probed by hand.
- P2-S10 was not attempted (no request from outside the sandbox).
- Rooms and social were skipped, as instructed.
- No real-model run: what a model does with a retrieved chunk is phase 6's.
