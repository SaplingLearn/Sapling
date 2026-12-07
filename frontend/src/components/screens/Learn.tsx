"use client";

import React, { Suspense } from "react";
import { LoopLearn } from "../learn/LoopLearn";

/** The Learn screen: the learning loop's tutor. LoopLearn reads the URL's
 *  search params, so it renders inside a Suspense boundary. */
export function Learn() {
  return (
    <Suspense fallback={<div className="p-5 text-text-dim">Loading…</div>}>
      <LoopLearn />
    </Suspense>
  );
}
