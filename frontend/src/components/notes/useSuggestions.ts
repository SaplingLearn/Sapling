"use client";
/**
 * Clov's suggested changes to these notes, until the student decides on each.
 *
 * They are drawn beside the editor (`Suggestions`), like the other controls,
 * so one that is not accepted is never part of what is saved. The room for
 * each under its line comes from a rule in a stylesheet, for the same reason.
 */
import React from "react";

import { lineWith, makeEdit, rangeOf, type NoteEdit, type Step } from "@/lib/notes/suggestions";
import { useLatest } from "@/lib/notes/useLatest";

import { caretAtEnd } from "./caretAtEnd";

export interface Suggestion {
  id: number;
  edit: NoteEdit;
  /** The line it is about; null: the end of the notes. */
  line: HTMLElement | null;
}

export interface Spot {
  top: number;
  /** The line is not as it was, so the suggestion cannot be accepted. */
  stale: boolean;
}

export interface SuggestionsState {
  items: Suggestion[];
  spots: Record<number, Spot>;
  /** The rule that keeps the room open. */
  css: string;
  boxOf: (id: number) => (el: HTMLElement | null) => void;
  accept: (id: number) => void;
  reject: (id: number) => void;
  suggest: (edits: NoteEdit[]) => void;
  /** Accept or reject every one that waits. */
  settle: (accept: boolean) => void;
}

const MARK = "notes-suggested";
/** Between a line and its suggestion, and after that. */
const GAP = 8;
const AFTER = 20;

/** Several notes can be on the screen, and a highlight's name is the page's. */
const struck = new Map<object, Range[]>();
function strike(owner: object, ranges: Range[]): void {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  if (ranges.length) struck.set(owner, ranges); else struck.delete(owner);
  const all = [...struck.values()].flat();
  if (all.length) CSS.highlights.set(MARK, new Highlight(...all)); else CSS.highlights.delete(MARK);
}

const fits = (root: HTMLElement, { line, edit }: Suggestion) => (
  line ? root.contains(line) && !!rangeOf(line, edit.old) : edit.add
);

interface Layout { spots: Record<number, Spot>; css: string }
const NOWHERE: Layout = { spots: {}, css: "" };

/** Where each goes: under the block its line is in, one below the other. */
function layOut(root: HTMLElement, box: HTMLElement, items: Suggestion[], boxes: Map<number, HTMLElement>): Layout {
  const top = box.getBoundingClientRect().top;
  const used = new Map<number, number>();
  const spots: Layout["spots"] = {};
  const blocks = [...root.children];
  for (const item of items) {
    const at = blocks.findIndex(block => !!item.line && block.contains(item.line));
    const index = at < 0 ? blocks.length - 1 : at;
    const taken = used.get(index) ?? 0;
    spots[item.id] = {
      top: Math.round((blocks[index]?.getBoundingClientRect().bottom ?? top) - top) + GAP + taken,
      stale: !fits(root, item),
    };
    used.set(index, taken + (boxes.get(item.id)?.offsetHeight ?? 0) + GAP);
  }
  const css = [...used].map(([index, height]) => (
    `[data-suggested] > :nth-child(${index + 1}) { margin-bottom: ${height + AFTER}px !important; }`
  )).join("\n");
  return { spots, css };
}

