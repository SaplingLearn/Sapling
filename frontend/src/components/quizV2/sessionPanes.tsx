"use client";

/**
 * The screens a session has before there is a question on it (handoff
 * §10.3).
 *
 * A session exists before its questions do, so there are moments with no
 * question to draw: its page being read, and "Building your quiz" until
 * the first one is written and the session has been started. They live
 * here rather than in `QuizV2Screen` because that file is the surface's one
 * stateful component and is as long as a file is allowed to be; nothing
 * below holds state or makes a request.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import type { QuizV2State } from "@/lib/quizV2/machine";

import { QuizV2Loading, STEPS } from "./QuizV2Loading";
import type { QuizV2Screen } from "./QuizV2Root";

/** The step a finished generation is on: the last of the four. */
const LAST_STEP = STEPS[STEPS.length - 1].key;

/** The question card's own inset (`QuizV2Session`), so a placeholder for it
 *  has the card's edges. */
export const CARD = "card flex flex-col p-6 max-md:p-4";

/**
 * A session's page while the session is being read: the question screen's
 * shape (the progress line, its bar, the card), so nothing jumps when the
 * question lands.
 */
export function OpeningSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Opening your quiz"
      className="flex flex-col gap-4"
      data-testid="quiz-v2-opening"
    >
      <div className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-3">
          <Skeleton width={112} height={12} />
          <Skeleton width={96} height={20} circle />
        </div>
        <Skeleton height={6} circle />
      </div>
      <div className={`${CARD} gap-4`}>
        <div className="flex flex-col gap-2">
          <Skeleton width="85%" height={20} />
          <Skeleton width="50%" height={20} />
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} height={44} radius="var(--r-md)" />
        ))}
      </div>
    </div>
  );
}

/**
 * The two screens with no question on them: a session being read, and
 * "Building your quiz" (handoff §10.3). Both stand in the session frame's
 * column, top-aligned like every other state.
 */
export function BuildingPane({ screen, state }: { screen: QuizV2Screen; state: QuizV2State }) {
  if (screen === "opening") return <OpeningSkeleton />;
  if (screen !== "loading") return null;
  return (
    <QuizV2Loading
      // Once the writing is over the screen says so, whatever this page
      // heard of it: a quiz built earlier and opened now (the Study hub's
      // Resume card) was never followed here, and "Reading slides and
      // notes" would be untrue of it. So would it between the main round
      // and the retry questions.
      step={state.generation === "done" ? LAST_STEP : state.step}
      detail={state.stepDetail}
      tips={state.tips.map((text) => ({ tag: "Tip", text }))}
      // The student is either waiting for the first question or has
      // caught up with the writer partway through.
      waiting={state.begun ? "next" : "first"}
    />
  );
}

/**
 * Where a session lives (§3.6), keeping what says where the student came
 * from so Back and Leave still go there.
 */
export function sessionHref(sessionId: string, params: URLSearchParams | null): string {
  const kept = new URLSearchParams();
  for (const key of ["from", "return", "course"]) {
    const value = params?.get(key);
    if (value) kept.set(key, value);
  }
  const query = kept.toString();
  return `/quiz/session/${encodeURIComponent(sessionId)}${query ? `?${query}` : ""}`;
}
