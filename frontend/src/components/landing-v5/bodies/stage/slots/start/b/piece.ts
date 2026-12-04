'use client';

/**
 * What every step's piece shares: its props, the stack that holds a
 * piece's room with an unseen copy of its finished state, and the report
 * that its frame is half in view.
 */
import { useEffect } from 'react';
import type { StageState } from '../../../../../kit';
import type { Phase } from './timeline';

export interface PieceProps {
  /** Where its frame stands (kit ProductFrame); `static` under reduced
   *  motion: draw the end state. */
  stage: StageState;
  phase: Phase;
  startedAt: number | null;
  /** The sequence's run (bumped by Replay): the piece reports again. */
  run: number;
  /** The frame is half in view (and the piece ready to play). */
  onSee: () => void;
  /** Where the frame stands, each time that changes. */
  onStage: (stage: StageState) => void;
}

/** Children share one cell, so the cell is as tall as the tallest (and
 *  never wider than its box). */
export const STACK = 'grid grid-cols-[minmax(0,_1fr)] [&>*]:[grid-area:1/1]';
/** The unseen copy of the finished state that holds the room. */
export const GHOST = 'invisible';

/** The modal body's air around the drop area and the list. */
export const BODY_PAD = 'p-4 sm:p-5';

/** Tells the sequence when the frame is half in view and `ready`, and again
 *  whenever the step is back at rest (a replay) while still in view. */
export function useSeeWhenVisible({ stage, phase, run, onSee, onStage }: PieceProps, ready = true) {
  useEffect(() => {
    if (stage === 'visible' && ready && phase === 'idle') onSee();
  }, [stage, ready, phase, run, onSee]);
  useEffect(() => onStage(stage), [stage, onStage]);
}
