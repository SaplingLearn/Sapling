"use client";

import React, { Suspense } from "react";
import { LoopLearn } from "../learn/LoopLearn";
import { TutorShellSkeleton } from "../learn/tutor/TutorShellSkeleton";

/** The Learn screen: the learning loop's tutor. LoopLearn reads the URL's
 *  search params, so it renders inside a Suspense boundary. */
export function Learn() {
  return (
    <Suspense fallback={<TutorShellSkeleton />}>
      <LoopLearn />
    </Suspense>
  );
}
