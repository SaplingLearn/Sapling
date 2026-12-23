import { ApiError, apiErrorOf, errorFieldsFrom, parseErrorBody } from '@/lib/apiError';
import { notifyReauthRequired, reauthWindowOf, stepUpCodeOf } from '@/lib/reauth';
import { invalidateForWrite } from '@/lib/readCacheRules';

// The shared request plumbing every api/<domain> module calls: the base URL,
// the one sanctioned fetch wrapper, the global-401 listeners and the File →
// base64 read the avatar/cosmetic uploads share. Split out of lib/api.ts;
// nothing here changed behaviour.

export const API_URL = '';

// ── Global 401 (#756) ─────────────────────────────────────────────────────────
// A 401 from any session-authenticated call means the server no longer honours
// this browser's session (expired, signed out elsewhere, account deleted). Until
// #756 nothing noticed until the next profile refetch, so a dead session kept
// its identity — and its analytics identify — in the tab. fetchJSON now tells
// the listeners (UserContext tears the identity down); it still throws, so each
// caller's own error handling is unchanged.

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

/** Subscribe to "a session-authenticated call answered 401". Returns the
 * unsubscribe. */
export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

/** The /pending endpoints authenticate with the pending token in their body,
 * not the session cookie: their 401 says nothing about a session. */
function isSessionAuthenticated(path: string): boolean {
  return !path.startsWith('/api/auth/pending/');
}

/** Coded 401s that are a feature's own answer, not a lapsed session: the
 * calendar's "no Google grant" (`services/calendar_credentials.py`) answers
 * 401 for historical reasons, and must not send the student to sign in again. */
const NOT_A_SESSION_401_CODES = new Set(['calendar_not_connected']);

function notifySessionExpired(): void {
  for (const listener of [...sessionExpiredListeners]) {
    try {
      listener();
    } catch (err) {
      console.error('[api] session-expired listener failed', err);
    }
  }
}

// Admin step-up 401s (`reauth_required`, `passkey_required`,
// `passkey_setup_required`) go to lib/reauth.ts, not to the
// session-expired listeners above: the session is alive, it is just too old
// for an admin route.

/**
 * The one sanctioned request helper: same-origin `API_URL` so the `sapling_session`
 * cookie rides along (a cross-origin `NEXT_PUBLIC_API_URL` fetch drops it — the
 * 2026-06-30 onboarding-loop bug). Exported since #537 so feature-scoped clients
 * (`lib/quiz/api.ts`) can be thin wrappers over it instead of growing this file.
 */
export async function fetchJSON<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const err = await res.text();
    const body = parseErrorBody(err);
    const stepUp = res.status === 401 ? stepUpCodeOf(body) : null;
    if (stepUp) {
      notifyReauthRequired({ code: stepUp, maxAgeSeconds: reauthWindowOf(body), method: options?.method ?? 'GET' });
      throw new ApiError(err, res.status, { ...errorFieldsFrom(body), code: stepUp, body });
    }
    if (res.status === 401 && isSessionAuthenticated(path)
        && !NOT_A_SESSION_401_CODES.has(errorFieldsFrom(body).code ?? '')) {
      notifySessionExpired();
    }
    throw apiErrorOf(res, err);
  }
  // A write drops the cached reads it made stale (lib/readCacheRules.ts).
  invalidateForWrite(options?.method, path);
  return res.json();
}

/**
 * Read a File as a base64 string (no data-URL prefix). Resolves with
 * just the encoded bytes so the JSON payload is the smallest possible
 * shape the server needs.
 */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // result is a data URL like "data:image/png;base64,iVBORw0K..."
      const result = reader.result as string;
      const comma = result.indexOf(',');
      resolve(comma === -1 ? result : result.slice(comma + 1));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}
