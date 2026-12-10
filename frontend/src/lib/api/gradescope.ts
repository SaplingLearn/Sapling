import { fetchJSON } from './client';
import { ApiError } from '@/lib/apiError';

// The Gradescope connection and course sync, including the queued sync's
// poll loop — backend/routes/gradescope.py over services/gradescope/.

export type GradescopeAuthMode = 'password' | 'cookies';

/** How the stored Gradescope session was obtained. A password is used for one
 *  sign-in and never kept, so a `password` user re-enters it when the session
 *  expires (components/Gradebook/gradescopeState.ts words that). */
export type GradescopeConnectedVia = 'password' | 'bu_sso' | 'cookies';

/** #770: `disconnected` = no saved credentials (course links may survive);
 *  `needs_reauth` = saved, but Gradescope rejected them on the last login. */
export type GradescopeConnectionState = 'disconnected' | 'needs_reauth' | 'connected';

/** Machine code for the last sync attempt's failure (null = it succeeded). */
export type GradescopeSyncError = 'auth_failed' | 'fetch_failed' | 'write_failed' | 'partial_write';

export interface GradescopeStatus {
  has_credentials: boolean;
  auth_mode: GradescopeAuthMode | null;
  /** Optional: a backend before 2026-11-16 does not send it. */
  connected_via?: GradescopeConnectedVia | null;
  last_synced_at: string | null;
  credentials_updated_at?: string | null;
  // Optional so a backend without the #770 migration still type-checks; read
  // it through components/Gradebook/gradescopeState.ts, which derives it.
  state?: GradescopeConnectionState;
  connected?: boolean;
  needs_reauth?: boolean;
  last_attempt_at?: string | null;
  last_sync_error?: GradescopeSyncError | null;
}

export type GradescopeConnectInput =
  | { auth_mode: 'password'; email: string; password: string }
  | {
      auth_mode: 'cookies';
      gradescope_session: string;
      signed_token?: string;
    };

export interface GradescopeCourse {
  id: string;
  name: string;
  full_name: string;
  semester: string;
  year: string;
  num_assignments: string;
}

export interface GradescopeLink {
  id: string;
  sapling_course_id: string;
  gradescope_course_id: string;
  last_synced_at: string | null;
}

export interface GradescopeSyncResult {
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
}

export const getGradescopeStatus = (userId: string) =>
  fetchJSON<GradescopeStatus>(`/api/gradescope/status?user_id=${encodeURIComponent(userId)}`);

export const saveGradescopeCredentials = (
  userId: string,
  input: GradescopeConnectInput,
) =>
  fetchJSON<{ ok: true }>(`/api/gradescope/credentials`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, ...input }),
  });

/** Live BU SSO + Duo via headless Chromium on the backend. Long-running:
 *  the request stays open until the user taps Approve on their phone, or
 *  the server-side timeout fires (default 120s). */
export const connectGradescopeViaBuSso = (
  userId: string,
  buUsername: string,
  buPassword: string,
  duoTimeoutSeconds = 120,
) =>
  fetchJSON<{ ok: true }>(`/api/gradescope/credentials/bu-sso`, {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId,
      bu_username: buUsername,
      bu_password: buPassword,
      duo_timeout_seconds: duoTimeoutSeconds,
    }),
  });

