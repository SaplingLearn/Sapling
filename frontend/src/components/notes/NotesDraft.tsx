"use client";
/**
 * What the Notes page shows around Create Notes: the offer on a document that
 * has none, the line under notes that are being written, and the way to carry
 * on with notes that stopped part way.
 */
import React from "react";

import { cn } from "@/lib/cn";
import type { DraftProblem } from "@/lib/notes/useNotesDraft";

import { Skeleton } from "../Skeleton";

const BUTTON = "h-9 px-4 shrink-0 rounded-md [font-family:inherit] text-base font-bold whitespace-nowrap cursor-pointer";
const PRIMARY = cn(BUTTON, "sapHoverForestLight border border-brand-forest bg-brand-forest text-sidenav-fg");
const QUIET = cn(BUTTON, "sapHoverWarm border border-border-strong bg-transparent text-ink-600");

export function NotesOffer({ problem, onCreate, onOwn }: {
  problem: DraftProblem | null;
  onCreate: () => void;
  onOwn: () => void;
}) {
  return (
    <div data-testid="notes-offer" className="max-w-130 pt-2 flex flex-col items-start gap-5">
      <p
        role={problem ? "alert" : undefined}
        className="m-0 text-lg leading-[1.55] text-ink-600 text-pretty"
      >
        {problem?.message
          ?? "This document has no notes yet. Clov can read it and write study notes for you to edit."}
      </p>
      <div className="flex flex-wrap gap-2.5">
        {(!problem || problem.retry) && (
          <button className={PRIMARY} onClick={onCreate} data-testid="notes-create">
            {problem ? "Try Again" : "Create Notes"}
          </button>
        )}
        <button
          className={problem && !problem.retry ? PRIMARY : QUIET}
          onClick={onOwn}
          data-testid="notes-write-own"
        >Write My Own</button>
      </div>
    </div>
  );
}

/** In the bar while Clov writes, where the tools will be. */
export function WritingStatus({ part, total, onStop }: {
  part: number; total: number; onStop: () => void;
}) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <span role="status" data-testid="notes-writing" className="text-base text-ink-600 truncate">
        Clov is writing your notes{total > 1 && `, part ${part} of ${total}`}
      </span>
      <button className={cn(QUIET, "h-8.5 px-3")} onClick={onStop} data-testid="notes-stop">Stop</button>
    </div>
  );
}

/** Where the next section will go. */
export function WritingLines() {
  return (
    <div aria-hidden="true" className="pt-4 flex flex-col gap-3">
      <Skeleton className="sapSkeleton" width="34%" height={20} radius={8} />
      <Skeleton className="sapSkeleton" width="100%" height={13} radius={6} />
      <Skeleton className="sapSkeleton" width="92%" height={13} radius={6} />
      <Skeleton className="sapSkeleton" width="61%" height={13} radius={6} />
    </div>
  );
}

export function NotesUnfinished({ problem, onContinue, onKeep }: {
  problem: DraftProblem | null;
  onContinue: () => void;
  onKeep: () => void;
}) {
  return (
    <div
      data-testid="notes-unfinished"
      className="mt-6 pt-5 border-t border-t-border flex flex-wrap items-center gap-2.5"
    >
      <p role={problem ? "alert" : undefined} className="m-0 mr-auto text-base text-ink-600">
        {problem?.message ?? "Clov stopped before the end of this document."}
      </p>
      <button className={QUIET} onClick={onKeep} data-testid="notes-keep">Keep as Is</button>
      <button className={PRIMARY} onClick={onContinue} data-testid="notes-continue">Continue Writing</button>
    </div>
  );
}
