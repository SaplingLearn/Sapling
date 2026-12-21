import { invalidateForWrite } from '@/lib/readCacheRules';
import { API_URL, fetchJSON } from './client';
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
  [key: string]: unknown;
}

export type UploadOutcome =
  | { kind: 'processed'; documentId: string; result: UploadResultData }
  | { kind: 'failed'; message: string; requestId?: string; afterResult: boolean };

/**
 * Streams POST /api/documents/upload. Resolves to an UploadOutcome whenever
 * the server reached a terminal event; rejects only on transport failure
 * (HTTP error before the stream opened, network drop, abort) or a stream
 * that closed with no terminal event.
 */
export async function uploadDocumentStream(
  formData: FormData,
  onEvent: (event: UploadEvent) => void,
  signal?: AbortSignal,
  requestId?: string,
): Promise<UploadOutcome> {
  const { streamSSE } = await import('@/lib/sse');
  let result: UploadResultData | null = null;
  let failure: { message: string; requestId?: string } | null = null;
  let done = false;
  let documentId: string | undefined;
  const headers: Record<string, string> = {};
  if (requestId) headers['X-Request-ID'] = requestId;
  for await (const e of streamSSE<UploadEvent>(
    `${API_URL}/api/documents/upload`,
    { method: 'POST', body: formData, signal, credentials: 'include', headers },
  )) {
    onEvent(e.data);
    const data = (e.data.data ?? {}) as Record<string, unknown>;
    if (e.event === 'result') {
      result = data as UploadResultData;
    } else if (e.event === 'error' && e.data.step === 'failed') {
      failure = {
        message: e.data.message,
        requestId: typeof data.request_id === 'string' ? data.request_id : undefined,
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
      kind: 'failed',
      message: failure.message || 'Document processing failed. Please try again.',
      requestId: failure.requestId,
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

/**
 * The uploaded file itself (#1087): the bytes with their mime type and a
 * Content-Disposition filename, for the document's owner only (404 for anyone
 * else, or when Sapling kept no original). Same-origin like every other call,
 * so a plain link carries the session cookie.
 */
export const documentOriginalUrl = (documentId: string) =>
  `${API_URL}/api/documents/doc/${encodeURIComponent(documentId)}/original`;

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
