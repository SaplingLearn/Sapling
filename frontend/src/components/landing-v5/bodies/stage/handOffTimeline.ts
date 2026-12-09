/**
 * The hand-off's timeline and geometry (useHandOff has the story), pure, so
 * the tests hold it without a browser. Everything is a function of `s`, how
 * far through the hand-off's zone the reader is (0..1; useHandOff damps the
 * scroll's share once, handOffCard `follow`), so scrolling back up plays it
 * backwards exactly.
 *
 * One clock, one curve: the move `e` (MOVE) carries the card from the
 * window onto the frame and every point onto its seat together; the act's
 * turn runs on from its own speed and comes to rest as `e` lands. The words
 * hand over at a gate the card's left edge sets (gateAt), the chrome comes
 * last, and the card gives way to the real graph in one frame (SWAP).
 */
import { ACT_TURN, lerp, type Rect, type SceneHandOff } from '@/lib/landing/engine/constellation/handOff';
import { FRAME_BEATS_VH, FRAME_ZONE, HANDOFF_BEATS, beatShown, clamp01 } from '../../kit/constellationBeats';

const CARD = HANDOFF_BEATS.length - 1;

/** Where the act's title card has fully gone (0..1 of the act's beats; the
 *  stacked page, which has no zone). */
export const CARD_GONE = (() => {
  let t = HANDOFF_BEATS[CARD].to;
  while (t < 1 && beatShown(HANDOFF_BEATS[CARD], CARD, 1, t) > 0) t += 0.001;
  return Math.min(1, t);
})();

/** Share of `v` between `from` and `to`, 0..1. */
export const seg = (v: number, from: number, to: number) => clamp01((v - from) / (to - from));
/** Smoothstep over `from`..`to`: still at both ends, at most 1.5x its mean speed. */
export const smooth = (from: number, to: number, v: number) => {
  const t = seg(v, from, to);
  return t * t * (3 - 2 * t);
};

/** THE MOVE (share of the zone): the card from the window to the frame,
 *  every point onto its seat. Then a hold. */
export const MOVE = [0.02, 0.82] as const;
/** The card gives way to the real graph, the same picture, in one frame. */
export const SWAP = 0.84;
/** The card's last stretch on the real graph (stage.test holds the hold
 *  after it): one frame, no cross-fade. */
export const CROSS = [SWAP, SWAP] as const;
/** The graph's key, as one fade, once the card has
 *  given way (they are the real frame's, never under the card). */
export const CHROME = [0.85, 0.93] as const;
/** Round the gate (gateAt): the heading comes in, the act's caption leaves
 *  slowly across it (one of the two always at 0.6 or more), then the rest
 *  of the rail comes in as one block (shares of the zone). */
export const HEADING = [0, 0.06] as const;
export const CAPTION = [0.04, 0.12] as const;
export const RAIL = [0.12, 0.21] as const;
/** The caption's sentence leaves early in the move (shares of `e`): the
 *  caption rides into the card, shrinking with it (useHandOff), and the
 *  sentence would be too small to read there. */
export const LINE_OUT = [0.02, 0.3] as const;
/** How far past a word's right edge the card's left edge is before the
 *  word comes in (px): it is never partly under the card. */
export const GATE_CLEAR = 8;

/** The names the real graph does not draw have gone by here (share of the
 *  zone): from its start, before the points close in on each other. */
export const NAMES_GONE = 0.26;

/** The left edge's lead on the move: it clears the rail's column first,
 *  well ahead of the other edges, so the rail's words come out early. */
export const LEAD_POW = 2.2;
export const lead = (e: number) => 1 - (1 - e) ** LEAD_POW;

/** The act's turn speed at its end, per zone (radians): ACT_TURN over the
 *  beats' span, a zone being FRAME_ZONE screens. */
export const TURN_RATE = (ACT_TURN * FRAME_ZONE * 100) / FRAME_BEATS_VH;

