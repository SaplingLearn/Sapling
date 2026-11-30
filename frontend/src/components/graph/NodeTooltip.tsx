"use client";

import React from "react";
import type { GraphNode } from "@/lib/data";

/**
 * The hover tooltip: name, course, mastery bar, tier and last studied. Its
 * position is seeded from `pos` when it mounts; pointer moves then write it
 * directly (see `tooltipRef`).
 */
export function renderTooltip(
  hovered: GraphNode,
  ref: React.RefObject<HTMLDivElement | null>,
  pos: { x: number; y: number },
  color: string,
  mastery: number,
) {
  return (
    <div
      ref={ref}
      className="fixed bg-bg-panel border border-border-strong rounded-md py-2.5 px-3 shadow-md pointer-events-none z-50 text-sm min-w-50" style={{ left: pos.x + 14, top: pos.y + 14 }}
    >
      <div className="font-display text-base mb-1">{hovered.name}</div>
      <div className="flex items-center gap-1.5 text-text-dim">
        <span className="w-2 h-2 rounded-[50%]" style={{ background: color }} />
        {hovered.is_subject_root ? "Course" : hovered.subject}
      </div>
      <div className="mt-2">
        <div
          className="flex justify-between text-xs text-text-muted mb-1"
        >
          <span>{hovered.is_subject_root ? "Avg. mastery" : "Mastery"}</span>
          <span className="mono text-text">
            {Math.round(mastery * 100)}%
          </span>
        </div>
        <div
          className="h-1 bg-bg-soft rounded-[var(--r-full)] overflow-hidden"
        >
          <div
            className="w-full h-full [transform-origin:left] [transition:transform_var(--dur)_var(--ease)]" style={{ background: color, transform: `scaleX(${mastery})` }}
          />
        </div>
      </div>
      {!hovered.is_subject_root && (
        <div className="mt-1.5 text-text-dim text-xs capitalize">
          {hovered.mastery_tier}
          {hovered.last_studied_at && <> · {hovered.last_studied_at}</>}
        </div>
      )}
    </div>
  );
}
