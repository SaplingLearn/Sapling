/**
 * The feature stack's geometry (StageFeatures): where each card rests, and
 * how each one travels when the front card changes. Pure, so the picture is
 * the same on the server, in a test and in the browser.
 *
 * The cards are a fanned deck. The front card lies flat; each one behind
 * steps a tenth of a card to the right, drops a little and leans a little
 * more, turning about the middle of its bottom edge. Five show; the rest
 * wait, unseen, where the fifth stands.
 *
 * Going forward the cards in front of the new one leave off the window's
 * left, one after another, and come back in at the back of the deck. Going
 * back is the same played in reverse: the cards come in from the left onto
 * the front. Every other card moves straight to its new place.
 */

/** How many cards of the deck show. */
export const SHOWN = 5;
/** Per slot: the step right (a share of the card's width, %), the drop (px)
 *  and the lean (deg). */
const STEP = [0, 10, 20, 30, 38];
const DROP = [0, 35, 70, 100, 120];
const LEAN = [0, 3, 6, 9, 11];
/** How far the last card that shows reaches below the front card's foot:
 *  the room the stack keeps under it. */
export const FAN_DROP = 150;

/** A leaving or arriving card is drawn above the whole deck. */
const ABOVE = 100;
/** What stands beside the deck (its squirrel) is drawn above even a card
 *  in flight, so a card that leaves or comes in passes behind it. */
export const OVER_FLIGHT = ABOVE + 100;
/** One card's move to its next place, a flight off or onto the deck, and
 *  the wait between two cards that fly (ms). */
export const SHIFT_MS = 720;
export const FLIGHT_MS = 840;
export const STAGGER_MS = 130;
/** A card moving between two resting places (--ease-in-out). */
const BETWEEN = 'cubic-bezier(0.4, 0, 0.2, 1)';

export interface Pose {
  /** Right of centre, as a share of the card's own width (%). */
  step: number;
  /** Across and down (px). */
  x: number;
  y: number;
  /** Clockwise (deg). */
  turn: number;
  opacity: number;
  z: number;
}

/** Where card `index` stands in the deck while `active` is in front: 0 is
 *  the front. */
export function slotOf(index: number, active: number, count: number): number {
  return (((index - active) % count) + count) % count;
}

/** A card at rest in `slot`. */
export function restPose(slot: number, count: number): Pose {
  const s = Math.min(slot, SHOWN - 1);
  return { step: STEP[s], x: 0, y: DROP[s], turn: LEAN[s], opacity: slot < SHOWN ? 1 : 0, z: count - slot };
}

/** A card off the window's left, `travel` px from the front card's place. */
function awayPose(travel: number, z: number): Pose {
  return { step: 0, x: -travel, y: 24, turn: -5, opacity: 1, z };
}

/** The card's transform. It is centred on its stage's middle (left: 50%),
 *  so every pose starts half a card to the left. One list of functions for
 *  every pose, so two poses blend part by part. */
export function transformOf(pose: Pose): string {
  return `translate(${pose.step - 50}%, 0px) translate(${pose.x}px, ${pose.y}px) rotate(${pose.turn}deg)`;
}

export type Route = { kind: 'shift' } | { kind: 'leave'; order: number } | { kind: 'enter'; order: number };

/** How each card travels when the front card goes from `from` to `to`: the
 *  shorter way round the deck, forward on a tie. */
export function routesFor(count: number, from: number, to: number): Route[] {
  const ahead = slotOf(to, from, count);
  const routes: Route[] = Array.from({ length: count }, () => ({ kind: 'shift' }));
  if (ahead === 0) return routes;
  if (ahead <= count / 2) {
    // Forward: the cards in front of the new one leave, the front one first.
    for (let k = 0; k < ahead; k += 1) routes[(from + k) % count] = { kind: 'leave', order: k };
    return routes;
  }
  // Back: the cards come in, the new front one last, so it lands on top.
  const behind = count - ahead;
  for (let k = 0; k < behind; k += 1) routes[(to + k) % count] = { kind: 'enter', order: behind - 1 - k };
  return routes;
}

/** Where a card is as its move starts: its resting place, or wherever an
 *  interrupted move had it. */
export interface Start {
  transform: string;
  opacity: number;
  z: number;
}

export interface Flight {
  frames: Keyframe[];
  duration: number;
  delay: number;
}

/** One card's move from `from` to its resting pose `to`, or null when it
 *  stays unseen throughout. `travel` is how far left clears the window. */
export function flightOf(route: Route, from: Start, to: Pose, travel: number): Flight | null {
  const rest = transformOf(to);
  if (route.kind === 'shift') {
    if (from.opacity === 0 && to.opacity === 0) return null;
    return {
      frames: [
        { transform: from.transform, opacity: from.opacity, zIndex: to.z, easing: BETWEEN },
        { transform: rest, opacity: to.opacity, zIndex: to.z },
      ],
      duration: SHIFT_MS,
      delay: 0,
    };
  }
  const top = ABOVE + (route.kind === 'leave' ? -route.order : route.order);
  const away = transformOf(awayPose(travel, top));
  const delay = route.order * STAGGER_MS;
  if (route.kind === 'leave') {
    // Off to the left, then in at the back of the deck.
    return {
      frames: [
        { offset: 0, transform: from.transform, opacity: from.opacity, zIndex: top, easing: BETWEEN },
        { offset: 0.64, transform: away, opacity: 1, zIndex: top, easing: 'steps(1, end)' },
        { offset: 0.65, transform: rest, opacity: 0, zIndex: to.z, easing: 'ease-out' },
        { offset: 1, transform: rest, opacity: to.opacity, zIndex: to.z },
      ],
      duration: FLIGHT_MS,
      delay,
    };
  }
  // Gone from the back of the deck, then in from the left onto the front.
  return {
    frames: [
      { offset: 0, transform: from.transform, opacity: from.opacity, zIndex: from.z, easing: 'ease-in' },
      { offset: 0.18, transform: from.transform, opacity: 0, zIndex: from.z, easing: 'steps(1, end)' },
      { offset: 0.19, transform: away, opacity: 1, zIndex: top, easing: BETWEEN },
      { offset: 1, transform: rest, opacity: to.opacity, zIndex: top },
    ],
    duration: FLIGHT_MS,
    delay,
  };
}
