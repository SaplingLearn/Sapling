import { invalidateForWrite } from '@/lib/readCacheRules';
import { apiErrorOf } from '@/lib/apiError';
import { API_URL, fetchJSON } from './client';
import type { OriginalState } from '@/lib/types';
import type { ConceptsCapped } from '@/lib/upload/stages';

// The library: upload (JSON and the SSE pipeline), list, delete, recategorise
// and the concept scans — backend/routes/documents.py over services/documents/.

export const getDocuments = (userId: string) =>
  fetchJSON<{ documents: any[] }>(`/api/documents/user/${userId}`);

export const deleteDocument = (documentId: string, userId?: string) =>
  fetchJSON<{ deleted: boolean }>(`/api/documents/doc/${documentId}${userId ? `?user_id=${encodeURIComponent(userId)}` : ''}`, { method: 'DELETE' });

export const uploadDocument = (formData: FormData, signal?: AbortSignal): Promise<any> => {
  // Non-streaming JSON upload. Hits /upload/sync (legacy contract) so callers
  // that don't care about progress events stay one-line. The streaming /upload
  // route is exposed separately via uploadDocumentStream below.
  return fetch(`${API_URL}/api/documents/upload/sync`, { method: 'POST', body: formData, signal, credentials: 'include' })
    .then(async r => {
      if (!r.ok) { const e = await r.text(); throw new Error(e || `HTTP ${r.status}`); }
      invalidateForWrite('POST', '/api/documents/upload/sync');
      return r.json();
    });
};

// Streaming upload — emits SaplingEvent SSE events while the orchestrator runs.
// Event types match backend/services/agent_events.py::SaplingEvent.
export type UploadEventType = 'status' | 'progress' | 'result' | 'error';

export interface UploadEvent {
  type: UploadEventType;
  step: string;
  message: string;
  data?: Record<string, unknown> | null;
}

/**
 * How an upload stream ended (#759) — a function of the server's terminal
 * events alone:
 *   - `error:failed` (with or without an earlier `result`) → `failed`, with
 *     the server's message. A post-result failure means nothing was saved.
 *   - `result` then `status:done` carrying a `document_id` → `processed`.
 *   - `status:done` without a saved document → `failed`.
 * `result` is the `result` event's data: a DocumentProcessingResult dump
 * (an idempotent replay sends the same shape plus `id`/`replayed`).
 */
export interface UploadResultData {
  id?: string;
  replayed?: boolean;
  classification?: { category?: string; is_syllabus?: boolean };
  summary?: { abstract?: string };
  concepts?: { concepts?: Array<{ name?: string; description?: string }> };
  /** Set when the per-upload cap left new concepts out (`cappedNoteOf`). */
  concepts_capped?: ConceptsCapped | null;
  /** A re-read only: this run's concepts against the ones saved before it. */
  rerun?: RerunChanges;
  [key: string]: unknown;
}

/** What a second reading found: concept names, each in one list. */
export interface RerunChanges {
  added: string[];
  kept: string[];
  not_found: string[];
}

export type UploadOutcome =
  | { kind: 'processed'; documentId: string; result: UploadResultData }
  | {
      kind: 'failed';
      message: string;
      requestId?: string;
      afterResult: boolean;
      /** A coded refusal, as `aiLimitOf` reads it. */
      code?: string;
      resetAt?: string;
    };

/**
 * Follows one document run's stream to its end. Resolves to an UploadOutcome
 * whenever the server reached a terminal event; rejects only on transport
 * failure (HTTP error before the stream opened, network drop, abort) or a
 * stream that closed with no terminal event.
 */
async function followDocumentRun(
  path: string,
  init: RequestInit,
  onEvent: (event: UploadEvent) => void,
): Promise<UploadOutcome> {
  const { streamSSE } = await import('@/lib/sse');
  let result: UploadResultData | null = null;
  let failure: { message: string; requestId?: string; code?: string; resetAt?: string } | null = null;
  let done = false;
  let documentId: string | undefined;
  for await (const e of streamSSE<UploadEvent>(
    `${API_URL}${path}`,
    { method: 'POST', credentials: 'include', ...init },
  )) {
    onEvent(e.data);
    const data = (e.data.data ?? {}) as Record<string, unknown>;
    if (e.event === 'result') {
      result = data as UploadResultData;
    } else if (e.event === 'error' && e.data.step === 'failed') {
      failure = {
        message: e.data.message,
        requestId: typeof data.request_id === 'string' ? data.request_id : undefined,
        ...(typeof data.code === 'string' ? { code: data.code } : {}),
        ...(typeof data.reset_at === 'string' ? { resetAt: data.reset_at } : {}),
      };
    } else if (e.event === 'status' && e.data.step === 'done') {
      done = true;
      if (typeof data.document_id === 'string' && data.document_id) {
        documentId = data.document_id;
      }
    }
  }
  if (failure) {
    return {
      ...failure,
      kind: 'failed',
      message: failure.message || 'Document processing failed. Please try again.',
      afterResult: result !== null,
    };
  }
  if (result && documentId) return { kind: 'processed', documentId, result };
  if (done) {
    return {
      kind: 'failed',
      message: 'The server finished without saving the document. Please try again.',
      afterResult: result !== null,
    };
  }
  throw new Error('Upload stream ended before the server finished.');
}

