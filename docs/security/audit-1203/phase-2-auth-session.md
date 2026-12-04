# Phase 2: auth and session (code only)

Audit 12-03, branch `sec/overnight-audit-1203` (main `df727b1d1`). Reading and
local unit tests only: nothing was booted and no request left this machine.
Line numbers are this branch's.

**Result: 2 findings (1 medium, 1 low), 6 maybes, no critical or high.** The
session, handoff and step-up code held up: every verifier checks signature,
type and expiry, the keys are separated per purpose, the redirect allowlist is
tight, and test-login is properly gated on `APP_ENV`. What is left is at the
edges: what a *local-mode* backend may be pointed at, and one OAuth cookie that
missed the `__Host-` move.

Tests: `backend/tests/test_aud1203_p2_auth_session.py`, 8 strict xfail + 3
passing controls, each xfail read under `--runxfail` and failing on the
asserted line.

Not in the tree: the sliding session renewal (14 d idle / 90 d absolute, PR
#984). There is no `auth_time`, no renewal and no re-mint path on this branch;
a session is 7 days absolute from `iat`. Renewal needs its own review when it
lands (the questions to ask are at the end of section 2).

---

## 0. The artifact matrix

Every signed thing found. "Raw" means keyed with `SESSION_SECRET` itself;
"derived" means `HMAC-SHA256(SESSION_SECRET, label)`
(`services/session_tokens.py:106-113`).

| # | Artifact | Key | What is signed | `typ` and who checks it | Expiry | Single use | Audience |
|---|---|---|---|---|---|---|---|
| 1 | Session, minted by the frontend BFF (`frontend/src/lib/sessionToken.ts:76-101`) | raw | `b64url(JSON{user_id, exp, typ:"session", iat (ms), iat_precision, cookie:"host"})` | `session`. Backend: `auth_guard.py:201` (a MISSING `typ` reads as `session`). Frontend: `sessionToken.ts:105-107,139` (same grace) | `exp` 7 d, plus age from `iat` at most 7 d on both sides (`auth_guard.py:192-195,215-219`; `sessionToken.ts:135-137`) | no; revoked by `users.sessions_valid_after` | none |
| 2 | Session, minted by the backend (`session_tokens.py:132-179`): test-login, `db/e2e_staging_http.py:86`, `e2e_oracles/gather.py:111` | raw | same, without the `cookie` claim | as 1 | ttl capped at 7 d (`:166`) | no | none |
| 3 | OAuth handoff (`services/auth/handoff.py:108-117`) | raw | same format, `typ:"handoff"`, `jti`, `bh` | `handoff`, required exactly: backend `handoff.py:152`, BFF pre-check `app/api/auth/session/route.ts:154` (refuses a missing `typ`) | 300 s, clamped to 30..600 (`oauth_state.py:56-64`) | yes: `consume_auth_handoff()` in the DB, fails closed (`handoff.py:164-186,201-203`) | bound to one browser by `bh = sha256(nonce cookie)` |
| 4 | Sign-in state cookie `sapling_oauth_state` (`oauth_state.py:230-252`) | derived `sapling-oauth-state-v1` | `b64url(JSON{n, cv, popup_id, rt?, bh?})` | none (the key is the type) | none inside the signature; the browser's `Max-Age=600` only | nonce once per process; across replicas only with `stateless_locks` on (`:107-119`) | none |
| 5 | Calendar state cookie `sapling_calendar_oauth_state` (`routes/calendar_connect.py:134-149`) | derived `sapling-calendar-oauth-state-v1` | `b64url(JSON{n, cv, uid, next?})` | none (the key is the type) | as 4 | as 4 | none |
| 6 | OAuth `state` query value (`oauth_state.py:167-177`) | unsigned | `{action, n}` | n/a: only compared with the cookie's nonce (`routes/auth.py:230-234`) | n/a | n/a | n/a |
| 7 | Pending token (`services/auth/pending.py:38-47`) | the HEX TEXT of derived `sapling-pending-v1` | `b64url(JSON{e: enc(email), n?: enc(name), exp})` | none | `exp` 1 h, checked (`:65-67`) | no | none |
| 8 | Unsubscribe token (`services/email_service.py:185-210`) | derived `sapling-email-unsubscribe-v1` | `rhash` or `rhash:scope`, hex | none; the scope is in the message | none, on purpose | no (idempotent) | scope |
| 9 | `recipient_hash` (`email_service.py:177-182`) | derived `sapling-email-v1` | the normalised address | identifier, not a credential | n/a | n/a | n/a |
| 10 | Sign-in nonce cookie (`frontend/src/app/auth/start/route.ts:46-61`) | unsigned random | n/a; its sha256 travels as `?binding=` | n/a | 600 s | spent at the exchange | the frontend host (`__Host-` over https) |
| 11 | User-scope PostgREST JWT (`db/user_jwt.py:177-209`) | `SUPABASE_JWT_SIGNING_KEY` (not SESSION_SECRET) | `{iss:"sapling-api", sub, role, aud, iat, exp}` | `iss`, checked by `app_auth.uid()` (`20261108092633_rls_app_auth_helpers.sql:124-130`) | 300 s | no | `aud=authenticated`; never leaves the backend |
| 12 | Realtime JWT (`user_jwt.py:182-188`, `routes/auth.py:556-596`) | same key as 11 | same, `iss:"sapling-realtime"` | `iss`, checked by `app_auth.realtime_uid()` (`20261108210944_rls_room_messages_realtime.sql:105-111`) | 1 h | no | handed to the browser |
| 13 | Account-sync request (`routes/internal_account_sync.py:71-108`, `services/account_sync_client.py:117-136`) | `ACCOUNT_SYNC_INBOUND_TOKEN` | bearer, plus HMAC over method, path+query, timestamp, sha256(body) | n/a | timestamp within 300 s | no nonce: replayable inside the window | server to server |
| 14 | Canopy metrics bearer (`routes/internal_metrics.py:65-83`) | `CANOPY_METRICS_TOKEN` | static bearer | n/a | none | n/a | server to server |

There is no CSRF token (the control is the Origin check, section 8) and no
app-signed URL in the auth path.

### Cross matrix: can A be presented where B is expected?

| Presented | As a session (API) | As a handoff (exchange) | As a state cookie | As a pending token | As an unsubscribe token |
|---|---|---|---|---|---|
| Session (1, 2) | yes | no: `typ` must equal `handoff` (`handoff.py:152`, `route.ts:154`) | no: other key | no: other key | no: other key and shape |
| Handoff (3) | no: `typ != session` (`auth_guard.py:201`) | yes, once, in one browser | no | no | no |
| State cookie (4, 5) | no: derived key | no | only its own flow: each label has its own key (`oauth_state.py:213-214`) | no | no |
| Pending (7) | no: derived key (as hex text) | no | no | yes, for 1 h, repeatedly | no |
| Unsubscribe (8) | no | no | no | no | yes |
| Realtime JWT (12) | no (not this format or key) | no | no | no | no |

Three things worth knowing about that table:

1. **Session and handoff are separated by `typ` alone.** Same key, same
   format. Both verifiers of a session accept a token with NO `typ`
   (`auth_guard.py:201`, `sessionToken.ts:106`). Nothing mints one today
   (`mint_session` always writes `typ`, `session_tokens.py:167-170`;
   `signSession` always writes it), and a pre-`typ` token is long past the 7 day
   age cap, so this grace is dead code that still widens the verifier. Not
   reachable without the secret. Delete it.
2. **The derived keys are not an oracle for the raw key.** A derived key is
   `HMAC(secret, label)`, which is also the session signature over the
   "payload" `label`. That payload is not base64 JSON, so `_decode_session`
   rejects it after the signature (`auth_guard.py:183-186`), and no derived key
   ever leaves the process. No request-controlled bytes are ever HMAC'd with
   the raw secret except through `mint_session`, whose callers are the OAuth
   callback and test-login.
3. **The two Supabase JWTs share a key and a role and differ only in `iss`.**
   The browser legitimately holds token 12 (`role=authenticated`, 1 h) and the
   public anon key, so it can call PostgREST directly as `authenticated`. Every
   policy read in this phase anchors on `app_auth.uid()`, which returns NULL
   for that issuer, and no migration uses Supabase's own `auth.uid()` or a
   `USING (true)` policy (grep, non-comment lines). The grants migration says
   the same (`20261108094130_rls_authenticated_grants.sql:51-57`). Phase 3 owns
   the proof; suspect P2-S6 gives phase 4 a request for it. One function to
   read there with this in mind: `app_auth.chunk_in_reader_school` uses
   `COALESCE(app_auth.uid(), p_reader)`
   (`20261203060408_course_chunks_school_scope.sql:81`), so under a realtime
   token the caller's `p_reader` is trusted. It is `SECURITY DEFINER`, granted
   to `authenticated`, and lives in schema `app_auth`, which PostgREST does not
   expose unless the project's exposed-schema list says so.

Frontend and backend verifiers agree: signature, `exp`, `typ` (same grace),
age from `iat` (same 30 day legacy estimate, same 300 s skew), and the legacy
cookie rule (`cookie:"host"` refused under the plain name:
`auth_guard.py:209`, `sessionToken.ts:140`). The frontend never decides access
on its own; the backend guard runs on every API call.

---

## 1. Token confusion

Answered by the matrix. No artifact verifies as another. Every place that
still keys on the raw `SESSION_SECRET`:

- `auth_guard.py:171-173` (session verify), `session_tokens.py:177` (mint),
  `handoff.py:138` (handoff verify), `routes/auth.py:320-325,461-474` (mint
  sites), `routes/auth_handoff.py:38`, `frontend/src/lib/sessionToken.ts:71-74`
  and `frontend/src/app/api/auth/session/route.ts:135-141`.
- Everything else goes through `derived_key`: `oauth_state.py:237,284`,
  `pending.py:31`, `email_service.py:168-170`. The five labels are distinct
  (`session_tokens.py:99-103`).

Small observations, none reachable without the secret:

- `exp` is compared with `<` after an `isinstance(..., (int, float))` check, so
  a signed `NaN` would pass (`auth_guard.py:193-195`, `handoff.py:149-151`).
  `json.loads` accepts `NaN`. Only a key holder can sign one.
- The state cookies (4, 5) carry no expiry inside the signature. A state
  cookie an attacker obtained for their own flow stays valid until its nonce
  is consumed. This matters only for AUD-P2-02.

---

## 2. Expiry and replay

| Question | Answer |
|---|---|
| `exp` / `iat` in every verifier | Yes. Session: `auth_guard.py:192-195` and `:215-219` (age at most 7 d, `iat` at most 300 s ahead). Handoff: `handoff.py:148-151`. Pending: `pending.py:65-67`. Frontend twins: `sessionToken.ts:135-137`, `route.ts:152`. Unsubscribe has none by design. |
| OAuth state single use | In-process dict always (`oauth_state.py:107-115`); across replicas only when `stateless_locks` is on, and that lease fails OPEN to the in-process answer on a DB failure (`pg_lease.py:217-223,286-290`). With the flag off and two replicas a state can be replayed on the other replica for 600 s. It gains nothing: a replay still needs a fresh Google `code` for the cookie's PKCE verifier, and the handoff that comes out is bound and single use. `.railway/railway.ts:39-48` keeps one replica until the flag is on. |
| Handoff `jti` | Consumed in Postgres, fails closed with 503 (`handoff.py:164-186`, `routes/auth_handoff.py:44-45`). The binding is checked BEFORE the consume (`handoff.py:197-203`), so a wrong-browser attempt does not spend the token (maybe M1). |
| Logout | `POST /api/auth/logout` stamps `sessions_valid_after` (`services/auth/accounts.py:138-150`), clears this process's cache (`routes/auth.py:119`). Other processes: up to 30 s (`auth_guard.py:246`). |
| Account deletion | `deleted_at` makes the guard answer 401 (`auth_guard.py:296-297,362-363`); the cache is cleared in the deleting process (`services/profile/deletion.py:76`); `/me` reads the row fresh (`accounts.py:67-68`). Other processes: up to 30 s. |
| Admin "remove access" | `is_approved=false` and `open_access_at=NULL`, cache cleared (`services/admin/users.py:48-58`); allowlist revoke the same (`services/admin/allowlist.py:292`). The session is NOT revoked: it answers 403 `not_approved`, keeps `/me`, `/logout`, account delete and export (section 7), and works again if the account is re-approved within its 7 days. |
| Role revoke | Immediate. `require_admin` reads `user_roles` on every call, no cache (`auth_guard.py:470-479`). An ex-admin keeps nothing, not even for the 30 s account cache. |
| `sessions_valid_after` comparison | Millisecond tokens: revoked when `iat_ms < cutoff_ms`, both truncated, integer arithmetic (`auth_guard.py:136-141,145-152`). A session minted in the cut-off's own millisecond survives (the "signed straight back in" case); one from any earlier millisecond is revoked. Legacy whole-second tokens: revoked through the whole second (`:142`). The cache is keyed on `user_id` only, which is right: the cut-off is per account. |
| Same-second survival | Not for an attacker: surviving needs a token minted in the same millisecond, and only a real sign-in mints. One residual: `iat` is the FRONTEND's clock and the cut-off is the BACKEND's. If the frontend clock runs ahead by d, a session minted up to d before a sign-out survives it. Seconds at most; maybe M5. |
| Sliding renewal | Not present on this branch. When #984 lands, check: renewal must go through the full guard (revocation and account state, not just the HMAC), must not move `iat` unless the step-up windows switch to a separate `auth_time`, must copy the absolute cap from the ORIGINAL sign-in, and must not re-mint a token whose `iat` is before `sessions_valid_after`. |

---

## 3. Cookie flags, and "can an unsigned or weak session be accepted outside local"

| Cookie | Where | HttpOnly | Secure | SameSite | Path / Domain | Name |
|---|---|---|---|---|---|---|
| Session (set) | `route.ts:235`, options `sessionCookie.ts:122-127` | yes | yes when `__Host-`, a production build, or https (`:114-118`) | Lax | `/`, host-only | `__Host-sapling_session` in any deployed env (`:63-66`), plain over local http |
| Session (clear) | `route.ts:261-265` + legacy clears `sessionCookie.ts:137-155` | yes | same | Lax | `/`; legacy clears once host-only and once with the old Domain | both names |
| Sign-in nonce | `auth/start/route.ts:56-60`, cleared `route.ts:162-164` | yes | same | Lax | `/`, host-only | `__Host-sapling_signin` over https |
| Sign-in state | `routes/auth.py:160-168`, cleared `oauth_state.py:255-267` | yes | `SECURE_COOKIES` | Lax | `/`, host-only | `sapling_oauth_state` (never `__Host-`) |
| Calendar state | `calendar_connect.py:140-149`, cleared `:179-187` | yes | `SECURE_COOKIES` | Lax | `/`, host-only | `sapling_calendar_oauth_state` (never `__Host-`): AUD-P2-02 |
| test-login session | `routes/auth.py:500-508` | yes | `SECURE_COOKIES` | Lax | `/`, host-only | per `session_cookie_name` |

`SECURE_COOKIES` is true when `FRONTEND_URL` is https unless the variable says
otherwise (`config.py:27-28`). Nothing refuses `SECURE_COOKIES=false` beside
an https `FRONTEND_URL` (maybe M6).

Unsigned or weakly signed sessions, from the code:

- Empty secret: the guard refuses every token (`auth_guard.py:161`), the
  minter raises (`session_tokens.py:153-157`), the handoff verifier refuses
  (`handoff.py:135`), the frontend throws or answers 500
  (`sessionToken.ts:47-53`, `route.ts:195-200`). There is no unsigned session
  in any mode.
- Unsigned OAuth STATE exists only with an empty secret AND `IS_LOCAL`
  (`oauth_state.py:243-247,296-297`).
- Outside `IS_LOCAL` the boot refuses a secret under 32 bytes
  (`config.py:182`) and the two committed ones (`config.py:235-241,330-348`).
- **Inside `IS_LOCAL` (`local`, `test`, `dev`, `development`) all of that is
  off**, and what keeps `IS_LOCAL` away from real data is only
  `real_deployment_markers` (`config.py:274-288`), which never looks at the
  database. That is AUD-P2-01. `IS_LOCAL` is indeed wider than the test-login
  allowlist (`dev` / `development` do not arm test-login, `dev_login.py:18`,
  but they do accept the published secret, with which anyone can sign a
  session).

---

## 4. Redirects

- `_clean_return_to` (`oauth_state.py:194-204`): honoured only when
  `APP_ENV == "staging"`, read live. Production returns `None` for every
  input, so the handoff always goes to `FRONTEND_URL`. Checked at `/google`
  AND again at the callback from the signed cookie (`routes/auth.py:138,199-201`),
  never from the callback's query.
- `_PREVIEW_ORIGIN_RE` (`oauth_state.py:41-44`):
  `^https://[a-z0-9](?:[a-z0-9-]{0,44}[a-z0-9])?-frontend-staging\.saplinglearn\.workers\.dev$`,
  used with `fullmatch`. Anchored, dots escaped, one label, no port, no path,
  no userinfo, a trailing newline fails. The registrable part is
  `saplinglearn.workers.dev`: that is the Cloudflare ACCOUNT's own workers.dev
  subdomain, so only that account can publish under it. It is not a shared
  namespace such as `*.pages.dev` or `*.vercel.app` where anyone picks a name.
  What it does match besides a version preview of `frontend-staging` is any
  other Worker in that account named `<x>-frontend-staging`. Whoever can
  deploy there already holds staging's `SESSION_SECRET`, so nothing is gained.
- The same predicate widens CSRF trust on staging only
  (`csrf_origin.py:89-90`).
- Calendar connect: `next` is one of three fixed paths, sealed in the signed
  cookie and re-checked (`calendar_connect.py:76-81,173-175`); the redirect is
  always `FRONTEND_URL + path`.
- Frontend: the post-sign-in resume path comes from `sessionStorage` and must
  match `^/admin([/?#]|$)` (`frontend/src/lib/reauth.ts:80-91`); the callback
  page takes the account from `/api/auth/me`, never from the URL
  (`app/auth/callback/page.tsx:134-146`); the popup result goes over a
  same-origin `BroadcastChannel`, not `window.opener` (`:75-78`).
- The handoff sits in the frontend callback URL for up to 300 s. PostHog's
  `before_send` strips every query string (`frontend/src/lib/analytics.ts:119-129,194`),
  the backend access log keeps paths only, and cross-origin subresources get
  the origin only (default referrer policy).

No open redirect, and no way to deliver a handoff, state or session to an
origin an outsider can register. One design gap in the same area, kept as
maybe M1: the binding is a caller-chosen query value.

---

## 5. test-login

`POST /api/auth/test-login` answers the stock 404 before it looks at the body
unless `config.APP_ENV` (read per request) is exactly `local` or `test`
(`routes/auth.py:437-438`, `services/auth/dev_login.py:18,24-32`). Existing
tests, `backend/tests/test_auth_test_login.py`: `:90` (production),
`:115` (`staging`, `development`, `dev`, empty, `prod`, `localhost`,
`testing`), `:120` (the allowlist is narrower than `IS_LOCAL`), `:136` (every
body shape gets the same 404), `:145` (identical to an absent path), `:166`
(the gate is read per request), `:176` (not in the schema).

How the environment could be wrong on a deployed service:

| Shape | What the code does |
|---|---|
| `APP_ENV` unset | `production` (`config.py:38`): fail closed. |
| Dockerfile | Sets no `APP_ENV` (`backend/Dockerfile:66-68,163-176`): production. |
| Railway API service | Its variables live in the Railway dashboard, not in the repo, so the value cannot be read from code. Any local mode there refuses to boot: Railway sets `RAILWAY_ENVIRONMENT*` / `RAILWAY_PROJECT_ID` (`config.py:254-257,291-306`; test `test_config_validation_failclosed.py:135-139`). PR environments are Railway environments, so the same holds. |
| Railway worker | Takes `APP_ENV` by reference from the API service (`.railway/railway.ts:62-64`) and runs `validate_config` at boot (`backend/worker/__main__.py:150`). It serves no HTTP. |
| docker-compose | `env_file: backend/.env`, `FRONTEND_URL: http://localhost:3000`, port published as `5000:5000` on every interface (`docker-compose.yml:2-10`). Whatever `APP_ENV` the developer's `.env` holds, with no marker. |
| A deployed host over plain http, or on a platform not in `_PLATFORM_MARKERS` (Kubernetes, ECS, a VPS, a sandbox) | NOT covered. `_is_public_https` needs https (`config.py:260-271`), and `tests/test_config_validation_failclosed.py:108-114` pins `http://staging.saplinglearn.com` as "not a marker". |
| A local-mode process attached to a hosted database | NOT covered. Nothing reads `SUPABASE_URL`. `backend/.env.example:44,97` describes exactly this ("Running this template on your own machine? Set APP_ENV=local", with `SUPABASE_URL=https://your-project-ref.supabase.co`). |

The last two rows are AUD-P2-01.

---

## 6. Step-up and admin coverage

Every `/api/admin` router is mounted with `admin_service_route`
(`main.py:565-579`), which runs `require_admin` (12 h window) on every request
whatever the handler does (`db/scope.py`, P1-05). Each handler also calls its
own guard. State-changing routes:

| Route | Guard | Window |
|---|---|---|
| `POST /roles/assign`, `DELETE /roles/revoke`, `DELETE /roles/{id}` (`routes/admin.py:122-134,157-159`) | `require_admin_recent` | 30 min |
| `PATCH /users/{id}/unapprove`, `POST /allowlist/approve`, `/approve-bulk`, `/revoke` (`:340-392`) | `require_admin_recent` | 30 min |
| `PATCH /flags/{key}`, `PUT /flags/{key}/targets`, `DELETE /flags/{key}/targets/...` (`routes/admin_flags.py:116-180`) | `require_admin_recent` | 30 min |
| `POST /accounts/{id}/seed`, `/wipe`, `/copy` (`routes/admin_accounts.py:116-179`, `admin_account_sync.py:81-85`) | `require_admin_recent` | 30 min |
| `POST /email/broadcasts`, `/broadcasts/{id}/resume` (`routes/admin_email.py:356-360,488-496`) | `require_admin_recent` | 30 min |
| `PUT /llm/budgets`, `DELETE /llm/budgets/...` (`routes/admin_llm.py:100-130`) | `require_admin_recent` | 30 min |
| `POST /roles`, `PATCH /roles/{id}` (`routes/admin.py:107-119`) | `require_admin` | 12 h |
| `POST` / `DELETE /roles/cosmetics` (`:143-154`) | `require_admin` | 12 h |
| Achievements: create, patch, icon upload, delete, grant, triggers, cosmetic links (`:185-268`) | `require_admin` | 12 h |
| `PATCH /xp-rules/{key}` (`:281-283`) | `require_admin` | 12 h |
| Cosmetics: assets, create, patch, delete (`:297-322`) | `require_admin` | 12 h |
| `POST /documents/{id}/reindex` (`routes/admin_documents.py:70-78`) | `require_admin` | 12 h |
| `POST /email/broadcasts/preview`, `/broadcasts/test` (to the calling admin only) (`routes/admin_email.py:299-324`) | `require_admin` | 12 h |
| `POST /email/suppressions/remove` (`:549-556`) | `require_admin` | 12 h |

Against SECURITY.md §2.1: **every mutation it promises at 30 min is at 30
min.** No admin route lacks an admin guard. The 12 h rows are outside the
promise. Two are worth a decision: `PATCH /roles/{id}` (the comment at
`config.py:50-51` says "role changes"; the service allow-list excludes `slug`,
`services/admin/roles.py:63-64`, so a role cannot be renamed to `admin`) and
`POST /email/suppressions/remove`, which puts an address that unsubscribed
back on the mailing list (maybe M4).

What the two tests cannot see:

- `tests/test_admin_routes_guarded.py` walks paths under `/api/admin` (plus one
  named extra, `:47-50`). An admin-only route mounted anywhere else is
  invisible to it. Today there is none: `require_admin` / `require_role` have
  no caller outside `routes/admin*.py`.
- `tests/test_admin_access_reauth.py` checks the 30 min window over a
  HAND-WRITTEN list of seven routes (`:31-41`: unapprove, the three allowlist
  writes, role delete, the two budget writes). Nothing fails when a new
  destructive admin route ships with `require_admin` only. A ratchet ("every non-GET admin
  route is `require_admin_recent` or on a named exception list") would close
  that.
- Mounted sub-apps and websockets: none exist (`app.mount`, `websocket`,
  `add_api_route` do not appear in `backend/`). `CsrfOriginMiddleware` passes
  non-http scopes through (`csrf_origin.py:135-137`), so a future websocket
  would have no origin check.
- `include_in_schema=False` routes are ordinary routes and ARE seen by the
  walk: test-login, local-seed, the handoff exchange, the four account-sync
  routes.
- Internal bearer routes: unset token answers 404 before any compare
  (`internal_metrics.py:67-73`, `internal_account_sync.py:74-78`); the compare
  is `hmac.compare_digest` over the whole header; a set token under 32 bytes
  refuses boot (`config.py:201-228`). Account-sync adds a signature over
  method, target, timestamp and body, and production refuses `/import`
  (`internal_account_sync.py:199-200`). Sound.
- Job handlers: every `enqueue` call passes ids the server minted
  (`document_jobs.py:316`, `gradescope/jobs.py:357`, `document_indexing.py:240`,
  `course_context_service.py:545`), from behind a guarded route. The worker
  trusts the payload and does not re-read account state; `jobs` is
  service-only. Nothing a caller controls reaches a handler.
- A walk of all 266 routes for a handler with no visible guard found only the
  intended public ones: `/api/health`, `/api/quiz/config`,
  `/api/extract/health`, `/api/semesters`, `/api/onboarding/courses`,
  `GET /api/profile/{user_id}` (anonymous reduced view), `/api/flags`,
  `/api/careers/apply`, `/api/newsletter/subscribe`, the unsubscribe pair, the
  OAuth start and callbacks, `/pending/*`, test-login, the handoff exchange.
  The `learn`, `quiz`, `documents` folder and `flashcards/generate` wrappers
  take `request` and guard inside `services/<domain>/`; phase 3 and the range
  matrix judge those.

---

## 7. Deleted and pending users

The guard itself: missing or deleted is 401, unapproved is 403 `not_approved`,
on every call of `get_session_user_id` (`auth_guard.py:361-374`). The default
is strict, so a route that calls `get_session_user_id` directly gets the
approval check too. Only four call sites pass `allow_unapproved=True`:

| Path | Deleted account | Not-approved account |
|---|---|---|
| `GET /api/auth/me` (`routes/auth.py:97`) | 401 (and a fresh row read, `accounts.py:67-68`) | 200, by design: the middleware routes on it |
| `POST /api/auth/logout` (`:113`) | 401 | 200, by design |
| `DELETE /api/profile/{id}/account` (`routes/profile.py:530`) | 401 | allowed, by design |
| `POST /api/profile/{id}/export` (`:546`) | 401 | allowed, by design: full decrypted export of their own data |
| Everything else | 401 | 403 |

Other paths that touch a session without the account read:

- `db/scope.py:203-213` (`stamp_subject`) and `services/body_limit.py:125-135`
  use `_decode_session` alone (signature, expiry, type, age). A deleted,
  unapproved or signed-out session still gets the larger multipart ceiling and
  still names the PostgREST subject. Neither grants data: the route's guard
  runs before any handler read.
- `GET /api/profile/{user_id}` and `GET /api/flags` treat a 401/403 session as
  anonymous (`routes/profile.py:83-97`, `routes/flags.py:12-15`).
- Realtime token: minting needs a live approved session
  (`routes/auth.py:581`), but a token already minted lives 1 h past a delete,
  a removal or a sign-out. It reads only room messages (rooms are out of scope
  tonight); noted for whoever reviews rooms.
- SSE streams: the guard runs when the stream opens. A stream already open
  finishes; bounded by one turn.
- Other processes honour a delete or a removal within the 30 s cache
  (`auth_guard.py:246`).
- `open_access` turned off: resolved into the cached state, fails closed when
  the flag store cannot be read (`auth_guard.py:298-304`).
- Unsubscribe: no session; the signed token works for a deleted account's
  address, which is correct.
- Calendar connect: `auth-url` needs `require_self`; the callback needs no
  session and trusts the cookie's `uid` (AUD-P2-02). If the account is deleted
  between the two, the callback still writes `oauth_tokens` for it. The
  credential sweep removes it later (`services/account_purge_sweeper.py`).
- Sign-in on a deleted account is refused before any write
  (`services/auth/signin.py:207-209`); a purged stub is reopened as a new
  account, and no session older than 7 days can exist to resurrect.

Nothing here honours a deleted session, and a pending account reaches only
the four routes above.

---

## 8. CSRF

`CsrfOriginMiddleware` (`services/csrf_origin.py:97-124`), unsafe methods with
a session cookie:

- `Origin: null` is refused: `_origin_of` returns `None`, which is never
  trusted (`:62-70,113-118`).
- Referer is parsed with `urlsplit` and compared as a whole
  `scheme://netloc`, not by prefix: `https://app.saplinglearn.com.evil.tld/`
  and `https://saplinglearn.com@evil.tld/` both fail.
- No Origin and no Referer but `Sec-Fetch-Site` present is refused; none of
  the three is a non-browser client and passes. A browser cannot produce that
  shape on an unsafe request.
- The cookie detection reads the same header the guard reads, with the same
  split rules as Starlette's parser, and joins repeated `Cookie` headers where
  Starlette takes the first, so it can only over-detect.
- Exempt prefixes (`/api/internal/`, `/api/email/unsubscribe`) reach only
  bearer and signed-token routes. Dot segments cannot smuggle another path
  under them: browsers normalise them and Starlette matches the literal path.
- State-changing GETs: `/api/auth/google` and `/api/calendar/auth-url` set a
  state cookie and redirect; the two callbacks write only for a matching
  state cookie; `/api/calendar/import/{user_id}` is a read despite its name.
  The 59 other non-admin GET routes were read by name and are reads.
- The CORS allowlist adds the public site to every environment
  (`cors_origins.py:24,35`), so `https://saplinglearn.com` is a trusted origin
  on staging too. The session cookie is host-only on the frontend host, so a
  credentialed call straight to the API host carries no session anyway.
- The BFF keeps its own host check (`route.ts:100-108`): a missing `Origin` is
  allowed, `null` is refused.

Sound.

---

## Findings

### AUD-P2-01 (medium): a local-mode backend is a credential-free door to whatever database it is pointed at

- **Severity:** medium. Full takeover of every account in the attached
  database, admin included, with no credential. It needs a developer-side
  configuration, which is why it is not high, but that configuration is the
  one `backend/.env.example` describes, and a laptop backend attached to the
  production database has happened (the 2026-10-21 incident behind the
  encryption canary, `CLAUDE.md` "A backend boots only with the
  ENCRYPTION_KEY...").
- **Where:** `backend/config.py:274-306` (`real_deployment_markers`,
  `_refuse_local_mode_on_a_real_deployment`: no check of `SUPABASE_URL`, and
  https required for a hostname to count), `backend/config.py:330-335`
  (committed secrets accepted in every `IS_LOCAL` mode),
  `backend/services/auth/dev_login.py:24-32` (the gate is `APP_ENV` alone),
  `backend/main.py:620` and `backend/Dockerfile:68` (listening on `0.0.0.0`),
  `docker-compose.yml:4-5` (port published on every interface),
  `backend/.env.example:44,97`.
- **Trigger:** a backend runs with `APP_ENV=local` (or `test`) and a hosted
  `SUPABASE_URL` (a team project, staging, or production with its key). No
  marker fires, so it boots. From any machine that can reach port 5000 (the
  same Wi-Fi, a campus network, a shared sandbox):
  `POST /api/auth/test-login {"user_id": "<any users.id>"}` returns a session.
  The session's `iat` is fresh, so both admin step-up windows pass. With the
  committed `SESSION_SECRET` (`backend/.env.local.example:24`) the attacker
  does not even need the endpoint: they sign a session offline, and that also
  works under `dev` / `development`, where test-login is off. A user id is
  needed (`user_<google id>`); every student knows their own and their
  classmates' (profile URLs, leaderboard rows).
- **Gain:** every route as any user, over the service role: the full export
  (`POST /api/profile/{id}/export`), and as an admin the account tools (wipe,
  seed, cross-environment copy), role assignment and broadcasts.
- **Not affected:** Railway (the platform variables refuse the boot), the E2E
  slots, CI and the security range (all on a loopback Supabase).
- **Tests:** `test_aud1203_p2_auth_session.py::TestLocalModeAgainstAHostedDatabase`:
  `test_test_login_is_not_armed_against_a_hosted_database[local|test]`,
  `test_the_committed_session_secret_is_refused_against_a_hosted_database[local|test|dev|development]`,
  `test_a_public_hostname_over_plain_http_is_a_deployment` (7 xfail; the last
  one contradicts `test_config_validation_failclosed.py:108-114`, which pins
  today's answer and has to change with the fix).
- **Fix (one line):** arm test-login, and accept an empty or committed
  secret, only when `db.seed_helpers.is_local_backend()` holds (a local
  `APP_ENV` AND a loopback `SUPABASE_URL`, the predicate the seed CLI and the
  seed watcher already use), and bind `python main.py` to `127.0.0.1`.
- **Confidence:** high that the code behaves this way (tests); medium on how
  often the configuration occurs.

### AUD-P2-02 (low): the calendar-connect state cookie can be planted from a sibling subdomain, which puts the victim's Google Calendar grant on the attacker's account

- **Severity:** low. It needs script on some other `*.saplinglearn.com` host
  and the victim approving Google's consent screen for the real Sapling
  client. It is listed because that attacker is exactly the one sec2 M1 was
  built against (SECURITY.md §1.3, §1.6), and this cookie was left out of the
  `__Host-` move.
- **Where:** `backend/routes/calendar_connect.py:71,140-149` (plain cookie
  name, host-only but not prefixed), `:170-172,203,240-254` (the callback
  takes `uid` from that cookie and writes `oauth_tokens` for it; it needs no
  session and checks nothing else about the browser),
  `backend/services/auth/oauth_state.py:230-238` (no expiry inside the signed
  payload).
- **Trigger:** (1) the attacker, signed in to their own account, requests
  `GET /api/calendar/auth-url?user_id=<attacker>` and keeps the two things it
  returns: the signed state cookie (`uid` = attacker) and Google's
  authorisation URL. (2) From a page on a sibling host (`staging.saplinglearn.com`
  is one) they set `sapling_calendar_oauth_state=<that value>; Domain=.saplinglearn.com; Path=/`
  in the victim's browser and navigate it to the authorisation URL. (3) The
  victim sees Google's consent screen for Sapling and accepts. (4) Google
  redirects the victim's browser to `/api/calendar/callback`; the planted
  cookie verifies, the nonce matches, the code is exchanged with the
  attacker's verifier, and the victim's Google tokens are stored under the
  attacker's user id.
- **Gain:** the attacker's account now reads the victim's primary Google
  Calendar (`GET /api/calendar/import/<attacker>`) and can write events to it
  (`calendar.events`), until the victim revokes the grant in their Google
  account.
- **Why sign-in is not affected:** the same toss against `sapling_oauth_state`
  produces a handoff bound to the attacker's nonce, which the victim's browser
  cannot exchange and the attacker cannot read (maybe M1 is the remaining
  gap there).
- **Test:** `TestCalendarStateCookieIsHostLocked::test_the_state_cookie_cannot_be_planted_by_a_sibling_subdomain`
  (1 xfail).
- **Fix (one line):** serve the calendar callback on the host that sets the
  cookie, name the cookie `__Host-...` when `SECURE_COOKIES`, and require the
  browser's session to equal the cookie's `uid` at the callback.
- **Confidence:** medium. The server side is certain; the precondition is the
  sibling origin.

Related note for the owner, NOT a security finding and not verified (it
needs a deployed environment): since the session cookie became host-only on
the frontend host, `auth-url` must be reached through the frontend's `/api`
rewrite (it needs the session), so the state cookie is set on the frontend
host. The documented `GOOGLE_REDIRECT_URI` is on the API host
(`backend/.env.staging.example:31`, `docs/staging/setup-checklist.md:32`), and
a host-only cookie is not sent there. If the deployed value is still the API
host, every calendar connect ends in `calendar_error=invalid_state`. Worth one
manual check on staging.

---

## Maybes (looked risky, no concrete trigger)

- **M1. The handoff's browser binding is chosen by whoever starts the flow.**
  `GET /api/auth/google?binding=` takes any well-formed value
  (`routes/auth.py:124,139`), and a wrong-browser exchange does not spend the
  handoff (`handoff.py:194-203`). An attacker who starts a sign-in with their
  own binding and gets a victim to finish it at Google leaves a victim handoff
  in the victim's URL that only the attacker's browser can redeem, for up to
  300 s. They still need to read that URL, and no channel was found (section
  4). Spending the `jti` on a wrong-browser attempt would close it.
- **M2. `__Host-` relies on the browser; Starlette trims the name.**
  Starlette's cookie parser strips a leading single byte `0xA0`, `0x85`,
  `0x0B`, `0x0C` or `0x1C..0x1F` from a cookie name (checked locally), so
  `<0xA0>__Host-sapling_session` is read as the session cookie
  (`auth_guard.py:59`). A UTF-8 encoded space is NOT stripped (the header is
  decoded as latin-1), which is what browsers send for a name set from script.
  Reaching it needs a browser that stores and replays a raw non-UTF-8 or
  control byte in a cookie name from a sibling host's `Set-Cookie`. Not shown.
  The frontend's own parser on Workers was not checked (no `node_modules` in
  this worktree).
- **M3. The legacy graces are past their end date.** A missing `typ`, a
  missing `iat` and the plain-named cookie on https are still accepted
  (`auth_guard.py:112-115,201,209`; `sessionToken.ts:34,106,140`). No token
  that needs them can still be alive (7 day cap; SECURITY.md §1.3 says the
  cookie grace can go 7 days after the deploy). Dead code on the verifier.
- **M4. 12 h is the only window on some admin writes** (section 6), above all
  `POST /api/admin/email/suppressions/remove` and `PATCH /api/admin/roles/{id}`.
  A policy choice, not a bypass.
- **M5. Two clocks decide revocation.** `iat` comes from the frontend worker,
  the cut-off from the backend (section 2). Skew of d seconds lets a session
  minted within d before a sign-out survive it.
- **M6. No boot check ties `SECURE_COOKIES=false` to an https `FRONTEND_URL`.**
  An explicit `false` on a deployed backend would send the state cookies
  without `Secure` (`config.py:27-28`).

## Checked and fine

- A handoff is not an API credential, and a session cannot be exchanged as a handoff (`auth_guard.py:201`, `handoff.py:152`, `route.ts:154`).
- No derived-key artifact (state cookies, pending, unsubscribe, recipient hash) verifies as a session or as each other; five distinct labels.
- The pending token carries the email encrypted and bound, expires in 1 h, and cannot become a session.
- The unsubscribe signature binds its scope; an `all` link cannot be turned into an `ops_alert` one or back.
- There is no `?auth_token=` credential channel any more; the session is read from the cookie only (`auth_guard.py:68-81`).
- No unsigned session exists in any mode; an empty secret refuses everything.
- test-login 404s before reading the body unless `APP_ENV` is `local` or `test`, per request; it is not in the schema; `/docs` and `/openapi.json` follow the same two values (`main.py:277-290`).
- Railway services (API, worker, PR environments) cannot boot in a local mode.
- `_clean_return_to` is staging-only and the preview regex matches only the team's own workers.dev account subdomain. No open redirect anywhere in the auth path.
- The handoff is single use across replicas and fails closed; the BFF mints only after the backend's 200 and only for the user id the backend returned (`route.ts:223`).
- A role revoke takes effect on the next request; removing access and deleting an account take effect at once in the same process and within 30 s elsewhere.
- A role cannot be renamed to `admin` (`slug` is not patchable), the admin role cannot be deleted, and the last admin cannot be revoked (`services/admin/roles.py:63,93-99`; `routes/admin.py:160-161`).
- Every mutation SECURITY.md §2.1 promises at 30 min is at 30 min; no admin route is without `admin_service_route`.
- A fresh `iat` (what step-up needs) comes only from a Google sign-in (`prompt=consent`) or test-login; nothing re-mints a session from a session.
- Internal bearer routes: 404 when unset, constant-time compare, 32 byte floor at boot, signed requests, production refuses import.
- No websockets, no mounted sub-apps, no route added outside `include_router`.
- CSRF: `null` origin, look-alike referers and stripped browser requests are refused; exemptions reach only token-authenticated routes; no state-changing GET.
- The realtime JWT is useless against every policy read here (`app_auth.uid()` is NULL for its issuer); no policy trusts Supabase's `auth.uid()`.
- The OAuth state nonce's fail-open cross-replica store is harmless: a replay needs a fresh Google code and yields a bound, single-use handoff.
- The handoff in the callback URL does not reach analytics, access logs or third-party referers.

## SECURITY.md against the code (the code wins)

- §1.1 says the PKCE verifier travels in the `state` parameter. It does not: `state` is `{action, n}` and the verifier is in the signed HttpOnly cookie (`routes/auth.py:147,152-158`). The code is the safer of the two.
- §2.3 and §2.4 describe `PATCH /api/admin/users/{id}/approve` and accounts created unapproved. The route is `/unapprove`, approval is the allowlist, and an unapproved sign-in creates no account (`services/auth/signin.py:221-222`).
- §2.3 "every admin route declares `require_admin` as a dependency" is now true at the mount (`admin_service_route`), not per route.
- §1.3 says the legacy-cookie grace "can be deleted 7 days after the frontend deploy". It is still there (maybe M3).