export function useSuggestions(input: {
  editorRef: React.RefObject<HTMLElement | null>;
  boxRef: React.RefObject<HTMLElement | null>;
  readOnly: boolean;
  page: () => string;
  record: (before: string, undo: () => void, redo: () => void) => void;
  flash: (message: string) => void;
}): SuggestionsState {
  const latest = useLatest(input);
  const { editorRef, boxRef, readOnly } = input;
  const [items, setItems] = React.useState<Suggestion[]>([]);
  const [layout, setLayout] = React.useState<Layout>(NOWHERE);
  const boxes = React.useRef(new Map<number, HTMLElement>());
  const lastId = React.useRef(0);
  const itemsRef = useLatest(items);
  const seen = React.useRef<ResizeObserver | null>(null);

  // Finalized, or being written again: nothing is left to decide.
  if (readOnly && items.length) setItems([]);

  React.useEffect(() => {
    const [root, box] = [editorRef.current, boxRef.current];
    if (!root || !box || !items.length) return;
    const owner = {};
    root.toggleAttribute("data-suggested", true);
    const place = () => {
      const next = layOut(root, box, items, boxes.current);
      setLayout(was => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      strike(owner, items.flatMap(({ line, edit }) => (line && !edit.add ? rangeOf(line, edit.old) ?? [] : [])));
    };
    place();
    const typed = new MutationObserver(place);
    typed.observe(root, { childList: true, characterData: true, subtree: true });
    if (typeof ResizeObserver !== "undefined") {
      seen.current = new ResizeObserver(place);
      seen.current.observe(root);
      boxes.current.forEach(el => seen.current?.observe(el));
    }
    return () => {
      typed.disconnect();
      seen.current?.disconnect();
      seen.current = null;
      root.removeAttribute("data-suggested");
      strike(owner, []);
    };
  }, [editorRef, boxRef, items]);

  const boxOf = React.useCallback((id: number) => (el: HTMLElement | null) => {
    if (!el) { boxes.current.delete(id); return; }
    boxes.current.set(id, el);
    seen.current?.observe(el);
  }, []);

  /** Make these changes as one step for Undo. Answers which were made. */
  const make = React.useCallback((chosen: Suggestion[]): number[] => {
    const root = editorRef.current;
    if (!root || latest.current.readOnly) return [];
    const { page, record } = latest.current;
    const before = page();
    const steps: Step[] = [];
    const made = chosen.filter(({ line, edit }) => {
      const step = makeEdit(root, line, edit);
      if (step) steps.push(step);
      return !!step;
    });
    if (steps.length) {
      record(before, () => [...steps].reverse().forEach(s => s.undo()), () => steps.forEach(s => s.redo()));
    }
    return made.map(item => item.id);
  }, [editorRef, latest]);

  /** What was decided goes. The keyboard goes on to the next one, or back to
   *  the notes, where Ctrl+Z takes an accepted change back. */
  const drop = React.useCallback((ids: number[]) => {
    const rest = itemsRef.current.filter(item => !ids.includes(item.id));
    const last = itemsRef.current.findLast(item => ids.includes(item.id))?.line;
    setItems(rest);
    const next = rest[0] && boxes.current.get(rest[0].id)?.querySelector<HTMLElement>("button");
    const ed = editorRef.current;
    if (next) next.focus({ preventScroll: true });
    else if (ed && last && ed.contains(last)) caretAtEnd(ed, last);
    else ed?.focus({ preventScroll: true });
  }, [editorRef, itemsRef]);

  const accept = React.useCallback((id: number) => {
    const made = make(itemsRef.current.filter(item => item.id === id));
    if (made.length) drop(made);
    else latest.current.flash("This line has something in it that Clov cannot change, such as an equation");
  }, [make, drop, itemsRef, latest]);
  const reject = React.useCallback((id: number) => drop([id]), [drop]);

  const settle = React.useCallback((yes: boolean) => {
    const all = itemsRef.current;
    const made = yes ? make(all) : all.map(item => item.id);
    drop(made);
    const left = all.length - made.length;
    if (left) latest.current.flash(left === 1 ? "One change no longer fits your notes" : `${left} changes no longer fit your notes`);
  }, [make, drop, itemsRef, latest]);

  const suggest = React.useCallback((edits: NoteEdit[]) => {
    const root = editorRef.current;
    if (!root || latest.current.readOnly) {
      latest.current.flash("These notes cannot be changed now");
      return;
    }
    const found = edits.flatMap(edit => {
      const line = edit.old ? lineWith(root, edit.old) : null;
      if (edit.old && !line) return [];
      lastId.current += 1;
      return [{ id: lastId.current, edit, line }];
    });
    setItems(found);
    const lost = edits.length - found.length;
    if (lost) latest.current.flash(lost === 1 ? "One change could not be placed in your notes" : `${lost} changes could not be placed in your notes`);
    (found[0]?.line ?? root.lastElementChild)?.scrollIntoView({ block: "center" });
  }, [editorRef, latest]);

  return { items, ...layout, boxOf, accept, reject, suggest, settle };
}
