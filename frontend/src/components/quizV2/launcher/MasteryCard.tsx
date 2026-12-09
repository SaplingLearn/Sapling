"use client";

/**
 * Your mastery: how the student stands on the concepts the map has lit.
 *
 * It follows the map. With the Start card in charge it is the quiz about to
 * be built ("Your mastery of Midterm 2"); while the student points at a
 * History row it is that quiz's concepts ("Your mastery of these 5").
 */

import React from "react";

import { cn } from "@/lib/cn";

import { CONCEPT_DOT, tierOf } from "../setup/ConceptCard";
import type { MasterySummary } from "./launcherModel";

export interface MasteryCardProps {
  /** "Midterm 2", "these 5". */
  of: string;
  summary: MasterySummary | null;
  className?: string;
}

export function MasteryCard({ of, summary, className }: MasteryCardProps) {
  const headingId = React.useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn("card flex min-w-0 flex-col gap-1.5 px-4.5 py-4", className)}
      data-testid="quiz-v2-mastery-card"
    >
      <h2 id={headingId} className="m-0 truncate font-sans text-xs font-semibold text-text-muted">
        Your mastery of {of}
      </h2>
      {summary ? (
        <>
          <p className="h-serif m-0 text-4xl leading-tight text-text tabular-nums" data-testid="quiz-v2-mastery-percent">
            {summary.percent}%
          </p>
          <div
            className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-soft"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={summary.percent}
            aria-labelledby={headingId}
          >
            <div
              className="h-full rounded-full transition-[width] duration-(--dur-slow)"
              style={{ width: `${summary.percent}%`, background: CONCEPT_DOT[tierOf(summary.percent / 100)] }}
            />
          </div>
          <p className="m-0 mt-1 truncate text-md text-text-muted" data-testid="quiz-v2-mastery-line">
            {summary.line}
          </p>
        </>
      ) : (
        <p className="m-0 text-md text-text-muted">No concepts to measure yet.</p>
      )}
    </section>
  );
}
