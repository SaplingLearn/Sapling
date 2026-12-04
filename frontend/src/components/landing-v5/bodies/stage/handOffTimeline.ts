/**
 * The hand-off's timeline and geometry (useHandOff has the story), pure, so
 * the tests hold it without a browser. Everything is a function of `h`, how
 * far through the hand-off's zone the scroll is (0..1), so scrolling back up
 * plays it backwards exactly.
 */
import { NO_FIT, type Fit, type Rect, type SceneHandOff } from '@/lib/landing/engine/constellation/handOff';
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
 *  to the frame (its top, right and bottom edges); LEFT: its left edge,
 *  which leads, so the rail's column is clear early; GROUP: each course
 *  carried, as one piece, to where the real graph's picture stands; SEAT:
 *  each named point onto its own seat, both while the picture is still
 *  large, so the rest of the move is one shrink; CROSS: the card fading off
 *  the real graph. */
export const MOVE = [0.02, 0.58] as const;
export const LEFT = [0.02, 0.3] as const;
export const GROUP = [0.02, 0.2] as const;
export const SEAT = [0.08, 0.28] as const;
export const CROSS = [0.64, 0.8] as const;
/** The card's foot rising from the frame's foot to the graph's key's top,
 *  once the card is all but on the frame (the key then comes in). */
export const FOOT = [0.52, 0.6] as const;
/** The names take the real graph's face here, at once: before anything
 *  moves, as the scene's own motion stops (two faces crossfaded while the
 *  names move draw each name twice, at two widths). */
export const FACE_AT = 0.01;

/** One moment of the hand-off: `e` the move (the clip from the window to
 *  the frame, the corners), `left` its left edge's, `foot` its foot's
 *  onto the key's top; `ambient` the
 *  scene's own motion left; `parts` the act's ticks and captions' foot;
 *  `fillers` the unnamed points and their lines; `names` the names the real
 *  graph does not draw; `lead` the concept names it does (up the whole
 *  way); `group` the courses carried; `flat` the named points on their
 *  seats; `face` the names in the real face (a cut, FACE_AT); `lines` the named lines drawn
 *  as the real links are; `paper` the card's colour, the page's to the
 *  frame's; `act` the card itself (the real graph is under it). Every move
 *  is a smoothstep: still where it starts and lands, at most 1.5x its mean
 *  speed. */
export function handOffAt(h: number) {
  const e = smooth(MOVE[0], MOVE[1], h);
  return {
    e,
    left: smooth(LEFT[0], LEFT[1], h),
    foot: smooth(FOOT[0], FOOT[1], h),
    ambient: 1 - smooth(0, 0.08, h),
    parts: 1 - smooth(0, 0.08, h),
    fillers: 1 - smooth(0.02, 0.18, h),
    names: 1 - smooth(0.02, 0.12, h),
    lead: 1,
    group: smooth(GROUP[0], GROUP[1], h),
    flat: smooth(SEAT[0], SEAT[1], h),
    face: h >= FACE_AT ? 1 : 0,
    lines: smooth(0, 0.03, h),
    paper: smooth(0.2, 0.9, e),
    act: 1 - smooth(CROSS[0], CROSS[1], h),
  };
}
export type HandOffBeat = ReturnType<typeof handOffAt>;

/** The card on its frame: 1 px inside the frame's edge, so the frame's own
 *  border is the card's as it lands, and its corners the frame's; its foot
 *  at `foot` (the graph's key's top), so the key is uncovered as it lands. */
export const landingBox = (frame: Rect, foot?: number, border = 1): Rect => ({
  left: frame.left + border,
  top: frame.top + border,
  width: frame.width - 2 * border,
  height: (foot ?? frame.top + frame.height - border) - frame.top - border,
});

/** The rail's blocks come in as one sequence, in reading order, each over
 *  RAIL_SPAN once the card's left edge has passed its own left edge by
 *  RAIL_CLEAR px (the card is solid and over the rail, so a block may come
 *  in while its end is still under the card), and never sooner than
 *  RAIL_STEP after the block before it. */
