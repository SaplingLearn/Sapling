"use client";

/**
 * The two quiz pages before their screens have loaded: each route's
 * `loading.tsx` and Suspense fallback (`app/shellLoading.test.tsx`: every
 * shell page opens on its own frame, never a generic one or a blank main).
 *
 * Each is the page's own chrome over the loading state the screen itself
 * shows next, so nothing moves when the screen mounts: the Study frame and
 * the Quizzes header over `QuizzesLoading`, and the session's "Quiz"
 * breadcrumb over the column's opening skeleton.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import { TopBar } from "@/components/TopBar";
import { cn } from "@/lib/cn";
import { useToolArrival } from "@/lib/toolArrival";

import { QuizzesPageSkeleton } from "./list/QuizzesLoading";
import { COLUMN, COLUMN_STACK } from "./SessionLayout";
import { OpeningSkeleton } from "./sessionPanes";

/** `/quiz`: the Quizzes page's frame, its sections in outline. */
export function QuizHomePageSkeleton() {
  return <QuizzesPageSkeleton />;
}

/** `/quiz/session/[id]`: `QuizFrame`'s TopBar (the title in outline) over the
 *  column the session opens in. */
export function QuizSessionPageSkeleton() {
  // The Study hub's hand-off arrives here first (lib/toolArrival.ts).
  const arrival = useToolArrival();
  return (
    <div className={cn("flex min-h-full flex-col bg-bg text-md text-text", arrival.className)} style={arrival.style} data-testid="quiz-v2-session-skeleton">
      <TopBar breadcrumb="Quiz" title={<Skeleton width={180} height={24} />} />
      <div className={`${COLUMN} ${COLUMN_STACK}`}>
        <OpeningSkeleton />
      </div>
    </div>
  );
}
