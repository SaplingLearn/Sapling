/**
 * The hand-off's clock and its card (useHandOff), pure so the tests hold
 * them.
 *
 *   - `follow`: the zone's one clock. The scroll's share of the zone is
 *     damped once (TAU) and its speed capped (MAX_RATE zones a second), so a
 *     wheel notch, a key press or a fling all play the move as one glide of
 *     at least a second, never a jump; far outside the zone it is the
 *     scroll's share at once. Nothing else in the zone runs on time.
 *   - `cardShown`: the card over the real graph. It holds the same picture
 *     as the graph, so it gives way in one frame (handOffTimeline SWAP),
 *     never a cross-fade. Without the graph's seats (not read yet) it holds
 *     the act's map, whose points fade as they go, and fades off over
 *     UNSEATED: a function of the clock alone, both ways.
 */
import { clamp01 } from '../../kit/constellationBeats';
import { SWAP, smooth } from './handOffTimeline';

/** The damping's time constant, seconds. */
export const TAU = 0.09;
/** The fastest the move plays, zones a second. */
export const MAX_RATE = 0.9;
/** Nearer than this to the scroll: there. */
export const SNAP = 1e-4;
/** Damped only while the scroll is this near the zone (shares of it);
 *  past it the act's pin has let go far behind, so the clock is the
 *  scroll's share at once. */
export const DAMPED = [-0.3, 1.3] as const;
/** Without seats, the card fades off over this (share of the zone). */
export const UNSEATED = [0.7, 0.84] as const;

/** The clock's next value: from `shown`, toward the scroll's share `h`,
 *  `dt` seconds on. */
export function follow(shown: number, h: number, dt: number): number {
  const target = clamp01(h);
  if (h <= DAMPED[0] || h >= DAMPED[1] || !(dt > 0)) return target;
  const step = (target - shown) * (1 - Math.exp(-dt / TAU));
  const capped = Math.max(-MAX_RATE * dt, Math.min(MAX_RATE * dt, step));
  const next = shown + capped;
  return Math.abs(target - next) < SNAP ? target : next;
}

/** The card's opacity at `s` (`seats`: the real graph's seats are known). */
export const cardShown = (s: number, seats: boolean) => (seats ? (s < SWAP ? 1 : 0) : 1 - smooth(UNSEATED[0], UNSEATED[1], s));
