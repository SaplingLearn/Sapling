"use client";

import React from "react";
import { createPortal } from "react-dom";

/**
 * The knowledge graph's zoom controls: zoom in, zoom out, reset.
 *
 * By default a small vertical stack in the graph's top-right corner. With a
 * `slot` (an element the host owns), the same buttons render there instead,
 * as a compact horizontal bar, so a host can put them anywhere on its page
 * (the dashboard's graph stage puts them in its bottom bar, apart from the
 * graph, which moves). The handlers stay the graph's either way.
 */
export function GraphZoomControls({
  top,
  slot,
  onZoomIn,
  onZoomOut,
  onReset,
}: {
  /** Stack only: the stack's top offset inside the graph. */
  top: number;
  slot?: HTMLElement | null;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}) {
  if (slot) {
    const btn = "w-7.5 h-6.5 rounded-xs grid place-items-center text-text bg-transparent border-0 cursor-pointer hover:bg-bg-subtle";
    return createPortal(
      <div data-testid="graph-zoom-controls" data-layout="bar" role="group" aria-label="Graph view" className="flex items-center gap-0.5">
        <button type="button" data-testid="graph-zoom-out" className={btn} onClick={onZoomOut} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" data-testid="graph-zoom-in" className={btn} onClick={onZoomIn} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" data-testid="graph-zoom-reset" className={btn} onClick={onReset} aria-label="Reset view" title="Reset view">⟲</button>
      </div>,
      slot,
    );
  }
  return (
    <div
      data-testid="graph-zoom-controls"
      role="group"
      aria-label="Graph view"
      className="absolute right-3 flex flex-col gap-1 bg-bg-panel border border-border rounded-sm p-1 shadow-sm" style={{ top }}
    >
      <button data-testid="graph-zoom-in" className="btn btn--ghost btn--sm py-0.5 px-2 font-sans" onClick={onZoomIn} aria-label="Zoom in" title="Zoom in">
        +
      </button>
      <button data-testid="graph-zoom-out" className="btn btn--ghost btn--sm py-0.5 px-2 font-sans" onClick={onZoomOut} aria-label="Zoom out" title="Zoom out">
        −
      </button>
      <button data-testid="graph-zoom-reset" className="btn btn--ghost btn--sm py-0.5 px-2 text-2xs" onClick={onReset} aria-label="Reset view" title="Reset view">
        ⟲
      </button>
    </div>
  );
}
