"use client";

/**
 * Which quiz a student gets (Phase 3 step 17; spec §14).
 *
 * The `quiz_v2` flag is per-user and ships OFF, so this returns the old
 * screen for everyone until it is turned on — staff first, then 10%, 50%,
 * 100%, each step a flag change rather than a deploy.
 *
 * **Off means not rendered.** Not hidden, not mounted behind a `display:
 * none`, not prefetched: the v2 tree never enters the React tree, so a
 * student on the old quiz cannot pay for v2 with a single request. That is
 * the promise the whole PR rests on, and this file is where it is kept.
 *
 * It is also why the import is lazy. A static import would put quiz v2 in
 * the route's bundle for everyone — the flag would hide the screen and
 * still ship the code.
 */

import React from "react";

import { QuizScreen } from "@/components/quiz";
import { useFlag } from "@/context/FlagsContext";

const QuizV2Screen = React.lazy(() =>
  import("@/components/quizV2/QuizV2Screen").then((m) => ({ default: m.QuizV2Screen })),
);

export function QuizRoute() {
  const quizV2 = useFlag("quiz_v2") === "on";
  if (!quizV2) return <QuizScreen />;
  return (
    <React.Suspense fallback={null}>
      <QuizV2Screen />
    </React.Suspense>
  );
}
