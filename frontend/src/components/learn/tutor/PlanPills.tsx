"use client";
// The session's plan as pills under the header (Chat.dc.html's `.x-pills`):
// the proposed plan while it is open, then the approved one, each concept
// checked ✓ (a graded answer this session), current (filled), passed with no
// check (dashed, no tick: the plan moved on because no question was ready), or
// still to come. A tick never means only that the plan's cursor went by. The strip opens and closes by
// its height (lib/motion `collapse`), as the notices under it do: the plan
// lands a moment after its session's page, and the conversation eases down
// for it instead of jumping (owner, 2026-12-03). A strip that is there on the
// first render is not animated.
import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";
import type { LoopPanelConcept } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { TUTOR_GUTTER } from "./gutter";

/** Why a passed concept has no tick. */
export const PILL_SKIPPED = "No question was ready, so this one wasn't checked";

export function PlanPills({ concepts, cursor, currentNodeId, checked, names }: {
  concepts: readonly LoopPanelConcept[];
  /** The approved plan's cursor (concepts before it are done); -1 before approval. */
  cursor: number;
  /** The concept being taught, if any. */
  currentNodeId: string | null;
  /** The concepts the student answered a graded question on this session. */
  checked: readonly string[];
  names: Map<string, string>;
}) {
  const m = useMotionPresets();
  return (
    <AnimatePresence initial={false}>
    {concepts.length > 0 && (
    // The bare wrapper carries the height tween, so the padded strip closes to nothing.
    <motion.div key="plan-pills" {...m.collapse}>
    <div data-testid="tutor-plan-pills" className={cn("flex shrink-0 flex-wrap items-center gap-1.5 border-b border-b-border py-3", TUTOR_GUTTER)}>
      {concepts.map((c, i) => {
        const passed = cursor >= 0 && i < cursor;
        const now = c.node_id === currentNodeId;
        const done = passed && checked.includes(c.node_id);
        const skipped = passed && !done;
        return (
          <span key={c.node_id} data-testid={`tutor-plan-pill-${c.node_id}`} data-state={now ? "current" : done ? "done" : skipped ? "skipped" : "todo"}
            title={skipped && !now ? PILL_SKIPPED : undefined}
            className={cn("inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm leading-[1.3] font-medium text-text-dim",
              passed && "text-text-muted", skipped && "border-dashed border-border-strong", now && "border-solid border-accent bg-accent text-accent-fg")}>
            {done && !now && <Icon name="check" size={11} />}{names.get(c.node_id) ?? c.concept_name}
            {!now && done && <span className="sr-only"> (checked)</span>}
            {!now && skipped && <span className="sr-only"> (not checked)</span>}
          </span>
        );
      })}
    </div>
    </motion.div>
    )}
    </AnimatePresence>
  );
}
