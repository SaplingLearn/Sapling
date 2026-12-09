/**
 * The recording's script (GuideRecording): what a student does in the
 * Exam 2 guide, as shots in time. Each shot scrolls the page to a place
 * (`to`, a selector in the reader; null stays where it is) over `move`
 * seconds and holds there `hold` seconds, doing its acts on the way: a
 * click on one of the reader's own buttons (a worked example's "Show next
 * step"), or an answer to a check question. The reel fades in at the top
 * of the page, plays the shots, and fades out to start again.
 *
 * Pure, so the timing is tested without a page.
 */
import { sectionAnchor } from '@/components/studyGuide/reader/readerModel';
import type { CheckOptionId } from '@/lib/studyGuide/types';

export interface Act {
  /** Seconds into the shot's hold. */
  at: number;
  /** A button's data-testid in the reader. */
  click?: string;
  answer?: { block: string; option: CheckOptionId; correct: boolean };
}

export interface Shot {
  to: string | null;
  move: number;
  hold: number;
  acts?: readonly Act[];
}

const section = (id: string) => `#${sectionAnchor(id)}`;
const block = (id: string) => `[data-testid="guide-block-${id}"]`;
const nextStep = 'guide-step-next-eig-example';

/** About 14 seconds: the page's top, the weakest section with its worked
 *  example played and its question answered, then the rest of the guide
 *  down to the mastered one-liner. Brisk: at a reading pace (23 seconds)
 *  it took too long to get through the guide (owner, 2026-12-08). */
export const SHOTS: readonly Shot[] = [
  { to: null, move: 0, hold: 1 },
  { to: section('eigenvalues'), move: 0.9, hold: 0.6 },
  {
    to: block('eig-example'),
    move: 0.8,
    hold: 1.8,
    acts: [
      { at: 0.3, click: nextStep },
      { at: 0.8, click: nextStep },
      { at: 1.3, click: nextStep },
    ],
  },
  { to: block('eig-check'), move: 0.8, hold: 1.6, acts: [{ at: 0.4, answer: { block: 'eig-check', option: 'a', correct: true } }] },
  { to: section('diagonalization'), move: 0.9, hold: 0.9 },
  { to: section('determinants'), move: 0.8, hold: 0.8 },
  { to: section('vector-spaces'), move: 0.8, hold: 1.4 },
];

/** The fade at each end of the reel, seconds. */
export const FADE = 0.4;

const SHOTS_LENGTH = SHOTS.reduce((sum, s) => sum + s.move + s.hold, 0);
export const REEL_LENGTH = SHOTS_LENGTH + 2 * FADE;

/** Smootherstep over [0, 1]. */
const ease = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export interface ReelPoint {
  /** The shot on screen. */
  shot: number;
  /** Its scroll's travel from the shot before (0..1, eased). */
  travel: number;
  /** Seconds into its hold, or -1 while it moves. */
  into: number;
  /** The page's opacity (the reel's fades). */
  fade: number;
}

/** Where the reel is `t` seconds in (wrapped to its length). */
export function reelAt(t: number): ReelPoint {
  let u = ((t % REEL_LENGTH) + REEL_LENGTH) % REEL_LENGTH;
  if (u < FADE) return { shot: 0, travel: 1, into: 0, fade: ease(u / FADE) };
  u -= FADE;
  for (let i = 0; i < SHOTS.length; i++) {
    const { move, hold } = SHOTS[i];
    if (u < move) return { shot: i, travel: ease(u / move), into: -1, fade: 1 };
    u -= move;
    if (u < hold) return { shot: i, travel: 1, into: u, fade: 1 };
    u -= hold;
  }
  const last = SHOTS.length - 1;
  return { shot: last, travel: 1, into: SHOTS[last].hold, fade: 1 - ease(u / FADE) };
}
