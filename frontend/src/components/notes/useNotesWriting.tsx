"use client";
/**
 * Clov writing the notes, as the Notes page needs it: when the page is locked,
 * what the bar shows, and what stands before and after the editor. Everything
 * is off outside the Library workspace, where notes always exist.
 */
import React from "react";
import { useRouter } from "next/navigation";

import { useFlag } from "@/context/FlagsContext";
import { safeNotes } from "@/lib/notes/sanitize";
import type { DocumentNotesState } from "@/lib/notes/useDocumentNotes";
import { useNotesDraft } from "@/lib/notes/useNotesDraft";

import { usePane } from "../workspace/WorkspaceContext";
import { NotesOffer, NotesUnfinished, WritingLines, WritingStatus } from "./NotesDraft";

/** A section Clov just wrote fades up into place. */
function arrive(blocks: Element[]) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  for (const block of blocks) {
    block.animate?.(
      [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
      { duration: 420, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
  }
}

export interface NotesWritingInput {
  documentId: string;
  userId: string;
  /** The page was opened by a Create Notes button. */
  create: boolean;
  notes: DocumentNotesState;
  editorRef: React.RefObject<HTMLDivElement | null>;
  flash: (message: string) => void;
}

export function useNotesWriting(input: NotesWritingInput) {
  const { documentId, userId, create, notes, editorRef, flash } = input;
  const router = useRouter();
  const workspace = useFlag("library_workspace") === "on";
  const { workspace: tabs, tabId } = usePane();

  /** Counts the sections put on the page, so the page can draw what is in them. */
  const [sections, setSections] = React.useState(0);
  const append = React.useCallback((html: string) => {
    const ed = editorRef.current;
    if (!ed) return;
    const from = ed.children.length;
    ed.append(safeNotes(html));
    arrive([...ed.children].slice(from));
    setSections(n => n + 1);
  }, [editorRef]);

  const { writing, problem, start, stop } = useNotesDraft({
    documentId, userId, notes, append,
    onDone: covered => flash(covered
      ? "Your notes are ready to edit"
      : "Your notes are ready. This document is very long, so they stop before its end."),
  });

  const settled = !notes.loading && !notes.error;
  const absent = settled && !notes.exists && !writing;
  const asked = React.useRef(create);
  React.useEffect(() => {
    if (!asked.current || !settled) return;
    asked.current = false;
    // Used up: a reload, or a shared link, must not ask for it again.
    window.history.replaceState(null, "", window.location.pathname);
    if (tabId) tabs?.started(tabId);
    if (absent) start(false);
  }, [absent, settled, start, tabs, tabId]);
  /** Asked for by a Create Notes button while the page was already open. */
  const write = () => {
    if (!settled) asked.current = true;
    else if (absent) start(false);
  };

  const { flush, writeOwn } = notes;
  const openOriginal = React.useCallback(() => {
    if (tabs) { tabs.open(documentId, "original"); return; }
    void flush().finally(() => router.push(`/library/${documentId}`));
  }, [flush, router, documentId, tabs]);

  const own = () => {
    writeOwn();
    setTimeout(() => editorRef.current?.focus());
  };

  const unfinished = notes.unfinished && !writing && !notes.final;
  return {
    sections,
    write,
    active: !!writing,
    absent,
    /** The page is about to change under the student, or is not there yet. */
    locked: notes.replacing || !notes.exists || !!writing,
    busy: notes.replacing || !!writing,
    /** Nothing to save or act on. */
    bare: !notes.exists || !!writing,
    // A New Document is only its notes: there is no file to go to.
    openOriginal: workspace && notes.canRegenerate ? openOriginal : undefined,
    /** In the bar, in place of the tools. */
    status: writing && <WritingStatus {...writing} onStop={stop} />,
    offer: absent && <NotesOffer problem={problem} onCreate={() => start(false)} onOwn={own} />,
    /** Under the editor; null when the notes are the last thing on the page. */
    after: writing
      ? <WritingLines />
      : unfinished
        ? <NotesUnfinished problem={problem} onContinue={() => start(true)} onKeep={notes.keep} />
        : null,
  };
}
