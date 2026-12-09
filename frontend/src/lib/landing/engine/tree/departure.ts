/*
 * The hero's departure (owner, 2026-12-08): instead of scrolling the hero
 * away, the first stretch of scroll plays it out in place. The copy fades,
 * slowly; then the tree moves to the middle of the window and holds there a
 * moment; then it comes apart, every point of it lifted and carried out and
 * up on a slow swirl, the meadow sinking away under it, the view closing in
 * as the points fly past, until what is left is a scatter of points on the
 * page's ground: the next screen's scattered concepts take it from there.
 *
 * All of it is a pure function of one number, how far through the hero's
 * pinned scroll the reader is (`p`: 0 at the top, 1 where the pin lets go;
 * it runs on past 1 while the hero scrolls away), so scrolling back plays it
 * backwards and every visit is the same. No three.js here: the hero reads
 * the copy's fade from it without loading the scene.
 */

/** The hero's runway: one screen pinned plus this many screens of scroll
 *  (the hero's height is 1 + PIN_SCREENS screens; a test holds the class to
 *  it). */
export const PIN_SCREENS = 1.8;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** 0 before `a`, 1 after `b`, smoothstep between. */
export function smooth(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Where each part of the departure stands at `p`, every value 0..1 (zoom:
 *  how much larger the view is drawn, from 1). */
export interface Departure {
  /** The copy (wordmark, tagline, sign-up, drag hint) fading out. */
  copy: number;
  /** The tree moving from its place beside the copy to the window's middle. */
  centre: number;
  /** The tree coming apart. */
  burst: number;
  /** The meadow sinking and fading. */
  ground: number;
  /** The tree's own points fading, late in the burst. */
  fade: number;
  zoom: number;
}

// The beats, in pinned-scroll progress.
/** The copy fades over the first fifth of the pin: slowly, about 400 px. */
const COPY: readonly [number, number] = [0, 0.24];
/** The tree starts for the middle as the copy is half gone. */
const CENTRE: readonly [number, number] = [0.12, 0.46];
/** The burst starts after a short hold in the middle and runs on past the
 *  pin's end, while the hero scrolls away. */
const BURST: readonly [number, number] = [0.5, 1.15];
/** How much closer the view draws at the burst's end. */
const ZOOM_IN = 0;

export function departureAt(p: number): Departure {
  const burstRaw = clamp01((p - BURST[0]) / (BURST[1] - BURST[0]));
  return {
    copy: smooth(COPY[0], COPY[1], p),
    centre: smooth(CENTRE[0], CENTRE[1], p),
    burst: burstRaw,
    ground: smooth(0.05, 0.55, burstRaw),
    fade: smooth(0.5, 1, burstRaw),
    zoom: 1 + ZOOM_IN * smooth(0, 1, burstRaw),
  };
}

/** A point's own fixed random numbers, 0..1, by its index and layer. */
function hash(i: number, k: number): number {
  const s = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** When each layer's points let go (burst progress): `delay` for its first,
 *  `spread` more for its last, the crown's before the trunk's foot. Every
 *  point the tree is made of goes, and none goes out early: the whole tree
 *  spreads across the window, then fades as one. */
export const LAYERS = {
  flower: { delay: 0, spread: 0.36, key: 1 },
  leaf: { delay: 0.01, spread: 0.38, key: 2 },
  petiole: { delay: 0.03, spread: 0.38, key: 3 },
  stem: { delay: 0.06, spread: 0.4, key: 4 },
} as const;
export type Layer = keyof typeof LAYERS;

/** How long a point takes from letting go to where it rests (burst
 *  progress): the last to go (delay + spread) is at rest by the end. */
const FLIGHT = 0.52;
/** How far past the window's edge the points may come to rest, as a share of
 *  its half width and half height: a third of them leave the frame, so what
 *  stays in it is a light, even scatter. */
const REACH = 1.6;
/** How far a point's path bows to one side (share of its length), and how
 *  far the whole drift rises (share of the window's half height). */
const BOW = 0.18;
const RISE = 0.08;

/** The plane the points spread in: the tree's middle (world), the camera's
 *  right and up (unit vectors, world), and half the window's width and
 *  height in world units at the tree's depth. `top`: the tree's height. */
export interface ScatterView {
  cx: number; cy: number; cz: number;
  rx: number; ry: number; rz: number;
  ux: number; uy: number; uz: number;
  halfW: number; halfH: number;
  top: number;
}

/** Ease in and out with no jolt at either end (smootherstep). */
const settle = (u: number) => u * u * u * (u * (6 * u - 15) + 10);

/**
 * The points of one layer of the tree, `burst` of the way through coming
 * apart. Each point lets go on its own turn, from the top of the crown
 * down, and glides on a gently bowed path, in the window's own plane, to a
 * resting place anywhere over the window and past its edges, evenly. It
 * never comes nearer the camera or goes further from it, so it keeps its
 * size. Every point is drawn, start to end. Returns `src` itself before the burst
 * starts, otherwise a new array (the engine's own is never changed).
 */
export function scatter(src: Float32Array, layer: Layer, burst: number, view: ScatterView, time: number): Float32Array {
  if (burst <= 0 || src.length === 0) return src;
  const { delay, spread, key } = LAYERS[layer];
  const { cx, cy, cz, rx, ry, rz, ux, uy, uz, halfW, halfH, top } = view;
  const out = new Float32Array(src.length);
  for (let i = 0, n = 0; i < src.length; i += 3, n++) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    const height = top > 0 ? clamp01(y / top) : 1;
    const u = clamp01((burst - delay - spread * (0.65 * (1 - height) + 0.35 * hash(n, key))) / FLIGHT);
    if (u <= 0) {
      out[i] = x; out[i + 1] = y; out[i + 2] = z;
      continue;
    }
    // Where it stands in the window's plane, from the middle.
    const dx = x - cx, dy = y - cy, dz = z - cz;
    const a = dx * rx + dy * ry + dz * rz, b = dx * ux + dy * uy + dz * uz;
    // Where it comes to rest: anywhere over the window and past it, evenly.
    const ta = (hash(n, key + 10) * 2 - 1) * REACH * halfW;
    const tb = (hash(n, key + 20) * 2 - 1) * REACH * halfH + RISE * halfH;
    // The path bows to one side, most at its middle.
    const e = settle(u);
    const bow = Math.sin(Math.PI * e) * BOW * (hash(n, key + 30) - 0.5) * 2;
    const ma = ta - a, mb = tb - b;
    const sway = Math.sin(time * 0.9 + hash(n, key + 40) * 40) * 0.015 * halfH * e;
    const da = ma * e - mb * bow, db = mb * e + ma * bow + sway;
    out[i] = x + rx * da + ux * db;
    out[i + 1] = y + ry * da + uy * db;
    out[i + 2] = z + rz * da + uz * db;
  }
  return out;
}

/** A view window, as a camera's view offset gives it (px). */
export interface ViewWindow {
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
}

/**
 * The view window that draws the tree's middle (`cx`, `cy`, fractions of the
 * `vw` by `vh` window) `centre` of the way to the window's middle and the
 * whole view `zoom` times larger about it.
 */
export function centredView(view: ViewWindow, vw: number, vh: number, cx: number, cy: number, centre: number, zoom: number): ViewWindow {
  const tx = cx * vw, ty = cy * vh;
  const px = tx + (vw / 2 - tx) * centre;
  const py = ty + (vh / 2 - ty) * centre;
  return {
    fullWidth: view.fullWidth * zoom,
    fullHeight: view.fullHeight * zoom,
    offsetX: zoom * (tx + view.offsetX) - px,
    offsetY: zoom * (ty + view.offsetY) - py,
  };
}
