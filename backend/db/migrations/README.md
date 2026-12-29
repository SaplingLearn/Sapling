# Migrations

Raw DDL, applied in filename order by `python -m db.migrate`.

## Naming: use a UTC timestamp

```
YYYYMMDDHHMMSS_short_description.sql
```

Generate the prefix when you create the file:

```bash
date -u +%Y%m%d%H%M%S      # e.g. 20260731224500
```

So: `20260731224500_documents_file_sha256.sql`.

### Why not sequential numbers

The old `NNNN_` scheme claims a number when a branch is **written** but only
validates it when the branch **merges**. Two branches open at the same time
routinely pick the same number, and nobody finds out until merge — or later,
since an unpushed branch is invisible to everyone. One branch hit this twice in
a single lifetime: first against `main`'s `0042`, then against an unpushed
branch already holding `0043`/`0044`.

A timestamp has no shared counter. Two branches would have to be created in the
same second to collide.

## The legacy `NNNN_` files are frozen — never rename them

`schema_migrations.filename` is the ledger's primary key, and
`pending_migrations` treats any basename it has not recorded as unapplied. So
**renaming an applied migration makes the runner apply it again.**

That is not a theoretical problem here. `0021_gradebook.sql` DROPs and
re-CREATEs the enrollment-keyed `assignments` table; re-running it against an
environment that already has data would destroy the gradebook.

### The one case where a new `NNNN_` file is correct

The same primary-key fact cuts the other way when the ledger records a filename
the repo does not have — an "orphan", meaning that environment ran SQL this repo
has never seen. `migrate-staging.yml`'s preflight refuses to apply anything on
top of that, so the backlog freezes until it is reconciled.

Because the ledger keys on basename, the only fix that does not involve
hand-editing a live ledger is to restore the file under the **exact recorded
name**. A timestamped name would leave the orphan in place *and* re-run the DDL.

Three files exist for this reason — `0019_newsletter_approved_at.sql`,
`0032_retire_summer_2026.sql`, `0033_offering_section_not_null.sql` — which is
why the frozen count is 48 rather than 45. These are recovered history, not
newly claimed numbers: the numbers were already spoken for by rows in a
production ledger, so they carry none of the concurrent-branch collision risk
the timestamp convention exists to prevent.

Recovering an orphan is the *only* sanctioned reason to add an `NNNN_` file.
`tests/test_migration_naming.py` pins the count at 48 so anything else fails CI.

The two conventions coexist permanently. Ordering still works, though for a
narrower reason than "timestamps are longer" — sorting is character by
character, so length decides nothing. Every legacy file starts with `0`, every
timestamp this millennium starts with `2`, and `0` < `2`. (A sequential
migration numbered 3000+ would break that, which is another reason the legacy
set is closed.)

## Rules that have not changed

- **Append-only.** Never edit a migration that has been applied anywhere.
  Add a new one.
- **Write idempotent DDL** — `IF NOT EXISTS`, guarded `ALTER`s — so a partially
  applied environment can be reconciled without hand-editing the ledger.
- **Never run DDL in the Supabase dashboard.** Schema lives here, in version
  control. `0039_rag_vector_store.sql` exists because that rule was broken and
  the RAG vector store had to be recovered into code afterwards.

## Applying

```bash
python -m db.migrate              # apply pending
python -m db.migrate --baseline   # record as applied WITHOUT running
```

`db/` scripts read `.env` by default. For staging/prod, run them under
`dotenv -f .env.staging run -- python -m db.migrate` so they hit the right
project.

On Windows, set `PYTHONUTF8=1` — the runner reads files with the platform
default encoding otherwise and dies on a non-cp1252 migration.

## The migration does not gate the deploy

A push to `main` starts three things at once, and nothing orders them:
Railway deploys the backend, Cloudflare Workers Builds deploys the frontend,
and, when the push touches this folder, `.github/workflows/migrate-staging.yml`
applies the pending migrations to staging. So on staging:

- new code can serve requests before its migration has landed, and
- it keeps serving if the migration job fails. A red "Migrate (staging)" run
  can leave staging partly migrated: each file commits on its own, so the ones
  before the failure have landed. Read `schema_migrations` (or run
  `scripts/migration_drift_report.py`, read-only) before choosing a fix.

