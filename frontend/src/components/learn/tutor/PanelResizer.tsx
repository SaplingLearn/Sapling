"use client";
// The gap between the conversation and the artifacts panel, and the handle that
// resizes the panel: drag it, or focus it and use the arrow keys (Shift for
// bigger steps, Home/End for the narrowest/widest), and double-click or press
// Enter to put the panel back to its usual width. A vertical window splitter
// (WAI-ARIA APG): its value is the panel's width in px.
import React, { useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { PANEL_GAP_W, PANEL_MIN_W, PANEL_STEP } from "./panelWidth";

export function PanelResizer({ width, max, onResize, onReset, controls }: {
  /** The panel's width on screen. */
  width: number;
  /** The widest it can be now. */
  max: number;
  /** A new width; `save` at a drag's end and on a key press. */
  onResize: (w: number, save: boolean) => void;
  onReset: () => void;
  /** The id of the panel it resizes (aria-controls). */
  controls?: string;
}) {
  const drag = useRef<{ x: number; w: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const end = (el: HTMLElement, pointerId: number) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    document.body.style.removeProperty("user-select");
    document.body.style.removeProperty("cursor");
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    if (d) onResize(d.last, true);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? PANEL_STEP * 4 : PANEL_STEP;
    // The panel is on the right: the handle moving left widens it.
    const to =
      e.key === "ArrowLeft" ? width + step
      : e.key === "ArrowRight" ? width - step
      : e.key === "Home" ? PANEL_MIN_W
      : e.key === "End" ? max
      : null;
    if (e.key === "Enter") { e.preventDefault(); onReset(); return; }
    if (to === null) return;
    e.preventDefault();
    onResize(to, true);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the artifacts panel"
      aria-controls={controls}
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN_W}
      aria-valuemax={Number.isFinite(max) ? max : undefined}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      data-testid="tutor-panel-resize"
      data-dragging={dragging ? "true" : "false"}
      style={{ width: PANEL_GAP_W }}
      className="group relative z-10 flex flex-none cursor-col-resize touch-none items-center justify-center outline-none before:absolute before:inset-y-0 before:-inset-x-1.5 before:content-['']"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w: width, last: width };
        setDragging(true);
        document.body.style.userSelect = "none";
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.last = d.w + (d.x - e.clientX);
        onResize(d.last, false);
      }}
      onPointerUp={(e) => end(e.currentTarget, e.pointerId)}
      onPointerCancel={(e) => end(e.currentTarget, e.pointerId)}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    >
      <span aria-hidden="true"
        className={cn(
          "relative h-10 w-1 rounded-full bg-border transition-colors [[data-shell-aside]_&]:bg-bg/60",
          "group-hover:bg-text-muted group-focus-visible:bg-accent",
          dragging && "bg-accent",
        )} />
    </div>
  );
}
