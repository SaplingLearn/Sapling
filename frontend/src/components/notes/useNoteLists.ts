"use client";
/**
 * The toolbar's three list buttons, where a checklist is involved. Bullets and
 * numbers are the browser's own commands; it has none for a checklist
 * (`lib/notes/noteLists.ts`).
 */
import React from "react";

import { codeBlockAt } from "@/lib/notes/codeEditors";
import { setList, type ListKind } from "@/lib/notes/noteLists";
import { useLatest } from "@/lib/notes/useLatest";
import type { NoteEditor } from "@/lib/notes/useNoteEditor";

const COMMANDS: Record<string, ListKind> = {
  checklist: "check", insertUnorderedList: "ul", insertOrderedList: "ol",
};

export interface NoteListsInput {
  editorRef: React.RefObject<HTMLElement | null>;
  editor: Pick<NoteEditor, "restore" | "sync" | "insertHTML" | "lastRange">;
  readOnly: boolean;
  /** Re-renders what an undo puts back. */
  refresh: () => void;
  /** Saves the change, and lets Undo take it back. */
  record: (before: string, undo: () => void, redo: () => void) => void;
}

function runList(cmd: string, input: () => NoteListsInput): boolean {
  const { editorRef, editor, readOnly, refresh, record } = input();
  const kind = COMMANDS[cmd];
  const root = editorRef.current;
  if (!kind || !root || readOnly) return false;

  const last = editor.lastRange.current;
  if (last && !codeBlockAt(last.startContainer)) {
    editor.restore();
    const sel = window.getSelection();
    const range = sel?.rangeCount ? sel.getRangeAt(0) : last;
    const change = root.contains(range.commonAncestorContainer) && setList(root, range, kind);
    if (change) {
      const then = (run: () => void) => () => { run(); refresh(); editor.sync(); };
      record(change.before, then(change.undo), then(change.redo));
      editor.sync();
      return true;
    }
  }
  if (kind !== "check") return false;
  // No line to turn into one: a new one goes in below.
  editor.insertHTML("@checklist");
  return true;
}

/** Runs a list command. False when it is the browser's to run. */
export function useNoteLists(input: NoteListsInput): (cmd: string) => boolean {
  const latest = useLatest(input);
  return React.useCallback((cmd: string) => runList(cmd, () => latest.current), [latest]);
}
