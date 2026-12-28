/**
 * The per-document Notes page's client (routes/documents.py,
 * `/api/documents/doc/{id}/notes`): read (generated on the first read), save,
 * regenerate, go back, and Ask Clov. Kept out of lib/api.ts, which is at its size
 * ceiling, so the page owns its calls.
 */
import { fetchJSON } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";
import type { DocumentNotes, NotesChatTurn } from "@/lib/types";

// The per-document notes page (/library/[docId]/notes).
export const getDocumentNotes = (documentId: string, userId: string) =>
  fetchJSON<DocumentNotes>(
    `/api/documents/doc/${documentId}/notes?user_id=${encodeURIComponent(userId)}`,
  );

export const saveDocumentNotes = (
  documentId: string,
  userId: string,
  patch: { title?: string; content?: string; final?: boolean },
) =>
  fetchJSON<DocumentNotes>(`/api/documents/doc/${documentId}/notes`, {
    method: "PUT",
    body: JSON.stringify({ user_id: userId, ...patch }),
  });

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
  body: { message: string; notes: string; quote?: string | null; history?: NotesChatTurn[] },
) =>
  fetchJSON<ClovReply>(`/api/documents/doc/${documentId}/notes/ask`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, ...body }),
  });
