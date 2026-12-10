/*
 * The tree's growth: the Olive species growing on its own, then blooming,
 * curling through the end of its growth (see `curl` below), as the original
 * App drives it. Ported from that repo's tree-scene.tsx; the numbers are
 * theirs, at the scene's tempo.
 *
 * The growth runs on a fixed step, never on the frame's: the tree's shape
 * depends on the steps it was grown in (its noise reads the engine's clock,
 * its ramps add up per step), so a tree grown in frames of any length, on
 * any screen, is the same tree its seed grew anywhere else. The scene uses
 * that to grow the visitor's tree twice: once ahead, at once and unseen, to
 * learn where its camera will end; then in front of the visitor, to the
 * same shape (scene.ts, viewFit.ts `setPlan`).
 */
import { TreeEngine } from './engine';
import { seededRandom } from './rng';
import { OLIVE, TREE_SETTINGS } from './species';
import { growthClock } from './viewFit';

/** How much faster than the original the opening runs: the growth, the
 *  camera following the tree, and the glide into the turntable (the leaves
 *  have a tempo of their own, below). Asked for by the owner (the original
 *  took about thirteen seconds to reach the turntable; this takes about
 *  nine: 1.3 read as too slow, 1.6 and then 1.45 as too fast). */
export const TEMPO = 1.4;
// Shared pace for every auto-driven ramp (grow → bloom → wobble).
const BASE_GROW = 10;
const PARAM_PACE = 0.45 * TEMPO;
/** The leaves come out nearer the original's pace than the rest does: at the
 *  full tempo they read as popping in all at once (owner). */
const LEAF_TEMPO = 1.15;
const BLOOM_PACE = 0.45 * LEAF_TEMPO;
/** Where the wobble ramp ends (a control position, 0–1), and the point on
 *  the growth clock where it starts; it ends with the growth. At that point
 *  the straight tree is about as large as the curled one will be. */
const WOBBLE_END = 0.8;
const CURL_FROM = 0.7;
/** How far the bloom has come when the camera's glide begins. */
const GLIDE_BLOOM = 0.98;

/** The growth's step, seconds. */
export const GROW_STEP = 1 / 120;
/** The most steps one frame runs. A longer frame (a stalled tab; frames
 *  reach the scene at most 0.1 s long) lets the rest go: the tree grows a
 *  little later, never differently. */
const MAX_STEPS = 12;

export interface TreeGrowth {
  readonly engine: TreeEngine;
  /** Seconds of growth so far, running on between steps. */
  readonly time: number;
  /** Full size: every segment the tree will have is there. */
  readonly fullSize: boolean;
  /** Full size and nearly in full leaf: the camera's glide begins. */
  readonly grown: boolean;
  /** Grown, curled and in full leaf (the three ramps have run out). */
  readonly finished: boolean;
  /** Moves the growth on by a frame of `dt` seconds. */
  advance(dt: number): void;
  /** Steps until `done` holds or `limitS` seconds of growth have run;
   *  false if it ran out of time first. */
  runUntil(done: (g: TreeGrowth) => boolean, limitS: number): boolean;
}

/** A tree grown from `seed`. */
export function createGrowth(seed: number): TreeGrowth {
  const t = TREE_SETTINGS;
  const engine = new TreeEngine(seededRandom(seed));
  engine.leafDensity = t.leafDensity;
  engine.growthParams = { ...t.growthParams };
  engine.naturalness = t.naturalness;
  engine.splitLevel = OLIVE.defaultSplit;
  engine.foliageMode = OLIVE.foliageMode;
  engine.leafShape = OLIVE.leafShape;
  engine.growthMode = 'grow';

  const ranges = { wobble: OLIVE.wobbleRange, bloom: OLIVE.bloomRange };
  // Control positions 0–1 within the species' ranges.
  const paramT = {
    wobble: (engine.growthParams.wobble - ranges.wobble[0]) / (ranges.wobble[1] - ranges.wobble[0]),
    bloom: 0,
  };
  const wobbleStart = paramT.wobble;

  // Auto-grow: drive grow to 100%; bloom starts at 50%; then a little wobble.
  const autoGrow = (dt: number): number => {
    let energy = 0;
    if (engine.sizeFill < 1.0) energy += PARAM_PACE * dt * BASE_GROW * t.growSpeed;
    if (engine.sizeFill >= 0.5 && paramT.bloom < 1.0) {
      paramT.bloom = Math.min(1, paramT.bloom + BLOOM_PACE * dt);
      engine.bloomLevel = Math.max(0, Math.min(ranges.bloom[1], paramT.bloom * ranges.bloom[1]));
    }
    // The curl (the wobble ramp). The original runs it last, once the tree
    // has grown and bloomed — which leaves the tree straight, and about half
    // again as large as it ends, for two seconds before it curls. In a frame
    // with a fixed room that forces the camera far out and then back in. So
    // here the same ramp, to the same value, runs through the last stretch
    // of the growth instead: the tree only ever grows toward its final size.
    const curl = Math.min(1, Math.max(0, (growthClock(engine.sizeFill) - CURL_FROM) / (1 - CURL_FROM)));
    const wobble = wobbleStart + (WOBBLE_END - wobbleStart) * curl;
    if (wobble > paramT.wobble) {
      paramT.wobble = wobble;
      engine.growthParams.wobble = ranges.wobble[0] + paramT.wobble * (ranges.wobble[1] - ranges.wobble[0]);
    }
    return energy;
  };

  let steps = 0;
  let carry = 0;
  const step = () => {
    engine.update(GROW_STEP, OLIVE.defaultThickness, autoGrow(GROW_STEP));
    steps++;
  };

  const growth: TreeGrowth = {
    engine,
    get time() {
      return steps * GROW_STEP + carry;
    },
    get fullSize() {
      return engine.sizeFill >= 1;
    },
    get grown() {
      return engine.sizeFill >= 1 && paramT.bloom >= GLIDE_BLOOM;
    },
    get finished() {
      return engine.sizeFill >= 1 && paramT.wobble >= WOBBLE_END && paramT.bloom >= 1;
    },
    advance(dt) {
      carry += Math.max(0, dt);
      let n = 0;
      while (carry >= GROW_STEP && n < MAX_STEPS) {
        carry -= GROW_STEP;
        step();
        n++;
      }
      if (n === MAX_STEPS) carry = Math.min(carry, GROW_STEP * 0.999);
    },
    runUntil(done, limitS) {
      const limit = Math.ceil(limitS / GROW_STEP);
      for (let n = 0; n < limit && !done(growth); n++) step();
      return done(growth);
    },
  };
  return growth;
}
