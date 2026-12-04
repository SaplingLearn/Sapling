/**
 * The act's card's opacity in the frame hand-off (useHandOff), over time as
 * well as scroll, pure so the tests hold it: the scroll's value (`act`,
 * handOffAt), except
 *
 *   - while the real graph's seats are not known, the card is the act's
 *     map on a stand-in fit, a different picture from the real graph: it
 *     never lands on it, but fades off over UNSEATED (the card's last few
 *     px), so past the landing the real graph shows alone (a reader coming
 *     back from below before the seats are read sees the real graph, never
 *     two pictures);
 *   - while the seats are known but the graph is not at rest on them (its
 *     camera coming back from MA 242, a resize), the card fades no further;
 *     coming back into the zone from below (`whole`), it rises to whole
 *     over RISE_MS, covering the camera's move with the very picture the
 *     graph is going to (never in one frame);
 *   - once the graph is at rest again, it eases back to the scroll's value
 *     over RELEASE_MS.
 */
import { smooth } from './handOffTimeline';

/** h over which a card with no seats fades off: its last few px of the move. */
export const UNSEATED = [0.5, 0.6] as const;
export const RISE_MS = 120;
export const RELEASE_MS = 250;

export interface CardNow {
  /** The scroll's opacity (handOffAt `act`). */
  act: number;
  h: number;
  /** The real graph's seats are known (the scene has them). */
  seats: boolean;
  /** The real graph is at rest on them. */
  ready: boolean;
  /** Back into the zone from below, the graph not yet at rest. */
  whole: boolean;
  now: number;
}

export function cardClock() {
  let last = 1;
  let hold: { from: number; to: number; at: number } | null = null;
  let release: { from: number; at: number } | null = null;

  const held = (now: number) => {
    if (!hold) return last;
    return hold.from + (hold.to - hold.from) * smooth(0, RISE_MS, now - hold.at);
  };

  return {
    /** The card's opacity now. */
    at({ act, h, seats, ready, whole, now }: CardNow): number {
      if (!seats) {
        hold = release = null;
        last = Math.min(act, 1 - smooth(UNSEATED[0], UNSEATED[1], h));
        return last;
      }
      if (!ready) {
        release = null;
        if (!hold || (whole && hold.to < 1)) hold = { from: last, to: whole ? 1 : last, at: now };
        last = Math.max(act, held(now));
        return last;
      }
      if (hold) {
        release = { from: last, at: now };
        hold = null;
      }
      if (release) {
        const k = smooth(0, RELEASE_MS, now - release.at);
        const out = Math.max(act, release.from * (1 - k));
        if (k >= 1) release = null;
        last = out;
        return out;
      }
      last = act;
      return act;
    },
    /** Still moving on its own clock (rising or easing back): draw the next frame too. */
    busy(now: number): boolean {
      return release !== null || (hold !== null && now - hold.at < RISE_MS);
    },
    /** Outside the zone: the card as drawn there (`shown`: 1 before, 0 after). */
    reset(shown: number) {
      hold = release = null;
      last = shown;
    },
  };
}
