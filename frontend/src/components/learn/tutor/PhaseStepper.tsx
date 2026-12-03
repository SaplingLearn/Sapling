"use client";
import React from "react";
import type { LoopPhase } from "@/lib/api";
import { cn } from "@/lib/cn";

/** The session's four steps (wf-session's header), each with the loop phases it covers. */
const STEPS: readonly { label: string; phases: readonly LoopPhase[] }[] = [
  { label: "Check-in", phases: ["probe"] },
  { label: "Plan", phases: ["plan"] },
  { label: "Learn", phases: ["teach", "check", "feedback"] },
  { label: "Wrap-up", phases: ["close"] },
];

/** The step a loop phase belongs to (0 Check-in … 3 Wrap-up). */
export function stepOf(phase: LoopPhase): number {
  const at = STEPS.findIndex((s) => s.phases.includes(phase));
  return at < 0 ? 0 : at;
}

/**
 * Where the session is, in its header (wf-session, wf-check): Check-in · Plan ·
 * Learn · Wrap-up, from the loop's own phase. Each step is a dot and its name:
 * a passed one filled and quiet, the current one dark and bold (Learn with its
 * line under it: where the plan is), a later one hollow. An ordered list, the
 * current step marked `aria-current="step"`; a passed step says "done" to a
 * screen reader. A step the loop skipped (an empty plan teaches at once) reads
 * as passed.
 */
export function PhaseStepper({ phase, learnProgress }: {
  phase: LoopPhase;
  /** "2 of 4": where the Learn step is in the approved plan, under it while it is current. */
  learnProgress?: string | null;
}) {
  const at = stepOf(phase);
  return (
    <ol className="m-0 flex list-none flex-wrap items-start gap-x-4 gap-y-1 p-0 font-sans text-sm" aria-label="Session progress" data-testid="tutor-phase-stepper">
      {STEPS.map((step, i) => {
        const state = i < at ? "done" : i === at ? "current" : "todo";
        return (
          <li key={step.label} data-state={state} aria-current={state === "current" ? "step" : undefined}
            className={cn("flex items-start gap-1.5 whitespace-nowrap", state === "current" ? "font-semibold text-text" : "text-text-muted")}>
            <span aria-hidden className={cn("mt-1.25 box-border size-1.75 shrink-0 rounded-full border-[1.5px]",
              state === "done" && "border-ink-300 bg-ink-300", state === "current" && "border-text bg-text", state === "todo" && "border-border-strong")} />
            <span className="flex flex-col">
              {step.label}
              {state === "current" && i === 2 && learnProgress
                ? <span data-testid="tutor-learn-progress" className="text-sm font-normal text-text-muted">{learnProgress}</span> : null}
            </span>
            {state === "done" && <span className="sr-only"> (done)</span>}
          </li>
        );
      })}
    </ol>
  );
}
