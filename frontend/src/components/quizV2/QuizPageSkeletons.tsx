"use client";

/**
 * The two quiz pages before their screens have loaded: each route's
 * `loading.tsx` and Suspense fallback (`app/shellLoading.test.tsx`: every
 * shell page opens on its own frame, never a generic one or a blank main).
 *
 * Each is the page's own chrome over the loading state the screen itself
 * shows next, so nothing moves when the screen mounts: the home's TopBar
 * over `HomeLoading`'s tiles, and the session's "Quiz" breadcrumb over the
 * column's opening skeleton.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import { TopBar } from "@/components/TopBar";

import { HomeLoading } from "./launcher/HomeLoading";
import { COLUMN, COLUMN_STACK } from "./SessionLayout";
import { OpeningSkeleton } from "./sessionPanes";

/** `/quiz`: `QuizLauncher`'s TopBar and body, with the home's tiles in outline. */
export function QuizHomePageSkeleton() {
  return (
    <div className="flex min-h-full flex-col bg-bg text-md text-text" data-testid="quiz-v2-home-skeleton">
      <TopBar title="Quiz" />
      <div className="mx-auto flex w-full max-w-280 min-w-0 flex-col gap-6 px-5 pt-4 pb-10 md:px-8 md:pt-6 md:pb-14">
        <HomeLoading />
      </div>
    </div>
  );
}

/** `/quiz/session/[id]`: `QuizFrame`'s TopBar (the title in outline) over the
 *  column the session opens in. */
export function QuizSessionPageSkeleton() {
  return (
    <div className="flex min-h-full flex-col bg-bg text-md text-text" data-testid="quiz-v2-session-skeleton">
      <TopBar breadcrumb="Quiz" title={<Skeleton width={180} height={24} />} />
      <div className={`${COLUMN} ${COLUMN_STACK}`}>
        <OpeningSkeleton />
      </div>
    </div>
  );
}
