# Railway: images and services

As of 2026-11-08 (Trov #114 phase 0 "Railway config in repo", #116 phase 2
"API image has no torch/Chromium"), updated 2026-12-20: the job queue and its
worker service were dropped (owner decision: not at that scale; Trov #199).
Nothing here has been applied to Railway. Every step below is for Andres to
run, staging first.

## What is in the repo

| File | What it is |
| --- | --- |
| `backend/Dockerfile` | One file, four stages: `target-check`, `api`, `heavy`, `full`. The last stage picks one from the `SAPLING_IMAGE_TARGET` build argument (unset or empty = `full`; anything but `api`/`full` fails the build in `target-check`). |
| `backend/requirements.txt` | The API's dependencies. `requirements.lock` is exactly this file compiled. |
| `backend/requirements-worker.txt` | The OCR extras of the `full` image: Docling, transformers, torch. Never in the lock (CPU torch index, see the Dockerfile). The name predates the worker's removal. |
| `.railway/railway.ts` | Railway Infrastructure as Code: as committed it declares nothing; the API service is described behind `MANAGE_API`. Unverified against the live project. |

### The images

| Target | Contents | Command | Size driver |
| --- | --- | --- | --- |
| `api` | `requirements.txt` under the lock. No tesseract, no torch, no Docling, no Chromium. | `uvicorn main:app --port 5000` | small |
| `full` | `api`'s packages + `requirements-worker.txt` (CPU torch) + tesseract + Chromium | `uvicorn main:app --port 5000` | torch, Chromium |

`full` is the image Railway builds (plus one line, `/etc/sapling-image-target`,
naming the target it was built as) and what a plain `docker build backend`
produces. Keep the API on it: uploads extract text (Docling, then tesseract)
and the Gradescope BU SSO login launches Chromium inside the API's own
requests, and with the job queue gone there is no other process to move them
to. The `api` target stays only as the proof that the API imports and starts
without the OCR stack (`tests/test_api_image_imports.py`); on it a scanned
upload extracts nothing and BU SSO answers 500.

Choosing one:

- Railway: set the service variable `SAPLING_IMAGE_TARGET` to `api` or `full`.
  Railway hands a service variable to the Docker build when the Dockerfile
  declares an `ARG` of that name, and the Dockerfile's last stage is
  `FROM ${SAPLING_IMAGE_TARGET:-full}`. Unset OR EMPTY means `full`. Any other
  value fails the build: the first stage, `target-check`, exits 1 with
  "SAPLING_IMAGE_TARGET='<value>' is not a backend image target: use api or
  full". (Under BuildKit the failure may instead surface as a pull error for
  the unknown `FROM` name; either way nothing is built.) Changing it needs a
  redeploy, not just a restart: it is a build input.
- Locally / CI: `docker build --target api backend` (or
  `--build-arg SAPLING_IMAGE_TARGET=api`).

`tests/test_docker_lock_install.py` pins the stage layout (default `full`, the
`api` stage installs nothing outside the lock and no torch, Chromium or
tesseract).

## Why `.railway/railway.ts` and not `railway.toml`

Railway's config-as-code files (`railway.toml` / `railway.json`) are
deprecated: per docs.railway.com/reference/config-as-code (read 2026-11-08)
they stop being read on **2026-12-01**, and a service cannot be managed by both
systems. The replacement is Infrastructure as Code: one TypeScript program in
`.railway/` (`railway.ts`), run by the Railway CLI with `railway config plan` /
`railway config apply`.

It is a **partial** (`export const partial = "sapling-backend"`). An apply
from a partial only creates, changes or deletes resources that the partial
owns, and the first apply claims every resource the file declares. As
committed the file declares nothing (it used to declare the `worker` service).
The API service is described under `MANAGE_API` (off), because the moment this
partial owns it, any of its variables missing from the file would be deleted
on apply.

If a `worker` service was ever created by hand or by an earlier apply of this
file, delete it in the Railway UI (staging and production): nothing reads the
`jobs` table any more, and `20261221050013` drops it.

