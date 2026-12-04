'use client';

/**
 * The order the three steps play in. A step plays once its frame is half in
 * view and every step before it is done, so on a wide window, where the
 * three stand side by side, they run 1, 2, 3 one after another; on a phone,
 * stacked, each runs as it comes into view. A step seen while an earlier one
 * plays waits for it; a step seen while an earlier one has never been seen
 * (scrolled past, or a jump) finishes that one at once, so nothing waits on
 * a step no one sees. Each step ends by itself after its STEP_MS. Replay
 * starts over from the steps in view; so does a reader who leaves the
 * section (every frame far) and comes back (rewind). Under reduced motion
 * every step is at its end from the start; Skip puts it there at once.
 *
 * `useStepTime` is a step's clock: the time since its step began, woken only
 * at the moments its picture changes (timeline EVENTS).
 */
import { useCallback, useEffect, useReducer, useState } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { STEPS, STEP_MS, nextEvent, timeIn, type Phase } from './timeline';

export interface SequenceState {
  phases: Phase[];
  startedAt: (number | null)[];
  seen: boolean[];
  /** Bumped by each replay, so the pieces report what is in view again. */
  run: number;
}

type Action =
  | { type: 'see'; step: number; now: number }
  | { type: 'finish'; step: number; now: number }
  | { type: 'replay' }
  | { type: 'rewind' }
  | { type: 'end' };

const COUNT = STEPS.length;
export const freshSequence = (run = 0): SequenceState => ({
  phases: Array(COUNT).fill('idle'),
  startedAt: Array(COUNT).fill(null),
  seen: Array(COUNT).fill(false),
  run,
});

function play(state: SequenceState, step: number, now: number): SequenceState {
  const phases = state.phases.map((p, i) => (i < step ? 'done' : i === step ? 'play' : p));
  const startedAt = state.startedAt.map((s, i) => (i === step ? now : s));
  return { ...state, phases, startedAt };
}

function see(state: SequenceState, step: number, now: number): SequenceState {
  const seen = state.seen.map((s, i) => s || i === step);
  const next = { ...state, seen };
  if (state.phases[step] !== 'idle') return state.seen[step] ? state : next;
  if (state.phases.slice(0, step).includes('play')) return next;
  return play(next, step, now);
}

function finish(state: SequenceState, step: number, now: number): SequenceState {
  if (state.phases[step] !== 'play') return state;
  const done = { ...state, phases: state.phases.map((p, i) => (i === step ? 'done' : p)) };
  const after = step + 1;
  return after < COUNT && done.seen[after] && done.phases[after] === 'idle' ? play(done, after, now) : done;
}

export function sequence(state: SequenceState, action: Action): SequenceState {
  switch (action.type) {
    case 'end':
      return state.phases.every((p) => p === 'done') ? state : { ...state, phases: Array(COUNT).fill('done') };
    case 'replay':
      return freshSequence(state.run + 1);
    case 'rewind':
      return state.phases.every((p) => p === 'idle') ? state : freshSequence(state.run + 1);
    case 'finish':
      return finish(state, action.step, action.now);
    case 'see':
      return see(state, action.step, action.now);
  }
}

export function useSequence() {
  const reduced = usePrefersReducedMotion();
  const [state, dispatch] = useReducer(sequence, undefined, () => freshSequence());

  useEffect(() => {
    if (reduced) dispatch({ type: 'end' });
  }, [reduced, state.run]);

  // Each playing step ends by itself.
  useEffect(() => {
    const timers = state.phases.flatMap((phase, step) => {
      const at = state.startedAt[step];
      if (phase !== 'play' || at === null) return [];
      const left = at + STEP_MS[STEPS[step].key] - performance.now();
      return [setTimeout(() => dispatch({ type: 'finish', step, now: performance.now() }), Math.max(0, left))];
    });
    return () => timers.forEach(clearTimeout);
  }, [state.phases, state.startedAt]);

  const onSee = useCallback((step: number) => dispatch({ type: 'see', step, now: performance.now() }), []);
  const replay = useCallback(() => dispatch({ type: 'replay' }), []);
  const rewind = useCallback(() => dispatch({ type: 'rewind' }), []);
  const skip = useCallback(() => dispatch({ type: 'end' }), []);
  return { ...state, see: onSee, replay, rewind, skip, reduced };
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
