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
      className="flex flex-col gap-3 rounded-lg border-[1.5px] border-info bg-info-soft px-5 py-4.5"
      data-testid="quiz-v2-type-picker-loading"
    >
      <span className="inline-flex items-center gap-2.5 text-base font-bold text-info">
        <span
          aria-hidden="true"
          className="size-4 rounded-full border-[2.5px] border-info/25 border-t-info motion-safe:animate-spin"
        />
        {status}
      </span>
      <span aria-hidden="true" className="h-3 w-4/5 rounded-xs bg-info/15 motion-safe:animate-pulse" />
      <span aria-hidden="true" className="h-3 w-3/5 rounded-xs bg-info/15 motion-safe:animate-pulse" />
    </div>
  );
}

export function ExamWhy({ plan }: { plan: ExamPlan }) {
  return (
    <div
      className="flex flex-col gap-3 rounded-lg border-[1.5px] border-info bg-info-soft px-5 py-4.5"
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
            <span
              key={source}
              className="inline-flex h-6 items-center rounded-full border border-info/30 bg-bg-panel px-2.5 text-sm font-semibold text-text"
            >
              {source}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
