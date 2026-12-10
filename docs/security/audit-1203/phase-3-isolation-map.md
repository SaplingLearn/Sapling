# Phase 3: isolation map (code only)

Branch `sec/overnight-audit-1203` at `fff6fb5b3` (main `df727b1d1`). Code only:
nothing booted, no network, no integration lane. Rooms and social
(`routes/social.py`, `services/social/`) were skipped as the brief says.

**Result in one paragraph.** No classic IDOR was found: every one of the
routes read (all non-admin, non-social route files) checks the session before
its first query, and every secondary id in a body or query string reaches the
database with the session user's id in the same filter or behind an ownership
read. No agent tool lets the model name a user, course, session, note or
document. The browser-held Realtime JWT reaches no row and no `app_auth`
function. What phase 3 did find is seven places where **the product's own
sharing and erasure promises are not kept by the code**: one medium at the
account-deletion boundary, one medium-or-low decryption oracle in the new
self-export, and five lows around the shared class pool, the class aggregates
and the leaderboard. Eight strict-xfail tests cover six of the seven.

How the work was split: sections B, C, E and the service-role half of A were
read directly. The IDOR hunt (two halves), the agent tools and the self-export
were read by three sub-agents with fresh context; every finding they reported
was re-read against the code here before it was written down, and one of my
own early suspects (no enrolment check on tutor start-session) was killed by
that cross-check.

---

## A. Service role on user-triggerable paths

### How scoping works

- `db/connection.py::_scope_headers` asks `db/scope.py::resolve_headers`
  (:343) before every PostgREST call. The answer is `None` (the client's
  service-role headers) or `{"apikey": <anon key>, "Authorization": "Bearer
  <minted JWT>"}` from `db/user_jwt.py::mint` (`iss: sapling-api`,
  `role: authenticated`, `sub: users.id`).
- Flag `db_user_scope` (`services/feature_flags.py:152`), variants
  `off | shadow | enforce`, default `off`.
  - `off`: every query is service role. RLS backs up nothing.
  - `shadow`: still service role; a sample of reads is re-run as the student
    and differences are logged.
  - `enforce`: the student's JWT. No subject means a 500, never a fallback.
- **Production runs `off`** (the registry default; no migration seeds another
  value). So in production the only isolation between two students is the
  application's own `user_id=eq.` filters and `require_self`.
- **The sec range runs `enforce`** (`scripts/sec-range/profile.sh:36`,
  `docs/security/sec-range.md:20`). That is a STRONGER setting than
  production. An IDOR that RLS would stop is invisible on the range as booted.
  Phase 4 should run its cross-user probes a second time with
  `SAPLING_FLAG_DB_USER_SCOPE=off make sec-up` (decision 12 in STATE.md).
- Service role is kept, in every mode, by `@runs_as_service`,
  `with service_scope()`, `Depends(service_route)` and
  `Depends(admin_service_route)`. `tests/test_service_scope_allowlist.py`
  finds them by AST and pins the set (113 entries).

### The allowlist, grouped, with the id check

| Group | Entries | Why service role | Is the caller's id checked first? |
|---|---|---|---|
| Admin routers (9 mounts) | `/api/admin*` | other users' rows | `admin_service_route` runs `require_admin` on every request before the handler (phase 2 confirmed) |
| No-session routes | `google_login`, `google_callback`, `pending_status`, `pending_join`, `mint_test_session`, `auth_handoff_router`, `calendar_callback`, `careers`, `email`, `newsletter`, `get_semesters`, `search_courses`, `check_username` | no session exists | no user id is taken from the client except through a signed token (state cookie, pending token, unsubscribe HMAC). Phase 2 covered these |
| Server-to-server | `internal_metrics`, `internal_account_sync` | own bearer token | not user-triggerable |
| Cross-user projections | `get_leaderboard`, `get_public_profile`, `get_roles`, `school_peer_user_ids`, `get_display_name(s)`, `live_user_ids` | reads other users by design | leaderboard: `require_self(user_id)` then privacy in code (**AUD-P3-06**). Public profile: anonymous allowed, visibility in code (maybe 2). Roles: any signed-in user |
| Account state | `logout`, `save_onboarding_profile`, `delete_account`, `_retry_delete`, `ensure_user_exists`, `touch_streak`, `award_xp`, `record_ledger_row`, `settle_ledger_writes`, achievements (3) | `users`, `xp_events`, awards are not writable by a student token | all are called with the id that already passed `require_self`; none takes a second user id |
| Authorization reads | `_read_account_state`, `require_admin`, `_checker`, flag store (3) | decide identity/role | key on the session subject only |
| Shared RAG | `index_document`, `requeue_document`, `index_document_chunks(_detailed)`, `record_contributors`, `record_sources`, `withdraw_document_chunks`, `resync_user_chunk_visibility`, `_uploaders_of` | jointly owned rows | `doc_id` comes from a row the caller owns (upload, restore after `require_trashed_document`) or from the sweeper; `user_id` is read off the `documents` row, not the request |
| Class aggregates | `update_course_context`, `_read_course_context` | every classmate's graph | `offering_id` comes from the caller's own enrolments (`routes/profile.py:373-378`) or a server-side graph update |
| Service-only tables | `document_jobs` (9), `gradescope/jobs` (8), `tutor_sessions` (7), `jobs.enqueue`, `email_service` (6), `events_service` (3), `llm_budget`, `_daily_spend_exceeded`, `legal`, `admin_audit`, `request_limits` (3), `pg_lease` (3), `_consume_jti`, `saved_document`, `social_cache_service` (3, out of scope), `users_search` | bucket E tables have no student policy | ids are server-minted (`upload_id`, `sync_id`, pending session uuid). Helpers that filter on id alone (`read_status`, `read_result`, `take_back`, `clear_result`, `_store_rename`) are only reached after an ownership check by their one caller |

