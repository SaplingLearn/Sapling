"use client";
/**
 * Moving a block, and putting two side by side. The block under the pointer
 * gets a grip beside it: drag it to the left or right of another block to
 * share a row with it, or above or below one to move it; click it for the same
 * without dragging. The line between two halves drags to resize them.
 *
 * Like the table's controls, it is all drawn beside the editor by
 * `BlockTools`, so none of it is saved.
 */
import React from "react";

import {
  ROW, arrangement, backspaceInHalf, blockAt, dropAt, placeBlock, removeBlock, rowOf, setSplit, tidyRows, typeBeside,
  unwrap, type Drop, type Side,
} from "@/lib/notes/columns";
import { useLatest } from "@/lib/notes/useLatest";

export interface Box { left: number; top: number; width: number; height: number }
interface Hover { block: HTMLElement; at: Box; row: HTMLElement | null; split: Box | null }

/** A press that travels further than this is a drag. */
const DRAG_PX = 4;
/** This near the top or bottom of what scrolls, a drag scrolls it. */
const SCROLL_EDGE = 60;
const LINE = 3;

function boxOf(r: { left: number; top: number; width: number; height: number }, box: HTMLElement): Box {
  const o = box.getBoundingClientRect();
  return { left: r.left - o.left, top: r.top - o.top, width: r.width, height: r.height };
}

/** The gap between a row's halves, or null when they are stacked. */
function gapOf(row: HTMLElement, box: HTMLElement): Box | null {
  const [a, b] = [...row.children].map(c => c.getBoundingClientRect());
  if (!a || !b || a.right > b.left) return null;
  return boxOf({ left: a.right, top: a.top, width: b.left - a.right, height: Math.max(a.height, b.height) }, box);
}

const same = (a: Box | null, b: Box | null) => (a && b
  ? a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height : a === b);

/** Where to draw the line that says where a block will land. */
export function lineFor({ target, where }: Drop, box: HTMLElement): Box {
  const r = boxOf(target.getBoundingClientRect(), box);
  if (where === "left") return { left: r.left - 10, top: r.top, width: LINE, height: r.height };
  if (where === "right") return { left: r.left + r.width + 7, top: r.top, width: LINE, height: r.height };
  return { left: r.left, top: where === "above" ? r.top - 6 : r.top + r.height + 3, width: r.width, height: LINE };
}

