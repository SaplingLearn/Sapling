/*
 * The constellation handing its map to a frame (scene.ts `handOff`; the
 * landing's stage body drives it, bodies/stage/useHandOff): what the page
 * tells the scene each frame, where the frame's real graph draws each named
 * point, its name, its ring and its links, and where a point and its name
 * go on the way. Pure, so the stage's tests hold it without a browser.
 */

/** A box in the scene's container, px (the act's screen: the window). */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** How the real graph sets a name: its face, read off the real text. */
export interface Face {
  family: string;
  weight: string;
  spacing: string;
}

/** A name's paper halo, as the real graph strokes it under the letters
 *  (its full width in px, its colour). */
export interface Halo {
  width: number;
  color: string;
}

/** Where the frame's real graph draws a node (container px): its centre,
 *  its radius, its name when the graph shows it (centre, size in px, width
 *  as drawn, colour and face as computed), and its ring when it has one
 *  (the radius to the stroke's middle, the stroke's half width, opacity). */
export interface Seat {
  x: number;
  y: number;
  r: number;
  label?: { x: number; y: number; size: number; width?: number; color?: string; alpha?: number; face?: Face; halo?: Halo };
  ring?: { r: number; half: number; alpha: number };
}

/** One of the real graph's links, as drawn (container px): from `a`'s end
 *  (`from`) to `b`'s (`to`), its width, opacity, end colours (r, g, b,
 *  0..255) and dashes (px; empty: a solid line). */
export interface SeatLink {
  a: string;
  b: string;
  from: Point;
  to: Point;
  width: number;
  alpha: number;
  colors: [number[], number[]];
  dash: number[];
}

/** Everything the real graph draws that the scene lands on. */
export interface Seats {
  nodes: ReadonlyMap<string, Seat>;
  links: readonly SeatLink[];
}

/** The whole picture's fit: container px to container px, `p * scale + (x, y)`. */
export interface Fit {
  scale: number;
  x: number;
  y: number;
}

export const NO_FIT: Fit = { scale: 1, x: 0, y: 0 };

/** A course's turn (radians) and scale onto the real graph (./seatFit). */
export interface Turn {
  angle: number;
  scale: number;
}

export const NO_TURN: Turn = { angle: 0, scale: 1 };

/** One frame of the hand-off, as the scene draws it. */
export interface SceneHandOff {
  /** How much of the scene's own motion is left (slow turn, lean, bob,
   *  drag), 0..1: none once the picture moves. */
  ambient: number;
  /** Nothing is drawn outside it. */
  clip: Rect;
  fit: Fit;
  /** Where the real graph's picture stands now: its seats (where it draws
   *  each node, name and link once the card has landed) scaled and moved by
   *  this, sizes too, so it is the real graph drawn at the card's size. */
  seatMap: Fit;
  /** How far each course has moved, as one piece, to where the real graph
   *  draws it (its hub onto the hub's seat), 0..1. */
  group: number;
  /** How far the named points have slid onto their seats, 0..1. */
  flat: number;
  /** How visible the unnamed filler points and their lines are, 0..1. */
  fillers: number;
  /** How visible the names the real graph does not draw are, 0..1. */
  names: number;
  /** How visible the concept names the real graph draws are, 0..1. */
  lead: number;
  /** How far the names have taken the real graph's face, 0..1. */
  face: number;
  /** How far the named links are drawn by the hand-off's own layer (with
   *  the real links' widths) rather than the scene's hairlines, 0..1. */
  lines: number;
  /** False: the frame's graph has taken over; nothing is drawn. */
  drawn: boolean;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** `p` (a seat, px) where `map` puts it. */
export const mapPoint = (p: Point, map: Fit): Point => ({ x: p.x * map.scale + map.x, y: p.y * map.scale + map.y });

/** A point of the act's picture (window px) fitted, then carried with its
 *  course by `group`: round its hub (`hub`, the act's) by the course's
 *  `turn`, to the real graph's scale (`seatScale`: the real picture's
 *  scale now), and with the hub onto its seat (`hubSeat`, where the real
 *  picture has it now). The shaders do the same (shaders.ts `handed`). */
export function carried(p: Point, fit: Fit, hub: Point | null, hubSeat: Point | null, group: number, turn = NO_TURN, seatScale = 1): Point {
  const x = p.x * fit.scale + fit.x;
  const y = p.y * fit.scale + fit.y;
  if (!hub || !hubSeat) return { x, y };
  const hx = hub.x * fit.scale + fit.x, hy = hub.y * fit.scale + fit.y;
  const a = turn.angle * group;
  const k = lerp(1, (turn.scale * seatScale) / fit.scale, group);
  const dx = (x - hx) * k, dy = (y - hy) * k;
  return { x: lerp(hx, hubSeat.x, group) + dx * Math.cos(a) - dy * Math.sin(a), y: lerp(hy, hubSeat.y, group) + dx * Math.sin(a) + dy * Math.cos(a) };
}

/** Where one name stands: beside its point (its left edge `reach` past
 *  the point, `at` the point carried), going onto the real graph's name
 *  (centred on it), its scale going to the real name's (`scale`). `x`, `y`
 *  px; the name is then shifted by `shift` of its own width and half its
 *  height. */
export function nameAt(at: Point, reach: number, fit: Fit, flat: number, seat: Seat['label'] | undefined, scale: number) {
  const x = at.x + reach * fit.scale;
  if (!seat) return { x, y: at.y, shift: 0, scale: 1 };
  return { x: lerp(x, seat.x, flat), y: lerp(at.y, seat.y, flat), shift: -50 * flat, scale: lerp(1, scale, flat) };
}

/** The bounding box of `points`, or null when there are none. */
export function boxOf(points: readonly Point[]): Rect | null {
  if (!points.length) return null;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const p of points) {
    l = Math.min(l, p.x);
    t = Math.min(t, p.y);
    r = Math.max(r, p.x);
    b = Math.max(b, p.y);
  }
  return { left: l, top: t, width: r - l, height: b - t };
}
