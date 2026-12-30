/** How far a document's notes are. `unfinished`: Clov stopped part way. */
export type NotesState = "none" | "unfinished" | "ready";

/** A document's notes. */
export const notesHref = (documentId: string) =>
  `/library/${encodeURIComponent(documentId)}/notes`;

/** The document page's button for its notes. */
export function notesAction(documentId: string, notes: NotesState) {
  const href = notesHref(documentId);
  if (notes === "none") return { label: "Create Notes", href: `${href}?create=1` };
  return { label: notes === "unfinished" ? "Continue Notes" : "Open Notes", href };
}
