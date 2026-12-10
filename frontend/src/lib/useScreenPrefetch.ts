"use client";
/**
 * Warm a nav destination's first reads (lib/screenReads.ts SCREEN_PREFETCH)
 * when its link is hovered or focused, so the screen opens on cached data.
 * Nothing for a signed-out visitor; a read already cached or in flight is
 * left alone (the screen's own mount refreshes it).
 */
import { useCallback } from "react";
import { useUser } from "@/context/UserContext";
import { prefetchReads } from "./readCache";
import { SCREEN_PREFETCH } from "./screenReads";
import { readActiveSemester } from "./useActiveSemester";

/** `prefetch(href)`: stable; a no-op for an href with no reads. */
export function useScreenPrefetch(): (href: string) => void {
  const { userId, userReady } = useUser();
  return useCallback(
    (href: string) => {
      const reads = SCREEN_PREFETCH[href];
      if (!reads || !userReady || !userId) return;
      prefetchReads(reads(userId, readActiveSemester()));
    },
    [userId, userReady],
  );
}
