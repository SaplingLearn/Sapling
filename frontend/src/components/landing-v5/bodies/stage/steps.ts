/**
 * The loop stage's four steps (Map, Ask, Check, Grow) and where each one
 * stands on the pinned scroll. Pure data and arithmetic, so the stage's
 * timing is tested without a browser.
 *
 * A step's `weight` is how many screens of pinned scroll it holds: 2.7 in
 * all. Map holds 0.8: the act's map has moved into the frame in the
 * hand-off's zone before it (useHandOff), so the frame opens on the whole
 * semester, held still through the zone's end and MAP_ZOOM_AT of Map; then
 * its camera eases onto MA 242, the course key naming MA 242 as it lands;
 * the rest of Map is the course. Ask and Grow hold 0.6, a step
 * changing within two wheel flicks; Check holds 0.7, so a small scroll while
 * answering never swaps the quiz away. With the act's short runway (1.15
 * pinned screens) and the zone (1) the page pins for 4.85 screens in all.
 */
import { STAKE_DAYS, STEP_LINES, growLine } from '@/lib/landing/bodies/stage/story';

export type StepKey = 'map' | 'ask' | 'check' | 'grow';

export interface LoopStep {
  key: StepKey;
  /** The step's one-word name. */
  name: string;
  /** Screens of pinned scroll the step holds. */
  weight: number;
  /** Days to Exam 2 on the step's day. */
  days: number;
}

export const LOOP_STEPS: readonly LoopStep[] = [
  { key: 'map', name: 'Map', weight: 0.8, days: STAKE_DAYS.map },
  { key: 'ask', name: 'Ask', weight: 0.6, days: STAKE_DAYS.ask },
  { key: 'check', name: 'Check', weight: 0.7, days: STAKE_DAYS.check },
  { key: 'grow', name: 'Grow', weight: 0.6, days: STAKE_DAYS.grow },
];

/** How far through Map (0..1) the camera leaves the semester for MA 242:
 *  after a held breath past the hand-off's landing (its zone's last 0.22
 *  and this), so one picture lands and holds before the next move. */
export const MAP_ZOOM_AT = 0.12;
/** Scrolling back up, the camera leaves MA 242 this much sooner (0.2 of a
 *  screen above MAP_ZOOM_AT), so its 700 ms move home is done before the
 *  hand-off's zone at a reader's pace. */
export const MAP_UNZOOM_UP = MAP_ZOOM_AT + 0.25;

/** Map's camera on MA 242 at step `index`, `local` through it: from
 *  MAP_ZOOM_AT down, until MAP_UNZOOM_UP on the way up (`dir`: the scroll's
 *  direction, +1 down, -1 up, 0 unknown; `was`: on it before). */
export function zoomedAt(index: number, local: number, dir: number, was: boolean): boolean {
  if (index > 0) return true;
  if (dir < 0) return was && local >= MAP_UNZOOM_UP;
  return local >= MAP_ZOOM_AT;
}
/** How far through Map the views after it mount: once the camera's move is
 *  done (it takes 700 ms), well before Ask. */
export const WARM_AT = 0.3;

export const STEP_INDEX: Record<StepKey, number> = { map: 0, ask: 1, check: 2, grow: 3 };

/** A step's line where the thread concept now stands (`mastery`, the
 *  store's): only Grow's follows the visitor. "\n" marks where a stacked
 *  chapter's statement breaks. */
export function lineFor(key: StepKey, mastery: number): string {
  return key === 'grow' ? growLine(mastery) : STEP_LINES[key];
}

/** The same line as one run of text (the rail). */
export const inline = (line: string) => line.replace(/\n/g, ' ');

/** The section's label and statement (its one heading). */
export const LOOP_LABEL = 'The study loop';
export const LOOP_STATEMENT = 'Watch one concept grow.';

/** Screens of pinned scroll in all. */
export const PINNED_SCREENS = LOOP_STEPS.reduce((sum, s) => sum + s.weight, 0);
/** The track's height: the pinned scroll plus the stage's own screen
 *  (a literal, for Tailwind; a test holds it to PINNED_SCREENS). */
export const TRACK_HEIGHT = 'h-[370vh]';

/** Where each step starts, in screens of pinned scroll. */
const STARTS = LOOP_STEPS.map((_, i) => LOOP_STEPS.slice(0, i).reduce((sum, s) => sum + s.weight, 0));

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The step `screens` of pinned scroll falls in, and how far through it
 *  (0..1). Before the pin it is Map at 0; past it, Grow at 1. */
export function stepAt(screens: number): { index: number; local: number } {
  const s = Math.min(PINNED_SCREENS, Math.max(0, screens));
  let index = 0;
  for (let i = 1; i < LOOP_STEPS.length; i++) if (s >= STARTS[i]) index = i;
  return { index, local: clamp01((s - STARTS[index]) / LOOP_STEPS[index].weight) };
}

/** Where a jump to step `i` lands, in screens: a little way in, so the
 *  underline has visibly begun and a rounding never lands on the step
 *  before. */
export function stepStart(i: number): number {
  const at = Math.min(LOOP_STEPS.length - 1, Math.max(0, i));
  return STARTS[at] + LOOP_STEPS[at].weight * 0.08;
}

/** How full each step's underline is at `screens`: done steps full, the
 *  current one by its progress, the rest empty. */
export function fillsAt(screens: number): number[] {
  const { index, local } = stepAt(screens);
  return LOOP_STEPS.map((_, i) => (i < index ? 1 : i === index ? local : 0));
}
