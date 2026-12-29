/**
 * The per-document Notes page's client (routes/documents.py,
 * `/api/documents/doc/{id}/notes`): read (generated on the first read outside
 * the Library workspace), create, save, regenerate, go back, and Ask Clov. Kept out of lib/api.ts, which is at its size
 * ceiling, so the page owns its calls.
 */
import { API_URL, fetchJSON } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";
import { streamSSE } from "@/lib/sse";
import type { DocumentNotes, NotesChatTurn } from "@/lib/types";

// The per-document notes page (/library/[docId]/notes).
export const getDocumentNotes = (documentId: string, userId: string) =>
  fetchJSON<DocumentNotes>(
    `/api/documents/doc/${documentId}/notes?user_id=${encodeURIComponent(userId)}`,
  );

export const saveDocumentNotes = (
  documentId: string,
  userId: string,
  /**
   * `unfinished: false` keeps the notes as they stand: nothing to carry on.
   * `base_version`: the `updated_at` this page last had, null when there were
   * no notes. If the stored notes have moved on from it, the save is refused
   * with 409 `notes_changed`. Without it the save always lands.
   */
  patch: {
    title?: string; content?: string; final?: boolean; unfinished?: false;
    base_version?: string | null;
  },
) =>
  fetchJSON<DocumentNotes>(`/api/documents/doc/${documentId}/notes`, {
    method: "PUT",
    body: JSON.stringify({ user_id: userId, ...patch }),
  });

/** End a refused save: `mine` or the `newer` notes go on the page, and the
 *  other is kept as an earlier version. */
export const resolveDocumentNotes = (
  documentId: string,
  userId: string,
  page: { keep: "newer" | "mine"; title: string; content: string },
) =>
  fetchJSON<DocumentNotes>(`/api/documents/doc/${documentId}/notes/resolve`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, ...page }),
  });

export interface NotesWriting {
  /** Carry on with notes that stopped part way. */
  resume: boolean;
  signal: AbortSignal;
  /** A finished section, already stored. */
  onSection: (html: string) => void;
  /** A long document is written in parts; which one this is. */
  onPart: (part: number, total: number) => void;
}

/** `covered` is false when the document was too long to read whole; `version`
 *  is the notes' `updated_at`, for the next save. */
export type NotesWritten = { covered: boolean; version?: string } | { stopped: string };

/**
 * Write a document's notes, a section at a time. Resolves when the writing
 * ends: complete, or stopped short with why (what came before it is stored).
 * Rejects when it never started. Aborting `signal` stops the server too.
 */
export async function createDocumentNotes(
  documentId: string, userId: string, { resume, signal, onSection, onPart }: NotesWriting,
): Promise<NotesWritten> {
  type Data = { html?: string; part?: number; total?: number; covered?: boolean; version?: string };
  const stream = streamSSE<{ message: string; data?: Data | null }>(
    `${API_URL}/api/documents/doc/${documentId}/notes/create`,
    {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, resume }),
      signal,
    },
    // The server sends a ping every 15 seconds, so silence is a dead stream.
    { idleTimeoutMs: 60_000 },
  );
  for await (const { event, data: { message, data } } of stream) {
    if (event === "result") onSection(data?.html ?? "");
    else if (event === "status") onPart(data?.part ?? 1, data?.total ?? 1);
    else if (event === "error") return { stopped: message };
    else if (event === "done") return { covered: data?.covered !== false, version: data?.version };
  }
  return { stopped: "The connection closed before your notes were finished." };
}

/** Draft the notes again from the source document. The old ones are kept. */
export const regenerateDocumentNotes = (documentId: string, userId: string) =>
  fetchJSON<DocumentNotes>(`/api/documents/doc/${documentId}/notes/regenerate`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });

/** Go back to the notes the last Regenerate replaced, keeping the current ones. */
export const restoreDocumentNotes = (documentId: string, userId: string) =>
  fetchJSON<DocumentNotes>(`/api/documents/doc/${documentId}/notes/restore`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId }),
  });

/**
 * What Clov answers. `integrity` is set when the reply is Sapling's own notice
 * about an open learning check: the question quoted one, or the answer gave
 * one away (spec §13 A125).
 */
export type ClovReply =
  { reply: string; integrity?: "refused" | "withheld" } & WithCrisisSupport;

export const askDocumentNotes = (
  documentId: string,
  userId: string,
  body: { message: string; about: "notes" | "original"; notes: string; quote?: string | null; history?: NotesChatTurn[] },
) =>
  fetchJSON<ClovReply>(`/api/documents/doc/${documentId}/notes/ask`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, ...body }),
  });
