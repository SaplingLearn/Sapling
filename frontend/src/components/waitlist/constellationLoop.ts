/**
 * The waitlist constellation's timeline (WaitlistConstellation): what the
 * landing page's constellation scene is told each frame, by the seconds
 * since it started. Pure, so its test holds the choreography without a
 * browser.
 *
 * One cycle, PERIOD seconds, looping:
 *
 *   0    → MOVE     the 3D map makes one full turn, easing in and out of
 *                   it, so it shows its depth (the courses swing round one
 *                   another) and comes back to face the front
 *   0    → LIFT     it lifts off the flat graph into 3D (flat 1 → 0),
 *                   except the first time, when it gathers out of a
 *                   scattered cloud instead (the landing act's own gather)
 *   MOVE - FLATTEN  it presses flat: every point goes onto its seat in the
 *        → MOVE     real 2D graph (flat 0 → 1), the unnamed points fade,
 *                   the graph's own lines come in
 *   MOVE → PERIOD   the real 2D graph shows, still, then fades before the
 *                   next lift
 *
 * The turn is a whole revolution, so the picture faces the front exactly as
 * it presses flat and no point crosses another on its way to its seat.
 */

/** The scene's scroll position (scene.ts: gathering 0.14..0.38, lines
 *  0.2..0.46, colours 0.46..0.7) before the gather and after it. */
export const SCATTERED = 0.04;
export const GATHERED = 0.78;

/** Seconds. */
export const LOOP = {
  /** The turn, lift and press included. */
  move: 11,
  /** 2D → 3D at the start of the turn (or, the first time, the gather). */
  lift: 2.4,
  /** 3D → 2D at its end. */
  flatten: 2.6,
  /** The 2D graph at rest. */
  hold: 4.5,
  /** The real graph fades in this long after the press lands, and out this
   *  long before the next lift. */
  fade: 0.5,
} as const;
export const PERIOD = LOOP.move + LOOP.hold;

export interface LoopFrame {
  /** The scene's scroll position. */
  through: number;
  /** How far the picture has turned (radians). */
  turn: number;
  /** How far every point is on its 2D seat, 0..1. */
  flat: number;
  /** How far the unnamed points have faded, 0..1. */
  fillers: number;
  /** How far the graph's own lines replace the hairlines, 0..1. */
  lines: number;
  /** Whether the real 2D graph shows over the scene. */
  graph: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeTurn = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/** The frame `s` seconds in. `seated`: whether the real graph's seats are
 *  known (until then the map stays 3D and turns on). */
export function frameAt(s: number, seated: boolean): LoopFrame {
  const first = s < PERIOD;
  const t = s % PERIOD;
  const turn = t < LOOP.move ? 2 * Math.PI * easeTurn(t / LOOP.move) : 0;
  const through = first ? SCATTERED + (GATHERED - SCATTERED) * easeInOut(clamp01(t / LOOP.lift)) : GATHERED;
  let flat = 0;
  if (seated) {
    if (t >= LOOP.move) flat = 1;
    else if (t >= LOOP.move - LOOP.flatten) flat = easeInOut((t - (LOOP.move - LOOP.flatten)) / LOOP.flatten);
    else if (!first && t < LOOP.lift) flat = 1 - easeInOut(t / LOOP.lift);
  }
  const graph = seated && t >= LOOP.move + LOOP.fade && t < PERIOD - LOOP.fade;
  return { through, turn, flat, fillers: clamp01(flat * 1.4), lines: clamp01((flat - 0.5) * 2), graph };
}
