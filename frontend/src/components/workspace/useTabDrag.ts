"use client";
/**
 * Dragging a tab. Along its own row it follows the pointer and the others step
 * aside, and the order changes only when it is let go; past the last tab the row
 * grows with it, which takes the plus along. Out of the row it is lifted off,
 * and goes where it is let go: in another window's row, in the middle of its
 * page, or at an edge of any page to be a window there. Escape puts it back.
 * (The tab's menu does all of it without a drag.)
 */
import React from "react";

import type { Edge } from "./workspaceModel";

/** How far the pointer moves before a press is a drag and not a click. */
const SLOP = 5;
/** How far above or under its row it is out of it. */
const OUT = 14;
/** How much of another window's page, at each edge, is for splitting it. */
const RIM = 0.25;

interface Drag {
  id: string;
  window: number;
  dx: number;
  from: number;
  to: number;
  width: number;
  /** How far the tab is past the end of the row. */
  past: number;
}

interface Box { left: number; top: number; width: number; height: number }

/** Where a lifted tab would go. `window`: the one under the pointer. */
export type Target =
  /** A window of its own at an edge of that one. */
  | { kind: "edge"; edge: Edge; window: number }
  /** The end of that one. `box`: its page. */
  | { kind: "page"; window: number; box: Box }
  /** A place in its row. `box`: the line there. */
  | { kind: "row"; window: number; to: number; box: Box };

/** A tab held out of its row. */
export interface Lift {
  id: string;
  x: number;
  y: number;
  /** Null: it would go back. */
  target: Target | null;
}

export interface TabDrop {
  onMove: (id: string, to: number, window: number) => void;
  onSplit: (id: string, edge: Edge, window: number) => void;
  /** Whether that can be done; null where there is no room for more windows. */
  canSplit: ((id: string, edge: Edge, window: number) => boolean) | null;
}

/** The empty space after the plus, which the row can grow into. */
function spaceAfter(row: HTMLElement): number {
  const bar = row.parentElement;
  const plus = row.nextElementSibling;
  if (!bar || !plus) return 0;
  const end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight || "0");
  return Math.max(0, end - plus.getBoundingClientRect().right);
}

const holds = (box: DOMRect, x: number, y: number) =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

const tabsIn = (el: Element) => [...el.querySelectorAll<HTMLElement>("[data-tab]")].map(tab => {
  const box = tab.getBoundingClientRect();
  return { id: tab.dataset.tab, left: box.left, right: box.right, top: box.top, height: box.height, middle: box.left + box.width / 2, width: box.width };
});

/** The edge of `page` the pointer is at, of those that can be split at. */
function edgeAt(page: Box, x: number, y: number, can: (edge: Edge) => boolean, all: boolean): Edge | null {
  const [fx, fy] = [(x - page.left) / page.width, (y - page.top) / page.height];
  const far: [Edge, number][] = [["left", fx], ["right", 1 - fx], ["top", fy], ["bottom", 1 - fy]];
  const [nearest] = far.filter(([edge, by]) => (all || by < RIM) && can(edge)).sort((a, b) => a[1] - b[1]);
  return nearest?.[0] ?? null;
}

/** What is under the pointer, for a tab from `from`. */
function targetAt(root: HTMLElement, from: number, x: number, y: number, can: (edge: Edge, window: number) => boolean): Target | null {
  const all = root.getBoundingClientRect();
  if (!holds(all, x, y)) return null;
  const bars = [...root.querySelectorAll<HTMLElement>("[data-window]")].map(el => ({ el, box: el.getBoundingClientRect() }));
  // The lowest row in its column that is over the pointer.
  const window = bars.findLastIndex(({ box }) => x >= box.left && x <= box.right && y >= box.top);
  if (window < 0) return null;
  const { el, box } = bars[window];
  if (y <= box.bottom) {
    if (window === from) return null;
    const tabs = tabsIn(el);
    const to = tabs.filter(t => t.middle < x).length;
    const at = tabs[to]?.left ?? tabs.at(-1)?.right ?? box.left;
    return { kind: "row", window, to, box: { left: at, top: box.top, width: 2, height: box.height } };
  }
  const under = bars.find(b => b.box.left === box.left && b.box.top > box.top);
  const page = { left: box.left, top: box.bottom, width: box.width, height: (under?.box.top ?? all.bottom) - box.bottom };
  const edge = edgeAt(page, x, y, e => can(e, window), window === from);
  if (edge) return { kind: "edge", edge, window };
  return window === from ? null : { kind: "page", window, box: page };
}

