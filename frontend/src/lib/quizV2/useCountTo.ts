/**
 * A number that counts to its new value instead of jumping to it
 * (`Quiz Simulation.dc.html`; handoff §6.3).
 *
 * The header's XP total and the summary's both do this: every 30ms the
 * shown number moves a sixth of the way to the real one, by at least one,
 * so a small change ticks and a large one runs and both arrive in about the
 * same time. It counts DOWN as readily as up — mastery XP falls as well as
 * rises, and a total that only ever animated its gains would be telling a
 * student that losses do not happen.
 *
 * Under `prefers-reduced-motion` the number is simply the number.
 */

import React from "react";

import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

/** How often the shown number moves. */
export const COUNT_TICK_MS = 30;

/** One tick's step towards `target`: a sixth of what is left, at least 1. */
export function countStep(shown: number, target: number): number {
  const diff = target - shown;
  if (diff === 0) return shown;
  const step = Math.max(1, Math.round(Math.abs(diff) / 6));
  return Math.abs(diff) <= step ? target : shown + Math.sign(diff) * step;
}

export function useCountTo(target: number): number {
  const reduced = usePrefersReducedMotion();
  // Starts AT the target: a number that is on screen for the first time has
  // nothing to count from, and running up from zero on every page load
  // would be the app congratulating itself.
  const [shown, setShown] = React.useState(target);

  React.useEffect(() => {
    if (reduced) {
      setShown(target);
      return undefined;
    }
    const timer = window.setInterval(() => {
      setShown((current) => {
        const next = countStep(current, target);
        if (next === target) window.clearInterval(timer);
        return next;
      });
    }, COUNT_TICK_MS);
    return () => window.clearInterval(timer);
  }, [target, reduced]);

  return reduced ? target : shown;
}
