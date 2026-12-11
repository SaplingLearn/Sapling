# Local Supabase (Docker or Podman)

Run the whole app — frontend → backend → database — against a **local** Supabase
stack in containers, instead of testing against the live staging database.

The stack (Postgres, PostgREST, Storage, Auth, Studio) runs under Docker Desktop
on Windows or rootless Podman on Linux via the Supabase CLI. The backend and frontend run on the host so you
keep hot-reload.

## Prerequisites (one-time, host)

```bash
# Podman + rootless API socket
sudo pacman -S --needed podman
systemctl --user enable --now podman.socket

# Point the Supabase CLI at Podman's Docker-compatible socket (fish; -U = persistent)
set -Ux DOCKER_HOST "unix:///run/user/"(id -u)"/podman/podman.sock"

# Supabase CLI (AUR)
paru -S supabase-bin      # or: yay -S supabase-bin
```

Verify: `supabase --version && podman ps`.

### Windows (Docker Desktop)

Install Docker Desktop with its WSL 2 backend. If WSL is missing, run
`wsl --install --no-distribution` in an administrator PowerShell, then restart
Windows when requested. Start Docker Desktop and wait for its engine to be ready.
Node.js 20+ lets you run the Supabase CLI through `npx` without a global install.

First, from PowerShell at the repository root (after creating the backend venv
as described below), copy both local env examples. They keep both apps on the
local database with matching `SESSION_SECRET` values:

```powershell
Copy-Item backend/.env.local.example backend/.env
Copy-Item frontend/.env.local.example frontend/.env.local
```

Copy only during first-time setup; preserve existing Google OAuth credentials
when updating an existing env file. Fill in those credentials and `GEMINI_API_KEY`.

Then start the stack, migrate and seed:

```powershell
npx --yes supabase start
$env:SUPABASE_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
Push-Location backend
.\venv\Scripts\python.exe -m db.migrate
Pop-Location
docker exec supabase_db_sapling psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';"
Push-Location backend
.\venv\Scripts\python.exe -m db.seed_staging
Pop-Location
```

The backend needs the database stack running, even when `ANTHROPIC_API_KEY` is
blank. A backend health response alone does not confirm database connectivity.
If database requests return `401`, run `npx --yes supabase status -o env` and
copy that local stack's `SERVICE_ROLE_KEY` into backend `SUPABASE_SERVICE_KEY`,
and `ANON_KEY` into frontend `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Both Supabase URLs
must point to the local API. Keep those values in the ignored env files.
Restart both the backend and frontend after changing env files.

The dev scripts (`scripts/local-up.sh`, `scripts/local-db-reset.sh`) run
`db.migrate` / `db.seed_staging` through `backend/venv/bin/python`, so create the
backend venv once (from the repo root) before the first run — otherwise the
scripts fail fast with a "backend/venv not found" message:

```bash
python -m venv backend/venv && backend/venv/bin/pip install -r backend/requirements.txt
```

## Endpoints

| Service        | URL                                             |
|----------------|-------------------------------------------------|
| API (PostgREST)| `http://127.0.0.1:54321`                        |
| Postgres       | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Studio (GUI)   | `http://127.0.0.1:54323`                        |
| Mailpit        | `http://127.0.0.1:54324`                        |

Local API keys are the shared Supabase demo keys (fine — local only). `analytics`
and `edge_runtime` are disabled in `supabase/config.toml` (unused; analytics also
trips health checks under rootless Podman). `auto_expose_new_tables = true` is set
so migration-created tables are reachable by the Data API roles, matching hosted
Supabase — **do not turn it off** or the backend gets 403s from PostgREST.

## Daily run loop

```bash
# 1. Start the database stack (from repo root)
supabase start                 # `supabase stop` to shut down; data persists

# 2. Backend (from backend/, reads backend/.env → local Supabase)
python main.py                 # uvicorn on :5000

# 3. Frontend (from frontend/)
npm run dev                    # Next on :3000

# 4. Sign in with Google at http://localhost:3000
#    (first local sign-in is auto-approved — see "Sign-in" below)
```

`supabase start`/`stop` keep the database between runs. To wipe and re-seed:

```bash
scripts/local-db-reset.sh      # db reset → migrate → reload PostgREST → seed
```

## Sign-in: Google OAuth (local)

Local sign-in uses the **real Google OAuth flow** — same as prod. Dev-login was
removed, so Google OAuth is the **only** local sign-in path: filling
`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `backend/.env` is **required** to
sign in. They're optional only for bringing the stack *up* — if you leave the
`.env.local.example` placeholders in place, the stack still starts but clicking
"sign in with Google" fails silently. The staging OAuth creds work here; point the
redirect at `http://localhost:5000/api/auth/google/callback`. **One-time setup:**
add that URI (and `http://localhost:5000/api/calendar/callback` for calendar) to
the OAuth client's authorized redirect URIs in the Google Cloud console.

