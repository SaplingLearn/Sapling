/**
 * Admin step-up (backend services/auth_guard.py). Admin routes need a recent
 * step-up and answer 401 with a coded detail when it is missing:
 *
 * - `reauth_required`: a Google sign-in within 3 days (30 min for destructive
 *   actions). The only step-up while the `admin_passkeys` flag is off, and
 *   the one adding a FIRST passkey asks for.
 * - `passkey_required`: with the flag on, a passkey check within 7 days (30
 *   min for destructive actions, and for adding or removing a passkey).
 * - `passkey_setup_required`: with the flag on, the admin has no passkey yet.
 *
 * None of these is a dead session — the rest of the app keeps working — so
 * `fetchJSON` (lib/api/client.ts) does not report them to the session-expired
 * listeners (which tear the identity down); it reports them here, and the
 * admin screens' `AdminReauthBanner` offers the step-up. A passkey check
 * happens in place (lib/passkeys.ts), so the banner then reports it RESOLVED
 * and a screen whose load failed loads again.
 *
 * Its own module (not lib/api.ts) so a test that mocks `@/lib/api` still
 * gets the real listener plumbing.
 */

import { signInStartPath } from '@/lib/signinStart';

/** The `detail.code` (or coded-envelope `error.code`) of a Google step-up 401. */
export const REAUTH_REQUIRED = 'reauth_required';
/** A passkey check is due (`admin_passkeys` on). */
export const PASSKEY_REQUIRED = 'passkey_required';
/** The admin has no passkey yet (`admin_passkeys` on). */
export const PASSKEY_SETUP_REQUIRED = 'passkey_setup_required';

export type StepUpCode = typeof REAUTH_REQUIRED | typeof PASSKEY_REQUIRED | typeof PASSKEY_SETUP_REQUIRED;
const STEP_UP_CODES: ReadonlySet<string> = new Set([REAUTH_REQUIRED, PASSKEY_REQUIRED, PASSKEY_SETUP_REQUIRED]);

/** The Claude consent page (/connect/claude), resumed after a sign-in it
 *  started; the request id is the backend's 43-character URL-safe secret. */
const CONSENT_PATH_RE = /^\/connect\/claude\?request=[A-Za-z0-9_-]{43}$/;

/** sessionStorage key: where to land after the step-up sign-in (same tab). */
export const POST_SIGNIN_PATH_KEY = 'sapling_post_signin_path';

/** One step-up 401: which step-up, the window it named
 *  (`detail.max_session_age_seconds`), and whether a read (GET) or an action
 *  failed — after a passkey check only a failed read is worth reloading. */
export interface StepUpInfo {
  code: StepUpCode;
  maxAgeSeconds?: number;
  method?: string;
}

type ReauthListener = (info: StepUpInfo) => void;
const reauthListeners = new Set<ReauthListener>();

/** Subscribe to "an admin call needs a step-up". Returns the unsubscribe. */
export function onReauthRequired(listener: ReauthListener): () => void {
  reauthListeners.add(listener);
  return () => {
    reauthListeners.delete(listener);
  };
}

export function notifyReauthRequired(info: StepUpInfo = { code: REAUTH_REQUIRED }): void {
  for (const listener of [...reauthListeners]) {
    try {
      listener(info);
    } catch (err) {
      console.error('[reauth] listener failed', err);
    }
  }
}

type ResolvedListener = (reload: boolean) => void;
const resolvedListeners = new Set<ResolvedListener>();

/** Subscribe to "the admin just stepped up in place" (a passkey check);
 *  `reload` says a read had failed. Returns the unsubscribe. */
export function onReauthResolved(listener: ResolvedListener): () => void {
  resolvedListeners.add(listener);
  return () => {
    resolvedListeners.delete(listener);
  };
}

export function notifyReauthResolved(reload: boolean): void {
  for (const listener of [...resolvedListeners]) {
    try {
      listener(reload);
    } catch (err) {
      console.error('[reauth] resolved listener failed', err);
    }
  }
}

/** The step-up code a parsed error body carries, or null for any other body. */
export function stepUpCodeOf(body: unknown): StepUpCode | null {
  if (body === null || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  for (const key of ['detail', 'error']) {
    const inner = record[key];
    const code = inner !== null && typeof inner === 'object' ? (inner as Record<string, unknown>).code : undefined;
    if (typeof code === 'string' && STEP_UP_CODES.has(code)) return code as StepUpCode;
  }
  return null;
}

/** Whether a parsed error body is an admin step-up 401's. */
export function isReauthRequired(body: unknown): boolean {
  return stepUpCodeOf(body) !== null;
}

/** The step-up window a step-up body names, in seconds. */
export function reauthWindowOf(body: unknown): number | undefined {
  if (body === null || typeof body !== 'object') return undefined;
  const record = body as Record<string, unknown>;
  for (const key of ['detail', 'error']) {
    const inner = record[key];
    if (inner === null || typeof inner !== 'object') continue;
    const seconds = (inner as Record<string, unknown>).max_session_age_seconds;
    if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) return seconds;
  }
  return undefined;
}

/** "3 days", "12 hours", "30 minutes": a step-up window as words. */
export function describeWindow(seconds: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (seconds >= 86400 && seconds % 86400 === 0) return unit(seconds / 86400, 'day');
  if (seconds >= 3600 && seconds % 3600 === 0) return unit(seconds / 3600, 'hour');
  return unit(Math.max(1, Math.round(seconds / 60)), 'minute');
}

/**
 * Send the admin through Google sign-in again (same tab), remembering the
 * current admin page so the callback can return there. A fresh sign-in mints
 * a fresh session, which satisfies the step-up window. Same-origin
 * `/auth/start`, as the sign-in modal and /pending use.
 */
export function startReauth(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      POST_SIGNIN_PATH_KEY,
      `${window.location.pathname}${window.location.search}`,
    );
  } catch {}
  // Absolute, on this origin: /auth/start sets the sign-in nonce cookie
  // (sec2 M2) and hands on to the backend's /api/auth/google. A route
  // handler, not a page: it needs a full navigation, never router.push.
  window.location.assign(`${window.location.origin}${signInStartPath()}`);
}

/**
 * The admin page `startReauth` left from, the promo card page a card's
 * sign-in started from (app/card), or the Claude consent page a signed-out
 * student started from, once, then forgotten. Only an in-app `/admin` path,
 * `/card` (optionally with a well-formed `?c=` code) or
 * `/connect/claude?request=<id>` is honoured, so the stash can never send the browser anywhere else (no open
 * redirect).
 */
export function takePostSignInPath(): string | null {
  if (typeof window === 'undefined') return null;
  let path: string | null = null;
  try {
    path = window.sessionStorage.getItem(POST_SIGNIN_PATH_KEY);
    window.sessionStorage.removeItem(POST_SIGNIN_PATH_KEY);
  } catch {
    return null;
  }
  if (!path) return null;
  if (
    !/^\/admin(?:[/?#]|$)/.test(path)
    && !/^\/card(?:\?c=[A-Za-z0-9_-]{8,64})?$/.test(path)
    && !CONSENT_PATH_RE.test(path)
  ) return null;
  return path;
}
