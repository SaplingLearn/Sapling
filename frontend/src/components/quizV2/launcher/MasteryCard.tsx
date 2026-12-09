"use client";

/**
 * Your mastery: how the student stands on the concepts the map has lit.
 *
 * It follows the map and does not name what is lit a second time: the Start
 * card's own choice says which concepts those are, and while the student
 * points at a History row the map's caption says whose they are instead.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { CONCEPT_DOT, tierOf } from "../setup/ConceptCard";
import { FIGURE, HomeCard, NOTE } from "./homeKit";
import type { MasterySummary } from "./launcherModel";

const TITLE = "Your mastery";

export interface MasteryCardProps {
  summary: MasterySummary | null;
  className?: string;
}

export function MasteryCard({ summary, className }: MasteryCardProps) {
  return (
    <HomeCard title={TITLE} className={className} testid="quiz-v2-mastery-card">
      {summary ? (
        <>
          <p className={FIGURE} data-testid="quiz-v2-mastery-percent">
            {summary.percent}%
          </p>
          {/* Pinned to the card's foot, as the due card's button is, so the
              two cards' figures and last lines sit on shared lines. */}
          <div className="mt-auto flex flex-col gap-2">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-bg-soft"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={summary.percent}
              aria-label={TITLE}
            >
              <div
                className="h-full rounded-full transition-[width] duration-(--dur-slow)"
                // Runtime: the width is the figure, the colour its tier.
                style={{ width: `${summary.percent}%`, background: CONCEPT_DOT[tierOf(summary.percent / 100)] }}
              />
            </div>
            <p className={cn(NOTE, "truncate")} data-testid="quiz-v2-mastery-line">
              {summary.line}
            </p>
          </div>
        </>
      ) : (
        <p className={NOTE}>No concepts to measure yet.</p>
      )}
    </HomeCard>
  );
}
