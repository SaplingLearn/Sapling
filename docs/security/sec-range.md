# Security range

A disposable copy of Sapling to attack: the E2E stack in its `sec` profile,
with personas on both sides of every trust boundary. Use it for anything that
might break things: scanners, fuzzers, an AI agent probing for vulnerabilities,
or checking a security fix that needs a flag, migration or env change before
it ships. **Never point active scans at staging or production.**

## What it is

`make sec-up` boots an ordinary E2E slot (`scripts/e2e-cycle.sh`; local
Supabase, backend, frontend, a throwaway database) with
`E2E_PROFILE=sec`, which `scripts/e2e-up.sh` reads from
`scripts/sec-range/profile.sh`:

| | E2E lane | `sec` profile |
|---|---|---|
| Rate limits | raised ×100 / to 1000 | production defaults |
| Job worker | off | on (`jobs_queue` on) |
| `db_user_scope` | off | `enforce` (RLS applies) |
| `async_db_client`, `stateless_*` | off | on |
| `open_access` | off | off |
| Models | function mode | function mode (`SAPLING_MODEL_MODE=real` to opt in) |
| Seed | rich dataset | rich dataset + `db/seed_sec_personas.py` |

Every value in the profile respects one you already exported, so a single run
can flip any of them: `SAPLING_FLAG_DB_USER_SCOPE=off make sec-up`.

PostHog stays blanked and Resend unset (nothing leaves the box), and
`APP_ENV=local` keeps `POST /api/auth/test-login`, which is how anything signs
in as a persona.

## Personas

Source of truth: `backend/sec_range/personas.py`.

| Persona | id | Why |
|---|---|---|
| Victim | `rich-user-active` | owns almost every seeded object |
| Classmate | `rich-user-second` | same CS101 offering, both study rooms |
| Outsider | `sec-user-outsider` | another school, a course with the same code (CS101) |
| Opt-out | `sec-user-optout` | in the victim's CS101, `share_class_context` off |
| Deleted | `sec-user-deleted` | approved, `users.deleted_at` set |
| Pending | `rich-user-pending` | on the waitlist |
| Admin | `rich-user-admin` | admin role |

## Commands

```
make sec        # boot, run the access matrix + oracles, tear down (exit 0/1/2)
make sec-up     # boot and hold it for an attacker; prints its URLs
make sec-down   # tear the held range down
cd backend && venv/bin/python -m sec_range --base-url "$E2E_BACKEND_URL"   # matrix against a held range
```

Reports from `make sec`: `.e2e/sec-matrix.json`, `.e2e/sec-oracles.json`.

## The access matrix

`python -m sec_range` (`backend/sec_range/matrix.py`) reads the live backend's
OpenAPI schema and, over HTTP through the real server, checks:

- **outsider**: the outsider on every route naming an object the victim owns
- **unauth**: the same routes with no session
- **admin**: the outsider on every `/api/admin/` route
- **inactive**: the deleted and pending accounts on their own `{user_id}` routes

401/403/404 is refused (good). 2xx/3xx is a finding, and so is a 5xx. Anything
else counts as inconclusive. A positive control runs first: the victim must
reach its own routes, or the run stops as an infra error. Path parameters it
can't fill are listed as coverage gaps. To cover one, add the victim's object
to `VICTIM_OBJECTS`. A finding triaged as intended goes in `matrix.ALLOWED`
with its reason.

It complements `tests/cross_user_matrix.py`, the in-process #115 matrix, which
stays the authority for classmate-vs-classmate access: body-level markers,
both `db_user_scope` modes, known leaks. That lane truncates and re-seeds the
database, so don't run it against a held range.

## Running it in Daytona

`scripts/sec-range/daytona-bootstrap.sh` takes a fresh Ubuntu box from nothing
to a held range. It installs uv/Python 3.13, Node 22 and the pinned Supabase
CLI, copies `backend/.env.local.example` to `backend/.env` and exports dummy
model keys, the same as CI's E2E lane. `--run` does `make sec` instead of
holding the range.

The sandbox needs a Docker daemon, because local Supabase runs in containers,
and network access to the package and container registries. Driven from
Claude through Trov:

1. `sandbox_create` (a Docker-capable snapshot), then `sandbox_exec`:
   `git clone https://github.com/SaplingLearn/Sapling && cd Sapling && scripts/sec-range/daytona-bootstrap.sh`
2. `sandbox_preview_url` for the frontend port (`.e2e/stack.json`) to open it
   in a browser.
3. Attack. Sign in as a persona with
   `POST $E2E_BACKEND_URL/api/auth/test-login {"user_id": "sec-user-outsider"}`.
4. `sandbox_delete` when done. Nothing in the range is worth keeping.

Trov's sandbox tools appear only once trov-sandbox is deployed and the org
has a Sandboxes limit (Trov `docs/architecture/sandboxes.md`, owner
checklist).

## Rules

- No real keys in the range. Model keys are dummies, and a real-mode run uses
  a separate, capped key.
- No real student data. A copy of production can't even be read without
  production's `ENCRYPTION_KEY`, and that key never goes in a range.
- A confirmed finding becomes a regression test (a pytest route walk, an
  integration case or a Playwright journey) before its fix merges, as the E2E
  promotion recipe does (`docs/e2e-exploration.md` §7–§8).