export const RAIL_STEP = 0.022;
export const RAIL_SPAN = 0.08;
export const RAIL_CLEAR = 40;
export const railShown = (h: number, gate: number) => smooth(gate, gate + RAIL_SPAN, h);

/** The first `h` at which the card's left edge (landing at `landLeft`) is
 *  at `x` or past it (else LEFT's end). */
export function edgePasses(x: number, landLeft: number): number {
  for (let h = LEFT[0]; h < LEFT[1]; h += 0.002) if (smooth(LEFT[0], LEFT[1], h) * landLeft >= x) return h;
  return LEFT[1];
}

/** Each block's gate (`lefts`: their left edges, in reading order). */
export function railGates(lefts: readonly number[], landLeft: number): number[] {
  const gates: number[] = [];
  lefts.forEach((left, i) => gates.push(Math.max(edgePasses(left + RAIL_CLEAR, landLeft), i ? gates[i - 1] + RAIL_STEP : 0)));
  return gates;
}

/** What stands under the card's foot (the scope line, the graph's key):
 *  once the card has nearly landed and its foot is above it
 *  (`clipBottom` ≤ its `top`). */
export const scopeShown = (e: number, clipBottom: number, top: number) => (clipBottom <= top ? smooth(0.9, 1, e) : 0);

/** The graph's key, once the card's foot has risen past its words' `top`. */
export const footShown = (h: number, clipBottom: number, top: number) => (clipBottom <= top ? smooth(0.6, 0.66, h) : 0);

/** The card `clip` with its foot `foot` of the way up to `bottom`. */
export const footed = (clip: Rect, bottom: number, foot: number): Rect => ({ ...clip, height: lerp(clip.top + clip.height, bottom, foot) - clip.top });

/** Where the real graph's picture stands while the card is `clip`: its
 *  landed picture (in `land`) scaled to fit the clip, and centred in it. */
export function seatMapAt(clip: Rect, land: Rect): Fit {
  const scale = Math.min(clip.width / land.width, clip.height / land.height);
  return {
    scale,
    x: clip.left + clip.width / 2 - (land.left + land.width / 2) * scale,
    y: clip.top + clip.height / 2 - (land.top + land.height / 2) * scale,
  };
}

/** `r` where `map` puts it. */
export const mapRect = (r: Rect, map: Fit): Rect => ({ left: r.left * map.scale + map.x, top: r.top * map.scale + map.y, width: r.width * map.scale, height: r.height * map.scale });

/** The clip `e` of the way from the window (`view`) to the frame, its left
 *  edge `left` of the way (to `inset` px short of the frame's left, which
 *  it closes with `e`, so the frame's border is covered until the end). */
export function clipAt(view: { width: number; height: number }, frame: Rect, e: number, left = e, inset = 0): Rect {
  const l = lerp(0, frame.left - inset, left) + inset * e;
  const r = lerp(view.width, frame.left + frame.width, e);
  return { left: l, top: lerp(0, frame.top, e), width: r - l, height: lerp(view.height, frame.height, e) };
}

/** The clip as the act's screen's clip-path, its corners `radius`. */
export function insetOf(clip: Rect, view: { width: number; height: number }, radius: number): string {
  const px = (v: number) => `${v.toFixed(1)}px`;
  return `inset(${px(clip.top)} ${px(view.width - clip.left - clip.width)} ${px(view.height - clip.top - clip.height)} ${px(clip.left)} round ${px(radius)})`;
}

/** The picture's fit `e` of the way: its map (`act`, the box of the points
 *  the real graph seats) scaled, uniformly, and centred on the box of their
 *  seats (`seats`, where the real picture stands; without them, the
 *  frame's middle). The scale is the one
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

/** One fit `t` of the way to another. */
export const mixFit = (a: Fit, b: Fit, t: number): Fit => ({ scale: lerp(a.scale, b.scale, t), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });

/** The scene's last picture, not drawn: the frame's graph has it. */
export const gone = (clip: Rect): SceneHandOff => ({
  ambient: 0, clip, fit: NO_FIT, seatMap: NO_FIT, group: 1, flat: 1, fillers: 0, names: 0, lead: 1, face: 1, lines: 1, drawn: false,
});
