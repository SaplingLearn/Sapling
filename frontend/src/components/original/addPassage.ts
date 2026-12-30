/** Put a passage of an original into its notes while they are not open. */
import { getDocumentNotes, saveDocumentNotes } from "@/lib/notesApi";

/** The passage on one line, and the page it is from. */
export function withPage(passage: string, page: number | null): string {
  const text = passage.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2").replace(/\s+/g, " ").trim();
  return page ? `${text} (p. ${page})` : text;
}

function quoteHtml(text: string): string {
  const quote = document.createElement("blockquote");
  quote.textContent = text;
  return quote.outerHTML;
}

/** Adds it at the end. A document without notes gets some with only this in
 *  them: nothing is written by Clov. Answers how far the notes are now. */
export async function addPassage(docId: string, userId: string, text: string): Promise<"final" | "ready" | "unfinished"> {
  const notes = await getDocumentNotes(docId, userId);
  if (notes.final) return "final";
  const exists = notes.exists !== false;
  await saveDocumentNotes(docId, userId, {
    content: (exists ? notes.content : "") + quoteHtml(text),
    base_version: exists ? notes.updated_at : null,
  });
  return notes.unfinished ? "unfinished" : "ready";
}
