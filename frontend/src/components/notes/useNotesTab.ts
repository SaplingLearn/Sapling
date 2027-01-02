"use client";
/**
 * The Notes page as one of the Library's tabs: what the tab shows of it, what
 * it can be asked to do, and what it lets go of when another comes to the
 * front. All of it does nothing outside the workspace.
 */
import React from "react";

import type { DocumentNotesState } from "@/lib/notes/useDocumentNotes";
import { useLatest } from "@/lib/notes/useLatest";

import { usePane, useTabScroll } from "../workspace/WorkspaceContext";

export interface NotesTabInput {
  documentId: string;
  notes: DocumentNotesState;
  /** Clov is writing here. */
  writing: boolean;
  /** Write the notes, if there are none. */
  write: () => void;
  name: string;
  scrollRef: React.RefObject<HTMLElement | null>;
  /** Another tab is in front: close what floats over the page. */
  onLeave: () => void;
}

export function useNotesTab(input: NotesTabInput): void {
  const { documentId, notes, writing, name, scrollRef } = input;
  const { workspace, tabId, active } = usePane();
  const latest = useLatest(input);
  const settled = !notes.loading && !notes.error;

  useTabScroll(scrollRef, settled);

  const { saveState } = notes;
  React.useEffect(() => {
    if (!workspace || !tabId) return;
    workspace.report(tabId, {
      name: settled ? name : undefined,
      writing,
      unsaved: saveState !== "Saved",
      failed: saveState === "Not saved",
    });
  }, [workspace, tabId, settled, name, writing, saveState]);

  const state = !notes.exists ? "none" : notes.unfinished && !writing ? "unfinished" : "ready";
  React.useEffect(() => {
    if (settled) workspace?.reportNotes(documentId, state);
  }, [workspace, settled, documentId, state]);

  React.useEffect(() => {
    if (!workspace || !tabId) return;
    return workspace.handle(tabId, {
      saved: () => latest.current.notes.saved(),
      start: () => latest.current.write(),
    });
  }, [workspace, tabId, latest]);

  React.useEffect(() => { if (!active) latest.current.onLeave(); }, [active, latest]);
}
