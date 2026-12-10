'use client';

/**
 * What the pinned stage's views show as the steps change (PinnedLoop):
 *
 *   - Grow's graph (its own view: Eigenvalues and its neighbours): a moment
 *     after Grow becomes the step (once its layer has mostly faded in), the
 *     visitor's result or the recording's, so the change happens in front
 *     of the reader. While it is hidden it goes back to Monday (the sample
 *     semester's 26%), out of sight and without easing, so every visit to
 *     Grow plays the change forward and nothing ever plays it backwards.
 *     Map's graph is always Monday's.
 *   - the tutor: it plays when Ask is the step, and is shown finished once
 *     Ask is left, or when Ask is entered late (from below), so it is never
 *     met half-said.
 */
import { useEffect, useState } from 'react';
import { growTarget } from '@/lib/landing/bodies/stage/story';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import type { StepKey } from './steps';

/** How long after Grow becomes the step the graph takes its new value. */
export const SETTLE_MS = 380;
/** How long after the graph leaves it goes back to Monday (its layer has
 *  faded out by then). */
export const HIDE_MS = 320;

export interface GraphShown {
  mastery: number;
  /** A colour change cuts (no fade). */
  cut: boolean;
  /** Grow's value is on the graph. */
  grown: boolean;
}

export function useGraphMastery(key: StepKey, store: number): GraphShown {
  const target = growTarget(store);
  // Branch plays on Grow's graph, after the change (BranchMove).
  const atGrow = key === 'grow' || key === 'branch';
  const [state, setState] = useState({ atGrow, mastery: THREAD_START_MASTERY, cut: false });
  // Arriving at Grow, the change eases.
  if (state.atGrow !== atGrow) setState({ ...state, atGrow, cut: atGrow ? false : state.cut });
  useEffect(() => {
    if (atGrow && state.mastery !== target) {
      const id = setTimeout(() => setState((s) => ({ ...s, mastery: target })), SETTLE_MS);
      return () => clearTimeout(id);
    }
    if (!atGrow && state.mastery !== THREAD_START_MASTERY) {
      const id = setTimeout(() => setState((s) => ({ ...s, mastery: THREAD_START_MASTERY, cut: true })), HIDE_MS);
      return () => clearTimeout(id);
    }
  }, [atGrow, target, state.mastery]);
  return { mastery: state.mastery, cut: state.cut, grown: atGrow && state.mastery === target };
}

/** Ask's replay: `run` while Ask is the step; `finished` once it has been
 *  left, or when it was first entered late. */
export function useAskReplay(key: StepKey, enteredAt: number): { run: boolean; finished: boolean } {
  const active = key === 'ask';
  const [ask, setAsk] = useState({ seen: false, late: false });
  if (active && !ask.seen) setAsk({ seen: true, late: enteredAt > 0.5 });
  return { run: active, finished: (ask.seen && !active) || (active && (ask.seen ? ask.late : enteredAt > 0.5)) };
}
