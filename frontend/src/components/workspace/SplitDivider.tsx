"use client";
/**
 * The line between two tabs shown side by side. Drag it, or focus it and use
 * the arrow keys (Shift for bigger steps, Home and End for the ends). A double
 * click, or Enter, makes the two sides equal.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { leftWidth, LEAST } from "./Pane";

interface Props {
  share: number;
  onResize: (share: number) => void;
  /** The ids of the two pages. */
  controls: string;
}

export function SplitDivider({ share, onResize, controls }: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = React.useState(false);

  /** A share that leaves each side its least width. */
  const fit = (wanted: number) => {
    const width = ref.current?.parentElement?.clientWidth ?? 0;
    const least = width ? Math.min(0.5, LEAST / width) : 0;
    return Math.min(1 - least, Math.max(least, wanted));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    // From what is on the page, which a narrow window may have limited.
    const at = fit(share);
    const to = { ArrowLeft: at - step, ArrowRight: at + step, Home: 0, End: 1, Enter: 0.5 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onResize(fit(to));
  };

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the two sides"
      aria-controls={controls}
      aria-valuenow={Math.round(share * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`Left side ${Math.round(share * 100)}%`}
      tabIndex={0}
      title="Drag to resize. Double-click to make both sides equal."
      data-testid="workspace-divider"
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={e => {
        const box = dragging && ref.current?.parentElement?.getBoundingClientRect();
        if (box) onResize(fit((e.clientX - box.left) / box.width));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => onResize(0.5)}
      onKeyDown={onKeyDown}
      style={{ left: leftWidth(share) }}
      className="group absolute inset-y-0 z-2 w-3 -translate-x-1/2 flex items-center justify-center cursor-col-resize touch-none select-none outline-none before:absolute before:inset-y-0 before:left-1/2 before:w-px before:bg-border"
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative h-10 w-1 rounded-full bg-border-strong transition-colors group-hover:bg-text-muted group-focus-visible:bg-accent group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent",
          dragging && "bg-accent",
        )}
      />
    </div>
  );
}
