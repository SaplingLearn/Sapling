/*
 * The constellation handing its map to a frame (scene.ts `handOff`; the
 * landing's stage body drives it, bodies/stage/useHandOff): what the page
 * tells the scene each frame, where the frame's real graph seats each named
 * point, and where a point's name goes on the way. Pure, so the stage's
 * tests hold it without a browser.
 */

/** A box in the scene's container, px (the act's screen: the window). */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where the frame's real graph draws a node (container px): its centre,
 *  its radius, and its name when the graph shows it (centre, font px, and
 *  its colour as computed, so the act's name can take it on the way). */
export interface Seat {
  x: number;
  y: number;
  r: number;
  label?: { x: number; y: number; size: number; color?: string };
}

/** The whole picture's fit: container px to container px, `p * scale + (x, y)`. */
export interface Fit {
  scale: number;
  x: number;
  y: number;
}

export const NO_FIT: Fit = { scale: 1, x: 0, y: 0 };

/** One frame of the hand-off, as the scene draws it. */
export interface SceneHandOff {
  /** How much of the scene's own motion is left (slow turn, lean, bob,
   *  drag), 0..1: none once the picture moves. */
  ambient: number;
  /** Nothing is drawn outside it. */
  clip: Rect;
  fit: Fit;
  /** How far the named points have slid onto their seats, 0..1. */
  flat: number;
  /** How visible the unnamed filler points and their lines are, 0..1. */
  fillers: number;
  /** How visible the names the real graph does not draw are, 0..1. */
  names: number;
  /** False: the frame's graph has taken over; nothing is drawn. */
  drawn: boolean;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where one name stands: its point's place (the act's: left edge `reach`
 *  past the point, centred on it) going to the real graph's name (centred
 *  on it), and its scale going to the real name's size. `x`, `y` px; the
 *  name is then shifted by `shift` of its own width and half its height. */
export function nameAt(point: { x: number; y: number }, reach: number, fit: Fit, flat: number, seat: Seat['label'] | undefined, fontPx: number) {
  const x = point.x * fit.scale + fit.x + reach * fit.scale;
  const y = point.y * fit.scale + fit.y;
  if (!seat) return { x, y, shift: 0, scale: 1 };
  return { x: lerp(x, seat.x, flat), y: lerp(y, seat.y, flat), shift: -50 * flat, scale: lerp(1, seat.size / Math.max(1, fontPx), flat) };
}

/** The bounding box of `points`, or null when there are none. */
export function boxOf(points: readonly { x: number; y: number }[]): Rect | null {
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