So the guarantee on staging is about finding out, not about order: after each
push to `main`, `.github/workflows/staging-ledger.yml` compares
`schema_migrations` with this folder and goes red if a file is still pending
after ten minutes, or if the ledger holds a file the repo does not. It reads
the outcome, so it does not depend on the migrate job having run or passed. It
compares filenames only, and it stops no deploy.

(That is what happened on 2026-09-20, #651: retrieval called a SQL function
signature staging did not have, every call 404ed, and the tutor answered with
no course material.)

Production is ordered the other way round, on purpose: `make promote` applies
the migrations first and merges the code after. There the **old** code runs
against the **new** schema until the deploy finishes.

One rule covers both directions: **old and new code must both work on both
schemas for one deploy.**

1. **Expand.** The migration only adds: a nullable or defaulted column, a
   table, an index, a new function. For a changed SQL function signature, add
   the new one beside the old one; never drop the old one in the same change.
2. **Tolerate.** Code in the same PR must survive the schema before it: treat
   the missing column, table or function as "feature not there yet", not as a
   500 and not as a silent empty result. If it cannot, merge the migration in
   its own PR, wait for a green "Migrate (staging)" run, then merge the code.
3. **Contract.** Drop, rename, or tighten (`NOT NULL`, a dropped overload) in a
   later PR, once the code that used the old shape is no longer deployed
   anywhere, production included.

A migration header that says "apply before the code is deployed" is not
enforced by anything. Use the two-PR form in step 2.

### Owner step: real sequencing

Making the deploy wait for the migration needs dashboard changes that this repo
does not hold and that have not been checked against the live projects:

- **Backend.** Either Railway's "wait for CI" option on the staging service, if
  it holds the deploy for this workflow and stops it on a red run, or automatic
  deploys off and a deploy triggered from this workflow after Apply. Check
  first what a push that does not touch this folder does, because this workflow
  does not run at all then.
- **Frontend.** The same question for Workers Builds. It matters less: the
  Worker reads the database only through the backend.

Until that is done and tested, the rule above is the only protection.

## Guards

`tests/test_migration_naming.py` fails if a new `NNNN_` file appears or a
prefix is unsortable. `tests/test_migrations.py` pins apply order, including
the three legacy duplicate-prefix pairs whose order is load-bearing.
`tests/test_migrate_staging_workflow.py` runs the staging workflow's own
preflight script and fails if a missing secret ever passes again.
`tests/test_check_staging_ledger.py` covers the check that runs after a merge.

## Consolidated migrations

`20261206174653_learning_system.sql` holds the learning system (#866): the 77
migrations written for it, concatenated unchanged in filename order and
consolidated before any environment applied them (staging's and production's
ledgers held none). The runner applies it as one migration, in one
transaction. The first 62 were consolidated on 2026-11-20; the 14 written on
the branch after that (`20261124005521` to `20261206095212`) were appended on
2026-12-06, and so was `20261206180000_learning_system_hardening`, which brings
the learning system's tables under main's schema hardening (#989) and was
written while merging main into the branch. A database that already applied
the file (a dev database that ran the branch) does not re-run it, so that last
unit is applied there once by hand.

The file was `20261120205818_learning_system.sql` until 2026-12-06, when it
took a name later than every migration on main (the last,
`20261203212452_schema_hardening_enrollment_school.sql`, is already applied on
staging). Staging and production apply it after main's migrations whatever its
name; the later name makes a fresh database (E2E, a local reset) run it in that
same place instead of before them. A database that applied it under the old
name needs that one ledger row renamed:
`UPDATE schema_migrations SET filename = '20261206174653_learning_system.sql'
WHERE filename = '20261120205818_learning_system.sql';` (and, where the 14
were applied as separate files, their 14 rows deleted).

Each original starts at a `-- @@ unit <original filename>` line. Code that
needs one migration's SQL reads it by that name through
`db/migration_units.py` (`unit_sql`, `units`, or `MIGRATION_UNITS`, which
globs and opens units the way a `Path` opens files), so tests, scripts and
docs keep citing the original filenames.

Only consolidate migrations that no environment has applied: the ledger keys
on filename, so a consolidated file re-runs every statement it holds.
