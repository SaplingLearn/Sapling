'use client';

/**
 * The order the three steps play in. A step plays once, the first time its
 * frame is half in view; a later step coming into view first finishes every
 * step before it (they sit under it in the stack, or were scrolled past), so
 * the steps always end in order and nothing waits on a step no one sees.
 * Each step ends by itself after its STEP_MS. Under reduced motion every
 * step is at its end from the start.
 *
 * `useStepTime` is a step's clock: the time since its step began, woken only
 * at the moments its picture changes (timeline EVENTS), and caught up at
 * once when a paused frame is shown again.
 */
import { useCallback, useEffect, useReducer, useState } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { STEPS, STEP_MS, nextEvent, timeIn, type Phase } from './timeline';

export interface SequenceState {
  phases: Phase[];
  startedAt: (number | null)[];
}

type Action = { type: 'see'; step: number; now: number } | { type: 'finish'; step: number } | { type: 'end' };

const COUNT = STEPS.length;
const fresh = (): SequenceState => ({ phases: Array(COUNT).fill('idle'), startedAt: Array(COUNT).fill(null) });
const ended = (): SequenceState => ({ phases: Array(COUNT).fill('done'), startedAt: Array(COUNT).fill(null) });

export function sequence(state: SequenceState, action: Action): SequenceState {
  if (action.type === 'end') return state.phases.every((p) => p === 'done') ? state : ended();
  const phases = [...state.phases];
  const startedAt = [...state.startedAt];
  if (action.type === 'finish') {
    if (phases[action.step] !== 'play') return state;
    phases[action.step] = 'done';
    return { phases, startedAt };
  }
  if (phases[action.step] !== 'idle') return state;
  for (let i = 0; i < action.step; i++) phases[i] = 'done';
  phases[action.step] = 'play';
  startedAt[action.step] = action.now;
  return { phases, startedAt };
}

export function useSequence() {
  const reduced = usePrefersReducedMotion();
  const [state, dispatch] = useReducer(sequence, undefined, fresh);

  useEffect(() => {
    if (reduced) dispatch({ type: 'end' });
  }, [reduced]);

  // Each playing step ends by itself.
  useEffect(() => {
    const timers = state.phases.flatMap((phase, step) => {
      const at = state.startedAt[step];
      if (phase !== 'play' || at === null) return [];
      const left = at + STEP_MS[STEPS[step].key] - performance.now();
      return [setTimeout(() => dispatch({ type: 'finish', step }), Math.max(0, left))];
    });
    return () => timers.forEach(clearTimeout);
  }, [state]);

  const see = useCallback((step: number) => dispatch({ type: 'see', step, now: performance.now() }), []);
  return { phases: state.phases, startedAt: state.startedAt, see };
}

/** A step's time (timeline `timeIn`), woken at each of `events`. */
export function useStepTime(phase: Phase, startedAt: number | null, events: readonly number[]): number {
  const [now, setNow] = useState(0);
  const t = phase === 'play' ? Math.max(0, timeIn(phase, startedAt, now)) : timeIn(phase, startedAt, now);

  useEffect(() => {
    if (phase !== 'play' || startedAt === null) return;
    const next = nextEvent(events, t);
    if (next === null) return;
    const id = setTimeout(() => setNow(performance.now()), Math.max(0, startedAt + next - performance.now()));
    return () => clearTimeout(id);
  }, [phase, startedAt, events, t]);

  return t;
}
