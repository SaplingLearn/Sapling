import { fetchJSON } from './client';
import type { Role, SeedResult, SeedSource, SeedStageKey } from '@/lib/types';

// Session identity and the pre-approval (pending-token) endpoints
// — backend/routes/auth.py — plus the beta-list signup (routes/newsletter.py),
// which is the same "am I in yet" flow from the student's side.

// Newsletter / beta list
//
// Backed by backend/routes/newsletter.py, which upserts on `email` — so a
// repeat signup is a no-op rather than an error, and the caller can treat
// success as "you're on the list" regardless of whether it was already there.
export const subscribeToNewsletter = (email: string) =>
  fetchJSON<{ ok: boolean }>('/api/newsletter/subscribe', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

export interface MeResponse {
  user_id: string;
  is_approved: boolean;
  onboarding_completed: boolean;
  username: string | null;
  name: string;
  avatar_url: string;
  roles: { role: Role; granted_at: string }[];
  equipped_cosmetics: Record<string, unknown>;
  is_admin: boolean;
}

// Cookie-authenticated identity lookup (backend/routes/auth.py::get_me
// resolves the user via get_session_user_id, which reads the `sapling_session`
// cookie — the only session channel; no `user_id` param needed). UserContext's bootstrap falls back to this when localStorage has no
// `sapling_user` entry but the HttpOnly session cookie is still valid
// (#430); the OAuth callback (src/app/auth/callback/page.tsx) already reads
// this same endpoint off the same cookie, though via a bare `fetch` rather
// than this `fetchJSON` wrapper.
export const getMe = () => fetchJSON<MeResponse>('/api/auth/me');

/** #715: the signed-in account's local sample-data seed (backend
 * routes/auth.py::local_seed_status). 404 everywhere but a local backend.
 * docs/design/seed-unification.md §4: it also reports a reseed run. */
export type LocalSeedState = 'pending' | 'seeding' | 'ready' | 'failed';
export interface LocalSeedStatus {
  state: LocalSeedState;
  /** A short sentence for a failed run. */
  error?: string;
  /** The raw failure (exception text), for the "Show details" box. */
  error_detail?: string;
  /** The stage a `seeding` run is on. */
  stage?: SeedStageKey;
  /** The source being (or last) written. */
  source?: string;
  /** ISO time the current run started. */
  started_at?: string;
  /** Once a run finished in this backend process. */
  result?: SeedResult;
  /** Which attempt this is (the watcher retries a failed first seed). */
  attempt?: number;
  /** Seconds to the watcher's next retry; null when none is scheduled. */
  retry_in_s?: number | null;
}
export const getLocalSeedStatus = () => fetchJSON<LocalSeedStatus>('/api/auth/local-seed');

/** Start a (re)seed of the caller's own account: 202 `{state: "seeding"}`,
 *  409 while a run is going, 404 off-local. A failed first seed is retried
 *  with `local_demo`. */
export const startLocalSeed = (source: string) =>
  fetchJSON<{ state: 'seeding'; source: string }>('/api/auth/local-seed', {
    method: 'POST',
    body: JSON.stringify({ source }),
  });

/** The sources a local stack can seed from; 404 off-local. */
export const getLocalSeedSources = () =>
  fetchJSON<{ sources: SeedSource[] }>('/api/auth/local-seed/sources');

/** An unapproved sign-in's waitlist standing, read with the short-lived
 * pending token the backend hands back instead of a session (see
 * `lib/pendingToken.ts`). Both calls 401 when the token is missing, invalid
 * or expired. */
export interface PendingStatus {
  email: string;
  on_waitlist: boolean;
  /** #757: an admin approved the address since this sign-in; a fresh
   * sign-in now gets in (the pending token itself is never a session). */
  approved?: boolean;
}
export const getPendingStatus = (token: string) =>
  fetchJSON<PendingStatus>('/api/auth/pending/status', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
/** Puts the pending account's sign-in email on the waitlist. Idempotent: an
 * account already on it answers the same `on_waitlist: true`. */
export const joinWaitlistFromPending = (token: string) =>
  fetchJSON<PendingStatus>('/api/auth/pending/join', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
