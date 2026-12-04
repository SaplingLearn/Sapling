'use client';

/**
 * The app tour's state: which page the window shows, and whether the tour
 * plays by itself. It plays once through, from the page it opens on (`start`)
 * back to that page, then rests. A press, a key or focus on the picker hands it to the
 * visitor for good (the page they chose stays); Pause stops it in place and
 * Play starts a new pass from the page it is on. Under reduced motion it
 * never plays (the caller passes `autoplay` false).
 *
 * The advance itself comes from the progress line (useProgress): the line
 * runs while the tour plays and the window is in view, and pauses with it,
 * so the page and the line can never disagree.
 */
import { useCallback, useState } from 'react';

export interface Tour {
  index: number;
  /** The tour advances by itself. */
  playing: boolean;
  /** The visitor picked a page: show it and stop for good. */
  pick: (i: number) => void;
  /** The progress line ran out: the next page (past the last, the first); once
   *  round, rest. */
  next: () => void;
  /** The visitor reached for the picker: stop where it is. */
  takeOver: () => void;
  /** Pause, or play a new pass from the page it is on. */
  toggle: () => void;
}

interface State {
  index: number;
  playing: boolean;
  /** Pages advanced in this pass. */
  steps: number;
}

export function useTour(count: number, autoplay: boolean, start = 0): Tour {
  const [state, setState] = useState<State>({ index: start, playing: true, steps: 0 });
  const pick = useCallback((i: number) => setState((s) => ({ ...s, index: i, playing: false })), []);
  const next = useCallback(
    () =>
      setState((s) => {
        if (!s.playing) return s;
        const steps = s.steps + 1;
        return { index: (s.index + 1) % count, playing: steps < count, steps };
      }),
    [count],
  );
  const takeOver = useCallback(() => setState((s) => (s.playing ? { ...s, playing: false } : s)), []);
  const toggle = useCallback(() => setState((s) => ({ ...s, playing: !s.playing, steps: 0 })), []);
  return { index: state.index, playing: autoplay && state.playing, pick, next, takeOver, toggle };
}
