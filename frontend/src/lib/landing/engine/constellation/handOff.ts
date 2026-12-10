/*
 * The constellation handing its map to a frame (scene.ts `handOff`; the
 * landing's stage body drives it, bodies/stage/useHandOff): what the page
 * tells the scene each frame, where the frame's real graph draws each named
 * point, its name, its ring and its links, and the way each point and name
 * goes there. Pure, so the stage's tests hold it without a browser.
 *
 * One move: every point with a seat goes in a straight line (in the
 * window's px) from where the act draws it to its seat, all on the same
 * curve (`flat`), while the act's slow turn runs on and comes to rest; no
 * course turns on its own, no point waits for another, nothing bows.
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

/** A name's paper halo, as the real graph strokes it under the letters
 *  (its full width in px, its colour). */
export interface Halo {
  width: number;
  color: string;
}

/** Where the frame's real graph draws a node (container px): its centre,
 *  its radius, its name when the graph shows it (centre, size in px, width
 *  as drawn, colour as computed), and its ring when it has one
 *  (the radius to the stroke's middle, the stroke's half width, opacity),
 *  and its outline's wobble. */
export interface Seat {
  x: number;
  y: number;
  r: number;
  label?: { x: number; y: number; size: number; width?: number; color?: string; alpha?: number; halo?: Halo };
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

/** The act's turn over its beats (radians): the picture's yaw is
 *  `(through - 0.5) * ACT_TURN` (scene.ts `aim`). */
export const ACT_TURN = 0.5;

/** One frame of the hand-off, as the scene draws it. */
export interface SceneHandOff {
  /** Nothing is drawn outside it. */
  clip: Rect;
  /** How much further the picture has turned past the act's last pose
   *  (radians): the act's turn running on, coming to rest. */
  turn: number;
  /** How far every point with a seat has gone onto it (and its size,
   *  ring, outline and opacity onto the real node's), 0..1. */
  flat: number;
  /** How far the points without a seat (the unnamed fillers) and their
   *  lines have faded, 0..1: the farthest first (shaders.ts `kept`). */
  fillers: number;
  /** How visible the names the real graph does not draw are, 0..1. */
  names: number;
  /** How far the named links are drawn by the hand-off's own layer (with
   *  the real links' widths) rather than the scene's hairlines, 0..1. */
  lines: number;
  /** False: the frame's graph has taken over; nothing is drawn. */
  drawn: boolean;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Smoothstep over `from`..`to`. */
export const ramp = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** How much a named point's sideways move leads its vertical one (the
 *  exponent of its x's ease-out; 1: a straight line). A concept whose name
 *  the real graph shows (Eigenvalues) starts beside its course's hub and
 *  lands on the other side of it: going sideways first, it passes the hub
 *  (and the hub's code, tucked under the hub by then) with room to spare,
 *  and its path still runs one way on each axis. The shaders do the same
 *  (shaders.ts `paced`). */
export const LEAD_X = 3;

/** The lead of a point (`hub`: a course's hub; `named`: the real graph
 *  shows its name). */
export const leadOf = (hub: boolean, named: boolean) => (!hub && named ? LEAD_X : 1);

/** How far a point of lead `lead` has gone onto its seat on each axis when
 *  the picture has `flat` of the way. */
export const paceOf = (lead: number, flat: number): Point => ({ x: 1 - (1 - clamp01(flat)) ** lead, y: clamp01(flat) });

/** `from` moved toward `to` by `pace` on each axis. */
export const slide = (from: Point, to: Point, pace: Point): Point => ({ x: lerp(from.x, to.x, pace.x), y: lerp(from.y, to.y, pace.y) });

/** A course's code goes round its hub on the move itself (share of
 *  `flat`, straight through: one clock, so it moves with its hub, never
 *  ahead of it). */
export const CODE_TUCK = [0, 1] as const;
/** While the points cross one another the codes are faded (shares of
 *  `flat`): out as the move gathers speed, back in under their hubs as it
 *  lands, so no code is ever read crossing a disc or a name. */
export const CODE_OUT = [0.04, 0.22] as const;
export const CODE_IN = [0.7, 0.92] as const;
/** Kept for the tests' sake: a concept's name now goes on its point's own
 *  pace (paceOf), see nameAt. */
export const NAME_DOWN = [0, 1] as const;
export const NAME_ACROSS = [0, 1] as const;

/** Where one name stands: its point now (`at`), how far past the point its
 *  left edge stands in the act (`reach`, px), and, when the real graph
 *  draws it, the real name (`label`) and the point's own seat (`own`), with
 *  the scale it ends at. `x`, `y` px; the name is then shifted by `shift`
 *  of its own width and half its height. */
export interface NameWay {
  at: Point;
  reach: number;
  flat: number;
  label?: Seat['label'];
  own?: Point & { r: number };
  scale: number;
  /** How far the name stood on its point's left in the act, 0..1 (a name
   *  that would cover another stands there, sceneNames). */
  flip?: number;
}

/** Beside its point in the act: right of it, or `flip` of the way to its
 *  left (right-aligned there). */
const besideAt = ({ at, reach, flip = 0 }: NameWay) => ({ x: at.x + reach * (1 - 2 * flip), y: at.y, shift: flip ? -100 * flip : 0, scale: 1 });

/** A name (its width `width`, unscaled) `t` of the way from beside its
 *  point (`at`, now) round the point's lower right to the real name, on a
 *  circle's arc about the point, so it never crosses its own disc;
 *  centred (`shift` -50). */
function roundAt(way: NameWay, width: number, t: number) {
  const { at, reach, label, own, scale, flip = 0 } = way;
  if (!label || !own) return besideAt(way);
  const from = { x: (reach + width / 2) * (1 - 2 * flip), y: 0 };
  const to = { x: label.x - own.x, y: label.y - own.y };
  const a0 = Math.atan2(from.y, from.x);
  let turn = Math.atan2(to.y, to.x) - a0;
  if (turn > Math.PI) turn -= 2 * Math.PI;
  if (turn < -Math.PI) turn += 2 * Math.PI;
  const r = lerp(Math.hypot(from.x, from.y), Math.hypot(to.x, to.y), t);
  const a = a0 + turn * t;
  return { x: at.x + r * Math.cos(a), y: at.y + r * Math.sin(a), shift: -50, scale: lerp(1, scale, t) };
}

/** How far a concept's name has gone round onto the real one: on its
 *  point's own sideways pace (LEAD_X), so as the point runs sideways first
 *  its name comes round under it at the same rate, and the name's path
 *  runs one way on each axis, close to a straight line. */
export const nameTurnOf = (flat: number) => paceOf(LEAD_X, flat).x;

/** A concept's name (its width `width`, unscaled): round its point onto
 *  the real name, on its point's pace (nameTurnOf). */
export function nameAt(way: NameWay & { width?: number }) {
  const width = way.width ?? 0;
  if (!way.label || !way.own) return besideAt(way);
  return roundAt(way, width, nameTurnOf(way.flat));
}

/** How far a course's code has gone round under its hub, 0..1: with the
 *  move, a little ahead of it (CODE_LEAD), so it is under its hub before
 *  the points close in and never crosses a concept's name on the way
 *  (MA 242's passes Eigenvalues'). */
export const CODE_LEAD = 3;
export const tuckOf = (flat: number) => 1 - (1 - clamp01(flat)) ** CODE_LEAD;
/** Mid-move a code whose course has a name the real graph draws (MA 242:
 *  Eigenvalues) stands this far (px) to its hub's left of where it lands,
 *  back by the end: that name, coming up past the hub's right side, then
 *  passes beside the code, not over it. */
export const CODE_SIDE = 44;
/** How far left (px) such a code stands at `flat`: out as it goes under
 *  its hub, held while the name passes, back as the points land. */
export const codeSideAt = (flat: number) => CODE_SIDE * ramp(0, 0.2, flat) * (1 - ramp(0.45, 0.9, flat));

/** How visible a course's code is at `flat`: whole the whole way. A code
 *  is the boldest name in the picture, and the thread from the act's
 *  semester to the frame's, so it rides with its hub, round onto the real
 *  code, never faded out and back (it is drawn over the discs, with its
 *  paper halo, so a disc it passes never hides it). CODE_OUT and CODE_IN
 *  are kept for the tests' sake. */
export const codeSeenAt = (_flat: number) => 1;

/** A course's code (its width `width`, unscaled): from beside its hub
 *  (`at`, now) round the hub's lower right to the real code under it, with
 *  the move. */
export function codeAt(way: NameWay & { width: number; side?: boolean }) {
  const at = roundAt(way, way.width, tuckOf(way.flat));
  return way.side ? { ...at, x: at.x - codeSideAt(way.flat) } : at;
}
