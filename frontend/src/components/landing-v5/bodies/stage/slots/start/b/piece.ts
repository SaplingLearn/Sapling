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
  /** The frame is half in view (and the piece ready to play). */
  onSee: () => void;
}

/** Children share one cell, so the cell is as tall as the tallest (and
 *  never wider than its box). */
export const STACK = 'grid grid-cols-[minmax(0,_1fr)] [&>*]:[grid-area:1/1]';
/** The unseen copy of the finished state that holds the room. */
export const GHOST = 'invisible';

/** Tells the sequence once the frame is half in view and `ready`. */
export function useSeeWhenVisible(stage: StageState, onSee: () => void, ready = true) {
  useEffect(() => {
    if (stage === 'visible' && ready) onSee();
  }, [stage, ready, onSee]);
}

/** A piece's air inside its panel: the modal body's own on a wide window;
 *  on a phone the panel's padding is enough. */
export const PIECE_PAD = 'p-5 max-sm:px-0 max-sm:pb-0 max-sm:pt-1 lg:pb-0';
