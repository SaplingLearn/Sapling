"use client";
/**
 * Links in the notes, the way Notion does them: Ctrl+K or the toolbar opens a
 * small panel right under the words (or the caret), pasting an address makes
 * a link, hovering one shows where it goes, and a click opens it in a new tab.
 *
 * The panel has to take focus, which costs the editor its visible selection.
 * The range it will act on is therefore held here, and painted with the CSS
 * Highlight API so the student still sees which words are being linked.
 */
import React from "react";

import {
  linkAddress, linkAt, linkHTML, openAddress, pastedAddress, placeUnder, rangeRect,
} from "@/lib/notes/links";
import type { NoteEditor } from "@/lib/notes/useNoteEditor";

/** The width both the panel and the card are laid out at (`w-80`). */
const WIDTH = 320;
const SHOW_MS = 250;
/** Long enough to cross the gap from the link to its card. */
const HIDE_MS = 200;
/** A press that travels further than this is a drag. */
const DRAG_PX = 5;
const MARK = "notes-link";

export interface LinkPanelState {
  /** A new one each time it opens, so its fields start fresh. */
  id: number;
  x: number;
  y: number;
  href: string;
  text: string;
  /** Off when words are selected: they are the link's text already. */
  asksText: boolean;
  editing: boolean;
}

export interface LinkCardState { x: number; y: number; href: string }

export interface NoteLinksInput {
  editorRef: React.RefObject<HTMLElement | null>;
  /** The positioned box around the editor; it scrolls with the text. */
  boxRef: React.RefObject<HTMLElement | null>;
  editor: Pick<NoteEditor, "exec" | "lastRange">;
  readOnly: boolean;
  /** The panel is opening; anything else floating should go. */
  onOpen: () => void;
}

function paint(range: Range | null) {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  if (range && !range.collapsed) CSS.highlights.set(MARK, new Highlight(range));
  else CSS.highlights.delete(MARK);
}

/** Somewhere to put a link when the editor has never had a caret. */
function endOf(ed: HTMLElement): Range {
  let last = ed.lastElementChild;
  if (last?.tagName !== "P") {
    last = document.createElement("p");
    last.append(document.createElement("br"));
    ed.append(last);
  }
  const range = document.createRange();
  range.selectNodeContents(last);
  range.collapse(false);
  return range;
}

/** Double-clicking a word on Windows takes the space after it too. */
function trimEnd(range: Range) {
  const { endContainer: node, endOffset } = range;
  if (range.collapsed || !(node instanceof Text)) return;
  const kept = node.data.slice(0, endOffset).trimEnd().length;
  if (node !== range.startContainer || kept > range.startOffset) range.setEnd(node, kept);
}

/** The browser writes the text's own look onto a link it inserts; drop it. */
function insertLink(exec: NoteEditor["exec"], ed: HTMLElement | null, href: string, text: string) {
  exec("insertHTML", linkHTML(href, text));
  ed?.querySelectorAll("a[style]").forEach(a => a.removeAttribute("style"));
}

function inCode(range: Range): boolean {
  const at = range.startContainer;
  return !!(at instanceof Element ? at : at.parentElement)?.closest('.blk[data-blk="code"], .math, .imath');
}