Nothing in the allowlist takes a user id from the request without the
session check running first.

### The IDOR hunt (production shape: service role everywhere)

All handlers in `documents`, `notes`, `study_guide`, `flashcards`, `quiz`,
`topic_checklist`, `extract`, `learn`, `graph`, `gradebook`, `gradescope`,
`calendar`, `calendar_connect`, `academics`, `onboarding`, `profile`, `study`,
`gamification`, `feedback`, `flags`, `careers`, `email`, `newsletter` were
traced (about 150 handlers), plus the worker handlers and `BackgroundTasks`.

| Shape the matrix cannot see | Where | Verdict |
|---|---|---|
| Study guide from material / exam / assignment ids | `services/study_guides/materials.py:121-129`, `scopes.py:76-88,126-128` | materials filtered on user + offering + not deleted; a foreign scope id is 404 |
| Flashcards from a document / a tutor session | `services/flashcards/cards.py:238-246`, `generation.py:49-59` | document read is `user_id=eq.`; a foreign `session_id` is dropped by `session_owned_by` before the summary read |
| Quiz from a concept node / a source attempt | `services/quiz/generation.py:775-778`, `practice.py:99-124` | node read carries the user; a foreign attempt is refused before decrypt (403 vs 404: an existence oracle the code accepts, see "checked") |
| Link note to concept node, send note to tutor | `services/notes_service.py:209,273-276,312-315`, `82-88` | both ids probed through `_owned` |
| Move document to course / folder | `services/documents/library_api.py:58-77` | enrolment and folder ownership checked. The move itself has a different problem: **AUD-P3-04** |
| Tutor: start with `course_id` / `from_note_id`, chat / resume / rename / end / delete by `session_id` | `services/tutor/course.py:173-180`, `pending.py:151-174`, `sessions.py:117,276,297,315` | enrolment gate (404) before prompt assembly; every `session_id` passes an owner check before `messages` is read |
| Gradebook by `enrollment_id` / category / assignment | `services/gradebook/enrollments.py:25-64,127-161` | all join back to `enrollments.user_id` |
| Calendar by assignment id | `routes/calendar.py:228-262,395-457` | `enrollment_id in (<caller's enrolments>)` on read and write |
| Upload replay by `X-Request-ID` | `services/documents/persistence.py:39-41` | user + request id |
| Worker payloads | `document.process`, `document.index`, `gradescope.sync`, `course_context.refresh` | every payload id is minted or derived server-side after the gate; none carries a client value |
| List endpoints keyed on a course | class misconceptions (`agents/tools/graph_read.py:564-566`) | offerings resolved from the caller's own enrolments |

One thing to say plainly, because several "must be enrolled" checks lean on
it: **enrolment is self-service** (`POST /api/graph/{user_id}/courses`,
`services/graph_service.py::add_course` accepts any catalog course). So
"classmate" means "any approved account that chose to enrol", and with
`open_access` on, any Google account. The enrolment gates are integrity rules,
not a confidentiality boundary. That is the design; AUD-P3-01 records what it
does to the school boundary.

---

## B. SECURITY DEFINER functions

Eight exist (two grep patterns agree: 8 non-comment `SECURITY DEFINER`
lines). Latest definition of each:

| Function | Migration | `search_path` | EXECUTE | Caller-controlled input | Trusts it? |
|---|---|---|---|---|---|
| `app_auth.is_room_member(text)` | 20261108092633:135 | `''` | authenticated, service_role | room id | no: identity is `app_auth.uid()` |
| `app_auth.owns_room(text)` | :141 | `''` | same | room id | no |
| `app_auth.owns_enrollment(text)` | :147 | `''` | same | enrolment id | no |
| `app_auth.enrolled_in_offering(text)` | :153 | `''` | same | offering id | no |
| `app_auth.is_room_member_realtime(text)` | 20261108210944:115 | `''` | same | room id | no: identity is `app_auth.realtime_uid()` |
| `app_auth.chunk_has_live_source(text)` | 20261203060408:41 | `''` | same | chunk id | no identity at all: answers for any chunk id (and `true` for an id that does not exist) |
| `app_auth.chunk_in_reader_school(text, text)` | 20261203060408:60 | `''` | same | chunk id, **`p_reader`** | **yes, when `app_auth.uid()` is NULL** (`COALESCE`, :81) |
| `public.ensure_study_guides_unique_key()` | 20261109023732:49 | `''` | service_role only (PUBLIC, anon, authenticated revoked, :100-110) | none | n/a; a one-off release step |

