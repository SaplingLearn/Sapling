# Sapling Security

This document describes the security controls currently implemented in Sapling. It is sourced directly from the code; every claim cites the file (and where useful, the line) that implements it.

> **Verification date.** §3 (Encryption at Rest) was re-checked against the code on **2026-12-06** (#561). §4 (Secrets and Configuration), §7 (Logging), §8 (Dependency Surface) and the Related documents section were re-checked on **2026-11-14**. Other sections carry their original sourcing and may lag the code; where they disagree, the code wins.

## Reporting a vulnerability

Do not open a public issue for a security problem. Message a maintainer directly (see "Team" in the [README](README.md)) with the affected route or file, steps to reproduce, and the impact. We acknowledge reports within a few days and credit reporters in the fix PR unless asked not to.

The codebase is split into a FastAPI backend (`backend/`) and a Next.js frontend (`frontend/`) deployed to Cloudflare Workers. The threat model assumes a hostile public internet, untrusted user-uploaded content, and the need to keep student PII unreadable to anyone who lifts the database.

---

## 1. Authentication

### 1.1 Google OAuth 2.0 with PKCE

**Files:** `backend/routes/auth.py`, `frontend/src/components/marketing/SignInModal.tsx`, `frontend/src/app/auth/callback/page.tsx`, `frontend/src/app/api/auth/session/route.ts`

Sign-in is a full-page redirect to the frontend's `/auth/start` (`frontend/src/app/auth/start/route.ts`), which hands on to the backend's `/api/auth/google` on the API host. The backend drives the OAuth flow and the frontend never touches Google directly.

- **PKCE (S256).** Each sign-in mints a fresh 32-byte code verifier via `secrets.token_bytes(32)`. The SHA-256 challenge is sent to Google with `code_challenge_method=S256` (`auth.py` ~lines 68–73, 144–152). The verifier is carried in the OAuth `state` parameter, base64-encoded JSON: `{"action": "signin", "cv": "<verifier>"}`.
- **Code exchange.** On callback, the backend decodes `state`, extracts the code verifier, and exchanges the code via `flow.fetch_token(code=code, code_verifier=code_verifier)`. The redirect URI is pinned to `GOOGLE_AUTH_REDIRECT_URI` (env-supplied) and validated by Google.
- **No domain restriction; the waitlist is the gate.** Any Google account with a verified email (`verified_email: true`) may attempt sign-in. A new address gets an account only when it is approved on the waitlist (Admin → Allowlist) or while the `open_access` flag is on; otherwise nothing is stored and the visitor lands on `/pending`. A non-`bu.edu` address is only a "Non-BU" label in Admin → Allowlist, never a refusal (`services/auth/signin.py`, `services/open_access.py`, `docs/design/open-access-gate.md`). `SAPLING_FLAG_OPEN_ACCESS=off` forces the gate closed.
- **Handoff: single use, bound to the browser (sec2 M2).** The callback does not set the session: it redirects to the frontend's `/auth/callback` with a 300 s `typ=handoff` token. Before this, the session BFF checked only its HMAC/type/expiry, so an attacker could keep their own callback link and send it to a victim, whose browser then held a 7-day session *as the attacker* (login CSRF / session fixation). Now:
  - `/auth/start` sets an HttpOnly, host-only nonce cookie (`__Host-sapling_signin`, 600 s) and sends only `binding = base64url(sha256(nonce))` to `/api/auth/google`, which seals it into the signed OAuth state cookie; the callback signs it into the handoff (`bh`) together with a random `jti` (`backend/services/auth/handoff.py`).
  - The BFF (`POST /api/auth/session`) sends the handoff and the nonce cookie's value to the backend's `POST /api/auth/handoff/exchange`, which refuses a handoff that is unbound, bound to another nonce (another browser), or already exchanged — `jti` is consumed in `auth_handoff_consumptions` (primary key on its SHA-256, through `consume_auth_handoff()`; migration `20261116155242`), so a replay is refused on every replica. The store fails CLOSED (503). Only then does the BFF mint the session; the nonce cookie is cleared either way.
  - `/auth/callback` takes the account from the verified session (`GET /api/auth/me`), never from the URL's `user_id`.
- **OAuth tokens at rest.** Google access and refresh tokens are encrypted with AES-256-GCM **before** insertion into `oauth_tokens` (`auth.py` ~lines 228–229). They are never read back in plaintext from any current code path.

### 1.2 HMAC Session Tokens

**Files:** `backend/services/auth_guard.py`, `frontend/src/lib/sessionToken.ts`, `frontend/src/app/api/auth/session/route.ts`

Sapling does not use JWTs. Sessions are minimal HMAC-signed payloads of the form:

```
base64url(payload).base64url(signature)
```

- **Payload:** `{"user_id": "<id>", "exp": <unix_timestamp>, "typ": "session", "iat": <unix_timestamp>, "cookie": "host"}` (`cookie: "host"` since sec2: minted for the host-only cookie, see §1.3). The key name is `user_id` (snake_case) on both ends — alignment was a recent fix (commit `02b0242`).
- **Algorithm:** HMAC-SHA256 over the base64 payload using `SESSION_SECRET` (≥32 bytes, validated at runtime in `sessionToken.ts:6`).
- **Frontend signs** with `crypto.subtle.importKey` + `crypto.subtle.sign('HMAC', …)`.
- **Backend verifies** with `hmac.compare_digest()` for timing-safe comparison (`auth_guard.py:35`).
- **Expiry:** 7 days from issue (`SESSION_MAX_AGE = 604800` in `sessionToken.ts`, `config.SESSION_MAX_AGE_SECONDS` on the backend); both ends refuse a session whose `iat` is older, whatever its `exp` says. A token minted before `iat` existed is dated `exp - 30 days`.
- **Lookup:** Backend reads the token from the session cookie only: `__Host-sapling_session`, or the plain `sapling_session` (the http name; on a deployed backend only the legacy-cookie grace of §1.3). The `?auth_token=` query parameter is not a credential (tokens in URLs reach access logs, Referer headers and browser history); the OAuth handoff token travels in the frontend callback URL and reaches the session BFF in a JSON body.
- **Revocation:** `users.sessions_valid_after`; a session issued before it is refused (`auth_guard.get_session_user_id`, through its 30 s account cache).

### 1.3 Cookie Hardening

**Files:** `frontend/src/lib/sessionCookie.ts` (the one place that names the cookie), `frontend/src/app/api/auth/session/route.ts`, `backend/services/session_tokens.py`, `backend/services/auth_guard.py`

The session cookie is set exclusively by the Next.js route handler — never by the backend in any deployed environment — using these flags:

| Flag        | Value                | Purpose                                             |
|-------------|----------------------|-----------------------------------------------------|
| name        | `__Host-sapling_session` (https); `sapling_session` (http: local dev, E2E) | The `__Host-` prefix makes the browser refuse the cookie unless it is Secure, `Path=/` and has no Domain |
| `httpOnly`  | `true`               | Inaccessible to JavaScript; mitigates XSS exfil     |
| `secure`    | `true`               | HTTPS-only (always for `__Host-`; production builds and any https request otherwise) |
| `sameSite`  | `lax`                | Blocks cross-SITE sends (not sibling subdomains: see §1.6) |
| `path`      | `/`                  | Whole site                                          |
| `domain`    | none (host-only)     | Sent only to the exact frontend host                |
| `maxAge`    | 7 days               | Set to `0` on sign-out for immediate deletion       |

**Host-only since sec2 (M1).** The cookie used to be `sapling_session; Domain=.saplinglearn.com`: sent to every subdomain (staging, `api.staging`, previews) and overwritable by any of them (cookie tossing / session fixation). Every deployed environment is https, and the frontend uses the `__Host-` names there whatever the request scheme (`usesHostCookies`), so the plain name is never the live cookie in prod/staging. There is no `COOKIE_DOMAIN` any more; `FRONTEND_ENVS.cookieDomain` (`deployGuard.ts`) is kept only to delete the legacy cookie. The browser reaches the API same-origin (`/api` rewrite), and server-side calls (middleware `/me`, sign-out revoke) send the token as `__Host-sapling_session`, which the backend reads in every environment.

**Transition (read-only grace, no forced logout).** A session minted before the deploy lives in the legacy domain-wide cookie. Readers (middleware, `/ingest`, the session BFF, `auth_guard`) still accept it under the plain name on https — but only a token WITHOUT the `cookie: "host"` claim, i.e. one the old BFF minted. Every such token is at most 7 days old at the deploy, so the grace ends by itself; a sibling subdomain cannot plant a *current* session under the old name because current sessions carry the claim. Signing in or out deletes the legacy cookie (`Max-Age=0`, once with the old Domain and once host-only). The grace code (`HOST_COOKIE_CLAIM` checks) can be deleted 7 days after the frontend deploy.

**One test-only exception (#381).** `POST /api/auth/test-login` (`backend/routes/auth.py`) sets the session cookie directly (`__Host-sapling_session` when `SECURE_COOKIES`, else `sapling_session`, named in the body's `cookie_name`), with the same flags, and also returns a handoff bound to a fresh sign-in nonce (`signin_nonce` / `signin_cookie_name`) for journeys that drive `/auth/callback`, so the pytest integration suite and Playwright's global setup can obtain a session without driving real Google OAuth (which is not headless-automatable). It is hard-gated on `APP_ENV in {"local", "test"}` — evaluated per request, not captured at import — and returns a stock `404 {"detail": "Not Found"}` in every other environment, so it does not advertise its existence; it is also `include_in_schema=False`, so it never appears in `/openapi.json`. The allowlist is deliberately narrower than `config.IS_LOCAL` (`{local, development, dev, test}`). See `backend/tests/test_auth_test_login.py`.

### 1.4 Sign-out

`UserContext.signOut()` issues `DELETE /api/auth/session`. The BFF first calls the backend's `POST /api/auth/logout` with the cookie, which sets `users.sessions_valid_after = now()` and so revokes every session the account was issued until then (sign-out is everywhere); it then writes a `Max-Age=0` session cookie (and deletes the legacy domain-wide one), and the client clears in-memory and storage state. Other backend processes honour the revocation within the guard's 30 s account cache.

### 1.5 Boot refusals

`config.validate_config()` refuses to start a process whose `APP_ENV` is local/test/dev/development but which looks deployed (an https `FRONTEND_URL` or `GOOGLE_AUTH_REDIRECT_URI` off localhost, `SECURE_COOKIES=true`, or a hosting platform's env), and, outside local, refuses the `SESSION_SECRET` / `ENCRYPTION_KEY` values committed to the repository. FastAPI's `/docs`, `/redoc` and `/openapi.json` are served only when `APP_ENV` is local or test.

### 1.6 CSRF: origin check on cookie-authenticated writes

**File:** `backend/services/csrf_origin.py` (mounted in `backend/main.py`)

`SameSite=Lax` treats every `*.saplinglearn.com` host as the same site, so it never stopped a sibling subdomain. The backend now refuses (403) a POST/PUT/PATCH/DELETE that carries a session cookie (either name) unless its `Origin` — or, without one, its `Referer` — is trusted: the CORS allowlist (`services/cors_origins.py`), the staging backend's PR-preview origins, or an http loopback origin on a local/test backend. A browser request with neither header (it still sends `Sec-Fetch-Site`) is refused; a request with no `Origin`, `Referer` or `Sec-Fetch-*` is a non-browser client (the frontend server's own calls, scripts) and passes — CSRF needs a victim's browser, which always sends `Origin` on unsafe requests. The `/api` rewrite forwards the browser's own `Origin`/`Sec-Fetch-*`. Exempt: `/api/internal/*` (bearer tokens) and `/api/email/unsubscribe` (signed token). Requests without a session cookie are not checked. The session BFF keeps its own same-origin check (#190).

---

## 2. Authorization

### 2.1 Auth Guards

**File:** `backend/services/auth_guard.py`

Three building blocks gate every authenticated route:

- **`get_session_user_id(request)`** — verifies the HMAC token and returns the `user_id`; raises `401` on missing/invalid/expired tokens.
- **`require_self(user_id, request)`** — confirms the session user matches the target resource owner; raises `403 "Forbidden: not your account"` otherwise.
- **`require_admin(request)`** — joins `user_roles` to `roles` and checks for the `admin` slug; raises `403 "Admin access required"` otherwise. Step-up (with the `admin_passkeys` flag on, a passkey check instead: §2.1.1): the session must also have been issued within `ADMIN_REAUTH_WINDOW_SECONDS` (3 days), else `401` with `detail.code = "reauth_required"` and the admin console asks for a fresh Google sign-in. **`require_admin_recent(request)`** applies the stricter `ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS` (30 min) to account wipe/seed/copy, role assign/revoke and role delete, email broadcasts, feature-flag changes, every change to who can use the platform (removing a user's access, allowlist approve / approve-bulk / revoke, and LLM budget set/delete), and the learning loop's check-item retire and holding audit verdicts (`wrong`/`ambiguous`).
- **`require_role(role_slug)`** — generic factory that returns a checker for any role.

Errors are surfaced as standard FastAPI `HTTPException` with deterministic status codes (`401` unauthenticated, `403` authorized-but-forbidden).

#### 2.1.1 Admin passkeys (second factor)

**Files:** `backend/services/admin_passkeys/`, `backend/routes/auth_passkeys.py`, `backend/routes/admin_passkeys.py`, migration `20261211111855_admin_passkeys.sql`; runbook `docs/ops/admin-passkeys.md`.

Admins sign in only with Google, so without passkeys a stolen Google account is a stolen admin. Passkeys (WebAuthn, via Duo Labs' `py_webauthn`) add a factor the Google account cannot supply.

- **Flag.** `admin_passkeys` (global, seeded `off`, resolved through `last_known_flag_on` so a flag-store outage keeps it on; kill switch `SAPLING_FLAG_ADMIN_PASSKEYS=off`). Off: the Google step-up above, unchanged. On: `require_admin` needs a passkey check within `ADMIN_PASSKEY_WINDOW_SECONDS` (7 days) and `require_admin_recent` one within `ADMIN_DESTRUCTIVE_REAUTH_WINDOW_SECONDS` (30 min); the Google window no longer applies to admin routes. An admin with no passkey gets `401 passkey_setup_required`; a missing or stale check gets `401 passkey_required` with `max_session_age_seconds`. Neither tears the session down; the admin banner runs the ceremony in place.
- **Ceremonies.** User verification is **required** (fingerprint, face or device PIN, never a bare touch); attestation is not requested. Challenges are 32 random bytes stored in `admin_passkey_challenges` for 180 s and consumed by a `DELETE … RETURNING`, so each answers exactly once across replicas. Answers are accepted only for the relying party `WEBAUTHN_RP_ID` (default: `FRONTEND_URL`'s host) and only from an origin this backend already trusts (the CORS list plus `FRONTEND_URL`) on that domain. Sign counts are stored and checked. Ceremony endpoints are rate limited (30 per admin per 10 min).
- **Enrolment rule.** The *first* passkey needs a Google sign-in within 30 min (`reauth_required` otherwise). Every later passkey, and removing one, needs a *passkey* check within 30 min — so a stolen Google account cannot add its own passkey to an admin who already has one. Registration itself counts as a passkey check.
- **Proof cookie.** A successful check sets `__Host-sapling_admin_passkey` (plain `sapling_admin_passkey` over http): `HttpOnly`, `Secure` on https, `SameSite=Strict`, `Path=/`, max-age 7 days. It is HMAC-signed with its own key derived from `SESSION_SECRET` (label `sapling-admin-passkey-proof-v1`), so it never verifies as a session nor a session as it, and names the admin and the passkey used. It grants nothing alone: the request still needs a live admin session for the same user.
- **Revocation.** A proof stops counting when its passkey is removed, when the admin signs out (it must post-date `users.sessions_valid_after`), when it ages past the window, or for any other user's session.
- **Storage.** `admin_passkeys` holds the credential id, COSE public key, sign count, transports and the admin's label — nothing secret (the private key never leaves the authenticator), so nothing is encrypted. Both tables are service-only (RLS on, no policy). The admin wipe keeps them, the purge deletes them, the account bundle never carries them (a passkey is bound to its environment's relying party).
- **Recovery.** Another admin removes a lost device's passkeys in Admin → Passkeys (a destructive action: 30-min passkey check, audited `passkey.reset`); with no admin able to get in, `python -m scripts.admin_passkeys reset --user-id … --yes` from `backend/` (audited as `ops:script`). The admin then adds a new passkey after a fresh Google sign-in — the bootstrap path, which is also what a newly granted admin uses.
- **Relying-party caveat.** A passkey works only on `WEBAUTHN_RP_ID` and its subdomains. Hosts outside it (Worker preview URLs, `127.0.0.1`) cannot run a ceremony, so with the flag on the admin console is unusable there. A passkey registered on production never answers staging.
- **Audit.** `passkey.register`, `passkey.remove` and `passkey.reset` rows in `admin_audit_log` (ids only).

### 2.2 Roles Schema

**File:** `backend/db/migration_roles.sql`

```
roles(id, slug UNIQUE, name, color, icon, description,
      is_staff_assigned, is_earnable, display_priority)
user_roles(user_id, role_id, granted_at, granted_by)
```

Seeded slugs: `admin`, `moderator`, `verified`, `vip`, `early-adopter`. `user_roles` is indexed on `user_id` for fast guard lookups.

### 2.3 Admin Surface

**File:** `backend/routes/admin.py`

Every admin route declares `require_admin(request)` as a dependency. Coverage today:

- **Roles:** list / create / update / delete; assign / revoke per user.
- **Achievements:** list / create / update / delete; manual grant; trigger creation.
- **Cosmetics:** list / create / update / delete (avatar frames, banners, name colors, titles).
- **Users:** list (with decrypted names/emails for review); `PATCH /users/{user_id}/approve`.

### 2.4 Approval Gate

**Files:** `backend/db/migration_add_is_approved.sql`, `backend/routes/auth.py`, `frontend/src/middleware.ts`

New users are created with `users.is_approved = false`. The gate is enforced in two places:

1. **Backend OAuth callback.** If `is_approved` is false the user is redirected to `${FRONTEND_URL}/pending` instead of receiving a session token (`auth.py` ~lines 235–236).
2. **Frontend middleware.** Even if a token is present, `middleware.ts` calls `/api/auth/me` for every protected route and redirects to `/pending` when `data.is_approved !== true` (`middleware.ts:58`).

Promotion happens via `PATCH /api/admin/users/{user_id}/approve`, which only admins can call.

### 2.5 Cross-Tenant Isolation

User-owned resources are gated either by `require_self()` or by explicit `user_id` filters on every Supabase query. Sampled enforcement:

- **`routes/documents.py`** — `require_self()` on read/upload; deletes filter `id eq <id> AND user_id eq <user>`.
- **`routes/flashcards.py`** — `require_self()` on list/import/commit; deletes scoped on `user_id`.
- **`routes/gradebook.py`** — `_user_owns_course()`, `_user_owns_category()`, `_user_owns_assignment()` helpers gate every write.
- **`routes/calendar.py`** — `require_self(user_id, request)` on every endpoint.
- **`routes/social.py`** — room membership is verified via `room_id eq <id> AND user_id eq <viewer>` before exposing chat or member graphs.

### 2.6 Frontend Route Guard

**File:** `frontend/src/middleware.ts`

A Next.js middleware enforces auth + approval before any of the 12 protected paths render:

```
/dashboard, /learn, /study, /tree, /library, /calendar,
/social, /settings, /achievements, /admin,
/gradebook, /course-planner
```

For each request it (1) reads the session cookie (`__Host-sapling_session`; `lib/sessionCookie.ts`), (2) verifies the HMAC locally via `verifySession`, (3) calls the backend `/api/auth/me` with a 3-second `AbortController` timeout, and (4) checks `is_approved`. Any failure redirects to Google sign-in or `/pending`. `NEXT_PUBLIC_LOCAL_MODE=true` bypasses the middleware for local development only.

---

## 3. Encryption at Rest

*Re-checked against the code on **2026-12-29** (#561).* `backend/services/encryption.py::ENCRYPTED_COLUMNS` is the authoritative list of encrypted columns; this section is a reading of that registry and of the migrations that declare the columns. Per-table detail — including the plaintext columns that sit beside encrypted ones, and who reads each table — is in [`docs/security/data-inventory.md`](docs/security/data-inventory.md).

### 3.1 Primitive

**File:** `backend/services/encryption.py`

- **Cipher:** AES-256-GCM via `cryptography.hazmat.primitives.ciphers.aead.AESGCM`. One key for the whole database.
- **Key:** 32 bytes loaded from `ENCRYPTION_KEY` at module import (`_load_key`). It must be exactly 64 hex characters; any other shape raises `RuntimeError` at import, so the process does not start.
- **Nonce:** 12 random bytes from `os.urandom()` per seal, never reused. One consequence is load-bearing: the same plaintext seals to different bytes every time, so an encrypted column can never be a lookup key, a `UNIQUE` target or a dedupe key (ADR 0026, and the content-addressed chunk ids in ADR 0025).
- **Two envelopes** (`docs/security/encryption-aad-plan.md`, finding M13):

  | Version | Stored form | Associated data |
  |---|---|---|
  | v1 (legacy) | `base64(nonce ‖ ciphertext ‖ tag)` | none |
  | v2 | `enc2:<kid>:base64(nonce ‖ ciphertext ‖ tag)` | `sapling/enc/v2\|<table>\|<column>\|<row key>` |

  The 16-byte GCM tag is inside the blob either way, so any bit-flip fails decryption. The base64 alphabet has no `:`, so the `enc2:` prefix alone decides which reader runs.
- **Per-cell binding (v2).** The AAD is not stored: writer and reader each rebuild it from the row they touch, through `encryption.bind(table, column, row)` and the registry. A v2 value therefore opens **only in the cell it was written for** — moved to another row or column, or read without a binding, it fails authentication. `decrypt`/`decrypt_json` raise `BindingMismatch`; the soft helpers return `None`. The raw value is never returned and never logged.
- **Refusal signal.** Every refusal is counted in process (`encryption.security_counts()`) and logged as a content-free `encryption.binding_mismatch` / `encryption.legacy_refused` system event carrying table, column, reason and envelope version only — no user id, no value. A row key that is itself personal data (`newsletter_emails`, which binds to the email address) is logged as a truncated SHA-256 fingerprint.
- **Key ids.** The envelope carries a `kid`; the only key id is `0` = `ENCRYPTION_KEY`, and an unknown kid is a hard failure. There is no keyring and no online key rotation (see §3.4).

**State of the v2 rollout, stated plainly.** Every seal and open in the code passes a binding, and the readers that open v2 shipped together with the writers that produce it, but *writing* v2 is a process-wide setting, `ENCRYPTION_WRITE_V2`, which **defaults to off**. The local E2E and security-range stacks turn it on (`scripts/e2e-up.sh`); production has not, and the per-environment rollout steps are still the open plan in `docs/security/encryption-aad-plan.md` ("Rollout (as built)"). So today's production column values are v1: authenticated and unreadable without the key, but **not bound to their cell**, and `ENCRYPTION_LEGACY_READS` is still `allow`, which means a plaintext value written directly into an encrypted column would still be served (the fifth row of that plan's attack table). Nothing in this document should be read as claiming otherwise.

### 3.2 Helpers and settings

Every seal and open passes `bind=encryption.bind(table, column, row)`; `bind` refuses a `(table, column)` pair the registry does not list (`UnknownColumn`) and a row key it cannot complete (`MissingRowKey`), so a writer and a reader cannot disagree about which columns make up the key. `backend/tests/test_encryption_aad_inventory.py` fails the build on an unbound call site outside its reviewed allowlist (offline tools only).

| Helper                 | Purpose                                                                                     |
|------------------------|---------------------------------------------------------------------------------------------|
| `encrypt` / `decrypt`  | String round trip. `decrypt` raises on tamper, wrong key, or a value refused by the binding. |
| `encrypt_bytes` / `decrypt_bytes` | Binary payloads (an uploaded original) that `encrypt` would base64 twice. Strict: no plaintext fallback. |
| `encrypt_if_present`   | `None` passes through; anything else is stringified and sealed.                              |
| `decrypt_if_present`   | Returns `None` for a value the binding refuses; falls back to the raw value (with a WARNING) only for a non-encryption error, which is what lets a partially backfilled column keep serving. |
| `decrypt_numeric`      | As above, then `float`. Native numerics pass through while legacy reads are allowed.         |
| `encrypt_json` / `decrypt_json` | Compact JSON, then seal / open. `decrypt_json` re-raises an encryption refusal rather than falling back. |
| `decrypt_json_column`  | Read guard for a JSON column that may still hold legacy JSONB (`dict`/`list`) rather than ciphertext. |

Three settings control the format. They are environment variables rather than feature flags on purpose — every encrypt and decrypt reads them synchronously (async handlers, offline scripts, the boot key check), and the ciphertext format must not vary per student:

| Variable | Default | Effect |
|---|---|---|
| `ENCRYPTION_WRITE_V2` | `off` | On: bound writes seal v2. Turned on per environment only once every instance runs the v2 readers; rollback is turning it off, since the readers keep opening v2. |
| `ENCRYPTION_LEGACY_READS` | `allow` | `refuse`: a bound read of anything without the `enc2:` prefix (v1, plaintext, a legacy JSONB value, a bare number) is refused like a mismatch. Any value other than `allow` is read as `refuse`. |
| `ENCRYPTION_STRICT_TABLES` | empty | Comma list of tables that refuse legacy values while the global setting is still `allow` — the one-table-at-a-time step before flipping it. |

`refuse` is only safe once `python -m db.backfill_encryption_aad` exits 0 for that table (§3.5).

### 3.3 Encrypted columns

77 columns across 35 tables, as registered in `ENCRYPTED_COLUMNS` (`backend/tests/test_security_doc_encryption.py` fails when this table and the registry differ). "Row key" is what the v2 binding names; it is the primary key unless a reason is given.

| Table | Encrypted column(s) | Row key | Notes |
|---|---|---|---|
| `users` | `email` | `id` | The account's email address. |
| `user_profiles` | `name`, `first_name`, `last_name`, `bio`, `location`, `school_name` | `user_id` | The first five moved off `users` in the 0024 identity split; `school_name` is a school the student typed because it is not listed; read through `services/profiles.py`. |
| `oauth_tokens` | `access_token`, `refresh_token` | `user_id` | Google OAuth tokens. |
| `gradescope_credentials` | `email_encrypted`, `password_encrypted`, `cookies_encrypted` | `user_id` | Gradescope session cookies, plus the email/password of legacy rows still being retired. |
| `newsletter_emails` | `first_name` | `email` | Upserted on the plaintext email (ADR 0026), which is the stable identity the name belongs to. |
| `messages` | `content` | `session_id` | Tutoring chat. Bound to the session, not the row: `materialize_tutor_session` copies the pending greeting in by SQL, so the row id is unknown at seal time. Stops cross-user and cross-session moves, not reordering inside one session. |
| `messages` | `activity_json` | `id` | The tutor's activity trail of one reply. Bound to the row, unlike `content`: `save_message` mints the id first. |
| `tutor_pending_sessions` | `assistant_reply` | `session_id` | Sealed *as* `messages.content`, because materialisation copies it unchanged. |
| `room_messages` | `text` | `id` | Study-room chat. |
| `sessions` | `summary_json`, `close_json`, `loop_brief` | `id` | Tutoring session summary, the learning loop's session close, and its learner brief. |
| `documents` | `summary`, `concept_notes`, `extracted_text` | `id` | `extracted_text` is the full OCR/extraction text of an upload (migration 0030). |
| `notes` | `title`, `body`, `last_summary` | `id` | Notetaker content. |
| `document_notes` | `title`, `content`, `earlier_versions` | `document_id` | A Library document's notes, and the versions that a rewrite or a finalize replaced. One row per document, so the document's id is the key. |
| `clov_chats` | `title`, `turns` | `id` | A student's chats with Clov in the Library: the title and every message. |
| `course_chunks` | `chunk_text` | `id` | The RAG chunk store (ADR 0025 / #484), uniform across document *and* catalog rows. Ids are content hashes over the plaintext, and sealing happens after the embedding pass. |
| `topic_checklists` | `content` | `enrollment_id` | The material-derived topic outline. |
| `assignments` | `notes`, `points_possible`, `points_earned` | `id` | Gradebook; the points columns carry numeric semantics and are read with `decrypt_numeric`. Calendar sync writes through the same columns. |
| `feedback` | `comment`, `topic` | `id` | Free-text user input (#520). |
| `issue_reports` | `topic`, `description`, `details` | `id` | Bug reports (#520); `details` holds the structured fields of a report sent through the MCP tool. |
| `quiz_attempts` | `questions_json`, `answers_json` | `id` | The quiz payload and the student's answers (#521). |
| `quiz_context` | `context_json` | `user_id`, `concept_node_id` | Upserted on that natural key; its id is never sent. |
| `quiz_responses` | `answer_text` | `attempt_id`, `question_index` | Written quiz answers; one row per question of an attempt. |
| `quiz_v2_sessions` | `plan_json`, `draft_json`, `title` | `id` | Quiz v2: the generation plan, the unsent draft and the quiz title. |
| `quiz_v2_items` | `payload_json`, `key_json`, `hints_json` | `id` | The question, its answer key and its hints. The key is a separate column so a read that serves an unanswered item cannot carry it. |
| `quiz_v2_item_responses` | `answer_json`, `feedback_json` | `id` | The student's answer and the feedback on it. |
| `quiz_v2_blueprints` | `stem_summary` | `id` | A summary of the student's own exam question. |
| `flashcards` | `front`, `back` | `id` | Derived study content (#518). |
| `study_guides` | `content`, `previous_content`, `answers` | `id` | Derived study content (#518); the request path reads and writes them only through `services/study_guides/store.py`. |
| `tutor_artifacts` | `title`, `topic`, `content` | `id` | The Tutor's lesson artifacts. |
| `plans` | `note` | `id` | The student's note to the tutor on a plan. |
| `room_summaries` | `summary` | `room_id` | Derived room summary (#518). |
| `check_items` | `prompt`, `reference_answer`, `final_answer`, `rubric_json`, `common_wrong_json`, `options_json`, `correct_option`, `canonical_answer`, `surface_context` | `id` | Learning-loop check questions and their answer keys (course content, not one student's). |
| `misconceptions` | `evidence_text` | `user_id`, `node_id`, `wrong_key` | The student's answer a misconception was recorded from. Natural key, because the upsert keeps an existing row's id. |
| `learning_prequestions` | `guess_json` | `user_id`, `session_id`, `node_id` | The student's guess before a lesson; the id is a database default, so the natural key is used. |
| `learning_self_explanations` | `reply_text` | `id` | The student's self-explanation. |
| `encryption_key_check` | `canary` | `id` | Not data: the boot key check (§3.4). Kept as v1 on purpose and never backfilled. |

Sealed and bound the same way, but not registered columns:

- **Values inside `sessions.loop_state`**, which is otherwise plaintext JSONB: the student's goal text (`goal.text_encrypted`), a saved grade (`grade_checkpoint`) and the reasoning typed before an answer (`reasoning_encrypted`). `NESTED_CIPHERTEXTS` in `encryption.py` lists them.
- **Uploaded originals** (`services/documents/originals.py`, #1087), where an object store is configured. The object is sealed with `encrypt_bytes` under its whole storage key and is always v2, whatever `ENCRYPTION_WRITE_V2` says.
- **The pending sign-up link's claims** (`services/auth/pending.py`), under the pseudo-table `auth_pending_token`, so the email claim cannot be swapped for the name claim.

**Deliberately not encrypted.** Under-claiming is the safe direction, so these are named rather than implied:

- **`newsletter_emails.email`** (ADR 0026). The table doubles as the beta allowlist: a `UNIQUE` constraint, a lookup index and two upserts key on the address, and AES-GCM's per-call nonce breaks value equality. Its `first_name` is encrypted.
- **`course_chunks.embedding`** (ADR 0025). pgvector must compute distance over it. An embedding is a lossy but real representation of its source text, and embedding inversion recovers substantial content, so encrypting `chunk_text` is defense in depth and **not** chunk confidentiality. This is the largest residual exposure in this section.
- **Scalar and structural columns beside encrypted payloads**, kept plaintext so the app can filter, sort, count and cache: quiz `score`/`total`/`difficulty`/`completed_at` and the non-text columns of `quiz_responses`; `assignments.title`/`due_date`; `room_summaries.member_hash` (the cache key); `documents.file_name`; `sessions.topic`/`name`; `notes.tags`; `flashcards.topic`; `graph_nodes.concept_name`; and `room_messages.user_name`, which duplicates a display name that *is* encrypted on `user_profiles`. `docs/security/data-inventory.md` §"Plaintext personal fields beside encrypted twins" is the full list.
- **Supabase Storage objects** — avatars, chat images, issue screenshots, résumés — are not application-encrypted. The `avatars` bucket is public.
- **Telemetry.** `events` and `llm_usage` hold ids, counts, enums, model/token/cost; raw content reaches them only as a 16-hex `content_fp` fingerprint (`services/events_service.py`). PostHog receives the same content-free shapes (ADR 0028).
- **Storage-layer encryption is Supabase's, not ours.** Disk-level encryption at the provider does not protect against a credential compromise, which is the threat column encryption is for.

### 3.4 Key management

- `ENCRYPTION_KEY` is required: unset or malformed, the process raises at import (§3.1). Each environment has its own key; see §4 for where it is set and `docs/security/incident-response.md` §4 for rotation.
- **A backend boots only with the key its database was written under.** `backend/services/encryption_canary.py::verify_encryption_key` runs first in the lifespan: it opens the one-row `encryption_key_check` canary (seeded by the first boot against an empty table) and raises if the key cannot open it, so the process never serves a request. This exists because the read helpers fail soft — on 2026-10-21 a laptop pointed at production's `SUPABASE_URL` with its own key re-encrypted one account's email, name and OAuth tokens on a single sign-in. Only a definite mismatch is fatal; a missing table, an unreachable database or an empty read warn and continue.
- **Scripts that write are stricter than the server.** `require_key_for_write` / `abort_unless_key_verified` abort a backfill, seeder or catalog ingest unless the canary positively opens, because a backfill treats anything it cannot decrypt as plaintext and would double-encrypt a whole environment under the wrong key. Only seeders building a fresh database may seed an empty canary.
- **Rotation is a re-encryption, not a key swap.** There is no keyring, no `ENCRYPTION_KEYS`, and no online rotation: rotating means re-encrypting every column in §3.3 under the new key and then deleting the canary row so the next boot re-seeds it. The key lives in an environment variable; a KMS is an open decision, not a control that exists.

### 3.5 Migrations and backfills

- Encrypted columns are declared `TEXT` by the migration that creates them, because base64 does not fit a `NUMERIC` or a `JSONB`. Most are marked `🔒` in the migration source (`0021_gradebook.sql`, `0024_identity_split.sql`, `0025_study_integrity.sql`, `0027_gradescope.sql`, `20261023212748_newsletter_first_name.sql`, `20261109024225_tutor_pending_sessions.sql`, `20261112094239_study_guides_durable.sql`); `documents.extracted_text` (`0030_documents_extracted_text.sql`) and `course_chunks.chunk_text` carry no marker, and the registry is what settles it.
- **`backend/db/backfill_encryption.py`** seals legacy plaintext in place: for each candidate row it tries to decrypt and encrypts only on failure, writes only under `--apply`, supports `--table`, and is idempotent.
- **`backend/db/backfill_encryption_aad.py`** re-seals v1 values as v2 bound to their cell. Its write is a compare-and-swap through the `encryption_aad_swap` SQL function (migration `20261116162200`), conditional on an md5 of the value it read, because a PostgREST equality filter cannot carry a multi-megabyte `documents.extracted_text` or a JSONB column holding a JSON string. The dry run is read-only, also opens every v2 value under its binding, and exits 0 only when nothing but v2-in-place remains — which is the gate for `ENCRYPTION_LEGACY_READS=refuse`.
- **`backend/scripts/backfill_encrypt_chunk_text.py`** is the one-time ADR 0025 / #484 backfill for `course_chunks.chunk_text`. It must run *after* the code is deployed, never before: backfilling under old code would serve base64 into tutor and quiz prompts.

### 3.6 AI prompt boundary

Decryption happens at the read boundary of the service that owns the table, so a prompt builder is handed plaintext and never ciphertext: `services/profiles.py` (names), `services/documents_read.py` and `services/documents/library.py` (summaries, concept notes, extracted text), `services/notes_service.py`, `services/flashcards/`, `services/study_guides/store.py`, `services/gradebook/enrollments.py` (`decrypt_numeric`), `services/rag_service.py::retrieve_chunks_detailed` and `services/tutor/course.py::_get_catalog_chunk` (retrieved chunks, decrypted once so every consumer downstream is unchanged). All model calls go through the Pydantic AI agents in `backend/agents/` (ADR 0030); there is no other LLM seam, so there is one place where decrypted text can reach a provider.

The guard against a new call site reading ciphertext is not a grep of `routes/`: it is `tests/test_encryption_aad_inventory.py` (no unbound seal or open) plus the `ciphertext` E2E oracle (§3.7).

### 3.7 Tests and lanes

- `backend/tests/test_encryption.py` — round trips (ASCII, Unicode, long and empty strings), the JSON and numeric helpers, the `*_if_present` fallback path, nonce randomness, tamper detection.
- `backend/tests/test_encryption_aad.py`, `test_encryption_aad_inventory.py`, `test_encryption_json_column.py` — the binding: a v2 value fails under another table, column or row key and without a binding; soft helpers return `None` rather than ciphertext; no unbound call site outside the allowlist.
- `backend/tests/test_encryption_canary.py` — the boot check and the stricter script guard.
- `backend/tests/test_chunk_text_encryption.py` (+ `tests/integration/test_chunk_text_encryption_db.py`) — `chunk_text` is stored as ciphertext, the embedding is computed from the **plaintext**, ids stay plaintext content hashes, and the catalog and dedupe read paths decrypt before comparing.
- `backend/tests/test_backfill_encryption.py`, `test_backfill_encryption_aad.py`, `test_assignment_notes_encryption.py`.
- The `ciphertext` E2E oracle (`cd backend && python -m e2e_oracles`) samples every registered column, opens each value under its own row's binding, and reports a moved value or a legacy v1 value as a finding. Its manifest is derived from `ENCRYPTED_COLUMNS`, less the one exclusion named with its reason in `e2e_oracles/gather.py::CIPHERTEXT_EXCLUDED` (`encryption_key_check.canary`, deliberately v1).

---

## 4. Secrets and Configuration

**Files:** `backend/config.py`, `backend/.env.example`, `backend/services/encryption.py`, `backend/db/user_jwt.py`, `backend/services/typesafe_client.py`, `backend/main.py`, `frontend/wrangler.toml`, `frontend/.env.example`

*Verified against the code on 2026-11-14.* `.env`, `.env.local`, and other secret files are gitignored. Backend secrets are Railway service variables on the API service; frontend secrets are Cloudflare Worker secrets or Workers Builds build variables. Where each one is set, its blast radius and how to rotate it: [`docs/security/incident-response.md` §4](docs/security/incident-response.md#4-key-and-secret-rotation).

**Secrets** (names exactly as the code reads them):

| Variable                          | Surface  | Purpose                                                          |
|-----------------------------------|----------|------------------------------------------------------------------|
| `SUPABASE_SERVICE_KEY`            | backend  | RLS-bypass service role key for PostgREST and Storage. Never exposed to the browser. Required at startup. |
| `SUPABASE_JWT_SIGNING_KEY`        | backend  | One JWK that signs backend-minted student JWTs (`db_user_scope`) and the browser Realtime token (`db/user_jwt.py`). Optional; unset, those paths answer 503 / fail closed. |
| `SUPABASE_ANON_KEY`               | backend  | The project's anon/publishable key, sent as `apikey` on user-scoped requests. Public by design. |
| `SUPABASE_DB_URL`                 | backend (ops) | Postgres URI (password inside) for the migration runner and `make backup-db`; unused by the app runtime. |
| `STAGING_SUPABASE_DB_URL`         | ops / CI | Staging's Postgres URI, read by the promotion runner (also a GitHub Actions secret). |
| `ENCRYPTION_KEY`                  | backend  | 64-hex-char (32-byte) AES-256-GCM key for column encryption. Required. |
| `SESSION_SECRET`                  | both     | HMAC-SHA256 secret (≥32 bytes) for session tokens, OAuth state, `/pending` tokens and email recipient hashes / unsubscribe tokens. Backend and frontend values must be equal. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | backend | Google OAuth client (sign-in and Calendar). |
| `ANTHROPIC_API_KEY`               | backend  | Claude, the provider for every agent (ADR 0030). Required at startup. |
| `GEMINI_API_KEY`                  | backend  | Gemini embeddings for RAG, and any slot pointed at a `gemini-*` model. Required at startup. |
| `RESEND_API_KEY`                  | backend  | Resend email sending; unset = nothing is sent (sends recorded `skipped`). |
| `POSTHOG_PROJECT_TOKEN`           | backend  | PostHog ingestion key (public by PostHog's design); unset = no PostHog client. |
| `POSTHOG_PERSONAL_API_KEY` (+ `POSTHOG_PROJECT_ID`) | backend | PostHog personal key with `person:write`, used only to erase a deleted account's PostHog person. |
| `LOGFIRE_TOKEN`                   | backend  | Logfire write token; unset = no trace egress. |
| `CANOPY_METRICS_TOKEN`            | backend  | Bearer token for `GET /api/internal/metrics` (Canopy dashboard); unset = route 404s; set but under 32 bytes = boot refused (`openssl rand -hex 32`). |
| `ACCOUNT_SYNC_PEER_TOKEN` / `ACCOUNT_SYNC_INBOUND_TOKEN` | backend | Cross-environment admin account copy: the token sent to the peer / the token accepted from it. The inbound token grants read and overwrite of any account's study data; unset = routes 404; set but under 32 bytes = boot refused. It also keys an HMAC signature on every request (method, path + query, timestamp ±300 s, body hash), so a captured request cannot be replayed or re-aimed. Production refuses inbound imports (403); data reaches prod only by prod's own pull. |
| `TYPESAFE_API_KEY`                | backend  | TypeSafe Jev decision model: the learning system's decisions (`agents/_jev.py`, `services/learning_decisions.py`) in real model mode, and the typed decision seam's `jev` backend (`services/typesafe_client.py`) when a caller names it. |
| `RECOST_API_KEY`                  | backend  | Optional Recost API-cost telemetry middleware (`main.py`). |
| `REDIS_URL`                       | backend  | Optional cross-worker OCR/extraction cache; may embed a password. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`   | frontend | Browser-safe key used only for Realtime room subscriptions. |
| `NEXT_PUBLIC_POSTHOG_KEY`         | frontend | PostHog project key (public), inlined at build time; unset = analytics off. |

**Non-secret configuration** that still matters for security:

| Variable                          | Surface  | Purpose                                                          |
|-----------------------------------|----------|------------------------------------------------------------------|
| `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` | backend / frontend | Project base URL. |
| `APP_ENV`                         | backend  | Defaults to `production` (strict). `local`/`development`/`dev`/`test` relax the `SESSION_SECRET` check; `/api/auth/test-login` exists only under `local`/`test`. |
| `GOOGLE_AUTH_REDIRECT_URI` | backend | Pinned sign-in OAuth callback URL. The Calendar callback is derived as `<FRONTEND_URL>/api/calendar/callback` (`config.GOOGLE_CALENDAR_REDIRECT_URI`). |
| `FRONTEND_URL`                    | backend  | The CORS origin and OAuth redirect target. |
| `DEPLOY_ENV`                      | frontend | Derives the backend origin (and the legacy cookie domain the session route deletes). `COOKIE_DOMAIN` is no longer used: the session cookie is host-only (§1.3). |
| `SAPLING_FLAG_<KEY>`              | backend  | Per-process feature-flag override that beats every stored rule; the incident kill switch. |
| `OCR_ENGINE`, `GOT_OCR_ENABLED`   | backend  | OCR backend selection. |

`ENCRYPTION_KEY` is validated when `services/encryption.py` is imported (missing, non-hex or wrong-length values raise). `validate_config()` runs at the start of the API lifespan, before any request is served, and refuses to boot without `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, and, outside local `APP_ENV`s, a `SESSION_SECRET` of at least 32 bytes. The encryption-key canary (`services/encryption_canary.py`) then refuses to boot with a key that cannot open the database's `encryption_key_check` row.

### Supabase key split

- **Backend (`backend/db/connection.py`, `backend/services/storage_service.py`)** uses the **service role key**, which bypasses RLS. All persistent writes flow through the backend.
- **Frontend (`frontend/src/lib/supabase.ts`)** uses the **anon key** and only for Supabase Realtime subscriptions in `Social.tsx`:
  - `room:${roomId}` channel — `postgres_changes` on `room_messages` / `room_reactions`, filtered by `room_id`.
  - `presence:${roomId}` channel — typing presence.
- Room writes still flow through the backend (which checks membership before insert), so the anon key alone cannot post into a room a user has not joined.

---

## 5. Transport, CORS, and Deployment

- **TLS.** The frontend runs on Cloudflare Workers via `@opennextjs/cloudflare` (`wrangler.toml`); TLS is terminated at the edge for `*.saplinglearn.com` and `api.saplinglearn.com`.
- **CORS** (`backend/main.py`):
  ```python
  CORSMiddleware(
      allow_origins=[FRONTEND_URL, "http://localhost:3000"],
      allow_credentials=True,
      allow_methods=["*"], allow_headers=["*"],
  )
  ```
  Only the configured frontend origin and localhost for development are permitted. `allow_credentials=True` is required because the session cookie is sent cross-origin from the app to the API.
- **No wildcard origins.** Production never sets `*` because credentials would be refused by the browser anyway.

---

## 6. File Uploads and OCR

### 6.1 Documents (`backend/routes/documents.py`)

- **Allowed types:** `.pdf`, `.docx`, `.pptx`, `.xlsx`. Both extension and MIME type are validated.
- **Max size:** 15 MB.
- **No raw file persistence.** Files are extracted in-memory; only the metadata (name, category) and AI-generated summary/concept_notes (encrypted) are written to Supabase.
- **Prompt sizing.** Extracted text is truncated to 12,000 characters before being passed to Gemini.

### 6.2 Avatars and Cosmetics (`backend/services/storage_service.py`)

- **Allowed MIME types:** `image/jpeg`, `image/png`, `image/webp`, `image/gif`.
- **Max size:** 5 MB.
- **Storage:** Supabase Storage bucket `avatars` with paths `avatars/{user_id}/avatar.{ext}` and `cosmetics/{cosmetic_id}.{ext}`. Uploads use the service key with `x-upsert: true`; reads are public via signed-bucket URL.

### 6.3 OCR Backends (`backend/services/extraction_backends/`)

A thin router (`extraction_service.py`) selects a backend by `OCR_ENGINE`:

- **`docling`** (default) — layout-aware markdown extraction.
- **`auto`** — Docling, with GOT-OCR 2.0 fallback for low-density / math pages, only when `GOT_OCR_ENABLED=true`. GOT-OCR loads a Hugging Face model with `trust_remote_code=True`, so it stays disabled in production by default and the model path should be pinned to a known revision when enabled.
- **`tesseract`** — legacy fallback.

All backends are lazy-imported to keep cold start sub-second. Failures degrade Docling → GOT-OCR → Tesseract before raising `RuntimeError`, which `routes/extract.py` surfaces as `503`.

---

## 7. Logging

*Verified against the code on 2026-11-14.*

`RequestIDMiddleware` (`backend/services/request_context.py`, installed in `backend/main.py`) emits one line per request with the request id, method, URL **path** (never the full URL, so no query string), status and duration. It does **not** log request or response bodies, emails, names, tokens, or any decrypted column. Errors include the exception class name and traceback only; error responses carry the request id (`X-Request-ID`) for correlation. The uvicorn access log drops query strings too, so a token passed as `?auth_token=` never reaches process logs.

**Logfire** (`LOGFIRE_TOKEN`; unset = no egress) receives FastAPI request traces and Pydantic AI agent spans, scrubbed before they leave the process (`backend/services/observability/logfire_scrubber.py`, wired in `backend/main.py`):

- Agents are instrumented with `include_content=False`, so prompts, model output, system instructions and tool-call arguments/results are not captured at all; any other content attribute the scrubber is routed is replaced whole by `[redacted, type:…, length:…, sha256:…]`: a length and a content fingerprint, never the content.
- URL query strings are stripped from span attributes (a span processor plus the FastAPI request hook).
- Parsed endpoint arguments (request bodies, query/path params) are never recorded on request spans (`_drop_request_arguments` in `main.py`).
- Logfire's default patterns (`password`, `secret`, `api key`, …) still redact matching attributes outright.

The in-house `events` table holds ids, counts and enums only; free text that must be correlatable is stored as a fingerprint (`backend/services/events_service.py`).

Encryption helpers log a structured warning when `decrypt_if_present` falls back to a raw value; that's the operator signal that legacy plaintext is still being read on a column and the backfill should be re-run.

---

## 8. Dependency Surface

*Verified against the repo on 2026-11-14.*

**What pins dependencies today**

- **Backend lock with hashes.** `backend/requirements.lock` is `requirements.txt` compiled by `uv pip compile --generate-hashes` (every package pinned with sha256 hashes). CI installs it with `pip install --require-hashes -r requirements.lock` (`.github/workflows/ci.yml`), so a tampered or substituted wheel fails the install.
- **Image follows the lock.** The Docker image cannot use `--require-hashes` (the OCR stack in `requirements-worker.txt` is outside the lock, and torch comes from the CPU wheel index), so `backend/scripts/lock_constraints.py` turns the lock into a constraints file and `verify`s the installed set against it (`backend/Dockerfile`, #694). Every locked package resolves to its locked version; the OCR stack's own transitive dependencies (numpy, scipy, huggingface-hub, …) still float.
- **Frontend lock.** `frontend/package-lock.json`, installed with `npm ci` in CI on a pinned npm (10.9.x, enforced by `engine-strict` in `frontend/.npmrc`); `npm run check:lockfile` guards the lockfile format.

**What audits them:** the `Security` workflow (`.github/workflows/security.yml`) runs `pip-audit` over `backend/requirements.lock` and `npm audit --omit=dev --audit-level=high` over the frontend's production dependencies on every PR, every push to `main` and weekly, in the same job as the gitleaks secret scan; `.github/dependabot.yml` proposes monthly dependency updates.

Security-relevant packages currently in use:

**Backend (`backend/requirements.txt`, `backend/requirements-worker.txt`)**
- `cryptography>=50.0.2,<51` — AES-GCM primitive.
- `fastapi`, `uvicorn[standard]` — web framework (exact pins in `requirements.txt`).
- `google-auth-oauthlib`, `google-api-python-client` — OAuth flow and Calendar.
- `pydantic-ai-slim[google,anthropic]>=1.107.7,<2`, `anthropic>=0.108.0,<1` — the only LLM seam.
- `logfire[fastapi]` — tracing (scrubbed, see §7).
- `docling>=2.15,<3`, `transformers>=4.46,<5`, `torch>=2.5,<3` — OCR / document extraction, `full` image only.

**Frontend (`frontend/package.json`)**
- `@supabase/supabase-js` — Realtime client.
- `react`, `next` — UI + middleware.
- `@opennextjs/cloudflare` — Workers adapter.

---

---

## 9. Summary Matrix

| Domain                | Mechanism                              | File(s)                                                |
|-----------------------|----------------------------------------|--------------------------------------------------------|
| Sign-in               | OAuth 2.0 + PKCE (S256), `@bu.edu`     | `backend/routes/auth.py`                               |
| Session               | HMAC-SHA256, 30-day expiry             | `backend/services/auth_guard.py`, `frontend/src/lib/sessionToken.ts` |
| Cookie                | HttpOnly, Secure, SameSite=Lax, `.saplinglearn.com` | `frontend/src/app/api/auth/session/route.ts`, `frontend/wrangler.toml` |
| Frontend gate         | Next.js middleware → `/api/auth/me`    | `frontend/src/middleware.ts`                           |
| Backend gate          | `require_self` / `require_admin`       | `backend/services/auth_guard.py`                       |
| Approval              | `users.is_approved` + `/pending`       | `backend/routes/auth.py`, `frontend/src/middleware.ts` |
| Encryption at rest    | AES-256-GCM, random nonce, 77 columns in 35 tables; v2 envelope binds each value to its cell (`ENCRYPTION_WRITE_V2`, default off) | `backend/services/encryption.py` (`ENCRYPTED_COLUMNS`) |
| Encryption key        | `ENCRYPTION_KEY` required at import; boot canary refuses a key the database was not written under; rotation = re-encrypt | `backend/services/encryption_canary.py`                |
| Backfill              | Idempotent re-encrypt walker; AAD re-seal via `encryption_aad_swap` CAS | `backend/db/backfill_encryption.py`, `backend/db/backfill_encryption_aad.py` |
| Supabase key split    | Service (backend) vs anon (frontend)   | `backend/db/connection.py`, `frontend/src/lib/supabase.ts` |
| CORS                  | Configured frontend origin + localhost | `backend/main.py`                                      |
| TLS                   | Cloudflare Workers edge termination    | `frontend/wrangler.toml`                               |
| Uploads               | Type + size validation, no raw persist | `backend/routes/documents.py`, `backend/services/storage_service.py` |
| Logging               | No PII / token / body / query-string logging; Logfire spans scrubbed | `backend/services/request_context.py`, `backend/services/observability/logfire_scrubber.py`, `backend/main.py` |

---

## Related documents

*Added 2026-11-14.*

- [`docs/security/incident-response.md`](docs/security/incident-response.md) — incident roles, severity levels, kill switches and shutdown steps, key and secret rotation, breach-notification orientation (not legal advice), evidence preservation.
- [`docs/security/data-inventory.md`](docs/security/data-inventory.md) — what personal data Sapling holds, where, and which columns are encrypted.
- [`docs/security/sec-range.md`](docs/security/sec-range.md) — the security range: a disposable, hardened local stack with trust-boundary personas to attack instead of staging or production, its access matrix, and how to run it in a Daytona sandbox.
