"use client";

/**
 * Dragging, with the keyboard path kept (Phase 3 steps 8–9).
 *
 * The design handoff asks four types to be dragged — "Drag labels onto the
 * diagram", "Drag the cards into the right order", "Drop each item into the
 * right group", "Drag markers along the scale" — and A135 requires every
 * drag type to be reachable without one.
 *
 * Those are not in tension: dragging is an ADDITION here, never the only
 * way in. The same `pick` and `drop` that the buttons call are what a drag
 * ends up calling, so the two paths cannot drift — there is one place an
 * item moves, and the pointer and the keyboard both go through it.
 *
 * Built on the HTML drag-and-drop events rather than pointer maths: they
 * carry the browser's own drag image, respect the OS's drag threshold, and
 * are what a screen reader and a touch device already know how to ignore.
 */

import React from "react";

export interface DragHandlers {
  /** Spread onto the thing being picked up. */
  source: (index: number) => {
    draggable: boolean;
    onDragStart: (e: React.DragEvent) => void;
    onDragEnd: () => void;
  };
  /** Spread onto the thing it lands on. */
  target: (id: string | number) => {
    onDragOver: (e: React.DragEvent) => void;
    onDragEnter: (e: React.DragEvent) => void;
    onDragLeave: () => void;
    onDrop: (e: React.DragEvent) => void;
    "data-drop-active": boolean | undefined;
  };
  /** What is mid-drag, for styling the source. */
  dragging: number | null;
  /** What it is hovering, for styling the target. */
  over: string | number | null;
}

/**
 * `onDrop(sourceIndex, targetId)` is the SAME function the click path
 * calls. That is the whole design: one mover, two ways to reach it.
 */
export function useDragDrop(
  onDrop: (source: number, target: string | number) => void,
  enabled = true,
): DragHandlers {
  const [dragging, setDragging] = React.useState<number | null>(null);
  const [over, setOver] = React.useState<string | number | null>(null);

  const source = (index: number) => ({
    draggable: enabled,
    onDragStart: (e: React.DragEvent) => {
      setDragging(index);
      // Some browsers refuse to start a drag with no payload, and Firefox
      // needs the data set before dragstart returns. Optional because not
      // every environment supplies one — the React state above is the
      // source of truth, and the payload is the fallback.
      e.dataTransfer?.setData("text/plain", String(index));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    },
    onDragEnd: () => {
      setDragging(null);
      setOver(null);
    },
  });

  const target = (id: string | number) => ({
    onDragOver: (e: React.DragEvent) => {
      // Without preventDefault the browser refuses the drop entirely —
      // the single commonest way HTML drag-and-drop silently does nothing.
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    },
    onDragEnter: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(id);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      // React state first, the payload second: the state is set by our own
      // dragstart and is the thing a test or a stripped-down environment
      // can rely on.
      const raw = e.dataTransfer?.getData("text/plain") ?? "";
      const index = dragging ?? (raw === "" ? NaN : Number(raw));
      setDragging(null);
      setOver(null);
      if (Number.isInteger(index) && index >= 0) onDrop(index, id);
    },
    "data-drop-active": over === id ? true : undefined,
  });

  return { source, target, dragging, over };
}