Two local-only conveniences make it "just work", both gated on `APP_ENV=local` so
staging/prod are unaffected:

- Any Google account can sign in (there is no email-domain restriction on any
  environment); locally `APP_ENV=local` also auto-approves it, so it skips the
  waitlist (docs/design/open-access-gate.md).
- `routes/auth.py` **auto-approves new users when `APP_ENV=local`**, so a first sign-in
  skips the `/pending` approval wall (prod keeps the real approval gate).

The backend `SESSION_SECRET` **must equal** `frontend/.env.local`'s. Signing in with
Google creates *your* user (`user_<google-id>`), not the seeded `seed-user-demo`;
on a local backend that account is filled with the sample data (below).

### Your own account gets the sample data automatically (#684, #715)

On a local backend, signing in with a **new** Google account is enough. It
lands on a **"Setting up your sample data…"** screen (`/setting-up`) instead
of `/onboarding`, and moves on to the dashboard once the data is in (a few
seconds). If seeding fails, the screen shows the error and a **Continue
anyway** link to `/onboarding`, and keeps waiting: the backend retries, and if
a retry succeeds the screen still moves on to the dashboard.

A new account gets two datasets, in this order, before it is let in:

1. **The rich copy**: the active rich user's five classes with a little of
   everything (below).
2. **The study dataset**: a term of study guides, quizzes, flashcards,
   documents and exams dated around today, in three of those classes
   ([what it writes](#the-study-dataset-seed_local_study)).

The second one adds little to the wait. It is about 760 rows, but in 16 bulk
writes and a few dozen lookups (building and encrypting the rows takes under
0.1 s), where the rich copy before it is a few hundred single-row round trips.

How it works: `services/local_seed_watcher.py` is a backend lifespan task that
runs only on a local backend. It seeds, one at a time, every account that is a
real Google sign-in (`users.id` starting with `user_` and `google_id` set; the
`rich-*`/`seed-*`/`it-*` fixtures and sign-in stubs are never touched), live
(`deleted_at` is null) and **not yet onboarded**. The seed completes onboarding
as its last write, so that one column decides everything: a finished seed is
never redone, a seed that stopped midway is finished on a later pass, and an
account you already onboarded — one with your own data in it — is left alone.
For that account, run the [manual command](#manual-fallback) instead.

The same column is what makes the study dataset a once-only write. Unlike the
rich copy, the study seed rewrites its rows (new dates, answers cleared), so
`seed_owner` runs it only while the account is not onboarded and completes
onboarding straight after. No later sign-in, watcher pass, restart or
`seed_local_rich --owner-…` run touches those rows again; only
`python -m db.seed_local_study` does, when you ask. If the study seed fails,
the account is not held back: the backend logs one warning naming the command
to retry with, and the account is ready with the rich copy alone.

The watcher idles on a 30-second poll (`LOCAL_SEED_WATCH_INTERVAL_SECONDS`; a
value that is not a positive number falls back to 30 with a warning), but a
sign-in does not wait for it: the post-sign-in routing and the hold screen ask
`GET /api/auth/local-seed` (`{state: pending|seeding|ready|failed, error?}`;
404 off a local backend and for any account the watcher would not seed), and
every `pending` answer wakes the watcher at once. `ready` means the account is
onboarded. A failed account is retried with a backoff (10 s, doubling, capped
at 5 minutes); its error stays in the backend log and on the hold screen until
a retry succeeds or you finish onboarding by hand.

The rich copy adds the active rich user's five enrollments, graph and mastery
history, documents and private chunks, notes, quizzes, gradebook, study guides,
chat sessions, flashcards, and rooms. It completes local onboarding; your
Google identity, profile, approval, settings, and existing study data remain
intact. No admin role is granted, and the rich seed's sample feedback and
issue-report rows are not copied (on your account they would read as
submissions you made).

Use **All semesters**, or choose Fall 2025, Spring 2026, or Fall 2026, to
inspect the fixture's term-specific courses. Re-seeding inserts nothing and
preserves edits to the sample data, the study dataset's included. Each
developer gets independent sample records; the normal `rich-user-*` E2E
fixtures keep their original IDs and ownership. Once seeded, the data is
yours: drop a sample course and it stays dropped, because the watcher never
re-runs a finished seed. (Re-running the manual command does re-add missing
sample rows.)

Known limits, by decision: when your account already has a row the seed would
create under the same natural key (say, your own enrollment in a sample
offering), the seed keeps your row and hangs the sample children off it; the
sample chunks use synthetic ids rather than `rag_service.chunk_id`'s content
hashes, so a real upload of the same text never dedupes against them; and on a
non-local backend each new sign-in makes one extra `GET /api/auth/local-seed`
round trip (a 404) before routing to `/onboarding`.

The watcher, the status route and the seed all refuse every environment except
**`APP_ENV=local`** or **`test`** (what `make e2e-up` accepts) with an exact
loopback Supabase host (`127.0.0.1`, `localhost`, or `::1`). Anywhere else the
watcher never starts, `GET /api/auth/local-seed` returns 404, and sign-in routes
a new account to `/onboarding` exactly as before.

#### Manual fallback

The same seed still runs by hand from `backend/` in your activated local
virtual environment (after signing in once):

```bash
python -m db.seed_local_rich --owner-email you@gmail.com
```

On an account that is not onboarded yet it does exactly what the watcher does:
both datasets, then onboarding. On an onboarded account it adds missing rich
rows and nothing else; the study dataset there is its own command (next
section).

The command finds your existing account by decrypting local user emails.
`--owner-user-id` also accepts your account ID (shown by `GET /api/auth/me` in
your signed-in browser), as an alternative to email. Unknown or ambiguous
accounts fail before any data is written.

The chunks use encrypted text and deterministic synthetic 768-dimensional
embeddings: the fixtures exercise storage and retrieval without calling a
model, and are not a semantic-search relevance benchmark.

#### The study dataset: `seed_local_study`

The rich dataset is fixed and small. The E2E journeys, the oracles and the
integration suite assert on its `rich-*` accounts row for row, so its dates
never move and it cannot grow: one study guide, six flashcards, three quizzes,
every exam in the past. On its own the Study Guides home shows one card and
the Study page shows zero minutes and no upcoming exam.

So a developer's own account gets a second dataset on top: a term of study
data dated relative to the day it is written. A new account gets it by itself
at its first sign-in (above). Run the command from `backend/` when you want it
again: on an account that signed in before this was automatic, after a failed
first attempt, or to bring a stale account's dates back to today (the owner
flag is required; it never defaults to a fixture account):

```bash
python -m db.seed_local_study --owner-email you@gmail.com   # or --owner-user-id
```

It writes into three of the sample classes, CS101, MATH210 and BIO110, about
760 rows in all: 51 concepts (the rich copy's 13 among them, updated in place)
and 59 prerequisites, 35 documents, 26 assignments, 41 quiz attempts with 193
answers, 196 flashcards and 9 saved sets, 13 tutor sessions with 54 messages,
13 study guides and 3 course outlines. Per class:

- **Concept tree**: 16 to 18 concepts with prerequisites, spread over all four
  mastery tiers, with a mastery event for every quiz and tutor session.
- **Documents**: 11 or 12 lectures, slides, a reading, an assignment and a
  syllabus, uploaded over the last eleven weeks, each with a summary, concept
  notes and a few paragraphs of text.
- **Coursework**: an exam already sat, one inside two weeks and a final inside
  thirty days, with homework, quizzes and a project around them.
- **Quiz**: 11 to 15 finished quizzes over the last month (38 in all), one
  waiting to be resumed and two abandoned, with their per-answer responses
  and a quiz digest (common mistakes, weak areas) per concept.
- **Flashcards**: a deck per concept (196 cards in all), from never reviewed to
  well worn, and three saved sets, some tied to an exam.
- **Tutor**: four or five sessions. The Study page's daily minutes come from
  these, the quizzes and the card reviews.
- **Study guides**: four or five guides (thirteen in all). Between them they
  cover every scope, goal and depth, three to eight sections, every block
  type, saved and unsaved, read marks, answered checks and feedback. At least
  two say "2 new lectures", one is still generating, one has a section that
  failed and one is in the pre-redesign format. Each section is written at
  the length its guide's depth asks the section writer for (90 to 160 words
  of prose for a cram sheet, 280 to 450 for standard, 500 to 800 for a deep
  review, and about half for a mastered concept), with a one or two sentence
  Skim summary per passage. No two blocks stand back to back, in Read or in
  Skim: each block follows a passage that explains it, and the check closes
  the section after a passage that sums it up. CS101's "Pointers, recursion
  and Big-O" (Midterm 2, standard) is the one to open to see the usual
  output: it is seeded as just written, with every block type between its
  passages.
- **Course outline**: four units (the roadmap's columns), stored under the
  outline's real evidence hash so the Study page does not regenerate it with
  the model. Every exam and quiz is linked to concepts of its own: a quiz to
  the two or three it names, a midterm to its units, the final to everything,
  and a quiz or midterm the rich copy left on the same enrollment to its
  concepts too. On the Study page the readiness band follows an exam's tab
  only while the exam is ahead (today to thirty days out, where the outline
  is served); the tab of an exam already sat reads as the whole class.

The content lives in `backend/db/local_study_data/`, one module per class
(`cs101.py`), with its concept tree and its study guides beside it
(`cs101_concepts.py`, `cs101_guides.py`). A section is drafted once per
concept, in layers: an opening every length has, the passages a standard
guide adds and the ones a deep guide adds, so one draft serves guides of
different depths. Blocks are layered the same way (a cram section keeps one
block and its check). A
guide is built the way a generation run leaves it: the server's own check
decides whether each chart is plotted from data (two are, from numbers in
the lecture they cite) and stamps the evidence line on a quiz mistake.

Every row has a deterministic `study-…` id and every write is an upsert, so
the command is safe to re-run: on a later day it moves the same rows back to
"now", and it puts them back as seeded (a check you answered, a guide you
regenerated). That reset is why only the command, never a sign-in, repeats
it. A concept or prerequisite your account already has is updated
under the id it has. Rows that are not the seed's are left alone, apart from
the quiz digest and the course outline of the concepts and classes it fills.
A sample class you dropped is skipped.

Things worth knowing:

- The guide left generating holds a fresh generation claim. Open it within
  fifteen minutes to see the outline waiting; after that the reader resumes
  it with the real model, as it does for any guide left that way.
- Flashcards carry no due date: the app stores none
  (`services/flashcards/cards.py`), so "review state" is the review count,
  the last rating and when.
- Lecture counts on your own account also include lectures the seed did not
  write (the rich seed's `linear-algebra-notes.pdf`, your uploads).

Local only, like the rich seed: it calls no model and nothing outside the
local stack, and every encrypted column is written under the local
`ENCRYPTION_KEY`. It is NOT part of the default `python -m db.seed_local_rich`
dataset, `scripts/local-up.sh`, a reset or the E2E baseline: the `rich-*`
accounts keep the fixed dataset. The one E2E journey that signs in a new
Google account (`frontend/e2e/local-seed.spec.ts`) gets both, as you do.

`scripts/local-db-reset.sh` still resets and seeds the standard demo dataset;
`SEED_RICH=1` additionally seeds the normal rich accounts. A reset removes your
OAuth account too; sign in again and the watcher seeds the new account.
`python -m e2e_oracles` continues to check the normal `rich-user-active` dataset;
pass `--user` with your account ID to check your graph and API list counts.

### Automated tests: `POST /api/auth/test-login` (#381)

Google OAuth cannot be driven headlessly, so test harnesses use a separate,
**test-only** seam instead of a sign-in flow:

```bash
curl -si -X POST http://localhost:5000/api/auth/test-login \
  -H 'Content-Type: application/json' \
  -d '{"user_id": "seed-user-demo"}'
```

It sets the session cookie (same flags as the real session; `sapling_session`
on this http stack, `__Host-sapling_session` on an https one — the body's
`cookie_name` says which) **and** returns the token in the JSON body, so a
Playwright `globalSetup` can inject it with
`context.addCookies([{ name: body.cookie_name, value: token, url: … }])`
and pytest can just keep the `TestClient` cookie jar. Optional `ttl` (seconds,
clamped to `[30, 86400]`) overrides the 1-hour default.

It mints a session for whatever `user_id` you name and performs **no** credential
check — the only thing protecting it is the environment gate. It exists **only**
when `APP_ENV` is exactly `local` or `test` (narrower than `IS_LOCAL`, which also
covers `development`/`dev`); everywhere else it returns a plain `404 Not Found`
and it is absent from `/openapi.json` in all environments. It does not create
users, so the `user_id` must already be seeded (`python -m db.seed_local_rich`).

## Env files

- `backend/.env` — the default env, so `python main.py`, `db.migrate`, and
  `db.seed_staging` all target **local**. `APP_ENV=local`, local Supabase URL/keys,
  a fresh local `ENCRYPTION_KEY` (not staging/prod's), `SESSION_SECRET`, and a
  `GEMINI_API_KEY` (reused from `.env.staging` for convenience — swap if you like).
  Staging/prod stay behind `dotenv -f .env.staging|.env.production run -- …`.
- `frontend/.env.local` — empty `NEXT_PUBLIC_API_URL` (same-origin — a cross-origin
  value drops the session cookie), `BACKEND_URL=http://localhost:5000`, matching
  `SESSION_SECRET`, and local `NEXT_PUBLIC_SUPABASE_URL`/`ANON_KEY` for `/social`.

## Schema: migrations replay from empty

Local schema comes from replaying `backend/db/migrations/*.sql` with
`python -m db.migrate` against the local Postgres. The `0001` baseline had been
consolidated (it folds in later columns/tables), so a few later migrations
collided when replayed onto an empty DB. Those were repaired with `IF NOT EXISTS`
/ retargeting guards — all **no-ops on already-migrated databases** (staging/prod):

- `0021_gradebook.sql` — guard the `curve_*` re-add on `enrollments`.
- `0021_gradebook_curve.sql` — retarget `user_courses` → `enrollments` (renamed in 0020).
- `0027_gradescope.sql` — `IF NOT EXISTS` on `gradescope_credentials`; drop the old
  `gradescope_course_links` shape before recreating it enrollment-keyed.

The full chain now applies cleanly from empty (33 migrations).

## Real course catalog (optional)

The demo seed is a single user with 3 courses. To load a *plethora* of real data,
pull the unencrypted course catalog from staging (read-only) into local:

```bash
python -m db.seed_local_catalog     # ~8.2k courses + offerings from .env.staging
```

Only `courses`/`course_offerings` are copied (idempotent, upsert on `id`). User-scoped
encrypted rows are **not** — they use the remote project's `ENCRYPTION_KEY` and would be
undecryptable locally. Requires the staging REST API (reachable over HTTPS) + `.env.staging`
creds; the direct DB is IPv6-only and unreachable from most machines. Surfaces in the app's
course search (`/api/onboarding/courses?q=`). Source `SOURCE_ENV=.env.production` to pull from prod instead.

## Rich local dataset (optional, #363)

The default seed is a single demo user. For a broad, realistic dataset — multiple
users in distinct states (regular, brand-new, pending-approval, admin), 6 courses
across 3 terms, knowledge graphs at varied mastery, a full gradebook, study rooms,
notes, documents, flashcards, quiz history, and tutor sessions — run:

    python -m db.seed_local_rich          # idempotent; re-runnable; local-only (guarded)

Or fold it into a full reset:

    SEED_RICH=1 scripts/local-db-reset.sh # reset → migrate → seed_staging → seed_local_rich

All ids are namespaced `rich-*`; encrypted columns use the local `ENCRYPTION_KEY`.
The script refuses to run against a non-local `SUPABASE_URL`.

### Real learning-loop questions for a live-model demo (optional)

The rich seed's learning-loop check items are E2E placeholders ("[e2e-loop] Check
item: type the e2e grader's correct token…"): the deterministic journeys assert on
them. To demo or smoke-test the tutor with real models (`SAPLING_MODEL_MODE=real`),
run this once after the rich seed, from `backend/` with the stack up:

    python -m db.seed_showcase_loop

It swaps the placeholders for 72 hand-written, verified CS101 items (one per
format × difficulty for each of the eight CS101 concepts on a seeded graph) and
adds the lecture-notes document they cite. Sign in as `rich-user-loop` (Binary
Numbers → Bitwise Operators → Two's Complement) or `rich-user-active` (Recursion,
Control Flow, …). No E2E lane runs it; re-running `seed_local_rich` brings the
placeholders back, so run the overlay again after a reseed. Details in the module
docstring of `backend/db/seed_showcase_loop.py`.

## Integration tests (opt-in, #362)

With the local stack up and `backend/.env` active, from `backend/`:

    SAPLING_MODEL_MODE=function SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e \
      RUN_INTEGRATION=1 python -m pytest -m integration -q

These bypass the hermetic mocks and hit the real local Supabase (real Postgres,
encryption round-trips, migrated schema). Skipped by default. Before EVERY test the
suite truncates every mutable table and re-seeds the rich baseline
(`tests/integration/conftest.py::_reset_between_tests`; the reference tables in its
`_TRUNCATE_DENYLIST` are kept), so running it wipes anything you created by hand in
the local database. It refuses to run against a non-local `SUPABASE_DB_URL`.

The function-mode variables are not optional. The quiz subcutaneous tests (#545)
drive the write paths through real HTTP, so without the seam they would call live
Gemini; their fixture raises rather than skips when it is unset, so the bare
`RUN_INTEGRATION=1 …` invocation errors out. `.github/workflows/integration.yml`
sets the same pair.

## Test-profile production build (`build:test` / `start:test`, #380)

`npm run dev` is fine for hand-testing, but browser E2E (Playwright) should run
against a real production build. The test profile builds one that targets the
**local** stack with **all API traffic same-origin** through the Next proxy:

```bash
# 1. Local backend up (from backend/, APP_ENV=local so /api/auth/test-login exists)
python main.py                                # uvicorn on :5000

# 2. Build + serve the test-profile frontend (from frontend/)
npm run build:test && npm run start:test      # Next production server on :3000
```

What the profile bakes in (build-time, inlined by `next build`):

- `NEXT_PUBLIC_API_URL=` **empty** — every client fetch is same-origin `/api/...`,
  so the session cookie always rides along (a cross-origin value drops
  it → 401). Explicitly empty matters: some callers fall back to
  `http://localhost:5000` when the var is *unset*.
- `BACKEND_URL=http://localhost:5000` — the `/api/:path*` rewrite proxies to the
  local FastAPI (port 5000 = `backend/config.py` default). This also satisfies
  `next.config.ts`'s production-build guard, which requires an explicit
  `BACKEND_URL`.
- Local Supabase URL + demo anon key — the lazy `lib/supabase.ts` client (used by
  `/social` realtime) initializes instead of throwing.

`start:test` supplies the runtime side: `BACKEND_URL` for the middleware session
check and the fixed local `SESSION_SECRET` (must equal the backend's, which it
does by default — both come from the `.env.local.example` values).

Notes:

- All values are the committed-safe local defaults from `.env.local.example`.
  They're inlined in the npm scripts, and real process env beats `.env*` files in
  Next — so the profile builds the same output even if your `frontend/.env.local`
  points elsewhere. No env file is required.
- Zero cross-origin API requests by construction: the browser only ever talks to
  `http://localhost:3000`; the Next server proxies `/api/*` to `:5000`.
- The build runs with `NODE_ENV=production`, so the session cookie is set with
  `Secure`. Browsers (and Playwright's bundled browsers) accept Secure cookies on
  `http://localhost`, so sign-in works unchanged.
- `npm run build` (the deploy build) is untouched — the profile is additive npm
  scripts only.
- `start:test` prints `⚠ "next start" does not work with "output: standalone"` —
  ignore it. The warning is about the *standalone deploy packaging*; `next start`
  still serves the full build from `.next/` (pages, `/api/*` rewrites, the
  session route, and middleware all verified working).

## One-command E2E stack (`make e2e-up` / `make e2e-down`, #384)

Everything above in one command. From the repo root:

```bash
make e2e         # a whole cycle in a FREE slot: up → Playwright + oracles → down
make e2e SHARDS=5  # opt-in: the suite split across up to 5 slots at once (see "Sharded runs")
scripts/e2e-cycle.sh -- bash -c 'cd frontend && npx playwright test e2e/quiz*.spec.ts'
make e2e-up      # hold a stack: a background cycle in a free slot (E2E_SLOT picks
                 # one) runs supabase start → migrate → buckets → NOTIFY pgrst →
                 # seed (demo + rich) → uvicorn → `npm run build:test && npm run start:test`
make e2e-down    # stop this checkout's held cycle; it stops uvicorn + next, then
                 # the slot's Supabase, and drops the slot's database
```

### E2E slots — never the dev app's ports

The ports above (:3000 / :5000 / :54321) are the **human dev stack**, and the
only place Google sign-in can land (`GOOGLE_AUTH_REDIRECT_URI` is
`http://localhost:5000/...`). E2E never uses them locally. Each run boots in a
numbered **slot** (`scripts/lib/e2e-slot.sh`):

| slot | frontend | backend | Supabase project | API / Postgres |
|---|---|---|---|---|
| 1 | :3101 | :5101 | `sapling-e2e-1` | :54421 / :54422 |
| 2 | :3102 | :5102 | `sapling-e2e-2` | :54521 / :54522 |
| 3 | :3103 | :5103 | `sapling-e2e-3` | :54621 / :54622 |
| 4 | :3104 | :5104 | `sapling-e2e-4` | :54721 / :54722 |
| 5 | :3105 | :5105 | `sapling-e2e-5` | :54821 / :54822 |

- A slot is its own Supabase project (a generated copy of `supabase/config.toml`
  under `.e2e/supabase-slot-N/`, every port shifted by +100·N) with its own
  containers and a **throwaway database**: `e2e-down` drops it, so every run
  migrates and seeds from empty.
  It skips the containers tests never use (Studio, mail, logging, edge
  functions, pooler; override with `E2E_SUPABASE_EXCLUDE`).
- `scripts/e2e-cycle.sh` claims the first free slot's lock
  (`/tmp/claude-<uid>/sapling-e2e-slot-N.lock`) for the whole cycle, so up to
  five runs go side by side; when all are busy it waits. `--slot N` (or
  `E2E_SLOT=N`) asks for one.
- **A cycle owns every stack.** `make e2e-up` is a cycle held in the
  background (`scripts/e2e-cycle.sh --background`; log `.e2e/cycle.log`), and
  `make e2e-down` stops it (`--stop`), so the stack is torn down by the process
  that holds its slot — never by a command that guessed which slot was its.
  While it is up, `.e2e/stack.json` tells the Playwright harness which slot to
  hit, and `source .e2e/env.sh` sets up a shell for the oracles.
  `scripts/e2e-up.sh` / `e2e-down.sh` refuse to run outside a cycle.
  If a held cycle is killed without its teardown (SIGKILL, OOM), `make e2e-down`
  (or that checkout's next cycle) stops the stack it left behind
  (`.e2e/booted` names the slot); until then, cycles from other worktrees skip
  that slot, whose lock is free but whose ports are still taken.
- A foreground cycle's command keeps your terminal: `scripts/e2e-cycle.sh -- bash`
  gives you a shell inside a slot, torn down when you exit it.
- There is no slot 0 (`E2E_SLOT=0` is refused): the classic ports are the dev
  app's. No CI job runs the browser lane; a PR runs it locally in a slot
  before merge, and that run is the gate.
- **One cycle per checkout.** `.e2e/` (PIDs, logs, manifest) and
  `frontend/.next` belong to the checkout, so a second cycle in the same one is
  refused (`.e2e/cycle.lock`). Parallel runs come from separate worktrees.
  The exception is a sharded run, below.
- **Looking at a branch by hand:** `E2E_FRONTEND=dev E2E_SLOT=3 make e2e-up`
  boots it with `next dev` (animations on — the test-profile build turns them
  off) on :3103; sign in through `POST /api/auth/test-login` (see above) with a
  seeded `rich-*` user, and `make e2e-down` when done. **Open it at
  `http://127.0.0.1:3103`, not `localhost`:** cookies ignore the port, so a
  slot's `sapling_session` on `localhost` overwrites your dev app's sign-in on
  `localhost:3000` (and the other way round). `127.0.0.1` is a separate host,
  so the two sessions never touch.

### Sharded runs (`make e2e SHARDS=N`)

The suite runs one test at a time inside a slot, because every test truncates
and reseeds that slot's one database. `make e2e SHARDS=N` (N up to 5, the
number of slots) gets its speed from whole stacks instead: N slots boot at
once, each runs its share of the spec files, then the oracles against its own
database.

```bash
make e2e SHARDS=5                               # the whole suite in five slots; asks first
make e2e SHARDS=5 YES=1                         # no question: for an agent or a script
scripts/e2e-shards.sh 2 -- e2e/quiz*.spec.ts    # a subset, in two
scripts/e2e-shards.sh --record-timings          # refresh the split's timings from the last run
```

It is opt-in. `make e2e` without `SHARDS` is the single cycle it always was.

- **It asks first.** Before it starts anything the run prints each shard's
  slot, ports, files, tests and planned time, the memory it will need (about
  2 GB a slot at the peak) beside what is available, and the wall-clock time
  to expect, then asks `Start it? [y/N]`. With no terminal to ask at (an
  agent, a script) it starts only with `YES=1` / `--yes`, and then refuses a
  run that needs more memory than is available; a person at the prompt may
  still say yes to one.
- **The split.** Spec files are dealt out by how long each took last time
  (`frontend/e2e/shard-timings.json`, `scripts/lib/e2e-shard-plan.mjs`):
  longest first, each to the shard with the least so far. Playwright's own
  `--shard` counts tests, and with the suite's uneven files left one shard of
  three running half as long again as the others. A file is never split (its
  tests may share a `describe.serial` or a `beforeAll`), so the slowest file,
  `learn-loop.spec.ts` at about 4m40s, is the floor of any plan. A new spec
  file needs no entry: one without a recorded time is weighed at 8 s a test.
  When a shard runs far longer than planned the summary says to refresh the
  timings; `--record-timings` rewrites the file from the last run's merged
  report, and the change is committed like any other.
- **Results.** A summary at the end lists each shard (slot, verdict, time
  spent booting, testing against the plan, and in the oracles), the merged
  Playwright counts with every failed test, and the wall-clock time. The
  merged HTML report is `frontend/playwright-report`
  (`cd frontend && npx playwright show-report`). The exit code is 0 only when
  every shard's suite and oracles passed (1 when any failed, 2 when it did not
  start, 3 when a stack never came up, 130 when interrupted).
- **Where things are.** Each shard is an ordinary cycle with a directory of
  its own, `.e2e/shards/shard-<i>/`: `tests.txt` (its files), `run.log` (its
  boot, Playwright's `list` output, its oracles, its teardown), `backend.log`,
  `frontend.log`, `test-results/`. The one frontend build's log is
  `.e2e/shards/frontend-build.log`.
- **One frontend build, not N.** The test-profile build bakes a slot's backend
  and Supabase origins in and always writes `frontend/.next`, and building into
  any other directory makes `next build` rewrite the tracked `tsconfig.json`.
  So the run builds once, with placeholder origins no slot uses, while the
  slots boot; each shard then serves a copy (`frontend/.next-e2e-<slot>`, removed
  at teardown) with its own origins written in
  (`scripts/lib/e2e-relocate-build.mjs`). That step fails loudly if a
  placeholder is missing or survives in a spelling it does not swap.
- **Slots.** The run claims its slots before it starts anything. With fewer
  free slots than asked for it runs fewer shards and says so; it waits only
  when none is free. It never runs more shards than there are spec files. It
  holds the checkout like any cycle, so nothing else runs in the same checkout
  meanwhile.
- **Stopping.** Ctrl-C stops every shard and waits for each cycle's teardown,
  which takes about a minute; no slot stays booted. A run that is killed
  outright (SIGKILL, OOM) cannot do that: its cycles finish and tear down on
  their own, and whatever a killed cycle leaves behind is stopped by
  `make e2e-down` or by the next sharded run.
- **How many shards.** Five is the fastest, where the machine has the memory
  for it. The whole suite on 2026-12-10, on a 15 GB WSL2 machine:

  | `SHARDS` | Wall clock | Memory added at the peak | Lowest available |
  |---|---|---|---|
  | 3 | 9m33s | 5.9 GB | 8.2 GB |
  | 4 | 7m32s | 7.3 GB | 6.8 GB |
  | 5 | 6m33s | 9.0 GB | 5.1 GB |

  Past five the slowest file, `learn-loop.spec.ts`, sets the time. The shards
  run a little slower side by side than alone (about 15% at five), so the
  timings file is recorded from a five-shard run.
- **Memory.** Each slot is a Supabase stack, a backend, a frontend and a
  browser: about 2 GB at its peak (per slot: Supabase's containers 1.1 GB,
  the browser and Playwright about 0.6 GB, the backend and the frontend about
  0.2 GB each). Short of memory, tests that pass alone start timing out.

`e2e-up` health-checks all four services (Postgres, PostgREST, backend
`/api/health`, frontend `/`) and fails loudly if one doesn't come up — with a
`.e2e/` log tail for the backend and frontend checks (the Postgres and
PostgREST checks have no logfile to tail; inspect those containers directly).
Server PIDs and logs live in `.e2e/` at the repo root (gitignored).
It's idempotent: re-running restarts the app servers and re-applies the
skip-if-done migrations/seeds. The rich dataset (#363) seeds by default so
`POST /api/auth/test-login` has its `rich-*` users — `SEED_RICH=0 make e2e-up`
skips it. The backend runs without `--reload` (a mid-test file-watcher restart
would make E2E runs nondeterministic).

First-time machine setup is the same as `scripts/local-up.sh` (backend `.env`
from `.env.local.example`, backend venv, `cd frontend && npm ci`); the script
preflights each piece and fails fast with the exact command if one is missing.
The preflight also verifies that the backend's `SESSION_SECRET` (exported env,
else `backend/.env` — `load_dotenv()` never overrides existing env) matches
the one baked into `frontend/package.json`'s `start:test` (#425): the health
checks are all unauthenticated, so a drifted secret would otherwise boot a
"healthy" stack where every `test-login` session fails signature verification.
On mismatch it fails fast naming both sources (printing sha256 fingerprints,
never the secrets). A cycle runs the deterministic lane by default
(`SAPLING_MODEL_MODE=function SAPLING_FUNCTION_HANDLERS=agents.function_handlers_e2e`);
export `SAPLING_MODEL_MODE=real` before it to boot a live-model stack.
Rootless Podman is the documented runtime; Docker is auto-detected as a
fallback (`$CONTAINER_CMD` overrides the choice).

Chapter 2 exploratory testing (`make explore`, the `/explore` skill, and the
e2e oracles) is documented in [e2e-exploration.md](e2e-exploration.md).

## Troubleshooting

- **`supabase start` hangs on health checks** — usually the analytics/vector
  containers under Podman. They're disabled in config; if you re-enable them, start
  with `supabase start -x analytics,vector,logflare`.
- **Backend 403 "permission denied for table …" from PostgREST** — the tables
  aren't granted to the API roles. Ensure `auto_expose_new_tables = true` in
  `supabase/config.toml`, then `scripts/local-db-reset.sh`.
- **404 "Could not find the table … in the schema cache"** — PostgREST cache is
  stale after a migration. `podman exec supabase_db_sapling psql -U postgres -d postgres
  -c "NOTIFY pgrst, 'reload schema';"` (the reset script does this for you).
- **Postgres version** — local, CI, and staging/prod all pin PG15
  (`supabase/config.toml`'s `major_version`, #441 — local/CI used to run PG17;
  that skew is now closed). The migrations are version-agnostic and verified
  to replay on 15; keep new migrations portable. `backend/tests/integration/`
  asserts the server major version so future drift is loud, not silent.
  **If you have an existing local stack from before this pin**, its Postgres
  container is still running the old major version. `supabase db reset` (what
  `scripts/local-db-reset.sh` calls) does **not** reliably pick up a changed
  `major_version` — it resets data inside the *existing* container, it never
  stops/starts the stack, so it cannot swap that container's Postgres image
  (confirmed against `supabase/cli` issues #5555 and #4522, which report the
  same gap). The reliable fix for a major-version change is a full teardown:
  `supabase stop --no-backup` (drops the old data volume so nothing stale is
  left to reattach to), then `supabase start` — that provisions a fresh,
  empty container on the now-pinned PG15 (no app schema yet — `supabase
  start` itself never touches `backend/db/migrations/`, same as any
  first-time bring-up). From there, `scripts/local-db-reset.sh` is for what
  it's actually for: applying the app's migrations and reseeding data
  (migrate → reload PostgREST → seed) on a stack that's *already* the correct
  Postgres version — run it (or just `make e2e-up`, which calls `supabase
  start` itself before migrating + seeding) after the teardown to get the
  schema and seed data back.
  `backend/tests/integration/test_postgres_version.py` is the drift alarm: it
  asserts the real server's major version, so a stack still on the wrong
  version fails loud there instead of silently passing everything else.
- **Ports 54321–54327 already in use** — another project's `supabase start` is
  running; `supabase stop` in that project (or `podman ps` to find it).