export function useBlockTools(input: {
  editorRef: React.RefObject<HTMLElement | null>;
  boxRef: React.RefObject<HTMLElement | null>;
  scrollRef: React.RefObject<HTMLElement | null>;
  readOnly: boolean;
  page: () => string;
  record: (before: string, undo: () => void, redo: () => void) => void;
}) {
  const latest = useLatest(input);
  const { editorRef, readOnly } = input;
  const [hover, setHover] = React.useState<Hover | null>(null);
  const [drop, setDrop] = React.useState<Box | null>(null);
  /** The block being carried, which the page shows faded. */
  const [lifted, setLifted] = React.useState<Box | null>(null);
  const [menu, setMenu] = React.useState(false);
  const busy = React.useRef(false);

  const show = React.useCallback((block: HTMLElement | null) => {
    const box = latest.current.boxRef.current;
    if (!block?.isConnected || !box) { setHover(null); return; }
    const row = rowOf(block);
    const next = { block, at: boxOf(block.getBoundingClientRect(), box), row, split: row && gapOf(row, box) };
    // Every move of the pointer comes here; most change nothing.
    setHover(was => (was?.block === block && same(was.at, next.at) && same(was.split, next.split) ? was : next));
  }, [latest]);

  // Typing above it, or a block opening, moves what the grip is beside.
  const held = hover?.block;
  React.useEffect(() => {
    const ed = editorRef.current;
    if (!ed || !held || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(() => show(held));
    seen.observe(ed);
    seen.observe(held);
    return () => seen.disconnect();
  }, [editorRef, held, show]);

  /** Change what is where, as one step for Undo. */
  const change = React.useCallback((run: () => void) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { page, record } = latest.current;
    const before = page();
    const undo = arrangement(ed);
    run();
    record(before, undo, arrangement(ed));
  }, [editorRef, latest]);

  const onMouseMove = React.useCallback((e: React.MouseEvent) => {
    const ed = editorRef.current;
    if (latest.current.readOnly || !ed || busy.current || e.buttons) return;
    const target = e.target as HTMLElement;
    if (!ed.contains(target)) return;
    // Over the gap of a row it stays with the half it was in.
    const block = blockAt(ed, target);
    if (block) show(block);
    else if (!target.closest(ROW)) setHover(null);
    else setHover(h => (h?.row === target.closest(ROW) ? h : null));
  }, [editorRef, latest, show]);
  const hide = React.useCallback(() => { if (!busy.current) setHover(null); }, []);

  /** Press on the grip: a click opens its menu, a drag carries the block. */
  const grab = React.useCallback((e: React.PointerEvent) => {
    const [ed, box, scroll] = [editorRef.current, latest.current.boxRef.current, latest.current.scrollRef.current];
    if (!hover || !ed || !box || e.button !== 0) return;
    e.preventDefault();
    const { block } = hover;
    const [x0, y0] = [e.clientX, e.clientY];
    let [x, y, moved, frame] = [x0, y0, false, 0];
    let to: Drop | null = null;
    const aim = () => {
      to = dropAt(ed, block, x, y);
      setDrop(to && lineFor(to, box));
    };
    const roll = () => {
      frame = requestAnimationFrame(roll);
      const r = scroll?.getBoundingClientRect();
      if (!scroll || !r) return;
      const by = y < r.top + SCROLL_EDGE ? -10 : y > r.bottom - SCROLL_EDGE ? 10 : 0;
      const was = scroll.scrollTop;
      if (by) scroll.scrollTop += by;
      if (scroll.scrollTop !== was) aim();
    };
    const move = (ev: PointerEvent) => {
      [x, y] = [ev.clientX, ev.clientY];
      if (!moved) {
        if (Math.hypot(x - x0, y - y0) < DRAG_PX) return;
        moved = true;
        setLifted(boxOf(block.getBoundingClientRect(), box));
        roll();
      }
      aim();
    };
    const end = (put: boolean) => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
      document.removeEventListener("keydown", key, true);
      cancelAnimationFrame(frame);
      busy.current = false;
      setDrop(null);
      setLifted(null);
      if (!moved) { if (put) setMenu(true); return; }
      const at = to;
      if (put && at) {
        ed.focus({ preventScroll: true });
        change(() => placeBlock(ed, block, at));
      }
      show(block);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      moved = true;
      end(false);
    };
    busy.current = true;
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", key, true);
  }, [editorRef, latest, hover, change, show]);

  /** Drag the line between two halves; a double click evens them out. */
  const pullSplit = React.useCallback((e: React.PointerEvent) => {
    const row = hover?.row;
    if (!row || e.button !== 0) return;
    e.preventDefault();
    const ed = editorRef.current!;
    const { page, record } = latest.current;
    const [before, undo] = [page(), arrangement(ed)];
    const move = (ev: PointerEvent) => {
      const r = row.getBoundingClientRect();
      setSplit(row, (ev.clientX - r.left) / r.width * 100);
      show(hover.block);
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      busy.current = false;
      ed.focus({ preventScroll: true });
      record(before, undo, arrangement(ed));
    };
    busy.current = true;
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up, { once: true });
  }, [editorRef, latest, hover, show]);
  const even = React.useCallback(() => {
    if (hover?.row) { const { row } = hover; change(() => setSplit(row, 50)); show(hover.block); }
  }, [hover, change, show]);

  const act = React.useCallback((what: BlockAct) => {
    const ed = editorRef.current;
    if (!hover || !ed) return;
    const { block, row } = hover;
    ed.focus({ preventScroll: true });
    change(() => {
      if (what === "delete") removeBlock(ed, block);
      else if (what === "full") { if (row) { unwrap(row); tidyRows(ed); } }
      else typeBeside(ed, block, what);
    });
    setHover(null);
  }, [editorRef, hover, change]);

  /** True when the key was about a half, and so is dealt with. */
  const onKeyDown = React.useCallback((e: React.KeyboardEvent): boolean => {
    const ed = editorRef.current;
    if (latest.current.readOnly || !ed) return false;
    setHover(null);
    if (e.key !== "Backspace" || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return false;
    if ((e.target as Element) !== ed || !backspaceInHalf(ed, change, e.repeat)) return false;
    e.preventDefault();
    return true;
  }, [editorRef, latest, change]);

  return {
    hover: readOnly ? null : hover, drop, lifted, menu, setMenu,
    onMouseMove, onMouseLeave: hide, onKeyDown, grab, pullSplit, even, act,
  };
}

export type BlockAct = Side | "full" | "delete";
export type BlockToolsState = ReturnType<typeof useBlockTools>;
