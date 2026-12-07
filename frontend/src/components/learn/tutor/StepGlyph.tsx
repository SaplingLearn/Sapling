// A step's status mark (boards 3, 4, 5, 13 `.hf-g`): a 16px circle. Done is
// filled forest with a white tick, the current one a forest ring around a dot,
// one being checked a forest ring half filled, the rest an empty ring.
// Decorative: the row it sits in says the state in words. The empty ring is
// --ink-400 (3.34:1 on the sidebar's --bg-subtle; --border-strong was 1.3:1),
// so a session still to do is visible as a ring, not a gap (WCAG 1.4.11).
import React from "react";
import { cn } from "@/lib/cn";
import { TickGlyph } from "./TutorIcons";

export type StepState = "done" | "current" | "todo" | "checking";

/** What each state says to a screen reader, beside the row's name. */
export const STEP_WORDS: Record<StepState, string> = {
  done: "done",
  current: "now",
  todo: "to do",
  checking: "checking",
};

export function StepGlyph({ state, className }: { state: StepState; className?: string }) {
  return (
    <span aria-hidden="true" data-glyph={state}
      className={cn("box-border grid size-4 shrink-0 place-items-center rounded-full border-[length:--spacing(0.375)] border-ink-400 bg-bg-panel text-accent-fg",
        state === "done" && "border-brand-forest bg-brand-forest",
        (state === "current" || state === "checking") && "border-2 border-brand-forest",
        className)}>
      {state === "done" && <TickGlyph size={10} width={3} />}
      {state === "current" && <i className="block size-1.5 rounded-full bg-brand-forest" />}
      {state === "checking" && (
        // the left half filled: an answer is being checked
        <svg width="12" height="12" viewBox="0 0 12 12" focusable="false" className="text-brand-forest">
          <path d="M6 0a6 6 0 0 0 0 12z" fill="currentColor" />
        </svg>
      )}
    </span>
  );
}
