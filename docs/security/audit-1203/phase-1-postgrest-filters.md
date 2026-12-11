# Phase 1: PostgREST filter sweep (code only)

Branch `sec/overnight-audit-1203` at `e9b3a2520` (main `df727b1d1`, after #980
and #981). Code only, nothing booted, no network.

**Result in one line:** no filter injection reachable with request, model or
document input was found. Every value that reaches a dangerous grammar
(`in.()`, `or=`/`and=`, `like`/`ilike`) from outside is either quoted with
`pg_quote_value`, run through `like_literal` and re-checked in Python, or
restricted to letters and digits before it gets there. What is left is one
LOW, latent, systemic finding (AUD-P1-01): 65 in-lists that are safe only
because the ids they join are minted by the server.

## How filters are serialised, and what quoting exists

- `backend/db/connection.py::SupabaseTable` (`select` :225, `select_with_count`
  :261, `update` :307, `upsert` :324, `delete` :350) takes `filters: dict` and
  hands it to httpx as `params`. Each KEY is a column (or `or` / `and`, or an
  embedded path like `roles.slug`), each VALUE is the whole
  `operator.value` string the caller built. A list value becomes a repeated
  key (two conditions on one column). `order`, `limit`, `offset`, `select`
  and `on_conflict` are separate params.
- `backend/db/async_connection.py` (`aselect` :293 … `adelete` :414, `arpc`
  :425) builds the same params and asks the same `_scope_headers`. Flag
  `async_db_client` off = the sync verb on a thread; on = a native client.
  There is no second serialiser to audit.
- `rpc`/`arpc` send a JSON body. No grammar there.
- No other PostgREST client exists in the request path. The only other
  `/rest/v1` caller is `db/seed_local_catalog.py:57` (local seed).
- **httpx percent-encodes the value, and that does not help.** Checked with
  the venv's httpx 0.28.1: `in.(a,b),c&user_id=neq.x#` goes out as
  `in.%28a%2Cb%29%2Cc%26user_id%3Dneq.x%23`. So a value can never add a
  second query parameter (`&`, `=`, `#` are encoded). But PostgREST decodes
  the value and THEN parses it with its own grammar, so `,` `(` `)` `"` `.`
  and `*` inside the value are read as grammar in the places where the
  grammar has them.
- What the grammar does with a hostile value, per operator:
  - top-level `col=eq.V` (and `neq` `gt` `gte` `lt` `lte`): V is the rest of
    the string, taken literally. Nothing to inject. Quotes are not stripped.
    The worst case is a 400 on a typed column (date, int, timestamp).
  - top-level `col=in.(V1,V2)`: a bare element ends at the first `,` or `)`.
    A comma in a value splits it into two elements. A `)` closes the list and
    the rest is a parse error (400). The key is fixed, so no other column can
    be reached: the gain is extra list members, or a failed read.
  - `or=(…)` / `and=(…)`: a bare operand ends at `,` or `)`, and what follows
    is parsed as another `column.operator.value` condition. This is the one
    place a value can name a different column.
  - `like` / `ilike`: `%` and `_` are LIKE wildcards, and PostgREST rewrites
    `*` to `%` itself, before Postgres, with no escape.
- The quoting helpers, both in `db/connection.py`:
  - `pg_quote_value` (:360) wraps a value in double quotes and backslash-escapes
    `\` and `"`. That is exactly PostgREST's quoted-value form, valid in
    in-lists and logic trees. It escapes nothing else and needs nothing else.
  - `like_literal` (:384) escapes `\`, `%`, `_` for LIKE. It cannot stop the
    `*` rewrite (its docstring says so), so a caller that needs an exact match
    must re-check the rows in Python.
- **Which role runs these.** `db/scope.py::resolve_headers` (:343) returns the
  service role unless flag `db_user_scope` is `enforce`. The flag's default is
  `off`, and `shadow` still runs the real query as service. So today every
  query in this sweep runs as the service role and RLS backs up none of them.
  Functions marked `@runs_as_service` and routes with `service_route` stay
  service role even under `enforce`.
- `models.Id` (`models/__init__.py:37`) is `Annotated[str, Field(max_length=256)]`.
  It bounds length only. A request id typed `Id` can hold commas, parens,
  quotes and `*`. All id columns are `TEXT DEFAULT gen_random_uuid()::text`,
  not `uuid`, so the database does not constrain their shape either.

## What was swept

All of `backend/` except tests and the out-of-scope social files
(`routes/social.py`, `services/social/`). Counts were cross-checked with two
patterns each (`git grep`, never the shadowed shell grep).

| Grammar | Sites | Outcome |
|---|---|---|
| top-level `eq.{…}` | 657 interpolations | literal, no grammar |
| top-level `neq` / `gt` / `gte` / `lt` / `lte` | 3 / 2 / 15 / 4 / 4 | literal; values are constants, computed timestamps, session ids |
| `in.(…)` interpolated | 98 lines (126 lines mention `in.(`; 28 are comments or literal lists) | 18 quoted, 12 constant tuples, 3 seed or offline script, **65 bare joins of DB-read ids** (AUD-P1-01) |
| `or=` / `and=` logic trees | 12 | all operands quoted or constant, except one bare in-list of DB-read ids (`quiz/signals.py:448`, part of AUD-P1-01) |
| `like` / `ilike` | 6 | 5 escaped (4 of them re-checked or alphanumeric-only), 1 constant |
| `cs.` / `cd.` / `ov.` / `fts` / `is.{…}` | 0 interpolated | `is.null` / `not.is.null` literals only |
| filter KEY from input | 0 | dynamic keys exist (`full_export`, `account_wipe`, `staged_jobs`, `admin_llm`, backfills) and all come from code-defined specs |
| `select=` / `order=` / `on_conflict=` from input | 0 | two f-string orders (`study/daily.py:147`, `db/backfill_encryption_aad.py:125`) use code constants |
| table or rpc name from input | 0 | `admin_flags.py:94`, `admin_llm.py:86` choose between two literals |
| raw httpx to PostgREST | 0 in the request path | |

Total: 685 lines with an interpolated top-level operator, plus the 12 trees.

## The table

`eq.` and the other single-value operators are grouped: they are not
injectable whatever the source. Representative request-sourced ones:
`routes/notes.py:368` (`course_id` query, plain `str`), `routes/calendar.py:228`
(`assignment_id` path), `services/flashcards/context.py:60` (`course_name`
body), `services/flashcards/cards.py:46` (`topic`), `agents/tools/quiz_history.py:190`
(`concept_node_id`, tool arg). Whether each of those reads is scoped to the
caller is phase 3's question, not a grammar one.

### Logic trees (all 12)

| file:line | grammar | value source | reachable from | what breaks | severity |
|---|---|---|---|---|---|
| `routes/onboarding.py:107-108` | `and=(or(course_name.ilike.V,course_code.ilike.V),…)` | request query `q`, split into letter/digit tokens, `like_literal` + `pg_quote_value` | `GET /api/onboarding/courses` (public, service role) | nothing | none |
| `services/auth/waitlist.py:28` | `or=(email.ilike.V)` | Google email at sign-in, admin-typed email; `like_literal` + `pg_quote_value`, rows re-checked `== wanted` | sign-in callback, `/api/admin/allowlist/*` | nothing (`*` widens the read, the re-check drops the extras) | none |
| `services/flashcards/concept_topic.py:48` | `or=(concept_name.ilike.V)` | request `topic` (flashcard generate), escaped and quoted, rows re-checked | `POST /api/flashcards/generate` after a crisis match | nothing; AND-ed with `user_id=eq.` | none |
| `services/quiz/signals.py:448-463` | `or=(offering_id.in.(…),topic.ilike.V)` | offering ids: DB (`academics.course_offering_ids`), **bare**; course name: catalog row, escaped and quoted | quiz generate | latent only: see AUD-P1-01. AND-ed with `user_id=eq.` | low (latent) |
| `services/quiz/signals.py:548` | `or=(started_at.gte.T,ended_at.is.null)` | computed timestamp | quiz generate | nothing | none |
| `services/quiz/grounding.py:210` | `or=(visibility.eq.shared,uploader_id.eq.V)` | session user id, quoted | quiz generate | nothing | none |
| `services/document_indexing.py:337` | `or=(index_status.neq.C,index_leased_at.lt.T)` | constant + computed timestamp | indexer, admin re-index | nothing | none |
| `services/email_service.py:393` (used :504, :519) | `or=(status.in.(…),and(…))` | literal status lists + quoted computed cutoff | email send | nothing | none |
| `routes/admin_email.py:525` | same shape | constants + quoted cutoff | admin | nothing | none |
| `services/jobs.py:408` | same shape | constants + quoted timestamp | job prune | nothing | none |
| `services/open_access.py:62` | literal | constant | auth guard | nothing | none |
| `services/topic_checklist_service.py:121` | literal | constant | study | nothing | none |

### like / ilike (all 6)

| file:line | value source | handling | severity |
|---|---|---|---|
| `routes/profile.py:118` (top-level `ilike.V`) | request `username` | `^[a-z0-9_]{3,24}$` first (:157), then `like_literal`, then exact re-check | none |
| `routes/onboarding.py:107` | request `q` | tokens are letters/digits only; a search, so wildcards are the point | none |
| `services/auth/waitlist.py:28` | email | escaped, quoted, re-checked | none |
| `services/flashcards/concept_topic.py:48` | request topic | escaped, quoted, re-checked | none |
| `services/quiz/signals.py:454` | `courses.course_name` (catalog) | escaped and quoted, not re-checked; a `*` in a catalog name would over-count the caller's OWN flashcards | none (noted) |
| `services/local_seed_watcher.py:128` | constant | local only | none |

### in-lists that ARE quoted (18)

`routes/notes.py:365` (model-chosen concept names, the #980 fix),
`routes/onboarding.py:163` (request course ids), `routes/admin_analytics.py:368`,
`services/study_guides/cards.py:133`, `materials.py:126`, `scopes.py:80`,
`signals.py:114`, `services/chunk_visibility.py:444`, `services/account_summary.py:56`,
`services/account_wipe.py:176`, `services/admin/allowlist.py:113` and `:253`
(admin-typed emails), `services/account_bundle.py:570` and `:766`,
`services/email_service.py:365`, and three scripts. Every in-list whose values
come from a request or a model is in this group. That is the #980 pattern, and
it has been applied everywhere it was needed.

### in-lists of constants (12)

`routes/admin_documents.py:57`, `routes/admin_email.py:526`, `routes/admin_jobs.py:75`,
`services/document_indexing.py:340`, `services/document_jobs.py:355`,
`services/email_service.py:237`, `:254`, `:393`, `services/gradescope/jobs.py:257`,
`services/jobs.py:408`, `services/study_guides/materials.py:266`,
`scripts/backfill_document_chunks.py:78`. Module-level tuples of literals.

### Bare in-lists of DB-read ids (65): AUD-P1-01

Every value below was traced to its entry point. "DB" means the list is the
result of an earlier read in the same function or its helper, of a column that
is either a server-minted uuid4 primary key or a foreign key to one. Role is
service for all of them (flag default).

| file:line | list is | read from | reachable from | scoped by |
|---|---|---|---|---|
| `agents/tools/chat_context.py:216` | offering ids | `course_offerings` by `ctx.deps.course_id` | tutor tool `search_course_materials` | `user_id=eq.` |
| `agents/tools/graph_read.py:262` | node ids | the caller's `graph_nodes`, matched by name in Python | tutor/quiz tool | `user_id=eq.` |
| `agents/tools/graph_read.py:595` | offering ids | `user_offering_ids_for_course` | quiz tool (probe scope) | none (aggregate probe) |
| `routes/calendar.py:133, 228, 243, 256, 262, 365, 412` | enrollment ids | `enrollments` by session user | `/api/calendar/*` | the list itself |
| `routes/gamification.py:134` | user ids | `xp_events.user_id` | leaderboard | live users |
| `routes/gradescope.py:432` | enrollment ids | `enrollments` by session user | `DELETE /api/gradescope/link/…` | the list itself |
| `services/academics.py:152, 173` | offering ids | `enrollments` by user | course lists | |
| `services/academics.py:548, 562, 576, 589, 602` | offering, course, school ids | chained catalog reads | school directory (`school_peer_user_ids`, service role) | the chain |
| `services/account_bundle.py:349` (`_in`) | ids on export; bundle ids and achievement slugs on import (:676, :831) | DB on export; the peer's bundle on import | admin copy, `POST /api/internal/account-sync/import` (bearer + signature) | |
| `services/achievement_service.py:524, 540, 558, 567` | achievement and cosmetic ids | catalog | any XP event | |
| `services/admin/allowlist.py:54, 136, 186, 284`, `services/admin/users.py:37` | dedupe keys (`kind:<sha256>`), waitlist row ids | DB | admin | |
| `services/calendar_service.py:68` | enrollment ids | `enrollment_id_for(user, course, create=False)` | syllabus save | |
| `services/course_context_service.py:78, 300, 361` | user ids, node ids | `enrollments`, `graph_nodes` | class-context refresh (background) | |
| `services/document_indexing.py:520` | chunk ids (sha256) | `course_chunk_sources` | indexer | |
| `services/exam_proximity.py:229` | enrollment ids | `enrollments` | quiz, study | |
| `services/flashcards/cards.py:112`, `context.py:64, 130`, `sets.py:120` | offering, course, enrollment ids | DB | `/api/flashcards/*` | `user_id=eq.` or the list |
| `services/gradescope/jobs.py:393`, `links.py:80, 117, 143` | enrollment ids | `enrollments` | `/api/gradescope/*` | the list |
| `services/graph_service.py:226, 703, 716, 1314` | node, offering, course ids | DB | graph routes | `user_id=eq.` |
| `services/notes_service.py:115` | offering ids | `course_offering_ids` / `user_offering_ids_for_course` / `resolve_offering` | `GET /api/notes/user/{id}?course_id=` | `user_id=eq.` |
| `services/notes_service.py:348` | node ids | `note_concepts.concept_node_id` (FK to `graph_nodes.id`) | `GET /api/notes/{id}/concepts` | `user_id=eq.` |
| `services/profile/cosmetics.py:47` | cosmetic ids | catalog rows | public profile | |
| `services/profile/full_export.py:186, 196` | parent row ids of the caller | caller's own rows | self export | the list |
| `services/profiles.py:38, 69` | user ids | every caller passes DB-read ids (`admin_flags.py:49` validates the target against `users` first, :94) | leaderboard, admin | none: service role, sole predicate |
| `services/quiz/attempts.py:180, 230`, `history.py:78`, `signals.py:349, 448, 540, 572` | attempt, node, offering, session ids | DB | quiz routes | `user_id=eq.` on all but the response reads |
| `services/rag_service.py:237` | chunk ids | `match_course_chunks` rpc result | tutor retrieval | attribution only |
| `services/spend_alerts.py:212` | admin user ids | `user_roles` | background | |
| `services/topic_checklist_service.py:94` | node ids | caller's `graph_nodes` | study | `user_id=eq.` |
| `services/users_search.py:78` | user ids | `users` page | admin | |

Plus 3 not in the request path: `scripts/dedupe_course_chunks.py:143`,
`db/seed_local_study.py:160`, `db/archive/seed.py:552`.

## The owner's three sites: confirmed

- **`services/notes_service.py:348`** (`list_linked_concepts`): the ids are
  `note_concepts.concept_node_id` values read two lines earlier. That column
  is `NOT NULL REFERENCES graph_nodes(id)` (0025), and `graph_nodes.id` is only
  ever written as `str(uuid.uuid4())` (`graph_service.py:1047, 1084, 1183`).
  The read also carries `user_id=eq.<caller>`. **DB ids only. Confirmed.**
- **`services/academics.py:562`** (`school_peer_user_ids`, step 3): the ids are
  `course_offerings.course_id` values from step 2, a foreign key to
  `courses.id`. **DB ids only. Confirmed.**
- **`services/academics.py:576`** (step 4): `courses.school_id` values from
  step 3, a foreign key to `schools.id`. **DB ids only. Confirmed.**
- Also `services/notes_service.py:115`, which looks worse because
  `list_user_notes` takes `course_id` from the query string: the request value
  only ever reaches an `eq.` (`course_offerings.course_id=eq.<course_id>`);
  the in-list is the offering ids that read returns.

No route, tool or worker inserts a row with a client-chosen primary key
(checked every `"id":` in an insert payload under `routes/`, `services/`,
`agents/`, `worker/`), and `users.id` is `user_` + Google's numeric account id
(`services/auth/signin.py:242`). The one exception is `POST /api/auth/test-login`,
which is local/test only (phase 2 covers that gate).

## Findings

### AUD-P1-01: 65 in-lists are safe by convention, not by construction

- **Severity: low.** Not reachable with attacker input today. It is one
  finding because it is one missing rule, and it is worth recording because
  nothing in the type system, the schema or the database role would stop the
  next call site from being a real one (#980's was).
- **Where:** the 65 sites in the table above. Representative:
  `services/notes_service.py:348`, `services/academics.py:562` and `:576`,
  `services/quiz/signals.py:448` (inside an `or=` tree), `services/profiles.py:38`
  (service role, the in-list is the only predicate).
- **The input that misbehaves:** an id containing `,` or `)`, for example
  `n1,n2),user_id.neq.("x`.
  - top-level in-list: `id=in.(n1,n2),user_id.neq.("x)` is refused by
    PostgREST (400, the read fails). `n1,n2` alone is read as two ids.
  - `quiz/signals.py:448`: `or=(offering_id.in.(n1,n2),user_id.neq.("x))`
    parses as two OR-ed conditions. The top-level `user_id=eq.<caller>` is
    still AND-ed, so the rows stay the caller's own.
- **What an attacker gains today:** nothing, because no such id can exist.
  If one ever could (a table that accepts a client id, an import path, a
  `TEXT` id that stops being a uuid): extra list members on reads whose
  in-list is the only scope, the worst being `get_display_names`, which
  returns decrypted names under the service role; and failed reads elsewhere.
- **Why convention is thin here:** id columns are `TEXT`, `models.Id` checks
  length only, and the queries run as the service role.
- **Tests:** `backend/tests/test_aud1203_p1_postgrest_filters.py`, four
  `xfail(strict=True)` tests, one per representative site:
  `test_note_linked_concepts_send_each_node_id_as_one_value`,
  `test_school_peer_lookup_sends_each_course_and_school_id_as_one_value`,
  `test_quiz_flashcard_scope_cannot_reshape_the_or_tree`,
  `test_display_name_lookup_sends_each_user_id_as_one_value`.
  Run with `--runxfail`: all four fail on the security assertion (the id is
  sent bare and splits). A fifth, passing test pins the small in-list parser
  the others use.
- **Suggested fix:** one `in_list(values)` in `db/connection.py` that quotes
  every element, used by every caller (see "Systemic fix").
- **Confidence:** high that the sites are as described and that none is
  reachable today. The "none is reachable" half rests on reading 65 call
  chains, not on a type.

There is no finding of medium severity or higher in this phase.

## Not reachable (looks scary, is not)

- **`services/notes_service.py:115`** fed by `GET /api/notes/user/{id}?course_id=`:
  the request value goes to an `eq.`; the in-list is DB offering ids.
- **`services/profiles.py:38` via `routes/admin_flags.py:49`**: the target id
  is admin-typed, but `_canonical_target_id` (:86-94) looks it up with `eq.`
  and stores the id the database returned.
- **`services/account_bundle.py:349` on import (:676 term ids, :831 achievement
  slugs)**: bare, and the values come from the bundle. The bundle arrives only
  through an admin copy or `POST /api/internal/account-sync/import`, which
  needs the peer bearer token and a request signature. Whoever holds those can
  already write a whole account.
- **`*` in like/ilike**: `like_literal` cannot escape it. The three callers
  that need an exact match (`profile.py:118`, `waitlist.py:28`,
  `concept_topic.py:48`) re-check in Python. `onboarding.py:107` strips the
  query to letters and digits.
- **`db/scope.py:486` `_filter_reaches_others`** parses filter strings, but
  only to label shadow-mode reports. It decides no access.

## Maybe (could not settle from code)

1. **Exact PostgREST behaviour on trailing text after a top-level in-list.**
   Stated above as a 400 from the grammar as I know it. Phase 4 can settle it
   in one request on the range (see the suspect list). It does not change any
   severity.
2. **`services/quiz/signals.py:454`**: a catalog course name containing `*`
   over-counts the caller's own flashcards in a prompt line. Not a security
   issue; noted because it is the one `ilike` without a re-check.

## Systemic fix (not built)

Yes, the right fix is systemic. The repo already has four private copies of
the same quoting in-list helper (`chunk_visibility._in_list`,
`account_wipe._in_list`, `account_summary._in`, `admin/allowlist._in_list`)
next to 65 bare joins and one bare helper (`account_bundle._in`).

1. Add `in_list(values) -> str` beside `pg_quote_value` in `db/connection.py`,
   quoting every element. Replace the four copies and the 65 bare joins.
2. Add a source ratchet in the style of `tests/test_no_sync_db_in_async_handlers.py`:
   no `in.(` built by an f-string or concatenation outside `db/connection.py`,
   and no `"or"` / `"and"` filter value that interpolates without
   `pg_quote_value`.
3. Optional, and it closes the class at the door rather than at each query:
   give `models.Id` a character set (`^[A-Za-z0-9_.:-]+$` covers uuids and
   `user_<digits>`). Path and query ids typed plain `str` would need the same
   type.

No application code was changed in this phase.
