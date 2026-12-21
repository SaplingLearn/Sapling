import { fetchJSON } from '@/lib/api/client';

// Connecting Claude to Sapling (Trov #168, #169): every call the frontend makes
// for it, in one module. The shapes are backend routes/mcp.py over
// services/mcp; every route 404s while flag `mcp_connect` is off.
//
// Statuses the screens tell apart:
//   GET/PATCH/DELETE /connection  404 = flag off for this student; PATCH also
//                                 404 = not connected, 422 = a course they are
//                                 not enrolled in or an unknown switch
//   GET /oauth/request/{id}       401 = signed out (sign in, come back),
//                                 404 = unknown, used, expired or someone else's
//   POST .../decision             the same, plus 429 past the MCP_CONSENT limit
// One live connection per student: a new consent replaces the old one and
// keeps its switches and courses.

/** The four write abilities. Reading courses and progress is implicit. */
export type McpScopeKey = 'notes' | 'files' | 'deadlines' | 'bugs';
export type McpScopes = Record<McpScopeKey, boolean>;
export const MCP_SCOPE_KEYS: readonly McpScopeKey[] = ['notes', 'files', 'deadlines', 'bugs'];

export interface McpConnection {
  id: string;
  client_name: string;
  created_at: string;
  last_used_at: string | null;
  scopes: McpScopes;
  /** null = every course, including ones added later. */
  course_ids: string[] | null;
}

export type McpActivityKind = 'note' | 'file' | 'deadline' | 'bug_report';

export interface McpActivity {
  kind: McpActivityKind;
  title: string;
  course_code: string | null;
  created_at: string;
  href: string | null;
}

export interface McpWeekCounts {
  notes: number;
  files: number;
  deadlines: number;
  bug_reports: number;
}

export interface McpConnectionState {
  connected: boolean;
  server_url: string;
  connection: McpConnection | null;
  activity: McpActivity[];
  week_counts: McpWeekCounts;
}

export interface McpConnectionPatch {
  scopes?: Partial<McpScopes>;
  course_ids?: string[] | null;
}

export interface McpConsentRequest {
  client_name: string;
  user_display_name: string;
  /** Where the browser goes after the decision (`claude.ai`, `127.0.0.1`):
   *  the MCP authorization spec asks the consent screen to show it. */
  redirect_host: string;
}

/** Provenance a note or document row carries (absent from an older backend).
 *  On `assignments` the same field is named `origin`, because
 *  `assignments.source` already means manual / syllabus / gradescope. */
export type NoteSource = 'app' | 'mcp';
export type NoteReviewState = 'pending' | 'kept' | null;

export const getMcpConnection = () =>
  // `no-cache`: a revisit right after connecting in Claude must not be served
  // the browser's copy from before it.
  fetchJSON<McpConnectionState>('/api/mcp/connection', { cache: 'no-cache' });

export const updateMcpConnection = (patch: McpConnectionPatch) =>
  fetchJSON<McpConnectionState>('/api/mcp/connection', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

export const disconnectMcp = () =>
  fetchJSON<{ ok: true }>('/api/mcp/connection', { method: 'DELETE' });

export const getConsentRequest = (requestId: string) =>
  fetchJSON<McpConsentRequest>(`/api/mcp/oauth/request/${encodeURIComponent(requestId)}`, {
    cache: 'no-store',
  });

export const decideConsentRequest = (requestId: string, allow: boolean) =>
  fetchJSON<{ redirect_to: string }>(
    `/api/mcp/oauth/request/${encodeURIComponent(requestId)}/decision`,
    { method: 'POST', body: JSON.stringify({ allow }) },
  );

/** Keep a note Claude saved: it stops asking for review. Remove is the
 *  notetaker's existing delete. */
export const keepNote = (noteId: string, userId: string) =>
  fetchJSON<{ id: string; review_state?: NoteReviewState }>(`/api/notes/${encodeURIComponent(noteId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ user_id: userId, review_state: 'kept' }),
  });

/** Only an absolute http(s) URL is followed after a consent decision: the
 *  backend names Claude's callback, and anything else (a `javascript:` URL,
 *  a relative path) is refused rather than navigated to. */
export function safeRedirect(url: unknown): string | null {
  if (typeof url !== 'string' || !url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}
