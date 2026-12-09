/**
 * How the squirrel moves (Squirrel.tsx plays it): pure functions of time,
 * so the timing is tested without a page.
 *
 * Every move is a curve (a sine, a fall under gravity, a damped spring)
 * sampled into keyframes 60 times a second and played linearly, so a part
 * follows its own smooth path rather than easing from stop to stop between
 * a few poses. A looping move ends where it starts, at the speed it
 * started, so its loop has no seam; a one-off move starts and ends at rest.
 *
 * Every pose keeps an idle, the way a mascot on a page never quite stands
 * still: it breathes (a slow stretch up from its feet), its tail and its
 * sprout sway out of step with each other, and its open eyes blink now and
 * then, sometimes twice. On top of that a pose may have its own act,
 * played in bursts with a rest between: the wave waves, the cheer hops
 * with its arms pumping, the point jabs, the acorn nibbles, the reader
 * nods along, the thinker tilts its head, the peeker ducks and comes back
 * up. A hop throws the tail and the sprout, which lag and settle like
 * springs. A new pose springs in from its feet while the old one fades.
 *
 * Distances are in the drawing's units (about 1,000 across), angles in
 * degrees, times in milliseconds.
 */
import type { PoseName } from './drawing';

/** A part of the drawing (its data-sq) and how it moves. */
export interface Move {
  part: string;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}

/** A pose's own act: its moves, played together, again and again with a
 *  rest of `rest` [least, most] between, the first after `first`. */
export interface Act {
  moves: Move[];
  first: number;
  rest: [number, number];
}

const FPS = 60;
const TAU = Math.PI * 2;
const r3 = (v: number) => Math.round(v * 1000) / 1000 || 0;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Smoothstep of `v` over [a, b]: 0 before, 1 after, flat at both ends. */
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Rises over [0, a] and falls over [b, 1], flat at both ends. */
const envelope = (t: number, a: number, b: number) => smooth(0, a, t) * (1 - smooth(b, 1, t));

/** Keyframes of `at` over [0, 1], one per frame of `duration`. */
export function sample(duration: number, at: (t: number) => Keyframe): Keyframe[] {
  const n = Math.max(2, Math.round((duration / 1000) * FPS));
  return Array.from({ length: n + 1 }, (_, i) => ({ ...at(i / n), offset: i / n }));
}

const rotate = (deg: number): Keyframe => ({ transform: `rotate(${r3(deg)}deg)` });
/** Lifted `up` units, squashed (+) or stretched (-) by `squash`. */
const body = (up: number, squash: number): Keyframe => ({
  transform: `translate(0px, ${r3(-up)}px) scale(${r3(1 + 0.07 * squash)}, ${r3(1 - 0.1 * squash)})`,
});

function once(part: string, duration: number, at: (t: number) => Keyframe, extra?: KeyframeAnimationOptions): Move {
  return { part, keyframes: sample(duration, at), options: { duration, ...extra } };
}
function loop(part: string, duration: number, at: (t: number) => Keyframe): Move {
  return once(part, duration, at, { iterations: Infinity });
}
/** Added to whatever the part is already doing (its idle). */
const ON_TOP: KeyframeAnimationOptions = { composite: 'add' };

// ---- the idle

/** Where a pose's tail swings from, as a share of the tail's box [x, y]. */
const TAIL_PIVOTS: Partial<Record<PoseName, [number, number]>> = {
  sleep: [0.12, 0.92],
  sad: [0.92, 0.9],
  leap: [0.95, 0.9],
};
export const tailPivot = (pose: PoseName): [number, number] => TAIL_PIVOTS[pose] ?? [0.86, 1];

/** The poses whose eyes are open, so blink. */
export const BLINKS: ReadonlySet<PoseName> = new Set<PoseName>(['stand', 'wave', 'point', 'read', 'peek', 'acorn', 'think', 'sad', 'leap', 'lean']);

/** The idle every pose keeps; a sleeping one breathes slower and deeper. */
export function idle(pose: PoseName): Move[] {
  const asleep = pose === 'sleep';
  const breath = (t: number) => (1 - Math.cos(TAU * t)) / 2;
  return [
    loop('breathe', asleep ? 4200 : 2800, (t) => ({
      transform: asleep ? `scale(${r3(1 + 0.012 * breath(t))}, ${r3(1 + 0.05 * breath(t))})` : `scale(${r3(1 - 0.012 * breath(t))}, ${r3(1 + 0.022 * breath(t))})`,
    })),
    // A slow swing with a quicker ripple on it.
    loop('tail', asleep ? 5600 : 3400, (t) => rotate((asleep ? 0.5 : 1) * (0.25 + 3.25 * Math.sin(TAU * t) + 0.8 * Math.sin(2 * TAU * t + 0.6)))),
    loop('sprout', asleep ? 4200 : 2300, (t) => rotate(5.5 * Math.sin(TAU * t + 2) + 1.5 * Math.sin(2 * TAU * t))),
  ];
}

