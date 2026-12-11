"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { fetchAchievements } from "./api";
import { buildBadges } from "./achievements/catalog";
import { addUnseen } from "./achievements/unseen";
import { pushUnlockToast } from "@/components/achievements/AchievementToasts";

const POLL_MS = 60_000;
/** A screen whose action may have earned a badge asks for a check now. */
export const ACHIEVEMENTS_CHECK_EVENT = "sapling:achievements-check";

/** Watches for badges the student earns anywhere in the app: each new one
 *  gets an unlock toast, a "new" dot on its tile and the sidebar ping. The
 *  first read only learns what is already earned. It reads again every
 *  minute, when the tab comes back, on every page change and on
 *  ACHIEVEMENTS_CHECK_EVENT. An empty `userId` turns it off (hide_achievements);
 *  turning it back on, or switching account, primes it again, so it never
 *  pops a backlog. */
export function useAchievementUnlockWatcher(userId: string) {
  const seenIds = useRef<Set<string> | null>(null);
  const pathname = usePathname();
  const check = useRef<() => void>(() => {});

  useEffect(() => {
    seenIds.current = null;
    check.current = () => {};
    if (!userId) return;
    let cancelled = false;

    const run = async () => {
      try {
        const { earned, available } = await fetchAchievements(userId);
        if (cancelled) return;
        const current = new Set(earned.map((a) => a.achievement.id));
        const prev = seenIds.current;
        seenIds.current = current;
        if (!prev) return;
        const fresh = earned.filter((a) => !prev.has(a.achievement.id));
        if (!fresh.length) return;
        const badges = buildBadges(earned, available);
        for (const ua of fresh) {
          const badge = badges.find((b) => b.tiers.some((t) => t.id === ua.achievement.id));
          if (badge) pushUnlockToast(badge, ua.achievement.id);
        }
        addUnseen(fresh.map((a) => a.achievement.id));
      } catch {
        // silent: a watcher never spams errors
      }
    };
    check.current = () => { void run(); };

    void run();
    const id = setInterval(run, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void run();
    };
    const onAsk = () => { void run(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(ACHIEVEMENTS_CHECK_EVENT, onAsk);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(ACHIEVEMENTS_CHECK_EVENT, onAsk);
    };
  }, [userId]);

  // A page change is when an action that earns a badge has usually just
  // finished (a quiz submitted, a session ended).
  useEffect(() => {
    if (seenIds.current) check.current();
  }, [pathname]);
}
