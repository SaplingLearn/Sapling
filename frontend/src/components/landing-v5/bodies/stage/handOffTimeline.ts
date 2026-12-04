/**
 * The hand-off's timeline and geometry (useHandOff has the story), pure, so
 * the tests hold it without a browser. Everything is a function of `h`, how
 * far through the hand-off's zone the scroll is (0..1), so scrolling back up
 * plays it backwards exactly.
 */
import type { Fit, Rect } from '@/lib/landing/engine/constellation/handOff';
import { HANDOFF_BEATS, beatShown, clamp01 } from '../../kit/constellationBeats';

const CARD = HANDOFF_BEATS.length - 1;

/** Where the act's title card has fully gone (0..1 of the act's beats). */
export const CARD_GONE = (() => {
  let t = HANDOFF_BEATS[CARD].to;
  while (t < 1 && beatShown(HANDOFF_BEATS[CARD], CARD, 1, t) > 0) t += 0.001;
  return Math.min(1, t);
})();

/** Share of `v` between `from` and `to`, 0..1. */
export const seg = (v: number, from: number, to: number) => clamp01((v - from) / (to - from));
/** Smoothstep over `from`..`to`: still at both ends. */
export const smooth = (from: number, to: number, v: number) => {
  const t = seg(v, from, to);
  return t * t * (3 - 2 * t);
};
/** In-out cubic (CSS cubic-bezier(0.65, 0, 0.35, 1)): a scrubbed move that
 *  starts and lands with no speed, so it never jolts where the scroll
 *  starts or stops it, and reads the same backwards. */
export const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The stretches of the zone (0..1 of `h`). */
export const MOVE = [0.02, 0.56] as const;
export const SEAT = [0.12, 0.56] as const;
export const CROSS = [0.62, 0.78] as const;

/** One moment of the hand-off: `e` the move (the clip from the window to
 *  the frame, the picture's fit, the corners); `ambient` the scene's own
 *  motion left; `parts` the act's ticks and captions' foot; `fillers` the
 *  unnamed points; `names` the names the real graph does not draw; `flat`
 *  the named points on their seats; `paper` the card's colour, the page's
 *  to the frame's; `act` the card itself (the real graph is under it). */
export function handOffAt(h: number) {
  const e = inOutCubic(seg(h, MOVE[0], MOVE[1]));
  return {
    e,
    ambient: 1 - smooth(0, 0.14, h),
    parts: 1 - smooth(0, 0.1, h),
    fillers: 1 - smooth(0.04, 0.34, h),
    names: 1 - smooth(0.04, 0.26, h),
    flat: inOutCubic(seg(h, SEAT[0], SEAT[1])),
    paper: smooth(0.2, 0.9, e),
    act: 1 - smooth(CROSS[0], CROSS[1], h),
  };
}
export type HandOffBeat = ReturnType<typeof handOffAt>;

/** The clip `e` of the way from the window (`view`) to the frame. */
export function clipAt(view: { width: number; height: number }, frame: Rect, e: number): Rect {
  return {
    left: lerp(0, frame.left, e),
    top: lerp(0, frame.top, e),
    width: lerp(view.width, frame.width, e),
    height: lerp(view.height, frame.height, e),
  };
}

/** The clip as the act's screen's clip-path, its corners `radius`. */
export function insetOf(clip: Rect, view: { width: number; height: number }, radius: number): string {
  const px = (v: number) => `${v.toFixed(1)}px`;
  return `inset(${px(clip.top)} ${px(view.width - clip.left - clip.width)} ${px(view.height - clip.top - clip.height)} ${px(clip.left)} round ${px(radius)})`;
}

/** The picture's fit `e` of the way: its map (`act`, the box of the points
 *  the real graph seats) scaled, uniformly, into the box of their seats
 *  (`seats`; without them, the frame's middle), and centred on it. Every
 *  edge of the map's box moves linearly, so it stays inside the clip. */
export function fitAt(act: Rect | null, seats: Rect | null, frame: Rect, e: number): Fit {
  if (!act || act.width <= 0 || act.height <= 0) return { scale: 1, x: 0, y: 0 };
  const to = seats ?? { left: frame.left + frame.width * 0.1, top: frame.top + frame.height * 0.1, width: frame.width * 0.8, height: frame.height * 0.8 };
  const s = Math.min(to.width / act.width, to.height / act.height);
  const x = to.left + (to.width - act.width * s) / 2 - act.left * s;
  const y = to.top + (to.height - act.height * s) / 2 - act.top * s;
  return { scale: lerp(1, s, e), x: x * e, y: y * e };
}

/** How visible the stacked stage is (no frame, no zone): nothing until the
 *  act's title card has gone, then it fades in over the first 0.3 of its
 *  rise (`p`, 0..1). */
export const stackedShownAt = (through: number, p: number) => (through < CARD_GONE ? 0 : smooth(0, 0.3, p));
