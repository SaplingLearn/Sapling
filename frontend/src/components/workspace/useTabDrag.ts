"use client";
/**
 * Dragging a tab. Along its own row it follows the pointer and the others step
 * aside, and the order changes only when it is let go; past the last tab the row
 * grows with it, which takes the plus along. Out of the row it is lifted off,
 * and goes where it is let go: in the other window's row, on its page, or on a
 * side of the page to be a window there. Escape puts it back.
 * (The tab's menu does all of it without a drag.)
 */
import React from "react";

import type { Side } from "./workspaceModel";

/** How far the pointer moves before a press is a drag and not a click. */
const SLOP = 5;
/** How far above or under its row it is out of it. */
const OUT = 14;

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

/** Where a lifted tab would go. */
export type Target =
  /** A window of its own, where there is one. `box`: the page. */
  | { kind: "side"; side: Side; box: Box }
  /** The end of the other window. `box`: its page. */
  | { kind: "page"; window: number; box: Box }
  /** A place in the other window's row. `box`: the line there. */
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
  /** Null where there is no room for two windows. */
  onSplit: ((id: string, side: Side) => void) | null;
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

/** What is under the pointer, for a tab from `from`. */
function targetAt(root: HTMLElement, from: number, x: number, y: number): Target | null {
  const all = root.getBoundingClientRect();
  const bars = [...root.querySelectorAll<HTMLElement>("[data-window]")];
  if (!holds(all, x, y)) return null;
  for (const [window, bar] of bars.entries()) {
    const box = bar.getBoundingClientRect();
    if (x < box.left || x > box.right) continue;
    if (y <= box.bottom) {
      if (window === from) return null;
      const tabs = tabsIn(bar);
      const to = tabs.filter(t => t.middle < x).length;
      const at = tabs[to]?.left ?? tabs.at(-1)?.right ?? box.left;
      return { kind: "row", window, to, box: { left: at, top: box.top, width: 2, height: box.height } };
    }
    const page = { left: box.left, top: box.bottom, width: box.width, height: all.bottom - box.bottom };
    if (bars.length < 2) return { kind: "side", side: x < box.left + box.width / 2 ? "left" : "right", box: page };
    return window === from ? null : { kind: "page", window, box: page };
  }
  return null;
}

export function useTabDrag(rootRef: React.RefObject<HTMLElement | null>, { onMove, onSplit }: TabDrop) {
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

    /** Out of its row, where there can be another window to go to. */
    const over = (ev: PointerEvent): Lift | null => {
      const { clientX: x, clientY: y } = ev;
      const inRow = y > edge.top - OUT && y < edge.bottom + OUT;
      if (!onSplit) return null;
      const target = targetAt(root, window_, x, y);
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
      if (target?.kind === "side") onSplit?.(id, target.side);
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
  }, [rootRef, onMove, onSplit]);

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
