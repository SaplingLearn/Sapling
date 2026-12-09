"use client";
/**
 * Loads a finished session's hub delta and runs the §8.6 clock over it.
 *
 * Nothing here can break the hub: a missing `after`, a failed load or a 404
 * leaves `null`, and the hub draws exactly what it draws without the update.
 *
 * `step` counts what has started: 1 the daily goal, 2 the activity row,
 * 2 + n the n-th concept. `finished` is the end state (real values, static
 * chips) and is reached by the clock running out, by a click or key, by
 * reduced motion, or because the server already has it as seen.
 */

import React from "react";

import { fetchQuizV2HubDelta, markQuizV2HubDeltaSeen } from "@/lib/quizV2/hubDelta";
import type { QuizV2HubDelta } from "@/lib/quizV2/types";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";
import { ACTIVITY_AT_MS, DAILY_AT_MS, conceptAtMs, endAtMs } from "./timeline";

export interface HubUpdate {
  delta: QuizV2HubDelta;
  step: number;
  finished: boolean;
}

export function useHubDelta(userId: string, sessionId: string | null): HubUpdate | null {
  const reduced = usePrefersReducedMotion();
  const [loaded, setLoaded] = React.useState<QuizV2HubDelta | null>(null);
  const [step, setStep] = React.useState(0);
  const [finished, setFinished] = React.useState(false);
  const marked = React.useRef<string | null>(null);

  React.useEffect(() => {
    setLoaded(null);
    setStep(0);
    setFinished(false);
    if (!userId || !sessionId) return undefined;
    let live = true;
    void fetchQuizV2HubDelta(userId, sessionId).then(
      (delta) => { if (live) setLoaded(delta); },
      () => { /* The hub is not ours to break: no update is the hub as it was. */ },
    );
    return () => { live = false; };
  }, [userId, sessionId]);

  // Play it, or go straight to the end state.
  React.useEffect(() => {
    if (!loaded) return undefined;
    if (loaded.seen || reduced) {
      setFinished(true);
      return undefined;
    }
    const n = loaded.concepts.length;
    const timers: number[] = [
      window.setTimeout(() => setStep(1), DAILY_AT_MS),
      window.setTimeout(() => setStep(2), ACTIVITY_AT_MS),
      ...loaded.concepts.map((_, i) => window.setTimeout(() => setStep(3 + i), conceptAtMs(i, n))),
      window.setTimeout(() => setFinished(true), endAtMs(n)),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [loaded, reduced]);

  // A click anywhere or any key ends it at once.
  const playing = loaded !== null && !finished;
  React.useEffect(() => {
    if (!playing) return undefined;
    const done = () => setFinished(true);
    window.addEventListener("pointerdown", done, true);
    window.addEventListener("keydown", done, true);
    return () => {
      window.removeEventListener("pointerdown", done, true);
      window.removeEventListener("keydown", done, true);
    };
  }, [playing]);

  // Seen once it has been shown, so a reload draws the end state.
  React.useEffect(() => {
    if (!loaded || !finished || loaded.seen || marked.current === loaded.session_id) return;
    marked.current = loaded.session_id;
    void markQuizV2HubDeltaSeen(userId, loaded.session_id).catch(() => { /* it just plays again */ });
  }, [loaded, finished, userId]);

  return loaded ? { delta: loaded, step, finished } : null;
}
