/**
 * A feature card's recording, as shots in time (the study guide's reel,
 * ready/reel, made general so every card plays the same way).
 *
 * Each shot scrolls the recorded page to a place (`to`, a selector inside
 * the page; null stays where it is) within `move` seconds, then holds there
 * `hold` seconds doing its acts: a click on one of the app's own buttons
 * (`click`, a data-testid), or a named step the recording does itself
 * (`call`, handed to its `onAct`: an answer picked, a message arriving, a
 * value typed). The reel fades in at the page's top, plays its shots and
 * fades out to start again.
 *
 * Pure, so a card's timing is tested without a page.
 */
import { FADE, glide } from '../../../ready/reel';

export interface Act {
  /** Seconds into the shot's hold. */
  at: number;
  /** A button's data-testid in the page: it is clicked. */
  click?: string;
  /** A step the recording does itself (its `onAct` gets this name). */
  call?: string;
}

export interface Shot {
  to: string | null;
  /** The most the scroll may take, seconds (ready/reel `moveTime`). */
  move: number;
  hold: number;
  acts?: readonly Act[];
}

export interface ReelPoint {
  /** The shot on screen. */
  shot: number;
  /** Seconds into its move from the shot before, or -1 once it holds. */
  moving: number;
  /** Seconds into its hold, or -1 while it moves. */
  into: number;
  /** The page's opacity (the reel's fades). */
  fade: number;
}

export interface Reel {
  shots: readonly Shot[];
  /** Seconds, both fades included. */
  length: number;
  at: (t: number) => ReelPoint;
}

export { FADE, glide };

/** Smootherstep over [0, 1]: the fades. */
const ease = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** The reel of `shots`: its length and where it is `t` seconds in (wrapped). */
export function reelOf(shots: readonly Shot[]): Reel {
  if (shots.length === 0) throw new Error('a reel needs at least one shot');
  const length = shots.reduce((sum, s) => sum + s.move + s.hold, 0) + 2 * FADE;
  const at = (t: number): ReelPoint => {
    let u = ((t % length) + length) % length;
    if (u < FADE) return { shot: 0, moving: -1, into: 0, fade: ease(u / FADE) };
    u -= FADE;
    for (let i = 0; i < shots.length; i++) {
      const { move, hold } = shots[i];
      if (u < move) return { shot: i, moving: u, into: -1, fade: 1 };
      u -= move;
      if (u < hold) return { shot: i, moving: -1, into: u, fade: 1 };
      u -= hold;
    }
    const last = shots.length - 1;
    return { shot: last, moving: -1, into: shots[last].hold, fade: 1 - ease(u / FADE) };
  };
  return { shots, length, at };
}