export function useNoteLinks(input: NoteLinksInput) {
  const { editorRef, boxRef, editor, readOnly, onOpen } = input;
  const { exec, lastRange } = editor;
  const [panel, setPanel] = React.useState<LinkPanelState | null>(null);
  const [card, setCard] = React.useState<LinkCardState | null>(null);
  /** What the open panel acts on. */
  const target = React.useRef<{ range: Range; link: HTMLAnchorElement | null } | null>(null);
  const hovered = React.useRef<HTMLAnchorElement | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const count = React.useRef(0);
  const pressed = React.useRef({ x: 0, y: 0 });

  React.useEffect(() => () => { clearTimeout(timer.current); paint(null); }, []);

  const dropCard = React.useCallback(() => {
    clearTimeout(timer.current);
    hovered.current = null;
    setCard(null);
  }, []);

  const select = React.useCallback((range: Range) => {
    editorRef.current?.focus();
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [editorRef]);

  const open = React.useCallback((onLink?: HTMLAnchorElement | null) => {
    const ed = editorRef.current;
    const box = boxRef.current;
    if (readOnly || !ed || !box) return;
    const saved = lastRange.current;
    let range = saved && ed.contains(saved.startContainer) ? saved.cloneRange() : endOf(ed);
    const link = onLink ?? linkAt(ed, range.startContainer);
    if (link) {
      range = document.createRange();
      range.selectNodeContents(link);
    }
    trimEnd(range);
    if (inCode(range)) return;
    target.current = { range, link };
    paint(range);
    dropCard();
    onOpen();
    setPanel({
      id: ++count.current,
      ...placeUnder(rangeRect(range), box.getBoundingClientRect(), WIDTH),
      href: link?.getAttribute("href") ?? "",
      text: link?.textContent ?? "",
      asksText: !!link || range.collapsed,
      editing: !!link,
    });
  }, [editorRef, boxRef, lastRange, readOnly, onOpen, dropCard]);

  /** Close it; `refocus` hands the caret back to where it was. */
  const close = React.useCallback((refocus = false) => {
    paint(null);
    setPanel(null);
    if (refocus && target.current) select(target.current.range);
    target.current = null;
  }, [select]);

  /** Make or change the link. False when what was typed is no address. */
  const apply = React.useCallback((typed: string, text: string): boolean => {
    const href = linkAddress(typed);
    const at = target.current;
    if (!href || !at) return false;
    const { link, range } = at;
    close();
    const label = text.trim() || typed.trim();
    if (link ? label === link.textContent : !range.collapsed) {
      // The words stay as they are, bold and all; only the address changes.
      select(range);
      exec("createLink", href);
    } else {
      if (link) range.selectNode(link);
      select(range);
      insertLink(exec, editorRef.current, href, label);
    }
    // Typing carries on after the link, not over it.
    window.getSelection()?.collapseToEnd();
    return true;
  }, [close, select, exec, editorRef]);

  const remove = React.useCallback(() => {
    const at = target.current;
    if (!at) return;
    close();
    select(at.range);
    exec("unlink");
    window.getSelection()?.collapseToEnd();
  }, [close, select, exec]);

  const hideSoon = React.useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(dropCard, HIDE_MS);
  }, [dropCard]);
  const holdCard = React.useCallback(() => clearTimeout(timer.current), []);

  const onMouseOver = React.useCallback((e: React.MouseEvent) => {
    const a = linkAt(editorRef.current, e.target as Node);
    if (!a || panel) return;
    clearTimeout(timer.current);
    if (hovered.current === a) return;
    // Which line of a wrapped link the pointer is on.
    const rects = [...a.getClientRects()];
    const rect = rects.find(r => e.clientY >= r.top && e.clientY <= r.bottom) ?? a.getBoundingClientRect();
    timer.current = setTimeout(() => {
      const box = boxRef.current;
      if (!box || !a.isConnected) return;
      hovered.current = a;
      setCard({ ...placeUnder(rect, box.getBoundingClientRect(), WIDTH), href: a.getAttribute("href") ?? "" });
    }, SHOW_MS);
  }, [editorRef, boxRef, panel]);

  const onMouseOut = React.useCallback((e: React.MouseEvent) => {
    if (linkAt(editorRef.current, e.target as Node)) hideSoon();
  }, [editorRef, hideSoon]);

  const onMouseDown = React.useCallback((e: React.MouseEvent) => {
    pressed.current = { x: e.clientX, y: e.clientY };
  }, []);

  /** True when the click was on a link, and so is dealt with. */
  const onClick = React.useCallback((e: React.MouseEvent): boolean => {
    const a = linkAt(editorRef.current, e.target as Node);
    if (!a) return false;
    e.preventDefault();
    // Letting go of a drag is a selection, not a visit, and the second click
    // of a double click must not open the page again.
    const moved = Math.hypot(e.clientX - pressed.current.x, e.clientY - pressed.current.y);
    if (moved < DRAG_PX && e.detail < 2) openAddress(a);
    return true;
  }, [editorRef]);

  const onPaste = React.useCallback((e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData("text/plain").trim();
    const href = pastedAddress(text);
    const sel = window.getSelection();
    if (readOnly || !href || !sel?.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (inCode(range)) return;
    e.preventDefault();
    if (range.collapsed) insertLink(exec, editorRef.current, href, text);
    else exec("createLink", href);
    window.getSelection()?.collapseToEnd();
  }, [readOnly, exec, editorRef]);

  const editHovered = React.useCallback(() => open(hovered.current), [open]);

  return {
    panel, card, open, close, apply, remove, editHovered, holdCard, hideSoon, dropCard,
    onMouseDown, onMouseOver, onMouseOut, onClick, onPaste,
  };
}

export type NoteLinks = ReturnType<typeof useNoteLinks>;