export function useTabDrag(rootRef: React.RefObject<HTMLElement | null>, { onMove, onSplit, canSplit }: TabDrop) {
  const [lift, setLift] = React.useState<Lift | null>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  /** A drag just ended, so the click that comes with it is not one. */
  const dragged = React.useRef(false);
  const stop = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stop.current?.(), []);

  const onPointerDown = React.useCallback((e: React.PointerEvent<HTMLElement>, id: string, window_: number) => {
    dragged.current = false;
    if (e.button !== 0 || e.pointerType === "touch") return;
    const root = rootRef.current;
    const row = e.currentTarget.parentElement;
    if (!row || !root) return;
    const startX = e.clientX;
    const boxes = tabsIn(row);
    const from = boxes.findIndex(b => b.id === id);
    if (from < 0) return;
    const edge = row.getBoundingClientRect();
    const least = Math.min(0, edge.left - boxes[from].left);
    const most = Math.max(0, edge.right + spaceAfter(row) - boxes[from].right);
    let last: Drag | null = null;
    let held: Lift | null = null;

    /** Out of its row, where there can be more than one window. */
    const over = (ev: PointerEvent): Lift | null => {
      const { clientX: x, clientY: y } = ev;
      const inRow = y > edge.top - OUT && y < edge.bottom + OUT;
      if (!canSplit) return null;
      const target = targetAt(root, window_, x, y, (edge, at) => canSplit(id, edge, at));
      return inRow && target?.kind !== "row" ? null : { id, x, y, target };
    };
    const move = (ev: PointerEvent) => {
      const moved = ev.clientX - startX;
      held = over(ev);
      setLift(held);
      if (held) {
        dragged.current = true;
        last = null;
        setDrag(null);
        return;
      }
      if (!last && !dragged.current && Math.abs(moved) < SLOP) return;
      const middle = boxes[from].middle + moved;
      // The tab stops at the ends of the bar; the pointer still says the place.
      const dx = Math.min(most, Math.max(least, moved));
      const to = boxes.filter((b, i) => i !== from && b.middle < middle).length;
      last = { id, window: window_, dx, from, to, width: boxes[from].width, past: Math.max(0, boxes[from].right + dx - edge.right) };
      dragged.current = true;
      setDrag(last);
    };
    const end = () => {
      stop.current?.();
      const target = held?.target;
      if (target?.kind === "edge") onSplit(id, target.edge, target.window);
      else if (target) onMove(id, target.kind === "row" ? target.to : Infinity, target.window);
      else if (!held && last && last.to !== from) onMove(id, last.to, window_);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      stop.current?.();
    };
    const cancel = () => stop.current?.();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    stop.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      stop.current = null;
      setDrag(null);
      setLift(null);
    };
  }, [rootRef, onMove, onSplit, canSplit]);

  /** One row's part of it. */
  const rowOf = (window: number) => {
    const mine = drag?.window === window ? drag : null;
    return {
      lifted: lift?.id ?? null,
      dragging: mine?.id ?? null,
      past: mine?.past ?? 0,
      /** How far the tab at `index` is from its own place, in pixels. */
      shift: (id: string, index: number): number => {
        if (!mine) return 0;
        if (id === mine.id) return mine.dx;
        if (index > mine.from && index <= mine.to) return -mine.width;
        if (index < mine.from && index >= mine.to) return mine.width;
        return 0;
      },
      onPointerDown: (e: React.PointerEvent<HTMLElement>, id: string) => onPointerDown(e, id, window),
      wasDrag: () => dragged.current,
    };
  };
  return { lift, rowOf };
}

export type RowDrag = ReturnType<ReturnType<typeof useTabDrag>["rowOf"]>;
