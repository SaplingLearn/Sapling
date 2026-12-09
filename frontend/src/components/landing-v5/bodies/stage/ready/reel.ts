/**
 * The recording's script (GuideRecording): what a student does in the
 * Exam 2 guide, as shots in time. Each shot scrolls the page to a place
 * (`to`, a selector in the reader; null stays where it is) within `move`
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
  /** The most the scroll may take, seconds (see `moveTime`). */
  move: number;
  hold: number;
  acts?: readonly Act[];
}

const section = (id: string) => `#${sectionAnchor(id)}`;
const block = (id: string) => `[data-testid="guide-block-${id}"]`;
const nextStep = 'guide-step-next-eig-example';

/** About 15 seconds: the page's top, the weakest section (its opening
 *  passage held long enough to read) with its worked example played and
 *  its question answered, then the rest of the guide down to the mastered
 *  one-liner. Brisk: at a reading pace (23 seconds) it took too long to get
 *  through the guide (owner, 2026-12-08). */
export const SHOTS: readonly Shot[] = [
  { to: null, move: 0, hold: 1 },
  { to: section('eigenvalues'), move: 0.9, hold: 1.4 },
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
  { to: section('diagonalization'), move: 0.9, hold: 1.1 },
  { to: section('determinants'), move: 0.8, hold: 0.9 },
  { to: section('vector-spaces'), move: 0.8, hold: 1.4 },
];

/** The fade at each end of the reel, seconds. */
export const FADE = 0.4;

const SHOTS_LENGTH = SHOTS.reduce((sum, s) => sum + s.move + s.hold, 0);
export const REEL_LENGTH = SHOTS_LENGTH + 2 * FADE;

/** A cubic-bezier(x1, y1, x2, y2) timing curve, as CSS draws it: progress
 *  at `x` of the time (0..1). */
export function bezier([x1, y1, x2, y2]: readonly number[]): (x: number) => number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < x) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

/** The scroll's curve: it leaves at rest, is under way within a quarter of
 *  its time, and lands slowly, at rest. Its fastest is 1.8 times its
 *  average speed, early (a third of the way). Smootherstep (1.9 times, at
 *  the middle) idled through its first quarter and then lurched; the app's
 *  --ease-in-out (0.4, 0, 0.2, 1) is 2.7 times its average at its fastest,
 *  a smear of text on a long scroll. */
export const SCROLL_CURVE = [0.3, 0, 0.45, 1] as const;
const scroll = bezier(SCROLL_CURVE);

/** Seconds a scroll of `distance` px takes: longer for a longer way (by its
 *  square root, as the eye judges it), never past the shot's `move`, the
 *  rest of which is held. A scroll that always took the whole `move` crawled
 *  over a short way (32px in 0.8s at the guide's end) and rushed a long
 *  one. */
export function moveTime(distance: number, budget: number): number {
  return Math.min(budget, 0.32 + 0.026 * Math.sqrt(Math.abs(distance)));
}

/** How far along its scroll (0..1) the page is `seconds` into a shot's move
 *  of `distance` px with `budget` seconds. */
export function glide(seconds: number, distance: number, budget: number): number {
  return scroll(seconds / moveTime(distance, budget));
}

/** Smootherstep over [0, 1]: the reel's fades. */
const ease = (x: number) => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export interface ReelPoint {
  /** The shot on screen. */
  shot: number;
  /** Seconds into its move from the shot before, or -1 once it holds (see
   *  `glide`). */
  moving: number;
  /** Seconds into its hold, or -1 while it moves. */
  into: number;
  /** The page's opacity (the reel's fades). */
  fade: number;
}

/** Where the reel is `t` seconds in (wrapped to its length). */
export function reelAt(t: number): ReelPoint {
  let u = ((t % REEL_LENGTH) + REEL_LENGTH) % REEL_LENGTH;
  if (u < FADE) return { shot: 0, moving: -1, into: 0, fade: ease(u / FADE) };
  u -= FADE;
  for (let i = 0; i < SHOTS.length; i++) {
    const { move, hold } = SHOTS[i];
    if (u < move) return { shot: i, moving: u, into: -1, fade: 1 };
    u -= move;
    if (u < hold) return { shot: i, moving: -1, into: u, fade: 1 };
    u -= hold;
  }
  const last = SHOTS.length - 1;
  return { shot: last, moving: -1, into: SHOTS[last].hold, fade: 1 - ease(u / FADE) };
}