Everything else is SECURITY INVOKER: `app_auth.uid()`,
`app_auth.realtime_uid()` and the 30 functions in `public`
(`match_course_chunks`, `apply_mastery_delta`, and the jobs, lease,
rate-limit, purge, tutor-pending, encryption-swap and canopy functions).

### Who can execute what

- `20261108092633_rls_app_auth_helpers.sql` revoked EXECUTE on every
  non-extension function in `public` from PUBLIC, anon and authenticated
  (:187-214), then changed the defaults: no EXECUTE for PUBLIC globally
  (:218), none for anon/authenticated in `public` (:224-229), service_role
  granted (:231). Later migrations create functions under those defaults and
  most revoke again by name.
- `20261108094130_rls_authenticated_grants.sql:201-202` grants `authenticated`
  EXECUTE on exactly two public functions: `match_course_chunks` and
  `apply_mastery_delta`. Both are SECURITY INVOKER.
- Schema `app_auth`: USAGE and EXECUTE for authenticated and service_role,
  nothing for anon or PUBLIC. It is **not** in PostgREST's exposed schemas
  (`supabase/config.toml:13`: `schemas = ["public", "graphql_public"]`).
  On hosted Supabase that list is a dashboard setting the repo cannot pin:
  the owner should confirm `app_auth` is absent from "Exposed schemas" on
  staging and prod (one look, no code).

### What the browser-held JWT can reach

The browser holds the public anon key and, for a signed-in approved student,
a Realtime token (`db/user_jwt.py::mint_realtime`: `role: authenticated`,
`iss: sapling-realtime`, 1 hour, same signing key as the API token). From the
migrations:

- **Tables.** `authenticated` holds privileges on 55 tables plus
  `flashcard_sets` and `document_folders`. Every policy is keyed on
  `app_auth.uid()`, which is NULL unless `iss = 'sapling-api'`
  (20261108092633:124-130). The catalog, rooms and `course_chunks` policies
  all require `app_auth.uid() IS NOT NULL`. So the Realtime token reads zero
  rows everywhere, with one exception by design: `room_messages`, through
  `is_room_member_realtime` (rooms the subject is a member of; out of scope).
  `anon` holds nothing (20261108082151) except, on environments where RLS was
  off for `room_messages`, the SELECT that migration 20261109073255 then put
  under RLS.
- **RPC.** `/rest/v1/rpc/match_course_chunks` and `/rpc/apply_mastery_delta`
  are callable. Both run as the caller, `course_chunks` and `graph_nodes` RLS
  filter every row, so they return nothing and change nothing. A caller can
  pass any `filter_user_id`; it never reaches a row. Even a returned row would
  carry `chunk_text` as AES-GCM ciphertext.
- **`app_auth.*`.** Not reachable: the schema is not served, pg_graphql only
  serves exposed schemas, and no public function takes SQL or a function name.
- **GraphQL.** `graphql_public` is exposed locally. Same roles, same RLS; what
  it adds is schema metadata (table and column names) for a role that holds
  privileges. No rows.

Conclusion for suspect P2-S6: expected safe. Phase 4 has the calls (P3-S9).

### `app_auth.chunk_in_reader_school`, the three questions

Callers: only `match_course_chunks` (20261203060408:143-146), in the clause
"someone else's shared row". `match_course_chunks` is called only by
`services/rag_service.py:339`, from the tutor's prompt assembly
(`services/tutor/run.py:343`) and quiz grounding
(`services/quiz/grounding.py:268`).

**(a) NULL-school courses are one pool: REACHABLE, and it is production's
normal state.** `courses.school_id` is nullable
(`0020_academics_split.sql:25`). Migration 0020 built the whole catalog with
no `school_id` (:39-47, the INSERT omits the column) and nothing has
populated it since: three code comments say so
(`services/graph_service.py:69`, `services/profile/public.py:76-77`,
`services/crisis_support_copy.py:142`), and the only writers that set it are
seeds and fixtures (`db/seed_local_rich.py:152`, `db/seed_staging.py:93`,
`db/seed_sec_personas.py:52`, `db/e2e_staging_http.py:68`,
`services/account_seed/seeder.py:168`, which copies an existing non-NULL
school or mints "sample"). No route lets a student create a course. So in
production every course is in the NULL pool and the #980 school check
compares NULL with NULL for every reader: it passes for everyone, exactly as
before the fix. With one school that leaks nothing today. It becomes a
cross-school leak the day a second school's catalog is loaded the same way
(with `school_id` NULL) and shares a course code. Note the two definitions of
"same school" disagree: `academics.school_peer_user_ids` (:566-569) treats
NULL as "no school, nobody is a peer"; the RPC treats NULL as a school.

