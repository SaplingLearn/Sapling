"use client";

import { useSyncExternalStore } from "react";
import { COMPACT_MAX } from "./uiScale";

const QUERY = `(max-width: ${COMPACT_MAX}px)`;

function subscribe(changed: () => void) {
  const mq = window.matchMedia?.(QUERY);
  if (!mq) return () => {};
  mq.addEventListener("change", changed);
  return () => mq.removeEventListener("change", changed);
}
const read = () => window.matchMedia?.(QUERY).matches ?? false;
const serverRead = () => false;

/** Onboarding's phone layout is on (uiScale.ts COMPACT_MAX): for what CSS
 * alone cannot change, such as which action comes first. */
export function useCompact(): boolean {
  return useSyncExternalStore(subscribe, read, serverRead);
}
