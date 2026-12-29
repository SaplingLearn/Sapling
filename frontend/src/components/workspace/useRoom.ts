"use client";
/** How many windows there is room for in the browser's. */
import React from "react";

import { useIsMobile } from "@/lib/useIsMobile";

/** Below this much width there is one window. */
const SPLIT_W = 1000;
/** Below this much height there are none on top of each other. */
const STACK_H = 560;

const onResize = (run: () => void) => {
  window.addEventListener("resize", run);
  return () => window.removeEventListener("resize", run);
};

export function useRoom(): { beside: boolean; stacked: boolean } {
  const beside = !useIsMobile(SPLIT_W);
  const tall = React.useSyncExternalStore(onResize, () => window.innerHeight >= STACK_H, () => true);
  return { beside, stacked: beside && tall };
}
