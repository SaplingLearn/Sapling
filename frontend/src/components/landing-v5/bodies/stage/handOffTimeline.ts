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
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The stretches of the zone (0..1 of `h`). MOVE: the card from the window
 *  to the frame; GROUP: each course carried, as one piece, to where the
 *  real graph draws it; SEAT: each named point onto its own seat; CROSS:
 *  the card fading off the real graph. */
export const MOVE = [0.02, 0.58] as const;
export const GROUP = [0.06, 0.44] as const;
export const SEAT = [0.2, 0.58] as const;
export const CROSS = [0.64, 0.8] as const;

/** One moment of the hand-off: `e` the move (the clip from the window to
 *  the frame, the picture's fit, the corners); `ambient` the scene's own
 *  motion left; `parts` the act's ticks and captions' foot; `fillers` the
 *  unnamed points and their lines; `names` the names the real graph does
 *  not draw; `lead` the concept names it does (they leave while the
 *  courses rearrange, so no name ever crosses another, and come back on
 *  their seats); `group` the courses carried; `flat` the named points on
 *  their seats; `face` the names in the real face; `lines` the named lines
 *  drawn as the real links are; `paper` the card's colour, the page's to
 *  the frame's; `act` the card itself (the real graph is under it). Every
 *  move is a smoothstep: still where it starts and lands, at most 1.5x its
 *  mean speed. */
export function handOffAt(h: number) {
  const e = smooth(MOVE[0], MOVE[1], h);
  return {
    e,
    ambient: 1 - smooth(0, 0.12, h),
    parts: 1 - smooth(0, 0.1, h),
    fillers: 1 - smooth(0.04, 0.32, h),
    names: 1 - smooth(0.04, 0.2, h),
    lead: 1 - smooth(0.1, 0.18, h) + smooth(0.48, 0.58, h),
    group: smooth(GROUP[0], GROUP[1], h),
    flat: smooth(SEAT[0], SEAT[1], h),
    face: smooth(0.26, 0.34, h),
    lines: smooth(0, 0.04, h),
    paper: smooth(0.2, 0.9, e),
    act: 1 - smooth(CROSS[0], CROSS[1], h),
  };
}
export type HandOffBeat = ReturnType<typeof handOffAt>;

/** The card on its frame: 1 px inside the frame's edge, so the frame's own
 *  border is the card's as it lands, and its corners the frame's. */
export const landingBox = (frame: Rect, border = 1): Rect => ({
  left: frame.left + border,
  top: frame.top + border,
  width: frame.width - 2 * border,
  height: frame.height - 2 * border,
});

/** How visible a rail block is (and how far it has risen, 0..1): only once
 *  the card's left edge has passed its right edge (`right`), so no word is
 *  ever cut by the moving edge; in over the next `span` px of the edge's
 *  travel, held clear of the frame (`frameLeft`). */
export function blockShown(clipLeft: number, right: number, frameLeft: number): number {
  const span = Math.max(1, Math.min(40, frameLeft + 1 - right));
  return smooth(right, right + span, clipLeft);
}

/** The scope line under the frame: once the card has nearly landed and its
 *  foot is above the line (`clipBottom` ≤ the line's top). */
export const scopeShown = (e: number, clipBottom: number, top: number) => (clipBottom <= top ? smooth(0.9, 1, e) : 0);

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
 *  the real graph seats) scaled, uniformly, and centred on the box of their
 *  seats (`seats`; without them, the frame's middle). The scale is the one
 *  that fits the map in the seats' box, or, when the courses will be
 *  carried apart to their own places (`spread`: how much larger the real
 *  graph draws a course than the act does), as near that as it can be
 *  without growing the map (so a course never shrinks on the way only to
 *  grow again). Every edge of the map's box moves linearly. */
export function fitAt(act: Rect | null, seats: Rect | null, frame: Rect, e: number, spread?: number | null): Fit {
  if (!act || act.width <= 0 || act.height <= 0) return { scale: 1, x: 0, y: 0 };
  const to = seats ?? { left: frame.left + frame.width * 0.1, top: frame.top + frame.height * 0.1, width: frame.width * 0.8, height: frame.height * 0.8 };
  const boxed = Math.min(to.width / act.width, to.height / act.height);
  const s = seats && spread ? Math.min(1, Math.max(boxed, spread)) : boxed;
  const x = to.left + (to.width - act.width * s) / 2 - act.left * s;
  const y = to.top + (to.height - act.height * s) / 2 - act.top * s;
  return { scale: lerp(1, s, e), x: x * e, y: y * e };
}

/** How visible the stacked stage is (no frame, no zone): nothing until the
 *  act's title card has gone, then it fades in over the first 0.3 of its
 *  rise (`p`, 0..1). */
export const stackedShownAt = (through: number, p: number) => (through < CARD_GONE ? 0 : smooth(0, 0.3, p));
