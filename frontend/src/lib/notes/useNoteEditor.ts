"use client";
/**
 * The contenteditable itself: what is selected, what formatting is on, how a
 * command runs, and how markup gets inserted at the caret.
 *
 * `document.execCommand` is deprecated but not replaced — every browser still
 * implements it, and it is what gives a contenteditable undo that survives
 * programmatic edits. The alternative is a full editor framework, which the
 * handoff explicitly leaves open and which this does not need.
 */
import React from "react";

import { BLOCKS } from "./blocks";
import { useLatest } from "./useLatest";
import { NO_FORMATS, readFormats, type Formats } from "@/components/notes/toolbarModel";

export interface NoteEditor {
  formats: Formats;
  /** Whether the last selection inside the editor was a highlighted range
   *  rather than a collapsed caret. Recomputed on every `selectionchange`,
   *  same as `formats`, so the toolbar can follow it live. */
  hasSelection: boolean;
  /** Run a command, restoring the selection the toolbar stole first. */
  exec: (cmd: string, value?: string) => void;
  /**
   * Apply a block style, but only to a highlighted selection. Picking a
   * style with the caret merely resting in a line used to rewrite that
   * whole line, which the owner does not want: nothing is highlighted,
   * nothing should change (owner, 2026-12-22). It reads `lastRange`, the
   * same saved range `exec` restores from, because a toolbar click can
   * collapse or move the live selection before this runs.
   */
  formatBlock: (block: string) => void;
  /** Insert markup at the caret, replacing an empty paragraph if that is where we are. */
  insertHTML: (html: string) => void;
  insertCode: () => void;
  applyLink: (url: string) => void;
  removeLink: () => void;
  /** Put the caret back where it was before the toolbar took focus. */
  restore: () => void;
  /** The selected text, or "". */
  selectedText: () => string;
  /** Re-read the formatting state, e.g. after a command. */
  sync: () => void;
  /** The last selection range, so a reply can replace exactly it. */
  lastRange: React.RefObject<Range | null>;
}

export interface NoteEditorInput {
  editorRef: React.RefObject<HTMLElement | null>;
  onChange: () => void;
  /** Re-renders inserted math and graphs. */
  afterInsert: () => void;
  readOnly: boolean;
}

export function useNoteEditor(input: NoteEditorInput): NoteEditor {
  const { editorRef, onChange, afterInsert, readOnly } = input;
  const [formats, setFormats] = React.useState<Formats>(NO_FORMATS);
  const [hasSelection, setHasSelection] = React.useState(false);
  const lastRange = React.useRef<Range | null>(null);
  const changeRef = useLatest(onChange);
  const afterRef = useLatest(afterInsert);

  const sync = React.useCallback(() => {
    const ed = editorRef.current;
    const sel = window.getSelection();
    if (!ed || !sel || !sel.rangeCount) return;
    if (!ed.contains(sel.anchorNode)) return;
    lastRange.current = sel.getRangeAt(0).cloneRange();
    setHasSelection(!lastRange.current.collapsed);
    const next = readFormats();
    setFormats(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [editorRef]);

  React.useEffect(() => {
    document.addEventListener("selectionchange", sync);
    return () => document.removeEventListener("selectionchange", sync);
  }, [sync]);

  const restore = React.useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    if (document.activeElement !== ed) {
      ed.focus();
      const range = lastRange.current;
      if (range) {
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
  }, [editorRef]);

  const exec = React.useCallback((cmd: string, value?: string) => {
    if (readOnly) return;
    restore();
    document.execCommand(cmd, false, value);
    changeRef.current();
    sync();
  }, [readOnly, restore, sync, changeRef]);

  /**
   * A style pick applies only when the saved range is a real selection, not
   * a collapsed caret. `lastRange` is read rather than the live selection
   * because the click that reaches this handler can already have moved or
   * collapsed it, the same hazard `restore()` exists for elsewhere.
   */
  const formatBlock = React.useCallback((block: string) => {
    if (readOnly) return;
    const range = lastRange.current;
    if (!range || range.collapsed) return;
    exec("formatBlock", block);
  }, [readOnly, exec]);

  const selectedText = React.useCallback(() => {
    const sel = window.getSelection();
    return sel && sel.rangeCount ? sel.toString() : "";
  }, []);

  /**
   * Insert block markup at the caret.
   *
   * A block goes BETWEEN the editor's top-level children, never inside a
   * paragraph, so it lands beside the block the caret is in. An empty
   * paragraph at that spot is consumed, so inserting twice does not leave
   * blank lines stacking up.
   */
  const insertHTML = React.useCallback((html: string) => {
    if (readOnly) return;
    const ed = editorRef.current;
    if (!ed) return;

    const resolved = html === "@checklist" ? BLOCKS.check() : html;
    const tmp = document.createElement("div");
    tmp.innerHTML = resolved;
    const nodes = [...tmp.childNodes];

    let anchor = lastRange.current && ed.contains(lastRange.current.startContainer)
      ? (lastRange.current.startContainer as Node | null)
      : null;
    while (anchor && anchor.parentNode !== ed) anchor = anchor.parentNode;

    const anchorEl = anchor as HTMLElement | null;
    const emptyAnchor = !!anchorEl && anchorEl.tagName === "P" && !anchorEl.textContent?.trim();
    const ref = emptyAnchor ? anchorEl : (anchorEl?.nextSibling ?? null);

    nodes.forEach(n => ed.insertBefore(n, ref));
    if (emptyAnchor && anchorEl && anchorEl !== nodes[nodes.length - 1]) anchorEl.remove();

    afterRef.current();
    const first = nodes.find(n => n.nodeType === 1) as HTMLElement | undefined;
    if (first) first.scrollIntoView({ block: "center", behavior: "smooth" });
    changeRef.current();
  }, [readOnly, editorRef, changeRef, afterRef]);

  const insertCode = React.useCallback(() => {
    if (readOnly) return;
    restore();
    const text = selectedText().replace(/&/g, "&amp;").replace(/</g, "&lt;");
    // The zero-width space gives the caret somewhere outside the <code> to
    // land, so typing after it is not also code.
    document.execCommand("insertHTML", false, `<code>${text || "code"}</code>&#8203;`);
    changeRef.current();
  }, [readOnly, restore, selectedText, changeRef]);

  /**
   * Link the captured selection to `url`. The UI that collects the URL is
   * LinkPopover, not `window.prompt`: the native dialog is modal, unstyled,
   * and — because it blocks the page — it drops the selection the link is
   * meant to wrap. The popover leaves the range alone, so `exec` can restore
   * it here exactly as every other command does.
   *
   * A bare `example.com` is assumed https; anything already carrying a
   * scheme we accept is left as the author typed it.
   */
  const applyLink = React.useCallback((url: string) => {
    if (readOnly) return;
    const href = url.trim();
    if (!href) return;
    exec("createLink", /^(https?:|mailto:)/.test(href) ? href : `https://${href}`);
  }, [readOnly, exec]);

  /** Unlink the captured selection. */
  const removeLink = React.useCallback(() => {
    if (readOnly) return;
    exec("unlink");
  }, [readOnly, exec]);

  return {
    formats, hasSelection, exec, formatBlock, insertHTML, insertCode, applyLink, removeLink,
    restore, selectedText, sync, lastRange,
  };
}