/** How much further the picture has turned at `s`: on at the act's own
 *  speed, slowing evenly to rest as the move lands (MOVE's end). */
export function turnAt(s: number): number {
  const end = MOVE[1];
  const t = Math.min(Math.max(s, 0), end);
  return TURN_RATE * (t - (t * t) / (2 * end));
}

/** One moment of the hand-off: `e` the move; `left` the card's left edge
 *  on it; `turn` the picture's run-on; `ground` the act's ground under its
 *  captions (inside the card); `parts` the act's ticks; `fillers` how far
 *  the points without a seat have faded (the farthest first); `names` the
 *  names the real graph does not draw (gone early: NAMES_GONE); `lines`
 *  the named lines on the hand-off's own layer; `paper` the card's colour,
 *  the page's to the frame's; `chrome` the graph's key;
 *  `card` the card itself (the real graph is under it). */
export function handOffAt(s: number) {
  const e = smooth(MOVE[0], MOVE[1], s);
  return {
    e,
    left: lead(e),
    turn: turnAt(s),
    ground: 1 - smooth(0, 0.25, e),
    parts: 1 - smooth(0, 0.08, s),
    fillers: clamp01(e / 0.5),
    names: 1 - smooth(0, NAMES_GONE, s),
    lines: s > 0 ? 1 : 0,
    paper: e,
    chrome: smooth(CHROME[0], CHROME[1], s),
    card: s < SWAP ? 1 : 0,
  };
}
export type HandOffBeat = ReturnType<typeof handOffAt>;

/** The card on its frame: 1 px inside the frame's edge, so the frame's own
 *  border is the card's as it lands, and its corners the frame's. The whole
 *  frame: until it lands the card covers every part of the frame, so the
 *  frame never shows beside it as a second card. */
export const landingBox = (frame: Rect, border = 1): Rect => ({
  left: frame.left + border,
  top: frame.top + border,
  width: frame.width - 2 * border,
  height: frame.height - 2 * border,
});

/** The card `e` of the way from the window (`view`) onto `land`: every
 *  edge on the one curve, the left edge on its lead. */
export function clipAt(view: { width: number; height: number }, land: Rect, e: number): Rect {
  const l = lerp(0, land.left, lead(e));
  const t = lerp(0, land.top, e);
  const r = lerp(view.width, land.left + land.width, e);
  const b = lerp(view.height, land.top + land.height, e);
  return { left: l, top: t, width: r - l, height: b - t };
}

/** The clip as the act's card's clip-path, its corners `radius`. */
export function insetOf(clip: Rect, view: { width: number; height: number }, radius: number): string {
  const px = (v: number) => `${v.toFixed(1)}px`;
  return `inset(${px(clip.top)} ${px(view.width - clip.left - clip.width)} ${px(view.height - clip.top - clip.height)} ${px(clip.left)} round ${px(radius)})`;
}

/** The first `s` at which the card's left edge (landing at `landLeft`) is
 *  at `x` or past it (MOVE's end if it never is). */
