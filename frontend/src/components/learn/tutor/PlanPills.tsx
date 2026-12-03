"use client";
// The session's plan as pills under the header (Chat.dc.html's `.x-pills`):
// the proposed plan while it is open, then the approved one, each concept
// done ✓, current (filled) or still to come.
import React from "react";
import type { LoopPanelConcept } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { TUTOR_GUTTER } from "./gutter";

export function PlanPills({ concepts, cursor, currentNodeId, names }: {
  concepts: readonly LoopPanelConcept[];
  /** The approved plan's cursor (concepts before it are done); -1 before approval. */
  cursor: number;
  /** The concept being taught, if any. */
  currentNodeId: string | null;
  names: Map<string, string>;
}) {
  if (concepts.length === 0) return null;
  return (
    <div data-testid="tutor-plan-pills" className={cn("flex shrink-0 flex-wrap items-center gap-1.5 border-b border-b-border py-3", TUTOR_GUTTER)}>
      {concepts.map((c, i) => {
        const done = cursor >= 0 && i < cursor;
        const now = c.node_id === currentNodeId;
        return (
          <span key={c.node_id} data-testid={`tutor-plan-pill-${c.node_id}`} data-state={now ? "current" : done ? "done" : "todo"}
            className={cn("inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm leading-[1.3] font-medium text-text-dim",
              done && "text-text-muted", now && "border-accent bg-accent text-accent-fg")}>
            {done && <Icon name="check" size={11} />}{names.get(c.node_id) ?? c.concept_name}
            {done && <span className="sr-only"> (done)</span>}
          </span>
        );
      })}
    </div>
  );
}
