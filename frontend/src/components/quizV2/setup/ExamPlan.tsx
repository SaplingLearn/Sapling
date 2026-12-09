"use client";

/**
 * The two cards the "Best for next exam" preset puts above the type list
 * (`Quiz Setup.dc.html` frame `s-types`): a loading card while the exam is
 * read, then "Why these types for <exam>" with its reasons and sources.
 *
 * Every word of both is the SERVER's, as the handoff says of production (the
 * prototype cycles three canned lines to stand in for it). Setup has no
 * endpoint that serves them yet, so the card draws only what it is handed:
 * with nothing handed in it is not drawn, rather than saying something
 * about the student's exam that nothing has read.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import { Chip } from "@/components/ui/Chip";

import { SPARK } from "./icons";
import { Glyph } from "./Glyph";

/** What reading the next exam produced. */
export interface ExamPlan {
  /** The exam's title, as the heading names it ("Midterm 2"). */
  exam: string;
  /** One sentence per reason, each naming the types it chose. */
  reasons: string[];
  /** What was read: the "Based on" chips. */
  sources: string[];
}

export function ExamLoading({ status }: { status: string }) {
  return (
    <div
      role="status"
      // The app's card, in the exam preset's own tint.
      className="card flex flex-col gap-3 border-info bg-info-soft px-5 py-4.5 shadow-none"
      data-testid="quiz-v2-type-picker-loading"
    >
      <span className="inline-flex items-center gap-2.5 text-base font-bold text-info">
        <span
          aria-hidden="true"
          className="size-4 rounded-full border-2 border-info/25 border-t-info motion-safe:animate-spin"
        />
        {status}
      </span>
      <Skeleton height={12} width="80%" />
      <Skeleton height={12} width="60%" />
    </div>
  );
}

export function ExamWhy({ plan }: { plan: ExamPlan }) {
  return (
    <div
      className="card flex flex-col gap-3 border-info bg-info-soft px-5 py-4.5 shadow-none"
      data-testid="quiz-v2-type-picker-why"
    >
      <span className="inline-flex items-center gap-2 text-base font-bold text-info">
        <Glyph d={SPARK} filled />
        Why these types for {plan.exam}
      </span>
      {plan.reasons.map((line) => (
        <span key={line} className="flex gap-2.5 text-md leading-normal text-text">
          <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-info" />
          <span className="text-pretty">{line}</span>
        </span>
      ))}
      {plan.sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-semibold text-info">Based on</span>
          {plan.sources.map((source) => (
            <Chip key={source}>{source}</Chip>
          ))}
        </div>
      )}
    </div>
  );
}
