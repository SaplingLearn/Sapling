import type { DocumentView } from "@/lib/api/documentView";

export const notesHref = (documentId: string) =>
  `/library/${encodeURIComponent(documentId)}/notes`;

/** The bar's primary button for a document's notes. */
export function notesAction(documentId: string, notes: DocumentView["notes"]) {
  const href = notesHref(documentId);
  if (notes === "none") return { label: "Create Notes", href: `${href}?create=1` };
  return { label: notes === "unfinished" ? "Continue Notes" : "Open Notes", href };
}
