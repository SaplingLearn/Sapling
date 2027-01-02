"use client";
/**
 * Putting something from outside the editor into the notes: Clov's words, a
 * passage of an original, or a block. Below the caret, or where it is dropped;
 * one step for Undo either way.
 */
import React from "react";

import type { ClovBlock } from "@/lib/notes/clovBlocks";
import { clovBlockHTML } from "@/lib/notes/clovBlocks";
import { arrangement, blockAt, dropAt, placeBlock, tidyRows } from "@/lib/notes/columns";
import { useLatest } from "@/lib/notes/useLatest";

import { caretAtEnd } from "./caretAtEnd";
import type { Point } from "../clov/clovDesk";
import type { ClovMessage } from "../clov/useClovThread";
import { lineFor, type Box } from "./useBlockTools";

interface Input {
  editorRef: React.RefObject<HTMLElement | null>;
  boxRef: React.RefObject<HTMLElement | null>;
  /** The scroller, which is also what a drop has to be over. */
  scrollRef: React.RefObject<HTMLElement | null>;
  lastRange: React.RefObject<Range | null>;
  readOnly: boolean;
  page: () => string;
  record: (before: string, undo: () => void, redo: () => void) => void;
  /** Draws the equations, charts and code of what was put in. */
  refresh: () => void;
  onChange: () => void;
  flash: (message: string) => void;
}

/** Room kept above what was put in, once it is scrolled to. */
const ABOVE = 160;

function nodesOf(html: string): HTMLElement[] {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return [...holder.children] as HTMLElement[];
}

/** Put the caret in the line that came with a block, or at the end of what was
 *  added. A block with no line has nowhere to type: the caret stays. */
function caretAfter(ed: HTMLElement, nodes: HTMLElement[]) {
  const line = nodes.findLast(n => n.isConnected && n.contentEditable !== "false" && !n.dataset.blk);
  if (line) caretAtEnd(ed, line); else ed.focus({ preventScroll: true });
}

export function useNotesInto(input: Input) {
  const latest = useLatest(input);
  const { editorRef } = input;
  const [drop, setDrop] = React.useState<Box | null>(null);
  /** The passage a "Replace Selection" reply goes over. */
  const rewriteRange = React.useRef<Range | null>(null);

  /** Whether a point is over these notes, and where a drop there would land. */
  const landing = React.useCallback((what: HTMLElement, at: Point) => {
    const [ed, scroll] = [editorRef.current, latest.current.scrollRef.current];
    if (!ed || !scroll || latest.current.readOnly) return null;
    const r = scroll.getBoundingClientRect();
    if (at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom) return null;
    return { to: dropAt(ed, what, at.x, at.y) };
  }, [editorRef, latest]);

  const put = React.useCallback((html: string, at?: Point) => {
    const ed = editorRef.current;
    const { readOnly, page, record, refresh, lastRange, scrollRef, flash } = latest.current;
    const nodes = nodesOf(html);
    if (!ed || readOnly || !nodes.length) return;
    const [first, ...rest] = nodes;
    const to = at && landing(first, at)?.to;
    const before = page();
    const undo = arrangement(ed);
    const caret = blockAt(ed, lastRange.current && ed.contains(lastRange.current.startContainer) ? lastRange.current.startContainer : null);
    if (to) {
      placeBlock(ed, first, to);
      // Beside another block it needs no line under it to type on.
      if (to.where === "above" || to.where === "below") first.after(...rest);
    } else if (caret) caret.after(...nodes);
    else ed.append(...nodes);
    tidyRows(ed);
    refresh();
    // After it, so that the next thing added follows this one; and in the
    // editor, so that Ctrl+Z straight after reaches it.
    caretAfter(ed, nodes);
    record(before, undo, arrangement(ed));
    const scroll = scrollRef.current;
    if (!to && scroll) scroll.scrollTop += first.getBoundingClientRect().top - scroll.getBoundingClientRect().top - ABOVE;
    flash(to ? "Added to your notes" : caret ? "Added below your cursor" : "Added to the end of your notes");
  }, [editorRef, latest, landing]);

  const insert = React.useCallback((m: ClovMessage, at?: Point) => {
    const ed = editorRef.current;
    const { readOnly, onChange, flash } = latest.current;
    if (!ed || readOnly) return;
    if (m.rewriteOn && rewriteRange.current) {
      ed.focus();
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(rewriteRange.current);
      document.execCommand("insertText", false, m.text);
      rewriteRange.current = null;
      onChange();
      flash("Replaced the selected text");
      return;
    }
    // As a quote, so it is visibly not the student's until they edit it.
    const quote = document.createElement("blockquote");
    quote.textContent = m.text;
    put(quote.outerHTML, at);
  }, [editorRef, latest, put]);

  const insertBlock = React.useCallback((block: ClovBlock, at?: Point) => put(clovBlockHTML(block), at), [put]);

  /** Show where something carried over the notes would land; null: put away. */
  const aim = React.useCallback((at: Point | null): boolean => {
    const box = latest.current.boxRef.current;
    const over = at && landing(document.createElement("p"), at);
    setDrop(over?.to && box ? lineFor(over.to, box) : null);
    return !!over;
  }, [latest, landing]);

  return { drop, insert, insertBlock, aim, rewriteRange };
}
