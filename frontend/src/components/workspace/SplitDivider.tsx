"use client";
/**
 * The line between two windows, beside or on top of each other. Drag it, or
 * focus it and use the arrow keys (Shift for bigger steps, Home and End for the
 * ends). A double click, or Enter, makes the two equal.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { LEAST, lineAt, type Axis } from "./layout";

interface Props {
  /** `x`: between the columns. `y`: between a column's two windows. */
  axis: Axis;
  /** The left or upper one's share. */
  share: number;
  onResize: (share: number) => void;
  /** The column, for one within it. */
  within?: { left: string; right: string };
  label: string;
  /** The ids of the pages on both sides. */
  controls: string;
}

const LINE = {
  x: "inset-y-0 w-3 -translate-x-1/2 cursor-col-resize before:inset-y-0 before:left-1/2 before:w-px",
  y: "h-3 -translate-y-1/2 cursor-row-resize before:inset-x-0 before:top-1/2 before:h-px",
};

export function SplitDivider({ axis, share, onResize, within, label, controls }: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = React.useState(false);

  /** A share that leaves each window its least size. */
  const fit = (wanted: number) => {
    const all = ref.current?.parentElement;
    const size = (axis === "x" ? all?.clientWidth : all?.clientHeight) ?? 0;
    const least = size ? Math.min(0.5, LEAST[axis] / size) : 0;
    return Math.min(1 - least, Math.max(least, wanted));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    // From what is on the page, which a small window may have limited.
    const at = fit(share);
    const [less, more] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    const to = { [less]: at - step, [more]: at + step, Home: 0, End: 1, Enter: 0.5 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onResize(fit(to));
  };
  const percent = Math.round(share * 100);

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${axis === "x" ? "Left" : "Top"} ${percent}%`}
      tabIndex={0}
      title="Drag to resize. Double-click to make both equal."
      data-testid={axis === "x" ? "workspace-divider" : "workspace-divider-row"}
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={e => {
        const box = dragging && ref.current?.parentElement?.getBoundingClientRect();
        if (!box) return;
        onResize(fit(axis === "x" ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height));
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => onResize(0.5)}
      onKeyDown={onKeyDown}
      style={axis === "x" ? { left: lineAt(share, axis) } : { ...within, top: lineAt(share, axis) }}
      className={cn(
        "group absolute z-31 flex items-center justify-center touch-none select-none outline-none before:absolute before:bg-border", LINE[axis],
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative rounded-full bg-border-strong transition-colors group-hover:bg-text-muted group-focus-visible:bg-accent group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent",
          axis === "x" ? "h-[--spacing(10)] w-1" : "w-10 h-1", dragging && "bg-accent",
        )}
      />
    </div>
  );
}
