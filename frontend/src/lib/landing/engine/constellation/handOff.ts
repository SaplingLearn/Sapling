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
 *  (the radius to the stroke's middle, the stroke's half width, opacity),
 *  and its outline's wobble. */
export interface Seat {
  x: number;
  y: number;
  r: number;
  label?: { x: number; y: number; size: number; width?: number; color?: string; alpha?: number; face?: Face; halo?: Halo };
  ring?: { r: number; half: number; alpha: number };
  /** Its mark's outline, when the real graph draws it hand-drawn
   *  (lib/graph/blobShape): the harmonics a2, p2, a3, p3, a4, p4, about `r`. */
  blob?: readonly number[];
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
const ease = (t: number) => t * t * (3 - 2 * t);

/** `p` (a seat, px) where `map` puts it. */
export const mapPoint = (p: Point, map: Fit): Point => ({ x: p.x * map.scale + map.x, y: p.y * map.scale + map.y });

/** A point of the act's picture (window px) fitted, then carried with its
 *  course by `group`: round its hub (`hub`, the act's) by the course's
 *  `turn`, to the real graph's scale (`seatScale`: the real picture's
 *  scale now), and with the hub onto its seat (`hubSeat`, where the real
 *  picture has it now); a point that will slide onto a seat of its own
 *  kept `clear` px from its hub as the course draws in round it (from
 *  the carry's first quarter; 0: none).
 *  The shaders do the same (shaders.ts `handed`). */
export function carried(p: Point, fit: Fit, hub: Point | null, hubSeat: Point | null, group: number, turn = NO_TURN, seatScale = 1, clear = 0): Point {
  const x = p.x * fit.scale + fit.x;
  const y = p.y * fit.scale + fit.y;
  if (!hub || !hubSeat) return { x, y };
  const hx = hub.x * fit.scale + fit.x, hy = hub.y * fit.scale + fit.y;
  const a = turn.angle * group;
  const k = lerp(1, (turn.scale * seatScale) / fit.scale, group);
  const dx = (x - hx) * k, dy = (y - hy) * k;
  const out = clear > 0 ? lerp(1, Math.max(1, clear / Math.max(Math.hypot(dx, dy), 1)), ease(Math.min(1, group * 4))) : 1;
  const rx = (dx * Math.cos(a) - dy * Math.sin(a)) * out, ry = (dx * Math.sin(a) + dy * Math.cos(a)) * out;
  return { x: lerp(hx, hubSeat.x, group) + rx, y: lerp(hy, hubSeat.y, group) + ry };
}


/** How much of the slide onto the seats each point waits, by its seed
 *  (0..1): the points land one after another, not all at once, so two
 *  whose slides cross are seldom there together. */
export const STAGGER = 0.4;

/** How far point (of seed `seed`) has slid onto its seat when the picture
 *  has `flat` of the way. The shaders do the same (shaders.ts `slid`). */
export const slidOf = (flat: number, seed: number) => ease(Math.min(1, Math.max(0, (flat - STAGGER * seed) / (1 - STAGGER))));

/** How far past its hub's disc (or the act's ring round it, while drawn)
 *  a point sliding by it keeps (px): room for the point's own ring, a
 *  name hung beside or under it, and the hub's code under the disc. */
export const HUB_CLEAR = 44;

/** The sideways step that keeps a point sliding from `a` to `b` (each from
 *  its course's hub, as the hub stands at that end of the slide) at least
 *  `clear` px from the hub, `f` of the way: out from the hub, by what each
 *  moment of the straight slide lacks (a point whose straight slide passes
 *  near the hub's middle goes round it below and right, the side its name
 *  hangs on), coming in and going over the slide's first and last tenth;
 *  none where the straight slide keeps clear. The shaders do the same
 *  (shaders.ts `bow`). */
export function bowAt(a: Point, b: Point, clear: number, f: number): Point {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1 || f <= 0 || f >= 1) return { x: 0, y: 0 };
  const t = Math.min(0.8, Math.max(0.2, -(a.x * dx + a.y * dy) / (len * len)));
  const cx = a.x + dx * t, cy = a.y + dy * t;
  const d = Math.hypot(cx, cy);
  if (d >= clear) return { x: 0, y: 0 };
  let nx = -dy / len, ny = dx / len;
  if (nx + ny < 0) [nx, ny] = [-nx, -ny];
  if (d >= clear / 2) [nx, ny] = [cx / d, cy / d];
  const lacks = Math.max(0, clear - ((a.x + dx * f) * nx + (a.y + dy * f) * ny));
  const k = lacks * ease(Math.min(1, f / 0.1)) * ease(Math.min(1, (1 - f) / 0.1));
  return { x: nx * k, y: ny * k };
}

/** One name on its way (nameAt): its point carried (`at`), how far past
 *  the point its left edge stands in the act (`reach`, act px), the
 *  picture's fit, how far the points have slid onto their seats (`flat`),
 *  the real name (`label`, where the real picture stands now) and the
 *  scale it ends at, and its point's own seat (where it stands now, and
 *  its radius as landed). */
export interface NameWay {
  at: Point;
  reach: number;
  fit: Fit;
  flat: number;
  label?: Seat['label'];
  scale: number;
  own?: Point & { r: number };
}

/** Where one name stands: beside its point, going onto the real graph's
 *  name (centred on it), its scale going to the real name's. It keeps to
 *  its point as the point slides: it closes in to the point's disc as it
 *  drops beside it, then slides in under it, so it never crosses its own
 *  point. `x`, `y` px; the name is then shifted by `shift` of its own width
 *  and half its height. */
export function nameAt({ at, reach, fit, flat, label, scale, own }: NameWay) {
  const x = at.x + reach * fit.scale;
  if (!label) return { x, y: at.y, shift: 0, scale: 1 };
  const down = ease(Math.min(1, flat / 0.6));
  const across = ease(Math.max(0, (flat - 0.3) / 0.7));
  const seat = own ?? { ...label, r: reach };
  const point = { x: lerp(at.x, seat.x, flat), y: lerp(at.y, seat.y, flat) };
  const beside = lerp(reach * fit.scale, seat.r + 5, flat);
  return {
    x: point.x + lerp(beside, label.x - seat.x, across),
    y: point.y + lerp(0, label.y - seat.y, down),
    shift: -50 * across,
    scale: lerp(1, scale, flat),
  };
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