/** One blink: the eyes shut fast from their middle and open a little slower. */
export const BLINK: Move = once('eyes', 180, (t) => {
  const shut = t < 0.4 ? (t / 0.4) ** 2 : (1 - (t - 0.4) / 0.6) ** 3;
  return { transform: `scale(1, ${r3(1 - 0.88 * shut)})` };
});

/** The wait before the next blink, from a roll in [0, 1): 2.4 to 5.6 s. */
export const blinkGap = (roll: number) => 2400 + roll * 3200;

/** A second blink right after the first, about one time in five. */
export const doubleBlink = (roll: number) => roll < 0.22;

// ---- the hop

const HOP_MS = 720;
/** How high a hop goes, in drawing units. */
export const LIFT = 190;
/** The hop's moments, as shares of it: the crouch ends, then the landing. */
const CROUCH = 0.17;
const LAND = 0.72;

/** The hop at `t` in [0, 1]: its height (0 to 1 of LIFT) and its squash. */
export function hopAt(t: number): { up: number; squash: number } {
  if (t < CROUCH) return { up: 0, squash: (1 - Math.cos((Math.PI * t) / CROUCH)) / 2 };
  if (t < LAND) {
    // In the air: a parabola (constant gravity), stretched with its speed,
    // out of the crouch's squash and back to its own shape to land.
    const u = (t - CROUCH) / (LAND - CROUCH);
    const stretch = -0.6 * Math.abs(1 - 2 * u) * (1 - smooth(0.82, 1, u));
    return { up: 4 * u * (1 - u), squash: 1 + (stretch - 1) * smooth(0, 0.2, u) };
  }
  // The landing: a squash that springs back, overshoots a little and settles.
  const r = (t - LAND) / (1 - LAND);
  return { up: 0, squash: 1.9 * Math.exp(-4 * r) * Math.sin(2.6 * Math.PI * r) * (1 - smooth(0.75, 1, r)) };
}

/** A spring of `hz` and `damping` driven by the body's vertical
 *  acceleration over `count` hops of `size`, then let settle for `settle`; its swing
 *  scaled to `degrees` at most and brought to rest by its end. A tail or a
 *  sprout thrown by the hop. */
function thrown(count: number, settle: number, hz: number, damping: number, degrees: number, size = HOP_SIZE): number[] {
  const frames = Math.round(((count * size.ms + settle) / 1000) * FPS);
  const dt = 1 / FPS;
  const height = (i: number) => {
    const t = (i * dt * 1000) / size.ms;
    return t > 0 && t < count ? size.lift * hopAt(t % 1).up : 0;
  };
  const w = TAU * hz;
  let angle = 0;
  let speed = 0;
  const out: number[] = [];
  for (let i = 0; i <= frames; i++) {
    const accel = (height(i + 1) - 2 * height(i) + height(i - 1)) / (dt * dt);
    speed += (-w * w * angle - 2 * damping * w * speed - accel) * dt;
    angle += speed * dt;
    out.push(angle);
  }
  const most = Math.max(...out.map(Math.abs)) || 1;
  return out.map((a, i) => (a / most) * degrees * (1 - smooth(0.85, 1, i / frames)));
}

function curve(part: string, values: number[], at: (v: number) => Keyframe, extra?: KeyframeAnimationOptions): Move {
  const duration = Math.round(((values.length - 1) / FPS) * 1000);
  return { part, keyframes: values.map((v, i) => ({ ...at(v), offset: i / (values.length - 1) })), options: { duration, ...extra } };
}

/** A hop's size: how long one takes (ms) and how high it goes (drawing
 *  units). */
interface HopSize { ms: number; lift: number }
const HOP_SIZE: HopSize = { ms: HOP_MS, lift: LIFT };

/** `count` hops of `size`: the body, its shadow, and the tail and sprout it
 *  throws; with `arms`, both arms thrown up at each top. */