**(b) A chunk with no source rows passes: REACHABLE by four data paths.**
A shared `course_chunks` row with no `course_chunk_sources` row skips both
the school check and the deleted-document check (#758).
1. *A lost ledger write.* `document_indexing._run` upserts the chunks
   (`rag_service.py:615`) and then calls `record_sources`
   (`document_indexing.py:465`), which swallows every exception
   (`chunk_visibility.py:268-279`). `_run` still returns `indexed`, so neither
   the sweeper nor anything else retries it. **AUD-P3-05**, with a test.
2. *Catalog rows* (`scripts/ingest_catalog.py`): unsourced by design, keyed on
   the bare course code. A same-code course at another school is served this
   school's catalog text, by retrieval and by `_get_catalog_chunk`
   (`services/tutor/course.py:149-152`, code only). Public catalog data.
3. *Fixture rows*: `scripts/seed_quiz_fixture.py:63` writes shared chunks
   under a doc id that names no document, for a course with NULL school. An
   operator script; if it was ever run against staging or prod those rows are
   served to every reader of that course code.
4. *Rows older than the ledger*: the seed in 20261106055333:260-265 joins
   `documents`, so a chunk whose `doc_id` named no document row at that
   moment stayed unsourced. `scripts/backfill_course_chunk_sources.py` exists
   to re-derive sources; whether it ran on prod is not knowable from code.
Not a path: hard delete (the ledger has no FK to `documents` on purpose, so a
vanished document reads as dead), account wipe and purge (they delete the
chunks), the dedupe upsert (sources are per document), restore (re-indexes
and records sources again).

**(c) `COALESCE(app_auth.uid(), p_reader)`: NOT REACHABLE with another
student's id.** Under the service role `uid()` is NULL and `p_reader` is
trusted, but `p_reader` is `filter_user_id`, which is always the session user
(`tutor/run.py:319-345` after `require_self`; `quiz/grounding.py:268` from
`generation.py` after `require_self`). The model cannot supply it (section
D). Under `enforce` the JWT names the reader. A browser JWT cannot call the
helper (schema not served) and gets no rows from the RPC (RLS). An anon
caller cannot execute either. What does widen the reader's school is the
reader themself: `p_reader`'s schools come from `enrollments`, and enrolment
is self-service, so one enrolment in any course at the victim's school makes
the reader "at that school" (AUD-P3-01).

---

## C. RLS

From the migrations, latest state:

- **RLS off:** none. 20261108082151 enables it on every public table that
  existed (a loop, :51-66), `room_messages` followed in 20261109073255, and
  each of the 13 tables created since enables it in its own migration (jobs,
  document_uploads, llm_budgets, gradescope_syncs, rate_limit_hits,
  feature_flags_version, app_leases, tutor_pending_sessions, flashcard_sets,
  legal_acceptances, email_alert_suppressions, auth_handoff_consumptions,
  document_folders). Default privileges stop new tables being granted to anon
  or authenticated (:96-108). `tests/integration/test_rls_lockdown_db.py`
  pins this against a real schema.
- **RLS on, no policy (deny-all for non-service):** every bucket E table
  (events, llm_usage, feature_flags, jobs, document_uploads, email_*,
  admin_audit_log, newsletter_emails, legal_acceptances, app_leases,
  rate_limit_hits, tutor_pending_sessions, gradescope_syncs, and the rest).
  Fine.
- **`USING (true)` / `WITH CHECK (true)`:** none (grep over non-comment
  lines).
- **Policies keyed on something a caller controls:** none. Every policy
  compares a column, a parent row's owner or a membership helper with
  `app_auth.uid()` / `app_auth.realtime_uid()`, both read from the signed JWT.
  The widest one is `course_chunks_select_readable` (20261108094129:617-618):
  any API-token subject may read any `visibility = 'shared'` row of any
  course at any school at the TABLE level. Only the RPC adds the course and
  school filters. Under `enforce` the backend never selects shared rows from
  the table directly (the three direct reads are a count and two catalog
  reads), and that token never leaves the backend, so this is a note, not a
  finding.
- **Grants to anon:** none on tables or functions after 20261108082151 and
  20261108092633. **Grants to authenticated:** the list in
  20261108094130 (55 tables, 2 functions) plus the two own-row tables added
  later.
- **Views:** none in any migration.
- **Realtime publication:** `room_messages` only
  (`0033_realtime_publish_room_messages.sql:33`). Out of scope; noted that a
  subscriber receives ciphertext and only for rooms `is_room_member_realtime`
  allows.
- **Storage policies in migrations:** `0029_storage_lockdown_231.sql` drops
  the two anon policies on `issues-media-files` and flips buckets private;
  `0011` / `0041` make `avatars` public. Phase 5 owns buckets.

What the frontend touches directly: `frontend/src/lib/supabase.ts` builds one
anon-key client. Its only user is `components/screens/Social.tsx` (Realtime
channel on `room_messages`, a presence channel, and a direct
`storage.from("chat-images").upload` at :875). All of that is the social
feature (out of scope; the direct Storage upload is worth one look in phase
5). There is no `.from(` table read and no `.rpc(` anywhere in `frontend/src`.
Everything else goes through the backend.

---

## D. Agent tools

Three agents register tools (tutor x3 modes `agents/chat_tutor.py:173-188`,
note chat `agents/note_chat.py:57-64`, quiz `agents/quiz.py:276-280`). No
other `Agent(...)` has tools. `agents/tools/retrieval.py` and
`syllabus_adapter.py` define no model-callable tool. RAG retrieval is not a
tool at all: the route calls it during prompt assembly with the session user
and the session's course.

Identity always comes from `SaplingDeps`, built after `require_self`:
tutor `services/tutor/run.py:319-326`, note chat `routes/notes.py:401-409`,
quiz `services/quiz/generation.py:272-284`.

| Tool | file:line | Model-supplied args | Server-side recheck | Clamp | Writes |
|---|---|---|---|---|---|
| `search_course_materials` | `tools/chat_context.py:340` | `query`, `limit` | `documents` on `user_id=eq.deps.user_id` + offerings of `deps.course_id` + not deleted (:213-224) | limit ≤ 10 | none |
| `read_session_history_tool` | `chat_context.py:466` | `last_n` | filter is `session_id=eq.deps.session_id` only (:429-431); safe because the route proved ownership | ≤ 50 | none |
| `read_user_progress_tool` | `chat_context.py:604` | none | `graph_nodes` on `user_id` | n/a | none |
| `apply_graph_update_tool` | `tools/graph.py:310` | concept names | names matched in Python against the user's own nodes; upsert carries `user_id` (`graph_service.py:1008-1062`) | 5 per call, 10 per turn, 80 chars, grounding check | own graph only |
| `update_mastery_tool` | `graph.py:323` | names, deltas, `reason` | same | delta in [-0.1, +0.3] per call and per turn, 10 updates | own nodes only |
| `read_graph_neighborhood` | `tools/graph_read.py:338` | names, `limit` | nodes and edges on `user_id` | 20 seeds, ≤ 50 | none |
| `read_concepts_for_user` | `graph_read.py:106` | `limit` | `graph_nodes` on `user_id` | ≤ 50 | none |
| `read_misconceptions_for_course_tool` | `graph_read.py:517` | none | offerings from the caller's own enrolments (:564-566); `[]` when the caller opted out (:543); 3-student floor (:479) | 20 rows per offering | none |
| `read_recent_quiz_attempts_tool` | `tools/quiz_history.py:299` | `concept_node_id` (the only model-supplied id) | both reads AND it with `user_id=eq.deps.user_id` (:188-191, :212-219) | fixed 5 | none |
| `read_active_note` | `tools/note_context.py:54` | none | `get_note` on id + user | n/a | none |

No write tool takes an id, so none can target another user's rows. A
prompt-injected model can only move the injected student's own graph, inside
the caps.

`tests/integration/test_clov_tool_authz_db.py` (12 tests) covers: mastery and
new-concept writes naming a victim's concepts, graph reads with a victim's
names and `limit=500`, five hostile `concept_node_id` values, course-material
search, the active-note tool with a victim's note id, the misconceptions
opt-out, the per-turn caps (sequential and parallel), and a schema test that
no tool exposes an identity argument. It misses: `read_session_history_tool`
and `read_user_progress_tool` entirely; misconceptions for a course the
caller is not enrolled in and the 3-student floor; any assertion that the
numeric clamps bite; `deps.course_id=None`; and how the routes build deps
(the file hand-builds them).

---

## E. `share_class_context` opt-out

### Readers of shared class content

| Reader | Reader identity passed? | Honours the uploader's stored opt-out? |
|---|---|---|
| `rag_service.retrieve_chunks(_detailed)` → `match_course_chunks` (tutor `tutor/run.py:343`, quiz `quiz/grounding.py:268`) | yes, session user. Omitted means shared-only | yes at write time (`decide_visibility`, private id namespace) and on toggle (`resync_user_chunk_visibility`) |
| `quiz/grounding.py::_course_chunk_coverage` (:206-217) | yes | a count only; `visibility.eq.shared OR uploader_id.eq.me` |
| `tutor/course.py::_get_catalog_chunk`, `topic_checklist_service.py:174`, `rag_service.course_relevance` | n/a | catalog partition only |
| `agents/tools/graph_read.py::read_misconceptions_for_course` | yes, and the READER's own opt-out returns `[]` | at aggregation (`course_context_service._filter_shared_context_users`), but stale rows survive: **AUD-P3-02** |
| `course_context_service.get_course_context` | n/a | has no caller in the request path (`offering_summary` is written and never read) |
| Study guides, flashcards, notes, topic checklists | n/a | read the caller's own documents only (section A) |
| `search_course_materials` tool | yes | own documents only |

The body flag `use_shared_context` never widens or narrows retrieval; quiz
generation reads the stored setting (`quiz/generation.py:264-271`).

### Writers and life-cycle events

| Event | What happens | Verdict |
|---|---|---|
| Upload | `decide_visibility` (`chunk_visibility.py:155`): course material above 0.6 confidence, share screen clear, uploader opted in. Otherwise the private, per-uploader id namespace (`rag_service.chunk_id`) | fine; covered by integration tests a–e |
| Sweeper re-index, admin forced re-index (`routes/admin_documents.py`), `scripts/backfill_document_chunks.py` | all go through `index_document` → `_run`, which reads the STORED setting again; a decision that is now private withdraws the old shared copy first (`document_indexing.py:424-434`) | fine; tests j1–j3 |
| Restore from trash | `restore_document` (`documents/library.py:178-205`) requeues and re-indexes, so visibility is re-decided from the stored setting | fine |
| Toggle (`PATCH /api/profile/{id}/settings`, `routes/profile.py:372-384`; under-18 onboarding `routes/onboarding.py:300-312`) | BackgroundTasks: `refresh_course_context` per enrolled offering, then `resync_user_chunk_visibility` | chunks: complete for ledger-recorded rows, but not atomic and not retried (maybe 1). Aggregates: **AUD-P3-02** |
| Two students upload the same file | one shared row, two contributor rows; it stays shared while any contributor is opted in; an opted-out upload hashes to its own private id and never merges | fine by design; tests g1, g2 |
| Document deleted | `withdraw_document_chunks` removes the contributor row, deletes the chunk when nobody else holds it, re-judges the rest | fine |
| Document MOVED to another course | nothing touches the chunks: **AUD-P3-04** |
| Account deleted | nothing touches the chunks or the aggregates until a purge behind a default-off flag: **AUD-P3-03** |
| Account wipe / purge / bundle import | wipe withdraws per document and deletes orphans; import never copies chunks or consent, documents re-index under the target's own setting (`account_bundle.py:313-321`) | fine |

### Derived artefacts of an opted-out student's upload

- Document summary, concept notes, flashcards, study guides, quiz context:
  per-user rows, read only with the owner's id. They do not flow to
  classmates.
- Concepts extracted from the upload become the uploader's own graph nodes.
  Those feed the class aggregates only while the student shares; see
  AUD-P3-02 for what is left behind.
- Integration test `i2` already records that concept names from a private
  upload reach room members (social, out of scope).

---

## F. Self-export (`services/profile/full_export.py`, PR #963)

Route: `POST /api/profile/{user_id}/export` (`routes/profile.py:541-559`),
guard `require_self(user_id, request, allow_unapproved=True)` before any
read. Active: 200. Pending or access removed: 200 (deliberate, #756). Deleted:
401 from the guard, or 404 from `_live_user_or_404` inside the 30 s
account-state cache. No admin bypass. No rate limit (maybe 4).

| Tables | Filter | Verdict |
|---|---|---|
| head: `users` (4 columns), `user_profiles`, `user_settings`, `user_roles`, `user_achievements`, `user_cosmetics` | `id` / `user_id` = caller | own |
| `graph_nodes`, `graph_edges`, `document_folders`, `documents`, `enrollments`, `notes`, `flashcards`, `flashcard_sets`, `sessions`, `study_guides`, `quiz_attempts`, `quiz_context`, `xp_events`, `feedback`, `issue_reports`, `room_messages`, `room_members` | `user_id=eq.caller` (:179-186) plus a Python re-check that drops any row whose `user_id` is not the caller (:243) | own rows only; own room messages and memberships, nobody else's |
| `node_mastery_events`, `messages`, `quiz_responses`, `note_concepts`, `gradebook_categories`, `assignments`, `topic_checklists`, `topic_checklist_progress`, `gradescope_course_links` | parent id `in (...)`, and parent ids are kept only from rows that passed the own-user check | own |
| `course_offerings`, `courses` | ids seen on the caller's own rows | catalog names |

Never read: `oauth_tokens`, `gradescope_credentials`, `course_chunks` and its
ledgers, `friendships`, `room_summaries`, `email_sends`, `events`,
`llm_usage`. Secret-named columns are stripped. No other person's name,
email or message is in the export.

The row selection is right. The decryption step is not: **AUD-P3-07**.

---

## Findings

### AUD-P3-03, medium: deleting an account withdraws nothing it shared

- **Why medium.** An erasure promise broken with no attacker at all: after a
  student deletes their account, classmates' tutors and quizzes keep being
  grounded on that student's shared uploads, and the class aggregates keep
  counting their graph. It ends only at the 30-day purge, and the purge is
  behind flag `account_purge`, registry default off
  (`services/feature_flags.py:230`), which no migration turns on. The
  codebase's own rule elsewhere is that a deleted account leaves cross-user
  surfaces at once (the leaderboard filters `LIVE_USER_FILTER`, #115).
- **Where.** `services/profile/deletion.py:26-86`: sets `users.deleted_at`,
  deletes credentials, queues the PostHog delete and the Google revoke.
  Nothing calls `resync_user_chunk_visibility`, `withdraw_document_chunks` or
  `refresh_course_context`. `match_course_chunks`
  (20261203060408:106-146) checks `documents.deleted_at` and never the
  uploader's `users.deleted_at`. `update_course_context`
  (`course_context_service.py:258-266`) takes every enrolment of the offering
  with no live-account filter.
- **Trigger.** Student A shares a lecture upload (default: opted in). A sends
  `DELETE /api/profile/A/account {"confirmation": "DELETE"}`. Classmate B
  asks the tutor about that lecture: A's chunk is still in the top-k.
- **Gain.** Content of a deleted student's uploads, to every reader of that
  course's pool, indefinitely while the flag is off.
- **Test.** `test_account_delete_takes_the_students_shared_chunks_out_of_the_pool`.
- **Fix.** On delete, run the same two steps the settings PATCH runs when
  sharing goes off (resync + aggregate refresh), or have the RPC and the
  aggregation skip rows whose only live contributors are deleted accounts.
- **Confidence** high on the code. **Range:** yes, P3-S1 (RPC level, because
  function mode never embeds).

### AUD-P3-07, medium: the self-export decrypts any v1 ciphertext a student files in a plain column

- **Why medium (low if no ciphertext has ever left the database).** It turns
  any ciphertext disclosure into plaintext through an ordinary account, which
  is the one case at-rest encryption exists for. Ciphertext has been readable
  before: on 2026-11-08 production had RLS off on 35 tables reachable with
  the public anon key (`20261108082151_rls_on_every_table.sql:3-11`), and
  Realtime payloads carry ciphertext today. `ENCRYPTION_WRITE_V2` defaults
  off (`services/encryption.py:297-299`), so current values are v1, which has
  no row binding.
- **Where.** `services/profile/full_export.py:128-140`: any string that
  `_looks_like_ciphertext` is passed to `encryption.decrypt(value,
  bind=_binding(...))`, and `_binding` is `None` for a column that is not in
  the registry (:119-125). `services/encryption.py:421-427`: a v1 value with
  no binding skips the legacy-read check and is opened with no AAD.
- **Trigger.** As any approved student: put someone else's v1 ciphertext in a
  plaintext column of your own row, for example the `topic` of
  `POST /api/learn/start-session` (≤ 500 chars, stored plain at
  `services/tutor/pending.py:105-110`) or a concept name on
  `POST /api/graph/{id}/nodes` (≤ 200). Then
  `POST /api/profile/<own id>/export` and read the field.
- **Gain.** The plaintext of any v1-sealed value that fits (about 340 bytes
  in 500 chars): names, emails, bios, OAuth tokens, short messages.
  `ENCRYPTION_LEGACY_READS=refuse` does not close it (the refusal only
  applies to bound reads; the test runs both settings).
- **Limit, stated plainly.** No API path was found that hands a student
  another user's ciphertext. This is a decryption oracle waiting for a leak,
  not a leak by itself.
- **Test.** `test_self_export_does_not_decrypt_foreign_ciphertext_in_a_plain_column[allow|refuse]`.
- **Fix.** Decrypt only columns in `encryption.ENCRYPTED_COLUMNS` /
  `account_bundle.ENCRYPTED`; return every other column as stored.
- **Confidence** high (the helper was run). **Range:** optional, P3-S2.

### AUD-P3-01, low: the school boundary on the shared class pool does not hold in production's data shape

- **Why low.** One school in production today, so nothing crosses. It is the
  boundary #980 P4-02 was written to add, and it is inert where it matters.
- **Where.** `20261203060408_course_chunks_school_scope.sql:60-86`.
  (a) `IS NOT DISTINCT FROM` with `courses.school_id` NULL for the whole
  catalog (section B(a)). (b) unsourced rows pass (section B(b)). And the
  reader's school is whatever they enrolled in, self-service.
- **Trigger.** Load a second school's catalog the way the first was loaded
  (no `school_id`) with one shared course code: its students receive the
  first school's shared chunks for that code. Or today, on any environment
  with real school ids: enrol once in any course at the other school
  (`POST /api/graph/{id}/courses`) and ask the tutor in your own same-code
  course.
- **Gain.** Another school's shared class material for same-code courses.
- **Test.** None hermetic (SQL). Phase 4: P3-S3, P3-S4, P3-S5.
- **Fix.** Populate `courses.school_id` and make it NOT NULL; key the pool on
  the offering or the course id, not the bare code; treat NULL as "no school"
  in the RPC the way `school_peer_user_ids` does.
- **Confidence** high on (a) and on self-service enrolment. **Range:** yes.

### AUD-P3-02, low: an opt-out leaves the class aggregates it fed

- **Why low.** What stays is a concept name with class percentages and
  misconception strings that at least three students shared
  (`MIN_MISTAKE_CONTRIBUTORS = 3`), anonymous and model-written. But the
  settings route says "an opted-out user's data drops out … immediately"
  (`routes/profile.py:368-371`) and that is not what the code does.
- **Where.** `services/course_context_service.py`: (1) `:302-303`
  `if not node_rows: return` leaves every existing row in place when the
  remaining sharers have no graph nodes; (2) `:428-446` upserts one row per
  concept still present and never deletes a concept that dropped out. The
  two purges (`:263-265`, `:276-278`) run only when nobody is enrolled or
  everybody opted out. Reader: `agents/tools/graph_read.py:458-476`.
- **Trigger.** An offering where the opted-out student (or a deleted one, or
  one who un-enrolled) was the only holder of a concept. They turn Class
  Intel off. The quiz agent for a classmate still receives that concept's
  misconception text.
- **Tests.** `test_optout_refresh_purges_stats_when_no_remaining_sharer_has_nodes`,
  `test_optout_refresh_drops_concept_rows_only_the_leaver_held`.
- **Fix.** Delete the offering's stats rows not in `concept_metrics` on every
  refresh, and purge instead of returning when `node_rows` is empty.
- **Confidence** high. **Range:** not needed; P3-S6 shows it end to end.

### AUD-P3-04, low: moving a document leaves its chunks in the old course's pool

- **Why low.** The student shared it with that class once; but "move" is how
  a mis-filed upload gets corrected, and the old class keeps reading it.
- **Where.** `routes/documents.py:195-209` → `library_api.resolve_filing`
  (:108-130) → `library.update_document_row` (:171-175): only
  `documents.offering_id` changes. Chunk ids and `course_chunks.course_id`
  are keyed on the OLD course code. Nothing withdraws or re-indexes. (A move
  to "No Course" does fall out of other readers' retrieval, by accident: the
  school helper's join on the offering fails. A move between two courses at
  one school does not.)
- **Trigger.** `PATCH /api/documents/doc/<id> {"course_id": "<another
  enrolled course>"}`. Old-course classmates still retrieve the chunks; the
  new course's classmates never do.
- **Test.** `test_moving_a_document_to_another_course_reindexes_or_withdraws_its_chunks`.
- **Fix.** On a course change: `withdraw_document_chunks`, `requeue_document`,
  `schedule_document_index`, as restore does.
- **Confidence** high on the code path. **Range:** P3-S7.

### AUD-P3-05, low: a lost source-ledger write is recorded as a finished index

- **Why low.** Needs one failed PostgREST write at the wrong moment. The
  effect is permanent and silent: the chunk is shared, has no source row, so
  it skips the school check and keeps being served after its document is
  deleted (unless that document was also its last writer).
- **Where.** `services/chunk_visibility.py:268-279` (swallows),
  `services/document_indexing.py:465-491` (`_run` answers `indexed`).
- **Test.** `test_index_is_not_finished_when_the_source_ledger_write_failed`.
- **Fix.** Have `record_sources` report failure and `_run` answer `partial`
  so the sweeper re-drives it; or write chunk and source in one RPC.
- **Confidence** high. **Range:** P3-S4 covers the effect.

### AUD-P3-06, low: a "school only" profile is named on the everyone leaderboard

- **Why low.** Name, user id, level, XP and streak, to signed-in accounts
  only. But the setting's copy is "Only people at your school can find you"
  (`frontend/src/components/screens/Settings.tsx:616`), and in production,
  where no course has a school, the profile route treats `school` as private
  for every viewer while the leaderboard shows the same student to all.
- **Where.** `routes/gamification.py:94-98` (`_private_ids` selects
  `profile_visibility = eq.private` only) and `:126`.
- **Trigger.** As any approved account:
  `GET /api/gamification/leaderboard?user_id=<own id>&scope=everyone`.
- **Test.** `test_everyone_leaderboard_does_not_name_a_school_only_student_to_an_outsider`.
- **Fix.** Hide `school` rows from viewers who are not in
  `school_peer_user_ids`, the rule `services/profile/public.py:39-44` uses.
- **Confidence** high. **Range:** P3-S8.

---

## Checked and fine

- Classic IDOR on ids in bodies and query strings: none in about 150
  handlers (table in section A).
- Tutor start-session with a course the caller is not enrolled in: 404 before
  retrieval (`services/tutor/course.py:173-180`). My first reading missed
  this gate; the cross-check caught it.
- `messages` has no `user_id` column, and every read of it follows a session
  owner check.
- The Realtime JWT against PostgREST: zero rows on every table but
  member-scoped `room_messages`; the two callable RPCs return nothing.
- `app_auth.chunk_in_reader_school` called with someone else's id by a
  browser or anon caller: not reachable.
- `match_course_chunks` trusting `filter_user_id` under the service role: the
  value is always the session user.
- No `USING (true)` policy, no view, no table with RLS off, no grant to anon.
- An opted-out student's upload on re-index, forced re-index, backfill,
  restore and the same-file dedupe path: stays private.
- Account bundle import does not carry consent or chunks.
- Agent tools: no id argument except `concept_node_id`, which is ANDed with
  the session user.
- Self-export row selection: own rows only, no secrets, no other person's
  data.
- Quiz attempt ids answer 403 for someone else's and 404 for none
  (`services/quiz/attempts.py:104-118`): an existence oracle on a uuid, which
  the docstring there accepts. No content, no side effect.
- Catalog text for a same-code course at another school: public data.
- `course_chunks_select_readable` lets an API-token subject read every shared
  row at table level: that token never leaves the backend.

## Maybe list

1. **The opt-out resync is best effort.** `resync_user_chunk_visibility` runs
   as a BackgroundTask, updates in batches of 50, and on failure logs
   `rag.visibility_resync_failed` and stops: the setting reads "off" while
   some chunks stay shared, with no retry and no sweeper. It also only sees
   ledger-recorded rows (`record_contributors` is best effort too). The code
   documents both costs; an admin re-index heals a document.
2. **Anonymous `GET /api/profile/{id}`** returns the decrypted name, bio and
   location of any student who kept the default `public` visibility, with no
   session, and creates the target's missing settings rows on the way
   (`services/profile/public.py:17-21,39`). Documented (#134) and the id is
   not enumerable from outside, but no product surface needs the anonymous
   path.
3. **`read_session_history` has no user filter**
   (`agents/tools/chat_context.py:429-431`). Safe only while every caller's
   `deps.session_id` is route-verified, and it is the one tool the
   integration file does not test.
4. **No rate limit on the export.** About 30 paged `select *` scans plus
   decryption of every document and message per call, available to pending
   accounts too.
5. **Class stats for a concept one student holds** are that student's own
   mastery under a class label (`student_count = 1`). Only the mistake
   arrays have the 3-student floor. Nothing reads the percentages today.
6. **Inline Gradescope sync** puts library exception text in the 502 detail
   (`services/gradescope/sync.py:80`), against the rule at
   `routes/gradescope.py:169-171`. Not verified further.
