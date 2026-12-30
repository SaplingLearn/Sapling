"use client";
/** These notes as Clov sees them: their text as shown, and where a reply goes. */
import type React from "react";

import { notesText } from "@/lib/notes/codeEditors";
import type { DocumentNotesState } from "@/lib/notes/useDocumentNotes";

import { useClovPage, type ClovAsk } from "../clov/clovDesk";
import type { ClovMessage } from "../clov/useClovThread";

export function useNotesClov({ documentId, name, notes, editorRef, insert }: {
  documentId: string;
  name: string;
  notes: DocumentNotesState;
  editorRef: React.RefObject<HTMLElement | null>;
  /** Absent while the notes cannot be edited. */
  insert?: (m: ClovMessage) => void;
}): (ask: ClovAsk) => void {
  const ready = !notes.loading && !notes.error;
  return useClovPage(ready ? {
    id: `notes:${documentId}`, docId: documentId, view: "notes", name, insert: notes.exists ? insert : undefined,
    text: () => (editorRef.current ? notesText(editorRef.current) : ""),
  } : null);
}
