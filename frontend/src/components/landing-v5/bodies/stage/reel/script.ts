/**
 * The app recording's script (DashboardRecording): where a student's
 * pointer goes in Maya's Sapling, as beats in time. Each beat glides the
 * pointer to a spot within `move` seconds and rests there `hold` seconds,
 * clicking once if it says so. Arriving on a concept or a plan row is the
 * pointer entering it (the graph lights the concept's neighbours and peeks
 * its card, as hovering does in the app); setting off again is the pointer
 * leaving it. The last beat comes back to where the first one rests, with
 * nothing left open, so the loop has no seam.
 *
 * The story: on the dashboard the pointer goes to Eigenvalues, a weak
 * concept, clicks it, and its card opens; it reads the card's recent
 * quizzes and presses the card's Learn, which opens the Tutor on that
 * concept; the tutor's reply arrives and is read; then the pointer goes to
 * the sidebar's rail, which opens under it, moves onto Dashboard and
 * presses it, and back on the dashboard looks at the homework that is due
 * on today's plan.
 *
 * Pure, so the timing is tested without a page.
 */
import { DEMO_OPENED } from '@/lib/landing/dashboardDemo';
import { bezier } from '../ready/reel';

export type Spot =
  /** Where the pointer rests between takes: an empty part of the graph. */
  | { kind: 'rest' }
  /** A concept's node on the graph. */
  | { kind: 'node'; id: string }
  /** The open card's recent quizzes. */
  | { kind: 'quizzes' }
  /** The open card's Learn: it opens the Tutor on the concept. */
  | { kind: 'learn' }
  /** The tutor's reply, being read. */
  | { kind: 'reply' }
  /** The sidebar's closed rail, at a destination's icon: the rail opens
   *  under the pointer. */
  | { kind: 'rail'; href: string }
  /** A destination in the open sidebar, by its path (its row has moved as
   *  the rail opened, so this is a second, short glide). */
  | { kind: 'nav'; href: string }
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

/** The screens the recording shows, and the path the sidebar stands on for
 *  each. */
export type Screen = 'dashboard' | 'tutor';
export const SCREEN_PATH: Record<Screen, string> = { dashboard: '/dashboard', tutor: '/learn' };

/** The screen a press on a link to `href` opens; null when the recording
 *  has no such screen (the press does nothing). */
export function screenFor(href: string): Screen | null {
  const path = href.split(/[?#]/)[0];
  return (Object.keys(SCREEN_PATH) as Screen[]).find((s) => SCREEN_PATH[s] === path) ?? null;
}

/** About 18 seconds. The card holds long enough to read its head and
 *  quizzes; the tutor stays about two seconds with the pointer still (its
 *  reply arrives as the pointer comes over, owner 2026-12-09); the
 *  rail long enough to open (the app waits 120 ms, then widens) and show
 *  its names before the pointer picks one. */
export const BEATS: readonly Beat[] = [
  { to: REST, move: 0, hold: 0.8 },
  { to: { kind: 'node', id: DEMO_OPENED }, move: 1.1, hold: 1.3, click: 0.75 },
  { to: { kind: 'quizzes' }, move: 0.7, hold: 1.7 },
  { to: { kind: 'learn' }, move: 0.7, hold: 0.6, click: 0.3 },
  { to: { kind: 'reply' }, move: 1.1, hold: 2.1 },
  { to: { kind: 'rail', href: SCREEN_PATH.dashboard }, move: 1.2, hold: 0.7 },
  { to: { kind: 'nav', href: SCREEN_PATH.dashboard }, move: 0.4, hold: 0.8, click: 0.35 },
  { to: { kind: 'plan', testId: HOMEWORK_ROW }, move: 1.3, hold: 1.5 },
  { to: REST, move: 1.1, hold: 0.6 },
];

export const REEL_LENGTH = BEATS.reduce((sum, b) => sum + b.move + b.hold, 0);

/**
 * The first beat's wait for the greeting, on a picture that follows the
 * pointer (a phone's frame, ./camera). That picture leaves the greeting as
 * the first beat ends, and the greeting takes about a second to type
 * itself: longer than that beat rests, so it was left mid-word. There the
 * reel's clock stops `read` seconds before the beat's end until the
 * greeting is whole (the time left to read it), and for no longer than
 * `wait` seconds in all: a greeting that never reports must not stall the
 * reel.
 */
export const GREETING = { read: 0.35, wait: 3 } as const;

/** When the clock stops for the greeting (seconds into the reel). */
export const HOME_UNTIL = BEATS[0].move + BEATS[0].hold - GREETING.read;

/** The reel's clock `dt` seconds on from `time`, and how long it has now
 *  waited for the greeting (`waited` so far; `typed` once it is whole). */
export function clockAfter(time: number, dt: number, greeting: { typed: boolean; waited: number }): { time: number; waited: number } {
  const next = time + dt;
  const waits = !greeting.typed && greeting.waited < GREETING.wait && time <= HOME_UNTIL && next > HOME_UNTIL;
  return waits ? { time: HOME_UNTIL, waited: greeting.waited + dt } : { time: next, waited: greeting.waited };
}

/** When each beat sets off (seconds into the reel). */
const STARTS = BEATS.reduce<number[]>((at, b, i) => [...at, i === 0 ? 0 : at[i - 1] + BEATS[i - 1].move + BEATS[i - 1].hold], []);

/** Spots the pointer enters and leaves (the app answers both). */
export const hoverable = (s: Spot) => s.kind === 'node' || s.kind === 'plan' || s.kind === 'rail' || s.kind === 'nav';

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
