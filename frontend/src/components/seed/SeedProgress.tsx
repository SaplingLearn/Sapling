"use client";
import React from "react";
import { StatusDot } from "@/components/ui/StatusDot";
import { cn } from "@/lib/cn";
import type { SeedStageKey } from "@/lib/types";
import { formatElapsed, stageStatuses, type StageView } from "./seedStages";
import { useElapsed } from "./useElapsed";

export type SeedProgressState = "waiting" | "running" | "done" | "failed";

export interface SeedProgressProps {
  state: SeedProgressState;
  /** The stage the run is on (or stopped at). Ignored while `waiting`. */
  stage?: SeedStageKey | string | null;
  /** This run has nothing to clear: `wipe` is left out. */
  skipWipe?: boolean;
  /** When the run started (ISO or epoch ms); else counted from when it began running here. */
  startedAt?: string | number | null;
  /** The stages are a timetable, not the server's word (the cloud seed). */
  estimated?: boolean;
  /** A heading above the steps ("Adding Biology to Maya's account"). */
  title?: React.ReactNode;
  /** The title heading, focusable (tabIndex -1), for a caller that moves focus to it. */
  titleRef?: React.Ref<HTMLHeadingElement>;
  testid?: string;
  className?: string;
}

function liveText(state: SeedProgressState, stages: StageView[]): string {
  const shown = stages.filter((s) => s.status !== "skipped");
  const at = shown.findIndex((s) => s.status === "current" || s.status === "failed");
  if (state === "waiting") return "Waiting to start";
  if (state === "done") return "All steps done";
  if (at < 0) return "Starting";
  const step = `step ${at + 1} of ${shown.length}: ${shown[at].label}`;
  return state === "failed" ? `Stopped at ${step}` : `Step ${at + 1} of ${shown.length}: ${shown[at].label}`;
}

/**
 * A seed run's stages (seedStages.ts) as a list: done, in progress, to do,
 * failed. The line above the list says which step of how many, in a
 * `role="status"` region that is on the page from the first render, so each
 * new step is announced; the elapsed time sits outside it (a ticking clock
 * would be read out every second). The list (never the status line's
 * ancestor, which would hold its announcements back) is `aria-busy` while the
 * run goes.
 */
export function SeedProgress({ state, stage = null, skipWipe = false, startedAt, estimated = false, title, titleRef, testid, className }: SeedProgressProps) {
  const running = state === "running" || state === "waiting";
  const elapsed = useElapsed(startedAt, state === "running");
  const stages = stageStatuses(state === "waiting" ? null : stage, {
    skipWipe,
    done: state === "done",
    failed: state === "failed",
  }).filter((s) => s.status !== "skipped");
  // Running but no stage reported yet: the first one is under way.
  const view = state === "running" && !stages.some((s) => s.status === "current")
    ? stages.map((s, i) => (i === 0 ? { ...s, status: "current" as const } : s))
    : stages;

  return (
    <div data-testid={testid} data-state={state} className={cn("grid gap-2", className)}>
      {title && <h3 ref={titleRef} tabIndex={titleRef ? -1 : undefined} className="text-lg font-semibold text-text m-0">{title}</h3>}
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <p role="status" data-testid={testid ? `${testid}-status` : undefined} className="text-md font-medium text-text m-0">
          {liveText(state, view)}
        </p>
        {state !== "waiting" && (
          <span data-testid={testid ? `${testid}-elapsed` : undefined} className="text-sm text-text-muted [font-variant-numeric:tabular-nums]">
            {formatElapsed(elapsed)} elapsed
          </span>
        )}
      </div>
      <ol data-testid={testid ? `${testid}-steps` : undefined} aria-busy={running} className="list-none p-0 m-0 rounded-md border border-border bg-bg-panel">
        {view.map((s, i) => (
          <li
            key={s.key}
            data-stage={s.key}
            data-status={s.status}
            aria-current={s.status === "current" ? "step" : undefined}
            className={cn("flex items-center justify-between gap-3 py-2.5 px-3.5", i > 0 && "border-t border-t-border")}
          >
            <span className={cn("text-md min-w-0", s.status === "todo" ? "text-text-muted" : "text-text", s.status === "current" && "font-semibold")}>
              {s.label}
            </span>
            <StageState status={s.status} />
          </li>
        ))}
      </ol>
      {estimated && state === "running" && (
        <p className="text-sm text-text-muted m-0">
          Steps are estimated from a typical run: the server reports once, when everything is written.
        </p>
      )}
    </div>
  );
}

function StageState({ status }: { status: StageView["status"] }) {
  if (status === "current") {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-text whitespace-nowrap">
        <Spinner />
        In progress
      </span>
    );
  }
  if (status === "done") return <StatusDot tone="ok" size="sm">Done</StatusDot>;
  if (status === "failed") return <StatusDot tone="attention" size="sm">Failed</StatusDot>;
  return <StatusDot tone="off" size="sm">To do</StatusDot>;
}

/** The current step's mark: turns, unless motion is reduced (then a still ring). */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("w-3.5 h-3.5 shrink-0 text-accent animate-spin motion-reduce:animate-none", className)}>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
