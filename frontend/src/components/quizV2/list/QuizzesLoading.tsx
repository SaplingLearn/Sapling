"use client";

/**
 * The Quizzes page while its plan is read: the green block, the scores tile
 * and the list in outline, where they will land, so nothing moves when the
 * data arrives. `QuizzesPageSkeleton` is the same main column with the Study
 * frame around it, for the route's `loading.tsx`.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { SkeletonBlock as B } from "../../SkeletonBlock";
import { StudyShellSkeleton } from "../../study/shell";

/** The green block's contents are faint on its own olive (the shimmer is a
 *  gradient image: off, so the wash shows). */
const FAINT = "bg-none bg-sidenav-wash animate-none";

export function QuizzesLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Getting your quizzes" className="flex flex-col gap-5" data-testid="quiz-v2-home-loading">
      <div className="grid gap-3 @3xl/main:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3 rounded-lg bg-sidenav-bg px-5 py-5">
          <B className={cn(FAINT, "size-9 rounded-sm")} />
          <B className={cn(FAINT, "h-7 w-3/5 rounded-xs")} />
          <B className={cn(FAINT, "h-3.5 w-4/5 rounded-xs")} />
          <div className="flex gap-1.5">
            <B className={cn(FAINT, "h-6 w-28 rounded-full")} />
            <B className={cn(FAINT, "h-6 w-24 rounded-full")} />
          </div>
          <div className="flex gap-2 pt-2">
            <B className={cn(FAINT, "h-8.5 w-22 rounded-md")} />
            <B className={cn(FAINT, "h-8.5 w-18 rounded-md")} />
          </div>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-bg-panel p-4.5 shadow-sm">
          <B className="h-3 w-24 rounded-xs" />
          <B className="h-36 w-full rounded-sm" />
          <B className="h-3 w-3/5 rounded-xs" />
        </div>
      </div>
      <div className="flex flex-col">
        <B className="mb-2 h-3 w-24 rounded-xs" />
        {["w-2/5", "w-1/2", "w-1/3"].map((w) => (
          <div key={w} className="flex items-center gap-3.5 border-b border-border py-3">
            <B className="size-10 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <B className={cn("h-3.5 rounded-xs", w)} />
              <B className="h-3 w-28 rounded-xs" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** `/quiz` before the page has mounted: the Study frame (the sidebar as the
 *  page will show it, ../../study/shell/StudyShellSkeleton.tsx) around the
 *  header and `QuizzesLoading`, as the page draws them. */
export function QuizzesPageSkeleton() {
  return (
    <StudyShellSkeleton>
      <div data-testid="quiz-v2-home-skeleton" className="@container/main flex min-w-0 flex-1 flex-col gap-5">
        <div aria-hidden className="flex items-center gap-3 border-b border-border pb-4">
          <B className="size-8 rounded-md" />
          <div className="h-serif m-0 text-4xl leading-tight tracking-[-0.01em] text-text">Quizzes</div>
        </div>
        <QuizzesLoading />
      </div>
    </StudyShellSkeleton>
  );
}
