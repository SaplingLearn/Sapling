/*
 * The visitor's tree, grown ahead: the same seed grown to the end, unseen,
 * a slice at a time, with its own copy of the camera moving as the real one
 * will (cameraRig.ts). What it learns is the zoom's plan (viewFit.ts
 * `GrowthPlan`): when the tree reaches full size, and how the camera will see
 * it at every moment from the sapling until the camera has settled. The
 * zoom's move is planned under every one of them, so the live limit never
 * has to stop it: it never gives way, and never creeps back in.
 *
 * Each moment is seen through the camera as it stands then, with the tree as
 * it stands a moment later (it only grows), so whatever happens between two
 * moments is covered too. Each is cut down as it is taken (viewFit.ts
 * `sightOf`): a few hundred numbers, whatever the tree's size.
 */
import * as THREE from 'three';
import { START_POSITION, START_TARGET, createCameraRig, settledCamera } from './cameraRig';
import { createGrowth } from './growth';
import { sightOf, type GrowthPlan, type PlanSample } from './viewFit';

/** Seconds of growth per slice of work (each a few milliseconds, so the
 *  page never stalls), the camera's step within it, how many steps apart the
 *  moments are, how long the tree is let run on once finished (for its last
 *  leaves to settle), and the most growth it may take in all. */
const SLICE_S = 0.25;
const CAMERA_STEP_S = 1 / 30;
const SAMPLE_STEPS = 2;
const SETTLE_S = 1;
const LIMIT_S = 240;

/** Grows the tree from `seed` to the end, yielding between slices; `lens`
 *  is the scene's camera (its lens is copied, never moved). */
export function* growPlan(seed: number, lens: THREE.PerspectiveCamera): Generator<void, GrowthPlan> {
  const growth = createGrowth(seed);
  const camera = lens.clone();
  camera.clearViewOffset();
  camera.position.copy(START_POSITION);
  const target = START_TARGET.clone();
  camera.lookAt(target);
  const rig = createCameraRig(camera, target, growth.engine, () => {}, () => {});
  const samples: PlanSample[] = [];
  let end = 0;
  let steps = 0;
  /** The camera a moment ago, to see the tree as it stands now. */
  let before: { camera: THREE.PerspectiveCamera; axis: { x: number; z: number }; time: number } | null = null;
  const take = () => {
    if (!before) return;
    const sight = sightOf(before.camera, growth.engine, before.axis);
    if (sight) samples.push({ time: before.time, sight });
  };
  const moving = () => rig.phase !== 2 && growth.time < LIMIT_S;

  // Growing, with the camera, until it has settled.
  while (moving()) {
    for (let s = 0; s < SLICE_S && moving(); s += CAMERA_STEP_S) {
      growth.runUntil(() => false, CAMERA_STEP_S);
      rig.update(CAMERA_STEP_S, growth.grown);
      if (!end && growth.fullSize) end = growth.time;
      if (++steps % SAMPLE_STEPS) continue;
      camera.lookAt(target);
      camera.updateMatrixWorld();
      take();
      before = { camera: camera.clone(), axis: { x: target.x, z: target.z }, time: growth.time };
    }
    yield;
  }
  take();
  // The rest of the leaves, and their settling, seen from where it settled.
  while (!growth.runUntil((g) => g.finished, SLICE_S) && growth.time < LIMIT_S) yield;
  const settled = growth.time + SETTLE_S;
  while (!growth.runUntil((g) => g.time >= settled, SLICE_S) && growth.time < LIMIT_S) yield;
  const last = settledCamera(lens, growth.engine);
  const sight = sightOf(last.camera, growth.engine, last.axis);
  if (sight) samples.push({ time: growth.time, sight });
  return { engine: growth.engine, samples, end: end || growth.time };
}
