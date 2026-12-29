"use client";
/**
 * Dragging a tab along the row: it follows the pointer and the others step
 * aside, and the order changes only when it is let go. Escape puts it back.
 * (The tab's menu moves it without a drag.)
 */
import React from "react";

/** How far the pointer moves before a press is a drag and not a click. */
const SLOP = 5;

interface Drag { id: string; dx: number; from: number; to: number; width: number }

export function useTabDrag(
  rowRef: React.RefObject<HTMLElement | null>,
  onMove: (id: string, to: number) => void,
) {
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
      return { id: el.dataset.tab, middle: box.left + box.width / 2, width: box.width };
    });
    const from = boxes.findIndex(b => b.id === id);
    if (from < 0) return;
    let last: Drag | null = null;

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!last && Math.abs(dx) < SLOP) return;
      const middle = boxes[from].middle + dx;
      const to = boxes.filter((b, i) => i !== from && b.middle < middle).length;
      last = { id, dx, from, to, width: boxes[from].width };
      dragged.current = true;
      setDrag(last);
    };
    const end = () => {
      stop.current?.();
      if (last && last.to !== from) onMove(id, last.to);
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
    };
  }, [rowRef, onMove]);

  /** How far the tab at `index` is from its own place, in pixels. */
  const shift = (id: string, index: number): number => {
    if (!drag) return 0;
    if (id === drag.id) return drag.dx;
    if (index > drag.from && index <= drag.to) return -drag.width;
    if (index < drag.from && index >= drag.to) return drag.width;
    return 0;
  };

  return { dragging: drag?.id ?? null, shift, onPointerDown, wasDrag: () => dragged.current };
}
