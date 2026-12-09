/**
 * The dashboard recording's script (DashboardRecording): where a student's
 * pointer goes on Maya's dashboard, as beats in time. Each beat glides the
 * pointer to a spot within `move` seconds and rests there `hold` seconds,
 * clicking once if it says so. Arriving on a concept or a plan row is the
 * pointer entering it (the graph lights the concept's neighbours and peeks
 * its card, as hovering does in the app); setting off again is the pointer
 * leaving it. The last beat comes back to where the first one rests, with
 * nothing left open, so the loop has no seam.
 *
 * The story: the pointer goes to Recursion (the concept Homework 6 is
 * about), clicks it, and its card opens; it reads the card's recent
 * quizzes, closes it, rests on Eigenvalues for a peek, then goes over to
 * today's plan and the homework that is due.
 *
 * Pure, so the timing is tested without a page.
 */
import { DEMO_CLICKED, DEMO_PEEKED } from '@/lib/landing/dashboardDemo';
import { bezier } from '../ready/reel';

export type Spot =
  /** Where the pointer rests between takes: an empty part of the graph. */
  | { kind: 'rest' }
  /** A concept's node on the graph. */
  | { kind: 'node'; id: string }
  /** The open card's recent quizzes. */
  | { kind: 'quizzes' }
  /** The open card's Close. */
  | { kind: 'close' }
  /** A row of today's plan, by its data-testid. */
  | { kind: 'plan'; testId: string };

export interface Beat {
  to: Spot;
  /** Seconds the glide takes. */
  move: number;
  /** Seconds at rest once there. */
  hold: number;
  /** A click, this many seconds into the hold. */
  click?: number;
}

const REST: Spot = { kind: 'rest' };

/** The homework's plan row (TodayColumn: `dashboard-plan-due-<id>`). */
export const HOMEWORK_ROW = 'dashboard-plan-due-demo-homework-6';

/** About 14 seconds. The card holds long enough to read its head and
 *  quizzes; the peek on Eigenvalues long enough to read its head. */
export const BEATS: readonly Beat[] = [
  { to: REST, move: 0, hold: 0.8 },
  { to: { kind: 'node', id: DEMO_CLICKED }, move: 1.1, hold: 1.3, click: 0.75 },
  { to: { kind: 'quizzes' }, move: 0.7, hold: 2.2 },
  { to: { kind: 'close' }, move: 0.6, hold: 0.5, click: 0.15 },
  { to: { kind: 'node', id: DEMO_PEEKED }, move: 1.2, hold: 1.6 },
  { to: { kind: 'plan', testId: HOMEWORK_ROW }, move: 1.1, hold: 1.5 },
  { to: REST, move: 1.1, hold: 0.6 },
];

export const REEL_LENGTH = BEATS.reduce((sum, b) => sum + b.move + b.hold, 0);

/** When each beat sets off (seconds into the reel). */
const STARTS = BEATS.reduce<number[]>((at, b, i) => [...at, i === 0 ? 0 : at[i - 1] + BEATS[i - 1].move + BEATS[i - 1].hold], []);

/** Spots the pointer enters and leaves (the app answers both). */
export const hoverable = (s: Spot) => s.kind === 'node' || s.kind === 'plan';

export interface BeatPoint {
  /** The beat under way. */
  beat: number;
  /** How far along its glide (0..1, eased), 1 once it rests. */
  along: number;
  /** How pressed the pointer is (0..1): a click's quick press and release. */
  press: number;
}

/** A glide's curve: away from rest, under way within a fifth of its time,
 *  then a long soft landing, the way a hand brings a mouse onto a target. */
export const GLIDE = [0.3, 0, 0.15, 1] as const;
export const glideCurve = bezier(GLIDE);

/** Seconds a click's press lasts on each side of the click. */
export const PRESS = 0.09;

/** Where the reel is `t` seconds in (wrapped to its length). */
export function beatAt(t: number): BeatPoint {
  const u = ((t % REEL_LENGTH) + REEL_LENGTH) % REEL_LENGTH;
  let i = BEATS.length - 1;
  while (i > 0 && STARTS[i] > u) i--;
  const b = BEATS[i];
  const into = u - STARTS[i];
  const along = b.move > 0 && into < b.move ? glideCurve(into / b.move) : 1;
  const click = b.click === undefined ? null : b.move + b.click;
  const press = click === null ? 0 : Math.max(0, 1 - Math.abs(into - click) / PRESS);
  return { beat: i, along, press };
}

export type Act =
  | { kind: 'enter'; beat: number }
  | { kind: 'leave'; beat: number }
  | { kind: 'click'; beat: number };

/** Every act a beat does, at its time in the reel: leaving the spot before
 *  it as it sets off, entering its own as it lands, its click. */
const ACTS: readonly (Act & { at: number })[] = BEATS.flatMap((b, i) => {
  const out: (Act & { at: number })[] = [];
  const before = BEATS[(i + BEATS.length - 1) % BEATS.length];
  if (b.move > 0 && hoverable(before.to)) out.push({ kind: 'leave', beat: (i + BEATS.length - 1) % BEATS.length, at: STARTS[i] });
  if (hoverable(b.to)) out.push({ kind: 'enter', beat: i, at: STARTS[i] + b.move });
  if (b.click !== undefined) out.push({ kind: 'click', beat: i, at: STARTS[i] + b.move + b.click });
  return out;
});

/** The acts due after `from` up to and including `to` (seconds, within one
 *  run of the reel: 0 <= from <= to <= REEL_LENGTH). */
export function actsBetween(from: number, to: number): Act[] {
  return ACTS.filter((a) => a.at > from && a.at <= to).map(({ kind, beat }) => ({ kind, beat }));
}
