/*
 * The hero's departure (owner, 2026-12-08): instead of scrolling the hero
 * away, the first stretch of scroll plays it out in place. The copy fades,
 * slowly; then the tree moves to the middle of the window; then it grows
 * backwards, its own growth run in reverse (rewind.ts): the leaves fold back
 * into the twigs, the branches draw back into the trunk and the trunk sinks
 * into the ground it grew from, the meadow's plants going back into the
 * ground with it. Last, the bare ground fades into the page as the hero
 * scrolls away. (Two earlier versions broke the tree into points that
 * flew off it; the owner rejected both: a shapeless cloud, and a crown
 * lifting off a trunk left standing in the air.)
 *
 * All of it is a pure function of one number, how far through the hero's
 * pinned scroll the reader is (`p`: 0 at the top, 1 where the pin lets go;
 * it runs on past 1 while the hero scrolls away), so scrolling back grows
 * the tree again and every visit is the same. No three.js here: the hero
 * reads the copy's fade from it without loading the scene.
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

/** Where each part of the departure stands at `p`, every value 0..1. */
export interface Departure {
  /** The copy (wordmark, tagline, sign-up, drag hint) fading out. */
  copy: number;
  /** The tree moving from its place beside the copy to the window's middle. */
  centre: number;
  /** How much of its growth the tree has given back: 0 grown, 1 gone. */
  rewind: number;
  /** How far the meadow's plants have gone back into the ground. */
  meadow: number;
  /** The bare ground fading into the page. */
  ground: number;
}

// The beats, in pinned-scroll progress.
/** The copy fades over the first fifth of the pin: slowly, about 400 px. */
const COPY: readonly [number, number] = [0, 0.24];
/** The tree starts for the middle as the copy is half gone. */
const CENTRE: readonly [number, number] = [0.12, 0.46];
/** The tree ungrows over the rest of the pin, starting as it reaches the
 *  middle; eased at both ends, so it starts and comes to rest gently. */
const REWIND: readonly [number, number] = [0.4, 0.95];
/** The meadow's plants hold while the crown draws in, then go back into the
 *  ground with the trunk, the last of them just after it. */
const MEADOW: readonly [number, number] = [0.66, 1];
/** Then the bare ground fades, gone a little after the pin lets go. */
const GROUND: readonly [number, number] = [0.9, 1.12];

export function departureAt(p: number): Departure {
  return {
    copy: smooth(COPY[0], COPY[1], p),
    centre: smooth(CENTRE[0], CENTRE[1], p),
    rewind: smooth(REWIND[0], REWIND[1], p),
    meadow: smooth(MEADOW[0], MEADOW[1], p),
    ground: smooth(GROUND[0], GROUND[1], p),
  };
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
 * `vw` by `vh` window) `centre` of the way to the window's middle.
 */
export function centredView(view: ViewWindow, vw: number, vh: number, cx: number, cy: number, centre: number): ViewWindow {
  return {
    ...view,
    offsetX: view.offsetX - (vw / 2 - cx * vw) * centre,
    offsetY: view.offsetY - (vh / 2 - cy * vh) * centre,
  };
}
