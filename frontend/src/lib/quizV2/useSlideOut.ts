/**
 * The question leaves before the next one arrives (handoff §5.1;
 * `slideTo()` in Quiz Simulation.dc.html:1051).
 *
 * The simulation does not swap one question for the next. It slides the
 * answered one 48px left and fades it over 190ms, and only then mounts the
 * next, which slides in from the right. Without the first half the old
 * question simply vanishes under the new one's entrance, which reads as a
 * cut.
 *
 * So Continue is held for the length of that exit. `leaving` is what the
 * layout draws it from; `next` is what the Continue key and its shortcut
 * call instead of advancing directly.
 *
 * No movement, no wait: under `prefers-reduced-motion`, and anywhere the
 * browser cannot say, the advance is immediate. A student who asked for
 * less motion must not pay 190ms a question for an animation they will
 * not see. (The unit lane's setup answers "reduced", so component tests
 * advance at once; the exit itself is tested in `useSlideOut.test.ts` and
 * in a browser by `e2e/quiz-v2-motion.spec.ts`.)
 */
"use client";

import * as React from "react";

import { QUIZ_DURATION_MS } from "./motion";

/** Whether movement will actually be drawn. */
function motionPlays(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface SlideOut {
  /** The question identified by `key` is sliding out. */
  leaving: boolean;
  /** Advance, after the exit has played. A second call during it is ignored. */
  next: () => void;
}

export function useSlideOut(advance: () => void, key: string | number | undefined): SlideOut {
  // Which question is leaving, rather than a boolean: once the key moves on
  // this is false by construction, so the next question can never inherit
  // an exit it did not start.
  const [leavingKey, setLeavingKey] = React.useState<string | number | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const next = React.useCallback(() => {
    if (timer.current) return;
    if (key === undefined || !motionPlays()) {
      advance();
      return;
    }
    setLeavingKey(key);
    timer.current = setTimeout(() => {
      timer.current = null;
      advance();
      // If the advance did not change the question (it failed, or there
      // was nowhere to go), the one on screen must come back rather than
      // stay faded out.
      setLeavingKey(null);
    }, QUIZ_DURATION_MS["slide-out"]);
  }, [advance, key]);

  return { leaving: key !== undefined && leavingKey === key, next };
}