export const deleteGradescopeCredentials = (userId: string) =>
  fetchJSON<{ ok: true }>(
    `/api/gradescope/credentials?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

export const listGradescopeCourses = (userId: string) =>
  fetchJSON<{ courses: GradescopeCourse[] }>(
    `/api/gradescope/courses?user_id=${encodeURIComponent(userId)}`,
  );

export const listGradescopeLinks = (userId: string, semester?: string) =>
  fetchJSON<{ links: GradescopeLink[] }>(
    `/api/gradescope/links?user_id=${encodeURIComponent(userId)}${semester ? `&semester=${encodeURIComponent(semester)}` : ''}`,
  );

export const linkGradescopeCourse = (
  userId: string,
  saplingCourseId: string,
  gradescopeCourseId: string,
  semester?: string,
) =>
  fetchJSON<{ link: GradescopeLink | null }>(`/api/gradescope/link`, {
    method: 'POST',
    body: JSON.stringify({
      user_id: userId,
      sapling_course_id: saplingCourseId,
      gradescope_course_id: gradescopeCourseId,
      ...(semester ? { semester } : {}),
    }),
  });

export const unlinkGradescopeCourse = (userId: string, saplingCourseId: string, semester?: string) =>
  fetchJSON<{ ok: true }>(
    `/api/gradescope/link/${encodeURIComponent(saplingCourseId)}?user_id=${encodeURIComponent(userId)}${semester ? `&semester=${encodeURIComponent(semester)}` : ''}`,
    { method: 'DELETE' },
  );

/** A Gradescope sync still running on the job queue (#116, `jobs_queue` on):
 *  POST /sync answers 202 with this once it outlasts the server's wait, and
 *  so does GET /sync/{course}/status until the sync ends. */
export interface GradescopeSyncPending {
  pending: true;
  sync_id: string;
  stage: string;
  detail?: string;
}

export const isGradescopeSyncPending = (value: unknown): value is GradescopeSyncPending =>
  typeof value === 'object' && value !== null && (value as { pending?: unknown }).pending === true;

const gradescopeSyncPath = (userId: string, saplingCourseId: string, semester?: string, suffix = '') =>
  `/api/gradescope/sync/${encodeURIComponent(saplingCourseId)}${suffix}?user_id=${encodeURIComponent(userId)}${semester ? `&semester=${encodeURIComponent(semester)}` : ''}`;

/** The latest queued sync of a course: pending while it runs, then exactly
 *  what the POST would have answered (the counts, or the same typed error). */
export const getGradescopeSyncStatus = (userId: string, saplingCourseId: string, semester?: string) =>
  fetchJSON<GradescopeSyncResult | GradescopeSyncPending>(
    gradescopeSyncPath(userId, saplingCourseId, semester, '/status'),
  );

export const GRADESCOPE_SYNC_POLL_MS = 3000;
/** ~10 minutes of polling before giving up with the "still running" error. */
const GRADESCOPE_SYNC_MAX_POLLS = 200;

export interface GradescopeSyncOptions {
  /** Called once when the server says the sync is still running (a 202, or
   *  its 504 "still running" answer); polling for the outcome follows. */
  onPending?: () => void;
  pollMs?: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Sync a linked course. Inline (flag off) this is one POST, unchanged. A
 *  queued sync that outlasts the server's wait answers 202 (or 504); the sync
 *  keeps running, so this polls the status route until it ends and resolves
 *  or rejects exactly as the POST would have. */
export async function syncGradescopeCourse(
  userId: string,
  saplingCourseId: string,
  semester?: string,
  options: GradescopeSyncOptions = {},
): Promise<GradescopeSyncResult> {
  let stillRunning: ApiError;
  try {
    const res = await fetchJSON<GradescopeSyncResult | GradescopeSyncPending>(
      gradescopeSyncPath(userId, saplingCourseId, semester),
      { method: 'POST' },
    );
    if (!isGradescopeSyncPending(res)) return res;
    const detail = res.detail || 'This Gradescope sync is taking longer than usual.';
    stillRunning = new ApiError(JSON.stringify({ detail }), 504, { body: { detail } });
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 504) throw err;
    stillRunning = err;
  }
  options.onPending?.();
  const pollMs = options.pollMs ?? GRADESCOPE_SYNC_POLL_MS;
  for (let i = 0; i < GRADESCOPE_SYNC_MAX_POLLS; i++) {
    await sleep(pollMs);
    let status: GradescopeSyncResult | GradescopeSyncPending;
    try {
      status = await getGradescopeSyncStatus(userId, saplingCourseId, semester);
    } catch (err) {
      if (!(err instanceof ApiError)) continue; // a network blip: poll again
      // Nothing staged (a proxy timeout on the inline path): keep the 504.
      if (err.status === 404) throw stillRunning;
      throw err; // the sync's own outcome, answered as the POST would have
    }
    if (!isGradescopeSyncPending(status)) return status;
  }
  throw stillRunning;
}