export function edgePasses(x: number, landLeft: number): number {
  if (lead(1) * landLeft < x) return MOVE[1];
  let lo: number = MOVE[0], hi: number = MOVE[1];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (lead(smooth(MOVE[0], MOVE[1], mid)) * landLeft >= x) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** The gate: once the card's left edge has passed the heading's right edge
 *  (`right`) by GATE_CLEAR. */
export const gateAt = (right: number, landLeft: number) => edgePasses(right + GATE_CLEAR, landLeft);

/** The first `s` at which the card's top edge (landing at `landTop`, from
 *  the screen's top) is at `y` or below it (MOVE's end if it never is). */
export function topPasses(y: number, landTop: number): number {
  if (landTop < y) return MOVE[1];
  let lo: number = MOVE[0], hi: number = MOVE[1];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (smooth(MOVE[0], MOVE[1], mid) * landTop >= y) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** The gate for words over the frame (the section's opening, on a tall
 *  window: they run across the frame's columns, so the left edge never
 *  passes them): once the card's top edge has passed under their bottom
 *  (`bottom`, from the screen's top) by GATE_CLEAR, or its left edge their
 *  right, whichever is first. */
export const gateOver = (right: number, bottom: number, land: { left: number; top: number }) =>
  Math.min(gateAt(right, land.left), topPasses(bottom + GATE_CLEAR, land.top));

/** The words round the card at `s`, gate `g` (the heading's): the
 *  heading, the act's caption (it leaves only once the heading is past
 *  0.6), the rest of the rail. */
export const wordsAt = (s: number, g: number) => ({
  heading: smooth(g + HEADING[0], g + HEADING[1], s),
  caption: 1 - smooth(g + CAPTION[0], g + CAPTION[1], s),
  rail: smooth(g + RAIL[0], g + RAIL[1], s),
});

/** How visible the stacked stage is (no frame pin): whole as it rises. The
 *  act hands over in place and its ground, rising, carries the act's
 *  caption up before it (kit/Constellation), so it never has to wait for
 *  the caption to leave, and the page always has one statement on it. */
export const stackedShownAt = (_through: number, _p: number) => 1;

/** The scene's last picture, not drawn: the frame's graph has it. */
export const gone = (clip: Rect): SceneHandOff => ({
  clip, turn: turnAt(1), flat: 1, fillers: 1, names: 0, lines: 1, drawn: false,
});

/*
 * MAP'S CAMERA (StageGraph, on the pinned stage). After the hand-off lands
 * the frame holds the whole semester, then the camera moves onto MA 242:
 * scrubbed by the scroll, both ways, never on a clock. It is the semester
 * picture itself, moved (a zoom about its own centre, compositor work), the
 * other two courses fading on the same curve, MA 242's names coming in and
 * its hub toning back, so there is never a second picture to cut to.
 */

/** The move's stretch of Map (shares of the step): after the views after
 *  Map have mounted (steps WARM_AT, 0.3), so their first layout never lands
 *  mid-move, and done before Ask takes the frame. */
export const MAP_CAMERA = [0.32, 0.9] as const;

/** Where the camera starts and ends, window px (any offset: only
 *  differences are used): `c` the picture's centre (what it scales
 *  about), `f` the middle of MA 242's marks, `m` where that middle lands,
 *  `k` how much closer the camera ends. */
export interface MapCamera {
  c: { x: number; y: number };
  f: { x: number; y: number };
  m: { x: number; y: number };
  k: number;
}

/** How far the camera has moved onto MA 242 at `local` (0..1 through Map):
 *  one smoothstep, still at both ends. */
export const mapCameraE = (local: number) => smooth(MAP_CAMERA[0], MAP_CAMERA[1], local);

/** The camera at `e`: the picture's extra zoom (`k`, on a log scale, so
 *  it closes in evenly) and shift (`dx`, `dy`, px) about its centre, MA
 *  242's middle going straight from where it is to where it lands; how
 *  visible the other courses are, MA 242's names, its hub (and the hub's
 *  size), and the names' own scale (they grow only a little, so they read
 *  at the frame's size, not the zoom's). */
export function mapCameraAt(cam: MapCamera, e: number) {
  const k = cam.k ** e;
  const fx = lerp(cam.f.x, cam.m.x, e);
  const fy = lerp(cam.f.y, cam.m.y, e);
  return {
    k,
    dx: fx - cam.c.x - k * (cam.f.x - cam.c.x),
    dy: fy - cam.c.y - k * (cam.f.y - cam.c.y),
    others: 1 - smooth(0, 0.55, e),
    names: smooth(0.35, 0.85, e),
    hub: lerp(1, 0.6, smooth(0.2, 0.9, e)),
    hubSize: lerp(1, 0.6, smooth(0.2, 0.9, e)),
    text: (1 + 0.12 * e) / k,
  };
}
