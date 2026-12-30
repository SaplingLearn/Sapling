"use client";
/** These notes as Clov sees them: their text as shown, where a reply goes, and
 *  the changes it suggests. */
import type React from "react";

import { notesText } from "@/lib/notes/codeEditors";
import type { DocumentNotesState } from "@/lib/notes/useDocumentNotes";

import { useClovPage, type ClovAsk } from "../clov/clovDesk";
import type { useNotesInto } from "./useNotesInto";
import type { SuggestionsState } from "./useSuggestions";

export function useNotesClov({ documentId, name, notes, editorRef, locked, into, suggestions }: {
  documentId: string;
  name: string;
  notes: DocumentNotesState;
  editorRef: React.RefObject<HTMLElement | null>;
  /** The notes cannot be edited. */
  locked: boolean;
  into: ReturnType<typeof useNotesInto>;
  suggestions: SuggestionsState;
}): (ask: ClovAsk) => void {
  const ready = !notes.loading && !notes.error;
  const { insert, insertBlock, aim } = into;
  const { suggest, settle, items } = suggestions;
  return useClovPage(ready ? {
    id: `notes:${documentId}`, docId: documentId, view: "notes", name, waiting: items.length,
    text: () => (editorRef.current ? notesText(editorRef.current) : ""),
    ...(notes.exists && !locked ? { insert, insertBlock, aim, suggest, settle } : {}),
  } : null);
}
