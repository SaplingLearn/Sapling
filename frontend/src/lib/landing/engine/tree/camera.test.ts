// @vitest-environment node
/**
 * The hero tree's camera, run headless: the growth, the camera's own moves
 * and the fit, as the scene drives them (minus OrbitControls' turntable,
 * which the fit does not see). The zoom must be one move, the same at any
 * frame rate: a pull-back that never turns back in, landing on the grown
 * tree's framing and holding it.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { START_POSITION, START_TARGET, createCameraRig } from './cameraRig';
import { TEMPO, createGrowth, type TreeGrowth } from './growth';
import { growPlan } from './plan';
import { createViewFit, type GrowthPlan, type TreeFrame, type TreeShape } from './viewFit';

/** The split hero's room at 1210 × 756 (HeroSplit's measure). */
const FRAME: TreeFrame = { rise: 0.172, top: 0.122, side: 0, sideFrom: 2, ground: 0.68, maxScale: 1.7, left: 0.45, right: 0.946 };
const VW = 1210, VH = 756;

function planFor(seed: number, lens: THREE.PerspectiveCamera): GrowthPlan {
  const ahead = growPlan(seed, lens);
  for (;;) {
    const next = ahead.next();
    if (next.done) return next.value;
  }
}

interface Run {
  growth: TreeGrowth;
  plan: GrowthPlan;
  end: number;
  /** [seconds, zoom] each frame. */
  path: [number, number][];
  /** Where the grown tree stands, and the tree as seen, each frame. */
  homes: { cx: number; cy: number }[];
  seen: { cx: number; cy: number }[];
}

function run(seed: number, frameS: (i: number) => number, seconds = 12): Run {
  const camera = new THREE.PerspectiveCamera(42, VW / VH, 0.01, 200);
  camera.position.copy(START_POSITION);
  const target = START_TARGET.clone();
  camera.lookAt(target);
  const growth = createGrowth(seed);
  const fit = createViewFit(camera, growth.engine, TEMPO);
  fit.setFrame(FRAME);
  const rig = createCameraRig(camera, target, growth.engine, (x, z) => fit.setAxis(x, z), () => {});
  const plan = planFor(seed, camera);
  fit.setPlan(plan);
  fit.update(VW, VH, null, 0);
  const path: [number, number][] = [];
  const homes: Run['homes'] = [];
  const seen: Run['seen'] = [];
  let t = 0;
  for (let i = 0; t < seconds; i++) {
    const dt = frameS(i);
    t += dt;
    growth.advance(dt);
    rig.update(dt, growth.grown);
    camera.lookAt(target);
    fit.update(VW, VH, dt, growth.time);
    path.push([t, fit.zoom]);
    if (fit.home) homes.push({ ...fit.home });
    if (fit.tree) seen.push({ cx: fit.tree.cx, cy: fit.tree.cy });
  }
  return { growth, plan, end: plan.end, path, homes, seen };
}

const at = (path: [number, number][], t: number) => path.find(([s]) => s >= t)?.[1] ?? path[path.length - 1][1];

/** Each frame at most as close as the last (a part in a million for
 *  rounding), the framing still from a second after full size, and no
 *  lurch: never more than 60% of itself a second. */
function expectOneMove({ path, end }: Run) {
  let closer = 0;
  let fastest = 0;
  for (let i = 1; i < path.length; i++) {
    const [t0, z0] = path[i - 1], [t1, z1] = path[i];
    closer = Math.max(closer, z1 / z0 - 1);
    fastest = Math.max(fastest, Math.abs(z1 - z0) / z1 / (t1 - t0));
  }
  expect(closer).toBeLessThan(1e-6);
  expect(fastest).toBeLessThan(0.6);
  const landed = path.filter(([t]) => t > end + 1).map(([, z]) => z);
  expect(landed.length).toBeGreaterThan(0);
  expect(Math.max(...landed) / Math.min(...landed) - 1).toBeLessThan(0.002);
}

const segments = (g: { engine: TreeShape }) => g.engine.branches.flatMap((b) => b.segments.flatMap((s) => s.position.toArray()));

describe('the hero tree camera', () => {
  const HZ60 = () => 1 / 60;
  const HZ120 = () => 1 / 120;
  // Uneven frames, as a busy page delivers them.
  const UNEVEN = (i: number) => [1 / 120, 1 / 60, 1 / 144, 1 / 40][i % 4];

  it('grows the same tree at any frame rate, pulls back once and takes the same path', () => {
    const runs = [HZ60, HZ120, UNEVEN].map((frameS) => run(7, frameS, 8));
    for (const r of runs) {
      const live = segments(r.growth), ahead = segments(r.plan);
      expect(live.length).toBe(ahead.length);
      expect(Math.max(...live.map((v, i) => Math.abs(v - ahead[i])))).toBeLessThan(1e-6);
      expectOneMove(r);
    }
    for (let t = 0.1; t < 7.9; t += 0.1) {
      expect(Math.abs(at(runs[0].path, t) / at(runs[1].path, t) - 1)).toBeLessThan(0.01);
      expect(Math.abs(at(runs[2].path, t) / at(runs[1].path, t) - 1)).toBeLessThan(0.01);
    }
  }, 120_000);

  it('holds the grown tree\'s place still while the tree grows and turns', () => {
    const { homes, seen } = run(7, UNEVEN, 8);
    const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    expect(homes.length).toBeGreaterThan(100);
    // The tree as seen wanders (what the departure's pan used to follow);
    // its home never moves.
    expect(spread(seen.map((h) => h.cx)) + spread(seen.map((h) => h.cy))).toBeGreaterThan(0.05);
    expect(spread(homes.map((h) => h.cx))).toBe(0);
    expect(spread(homes.map((h) => h.cy))).toBe(0);
  }, 60_000);

  it.each([1, 42])('pulls back once for another tree (seed %i)', (seed) => {
    expectOneMove(run(seed, HZ60, 8));
  }, 60_000);
});