export function hops(count: number, arms = false, size = HOP_SIZE): Move[] {
  const at = (t: number) => hopAt(t >= 1 ? 1 : (t * count) % 1);
  const length = count * size.ms;
  const moves: Move[] = [
    once('hop', length, (t) => {
      const h = at(t);
      return body(size.lift * h.up, h.squash);
    }),
    once('shadow', length, (t) => {
      const h = at(t);
      return { transform: `scale(${r3(1 - 0.38 * h.up + 0.05 * Math.max(0, h.squash))})`, opacity: r3(1 - 0.45 * h.up) };
    }),
    curve('tail', thrown(count, 700, 1.6, 0.22, 9, size), rotate, ON_TOP),
    curve('sprout', thrown(count, 600, 2.6, 0.16, 16, size), rotate, ON_TOP),
  ];
  if (arms) {
    // The left arm turns clockwise to rise, the right one anticlockwise.
    const pump = (part: string, side: number) => once(part, length, (t) => rotate(side * (16 * at(t).up - 3 * Math.max(0, at(t).squash))));
    moves.push(pump('arm-left', 1), pump('arm-right', -1));
  }
  return moves;
}

/** A hover's hop. */
export const HOP: Move[] = hops(1);

/** A press's jump: one hop about 1.8 times as high, a little longer in the
 *  air, both arms thrown up. */
export const JUMP: Move[] = hops(1, true, { ms: 920, lift: 340 });

// ---- the acts

/** The whole body turned about its feet, on top of what it is doing. */
const lean = (duration: number, deg: (t: number) => number) => once('hop', duration, (t) => rotate(deg(t)), ON_TOP);

/** A pose's own act, if it has one. */
export function act(pose: PoseName): Act | null {
  switch (pose) {
    case 'wave': {
      // Two and a half waves, the body leaning a little after the arm.
      const waves = (t: number, lag = 0) => envelope(t, 0.14, 0.8) * Math.sin(TAU * 2.5 * t - lag);
      return {
        first: 300,
        rest: [2200, 3800],
        moves: [once('arm-right', 1500, (t) => rotate(-11 * envelope(t, 0.14, 0.8) + 14 * waves(t))), lean(1500, (t) => 1.2 * waves(t, 0.6))],
      };
    }
    case 'cheer':
      return { first: 120, rest: [600, 1300], moves: hops(2, true) };
    case 'point':
      // Two jabs at what it points to.
      return { first: 900, rest: [2800, 4400], moves: [once('arm-right', 1000, (t) => rotate((-7 * envelope(t, 0.15, 0.75) * (1 - Math.cos(TAU * 2 * t))) / 2))] };
    case 'acorn':
      // Nibbles: three quick bobs.
      return { first: 1200, rest: [2600, 4200], moves: [once('hop', 900, (t) => body((8 * envelope(t, 0.1, 0.85) * (1 - Math.cos(TAU * 3 * t))) / 2, 0), ON_TOP)] };
    case 'read':
      // Nods along with the page, then looks back down.
      return { first: 1600, rest: [3200, 5200], moves: [lean(1400, (t) => -2.2 * envelope(t, 0.2, 0.6) * Math.sin(Math.PI * t) ** 2)] };
    case 'think':
      // Tilts its head one way, holds, and back.
      return { first: 800, rest: [2400, 4000], moves: [lean(2200, (t) => -3 * envelope(t, 0.3, 0.7))] };
    case 'peek':
      // Ducks right out of sight behind its edge, comes back up a little
      // past where it was, settles.
      return {
        first: 2600,
        rest: [4200, 6400],
        moves: [
          once('hop', 1700, (t) => {
            const down = smooth(0, 0.25, t) * (1 - smooth(0.45, 0.65, t));
            const back = Math.max(0, t - 0.62);
            const pop = Math.exp(-6 * back) * Math.sin(TAU * 1.6 * back) * smooth(0.57, 0.67, t) * (1 - smooth(0.9, 1, t));
            return body(-720 * down + 30 * pop, 0);
          }),
        ],
      };
    default:
      return null;
  }
}

// ---- changing pose

/** The new pose springs in from its feet: a squash, a stretch, settled. */
export const POP: Move = once('pose', 460, (t) => {
  const d = 1.4 * Math.exp(-5 * t) * Math.sin(2.4 * Math.PI * t) * (1 - smooth(0.85, 1, t));
  return { transform: `scale(${r3(1 + 0.08 * d)}, ${r3(1 - 0.1 * d)})` };
});

/** The old pose fades out (over the new one, or under it). */
export const LEAVE: Move = {
  part: 'pose',
  keyframes: [
    { visibility: 'visible', opacity: 1 },
    { visibility: 'visible', opacity: 0 },
  ],
  options: { duration: 200, easing: 'cubic-bezier(0.3, 0, 0.45, 1)', id: 'leave' },
};

/** How long a set of moves runs, start to end. */
export const lengthOf = (moves: Move[]) =>
  Math.max(...moves.map((m) => Number(m.options.duration ?? 0) * (Number(m.options.iterations ?? 1) || 1) + Number(m.options.delay ?? 0)));
