import { fetchJSON } from "@/lib/api";

// GET /api/documents/doc/{id}/view: what the original-document page shows.

export interface DocumentView {
  document_id: string;
  file_name: string;
  /** file: a PDF or image to draw. text: show `text`. notes: a page the
   *  student made in Sapling, with no file; go to its notes. */
  kind: "file" | "text" | "notes";
  media_type: string | null;
  /** The original can be downloaded. */
  has_file: boolean;
  /** Only for kind "text": extracted plain text or markdown, may be "". */
  text: string | null;
  notes: "none" | "unfinished" | "ready";
}

export const getDocumentView = (documentId: string) =>
  fetchJSON<DocumentView>(`/api/documents/doc/${encodeURIComponent(documentId)}/view`);