## Managing the API service

Only when the partial should own the API service (the "Two API replicas"
section below needs it for `API_REPLICAS`):

1. `railway config pull` (imports the live config; changes nothing) and
   compare the pulled API service with `.railway/railway.ts`: name
   (`API_SERVICE`), root directory, branch per environment (`BRANCH_FOR`),
   start command, healthcheck. Fix the constants where they differ. Check the
   start command in the UI too: if set, it overrides the Dockerfile `CMD`.
2. Paste the API's CURRENT variables into the `env` block (the pulled
   `preserve()` entries), set `MANAGE_API = true`.
3. `railway config plan`: it must show no variable deletes and `replicas: 1`.
   Never pass `--confirm-destructive`. Then `railway config apply`.
4. Verify `GET /api/health` and `make promote ARGS="--verify-only"`.

Rollback: set `MANAGE_API = false` (the partial stops owning the service; the
service itself stays as it is).

## Two API replicas

`.railway/railway.ts` declares the API service with `replicas: API_REPLICAS`,
committed as **1**. That line does nothing until `MANAGE_API` is on ("Managing
the API service" above), so the first apply that manages the API keeps it at one replica.
Raising it to 2 is the LAST step below, after the flags are on: until then
several guards live in process memory, and a second replica would see only
its own half. Nothing in this section has been applied; it is the order to
do it in, staging first.

### Prerequisites: the flags, in this order

All four are global flags (`services/feature_flags.py` REGISTRY; per-user
rules and rollouts do not apply), edited in `/api/admin/flags`; each has a
`SAPLING_FLAG_<KEY>` kill switch. Turn each on with ONE
replica running, watch it for a day, then the next.

| # | Flag | Migration it needs | What it moves out of process memory |
| --- | --- | --- | --- |
| 1 | `stateless_rate_limit` | `20261108220438_stateless_rate_limit_and_flag_version.sql` | the per-key rate-limit windows (`services/request_limits.py`) into `rate_limit_hits` + `claim_rate_limit()`, so two replicas share one budget instead of each granting the full one |
| 2 | `stateless_locks` | `20261109022852_app_leases.sql` | the admin account-operation slot and the consumed OAuth nonces become `app_leases` rows (`services/pg_lease.py`), so they exclude across replicas |
| 3 | `stateless_tutor_sessions` | `20261109024225_tutor_pending_sessions.sql`, `20261111030007_tutor_pending_loop_state.sql` | pending tutor and learning-loop sessions (between start-session and the first turn; a loop session with its starting `loop_state`) and their end/delete tombstones into `tutor_pending_sessions`, so a session started on one replica can be continued, ended, closed or deleted on the other |
| 4 | `async_db_client` (optional) | none | not replica state: the async handlers' PostgREST calls on a native async client instead of a threadpool hop. Independent of the replica count; turn it on when the load test says so |

The first two fail open on a database error (to the old per-process
behaviour, with one warning per outage), so a Postgres blip degrades to "as
if one replica", never to an outage. `stateless_tutor_sessions` has no memory
fallback once on: a database error fails that session request, as any other
tutor-session write already does. The flag store itself is
already replica-safe: every process re-checks `feature_flags_version`
(`FEATURE_FLAGS_VERSION_CHECK_S`) and drops its snapshot when another process
changed a flag.

If `MANAGE_API` is not on yet, turn it on first ("Managing the API
service" above), with `API_REPLICAS` still 1: plan (it must show `replicas: 1` on the
API and no variable deletes) and apply.

**Last step:** with all of the above on and watched, change `API_REPLICAS` to
2 in `.railway/railway.ts`, plan (the only API change it may show is
`replicas: 1 -> 2`) and apply.

### The audit: per-process state on the API

Every module-level dict/set/lock/cache under `backend/` that outlives a
request (swept 2026-11-09):

| State | Where | On two replicas |
| --- | --- | --- |
| rate-limit windows | `services/request_limits.py` `_rate_state` | **made safe**: `stateless_rate_limit` (flag 1) |
| study-guide generation claim | `study_guides.generating_at` (`services/study_guides/store.py`) | **safe by construction**: the claim is a conditional UPDATE on the guide's own row, so it already holds across replicas; no flag |
| admin account-operation slot | `services/account_ops_lock.py` `_running` | **made safe**: `stateless_locks` (flag 2) |
| consumed OAuth nonces | `services/auth/oauth_state.py` `_CONSUMED_OAUTH_NONCES` | **made safe**: `stateless_locks` (flag 2), a never-released lease on the nonce's hash |
| pending tutor sessions + tombstones | `services/tutor_sessions.py` `PENDING_SESSIONS`, `_DISCARDED`, `_MATERIALIZATION_LOCKS` | **made safe**: `stateless_tutor_sessions` (flag 3); first-turn materialisation is one SQL transaction |
| pending learning-loop sessions | `services/loop/opener.py` `_LoopOpener.complete` (stashes through `services/tutor_sessions.py`) | **made safe**: `stateless_tutor_sessions` (flag 3) with the loop document in `tutor_pending_sessions.loop_state`; every loop route materialises through `_consume_pending` (`materialize_tutor_session` for a session pending on the other replica), `/status` and `/goal` read the store, `/close` claims the pending row in one `DELETE ... RETURNING` |
| failed-turn timing anchors (A85) | `services/loop/` (was `routes/learn_loop.py` `_FAILED_TURN_ANCHORS`) | **made safe**, no flag: durable in `sessions.loop_state` (`turn_failed_at`, `learning/turn_activity.py`), written in the same compare-and-set as the turn's interruption |
| learner-brief retry throttle | `services/loop/history.py` `_BRIEF_FAILED` | acceptable: only spaces retries of a failed brief build (no model call); the brief is stored once in `sessions.loop_brief`, so the other replica at most retries the build once sooner |
| retention-due badge | `services/loop/posttest.py` `_DUE_CACHE` (`POSTTEST_DUE_CACHE_S`, 300 s) | acceptable: cleared locally by `/posttest/start` and `/posttest/answer`; the badge on the other replica converges within the TTL, and `/posttest/start` decides from the database |
| AI budget tutor-call floor and per-request usage cache | `services/ai_budget.py` `_tutor_calls_local`, `_request_cache`, `_emitted` | acceptable: the count is the store's (`llm_usage` and the tutor-call RPC); the local count is only a floor under it and the fallback when the read fails, the cache lives for one request, the set only dedupes events |
| flag snapshot | `services/feature_flags.py` | **safe**: version check (`feature_flags_version`) |
| encryption key canary first seed | `services/encryption_canary.py` | **safe**: two boots at once both insert with DO NOTHING, both re-read the one stored canary; same key passes, a different key refuses to boot (`tests/test_encryption_canary.py` runs the race) |
| index sweeper | `services/index_sweeper.py` (one per replica) | **safe**: rows are claimed by `claim_documents_for_indexing` with a per-row lease, so two sweepers split the work |
| account-state cache | `services/auth_guard.py` (30 s TTL) | acceptable: a removed/deleted account is refused on the other replica within 30 s |
| roles cache | `services/feature_flags.py` `_roles` (60 s TTL) | acceptable: a role change reaches both within 60 s |
| course context | `services/course_context_service.py` (60 s TTL) | acceptable: cleared locally by the mutator, converges elsewhere within the TTL |
| analytics consent | `services/analytics_consent.py` (TTL) | acceptable: an opt-out reaches the other replica within the TTL |
| LLM budget status | `services/llm_budget.py` `_cache` (30 s TTL) | acceptable: the spend itself is in `llm_usage`; each replica may let a little past the line inside the TTL |
| email notification opt-outs | `services/mail/service.py` `_opt_out_cache` (60 s) | acceptable: the send dedupe (`email_sends`) and suppressions are in Postgres |
| Resend request spacing | `services/mail/service.py` `_next_slot` | per replica: two replicas sending at once can exceed Resend's 2 req/s; a 429 is retried once after its Retry-After. Broadcasts are admin-initiated and run on one replica |
| immutable lookups | `services/academics.py` (`offering_course_id`, `term_for_offering`), `services/growth.py` (`growth_stages`) | harmless: reference data that does not change at runtime |
| in-flight background tasks | `services/documents/post_roll.py` `_POST_ROLL_TASKS`, `services/tutor_router.py` `_inflight` | harmless: per-process work, drained at shutdown; a lost post-roll index is re-driven by the sweeper |
| event / PostHog queues | `services/events_service.py`, `services/observability/posthog_client.py` | harmless: per-process buffers drained by their worker thread and at shutdown |
| circuit breakers, outage drill log | `agents/_resilience.py` | harmless: each replica learns a provider outage on its own |
| HTTP clients, minted user JWTs, Redis client, OCR models | `db/async_connection.py`, `services/typesafe_client.py`, `db/user_jwt.py`, `services/cache.py`, extraction backends | harmless: connection/compute caches, no shared truth |
| db_user_scope tally | `db/scope_report.py` | harmless: the admin report reads the `events` table (`db_scope_divergences()`); the in-memory tally is this process's view only |
| log-dedupe sets | `services/decisions.py`, `services/llm_pricing.py`, `db/scope.py`, `agents/_providers.py` | harmless |
| OAuth fallback state store | `services/auth/oauth_state.py` `_OAUTH_FALLBACK_STORE` | unused when `SESSION_SECRET` is set (the state is a signed cookie, valid on any replica with the same secret); outside local dev `validate_config` refuses to boot without one |

### Verification (staging, after the flags and before production)

1. **Load test** at two replicas against staging with the owner's say-so
   (`loadtest/README.md`; `.github/workflows/loadtest.yml` or the nightly
   job): p95 of the non-LLM routes under 300 ms and chat TTFT p95 under 3 s,
   the thresholds `loadtest/check_thresholds.py` enforces. Compare with the
   one-replica baseline at the same concurrency and flag values.
2. **Event-loop lag**: during that run, `GET /api/health` (no DB, no auth)
   is the loop-lag probe: its p95 should stay near its idle value while chat
   streams are open. A climbing health p95 means something blocks the loop.
   Also expect zero `db.sync_on_loop` warnings in the API logs (a sync
   PostgREST call on the event loop; the static ratchet's allowlist is empty).
3. **Cross-replica behaviour**: start a tutor session and send the first turn
   until both replicas have served one (Railway logs name the replica); end a
   session on one and confirm a turn on the other is refused (409/404) rather
   than carried on; hit a rate limit and confirm the 429 holds across
   replicas.

### Rollback

Set `API_REPLICAS` back to 1 in `.railway/railway.ts`, plan, apply (or set
the replica count in the service's settings). Leave the flags on: they are
correct on one replica too. Turning a flag off while two replicas run brings
back the split state it was guarding, so scale down first.

## Real client addresses behind Railway's proxy

The public, unauthenticated routes (`POST /api/careers/apply`, `POST /api/newsletter/subscribe`) are rate-limited per client address (`services/request_limits.py::public_route_limit`). Uvicorn only takes the caller's address from `X-Forwarded-For` when the hop that sent it is trusted, and by default it trusts only `127.0.0.1`. Behind Railway's edge the backend therefore sees the proxy's private address for every caller, and those routes fall back to one shared, looser ceiling (`*_SHARED` in `services/abuse_limits.py`) rather than the strict per-address budget.

To give each caller their own budget, set `FORWARDED_ALLOW_IPS` on the API service to the address range Railway's proxy connects from (uvicorn reads this variable directly). Only do this when the service is reachable solely through Railway's edge: a trusted hop's `X-Forwarded-For` is believed as sent.