/** Streams POST /api/documents/upload (`followDocumentRun`). */
export function uploadDocumentStream(
  formData: FormData,
  onEvent: (event: UploadEvent) => void,
  signal?: AbortSignal,
  requestId?: string,
): Promise<UploadOutcome> {
  const headers: Record<string, string> = {};
  if (requestId) headers['X-Request-ID'] = requestId;
  return followDocumentRun('/api/documents/upload', { body: formData, signal, headers }, onEvent);
}

const docPath = (documentId: string) => `/api/documents/doc/${encodeURIComponent(documentId)}`;

/**
 * Reads a document's saved file again: the upload's own events, then a result
 * that also says what changed (`rerun`). Before the stream: 404, 409 (no saved
 * file, or a run in progress) and 429 (too many this hour) reject.
 */
export const rerunDocumentStream = (
  documentId: string,
  onEvent: (event: UploadEvent) => void,
  signal?: AbortSignal,
): Promise<UploadOutcome> => followDocumentRun(`${docPath(documentId)}/rerun`, { signal }, onEvent);

export interface AttachedOriginal {
  document_id: string;
  has_original: boolean;
  original_state: OriginalState;
  has_preview: boolean;
  has_pages?: boolean;
  original_size: number | null;
  page_count: number | null;
}

/** Adds the uploaded file to a document that has none. It starts no reading. */
export async function attachDocumentOriginal(documentId: string, file: File): Promise<AttachedOriginal> {
  const path = `${docPath(documentId)}/original`;
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, credentials: 'include' });
  if (!res.ok) throw apiErrorOf(res, await res.text().catch(() => ''));
  invalidateForWrite('POST', path);
  return res.json();
}

/** The uploaded file's bytes, for drawing its pages here. */
export const fetchDocumentOriginal = (documentId: string, signal?: AbortSignal) =>
  fetchFile(documentOriginalUrl(documentId), signal);

/**
 * A Word, PowerPoint or Excel file as a PDF, for a document with `has_pages`.
 * The first request makes it, which takes seconds. 404 when it cannot be made.
 */
export const fetchDocumentPages = (documentId: string, signal?: AbortSignal) =>
  fetchFile(`${API_URL}${docPath(documentId)}/pages`, signal);

async function fetchFile(url: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(url, { signal, credentials: 'include' });
  if (!res.ok) throw apiErrorOf(res, await res.text().catch(() => ''));
  return res.blob();
}

/** What Sapling read from the document, for one whose pages cannot be shown. */
export const getDocumentText = (documentId: string) =>
  fetchJSON<{ text: string }>(`${docPath(documentId)}/text`);

/** Page one as an image, for the owner of a document with `has_preview`. */
export const documentThumbnailUrl = (documentId: string) => `${API_URL}${docPath(documentId)}/thumbnail`;

/**
 * The uploaded file itself (#1087): the bytes with their mime type and a
 * Content-Disposition filename, for the document's owner only (404 for anyone
 * else, or when Sapling kept no original). Same-origin like every other call,
 * so a plain link carries the session cookie.
 */
export const documentOriginalUrl = (documentId: string) =>
  `${API_URL}${docPath(documentId)}/original`;

export const updateDocumentCategory = (documentId: string, userId: string, category: string) =>
  fetchJSON<{ id: string; category: string }>(`/api/documents/doc/${documentId}`, {
    method: 'PATCH',
    body: JSON.stringify({ user_id: userId, category }),
  });

export interface ScanConceptsResponse {
  concepts: string[];
  added: number;
  existing: number;
}

export const scanDocumentConcepts = (documentId: string, userId: string) =>
  fetchJSON<ScanConceptsResponse>(`/api/documents/doc/${documentId}/scan-concepts`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });

export const scanCourseConcepts = (courseId: string, userId: string) =>
  fetchJSON<ScanConceptsResponse>(`/api/documents/course/${courseId}/scan-concepts`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });
