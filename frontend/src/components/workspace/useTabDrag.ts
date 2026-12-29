"use client";
/**
 * Dragging a tab along the row: it follows the pointer and the others step
 * aside, and the order changes only when it is let go. Escape puts it back.
 * Past the last tab the row grows with it, which takes the plus along.
 * Held over the page instead, it is lifted out of the row, and let go there it
 * takes that side of the page.
 * (The tab's menu does both without a drag.)
 */
import React from "react";

import type { Side } from "./workspaceModel";

/** How far the pointer moves before a press is a drag and not a click. */
const SLOP = 5;
/** How far under the row it is out of it. */
const OUT = 14;

interface Drag {
  id: string;
  dx: number;
  from: number;
  to: number;
  width: number;
  /** How far the tab is past the end of the row. */
  past: number;
}

/** A tab held over the page. */
export interface Lift {
  id: string;
  /** The side it would take. */
  side: Side;
  x: number;
  y: number;
  page: { left: number; top: number; width: number; height: number };
}

/** The empty space after the plus, which the row can grow into. */
function spaceAfter(row: HTMLElement): number {
  const bar = row.parentElement;
  const plus = row.nextElementSibling;
  if (!bar || !plus) return 0;
  const end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight || "0");
  return Math.max(0, end - plus.getBoundingClientRect().right);
}

export function useTabDrag(
  rowRef: React.RefObject<HTMLElement | null>,
  onMove: (id: string, to: number) => void,
  /** The page, where there is room for two side by side. */
  pageRef: React.RefObject<HTMLElement | null> | null,
  onPutBeside: (id: string, side: Side) => void,
) {
  const [lift, setLift] = React.useState<Lift | null>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  /** A drag just ended, so the click that comes with it is not one. */
  const dragged = React.useRef(false);
  const stop = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stop.current?.(), []);

  const onPointerDown = React.useCallback((e: React.PointerEvent<HTMLElement>, id: string) => {
    dragged.current = false;
    if (e.button !== 0 || e.pointerType === "touch") return;
    const row = rowRef.current;
    if (!row) return;
    const startX = e.clientX;
    const boxes = [...row.querySelectorAll<HTMLElement>("[data-tab]")].map(el => {
      const box = el.getBoundingClientRect();
      return { id: el.dataset.tab, left: box.left, right: box.right, middle: box.left + box.width / 2, width: box.width };
    });
    const from = boxes.findIndex(b => b.id === id);
    if (from < 0) return;
    const edge = row.getBoundingClientRect();
    const least = Math.min(0, edge.left - boxes[from].left);
    const most = Math.max(0, edge.right + spaceAfter(row) - boxes[from].right);
    let last: Drag | null = null;
    let held: Lift | null = null;
    const page = pageRef?.current?.getBoundingClientRect();

    /** Over the page: out of the row, and which side the pointer is on. */
    const over = (ev: PointerEvent): Lift | null => {
      if (!page || ev.clientY < page.top + OUT || ev.clientY > page.bottom
        || ev.clientX < page.left || ev.clientX > page.right) return null;
      return { id, side: ev.clientX < page.left + page.width / 2 ? "left" : "right", x: ev.clientX, y: ev.clientY, page };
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
      last = { id, dx, from, to, width: boxes[from].width, past: Math.max(0, boxes[from].right + dx - edge.right) };
      dragged.current = true;
      setDrag(last);
    };
    const end = () => {
      stop.current?.();
      if (held) onPutBeside(id, held.side);
      else if (last && last.to !== from) onMove(id, last.to);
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
  }, [rowRef, onMove, pageRef, onPutBeside]);

  /** How far the tab at `index` is from its own place, in pixels. */
  const shift = (id: string, index: number): number => {
    if (!drag) return 0;
    if (id === drag.id) return drag.dx;
    if (index > drag.from && index <= drag.to) return -drag.width;
    if (index < drag.from && index >= drag.to) return drag.width;
    return 0;
  };

  return { lift, dragging: drag?.id ?? null, past: drag?.past ?? 0, shift, onPointerDown, wasDrag: () => dragged.current };
}
