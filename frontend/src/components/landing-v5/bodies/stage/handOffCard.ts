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
 *     coming back into the zone from below (`whole`), it is whole at once,
 *     covering the graph's cut back to the semester with the very picture
 *     the graph is going to (leaving Ask is a cut anyway: a card rising
 *     over the graph still on MA 242 would show both);
 *   - once the graph is at rest again, it eases back to the scroll's value
 *     over RELEASE_MS.
 */
import { smooth } from './handOffTimeline';

/** h over which a card with no seats fades off: its last few px of the move. */
export const UNSEATED = [0.5, 0.6] as const;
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
  let hold: number | null = null;
  let release: { from: number; at: number } | null = null;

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
        hold = whole ? 1 : hold ?? last;
        last = Math.max(act, hold);
        return last;
      }
      if (hold !== null) {
        release = { from: last, at: now };
        hold = null;
      }
      if (release) {
        const k = smooth(0, RELEASE_MS, now - release.at);
        last = Math.max(act, release.from * (1 - k));
        if (k >= 1) release = null;
        return last;
      }
      last = act;
      return act;
    },
    /** Still moving on its own clock (easing back): draw the next frame too. */
    busy(): boolean {
      return release !== null;
    },
    /** Outside the zone: the card as drawn there (`shown`: 1 before, 0 after). */
    reset(shown: number) {
      hold = release = null;
      last = shown;
    },
  };
}
