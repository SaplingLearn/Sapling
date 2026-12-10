/*
 * Where the original camera stands and what it looks at, while the tree
 * grows and after (ported from tree-scene.tsx; its numbers, at the scene's
 * tempo). It is the one writer of the camera's distance, its elevation and
 * the point it looks at; OrbitControls only turns it round that point (the
 * turntable, a drag) and the fit only scales and moves the window onto it
 * (viewFit.ts).
 *
 *   growing   the camera backs off as the tree gets taller, and looks a
 *             little below two thirds of the way up it;
 *   gliding   once the tree is grown, one eased move to the final angle and
 *             distance (CINE_*), the turntable picking up part-way;
 *   settled   the elevation is pinned, so a drag only turns the tree.
 *
 * Every follow is an exact exponential or a critically damped spring on the
 * frame's real length, so the path is the same at 60 Hz as at 120.
 */
import * as THREE from 'three';
import type { TreeEngine } from './engine';
import { footprintCentre } from './footprint';
import { TEMPO } from './growth';

/** Where the camera starts, and the point it looks at then. */
export const START_POSITION: Readonly<THREE.Vector3> = new THREE.Vector3(0, 3.5, 10);
export const START_TARGET: Readonly<THREE.Vector3> = new THREE.Vector3(0, 5, 0);

/** The glide into the turntable: its length, and where it ends. */
export const CINE_DUR = 3.0 / TEMPO;
export const CINE_TARGET_POL = THREE.MathUtils.degToRad(80);
export const CINE_TARGET_RAD = 8;

/** How closely the orbit's axis follows the middle of the growing tree's
 *  footprint, seconds (at the original's pace): slow enough that the picture
 *  never steps sideways when a branch sets out, quick enough to have arrived
 *  when the tree has. */
const AXIS_TIME = 0.6;
/** The farthest the camera backs off while the tree grows. */
const MAX_DIST = 13;

/** The camera's distance for a tree `height` tall, while it grows. */
const growingDistance = (height: number) => Math.min(5 + Math.max(0, height - 0.5) * 0.55, MAX_DIST);
/** The height the camera looks at, for a tree `height` tall. */
export const lookHeight = (height: number) => (height > 0.5 ? height * 0.65 + 0.8 : 1.2);

/** The share of a follow done in `dt` seconds at `rate` per second. */
const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export type CameraPhase = 0 | 1 | 2;

export interface CameraRig {
  /** 0 growing, 1 gliding, 2 settled. */
  readonly phase: CameraPhase;
  /** How far through the glide it is (0–1). */
  readonly glide: number;
  /** One frame of `dt` seconds; `grown` says the glide may begin. Writes the
   *  camera's position and `target` (what OrbitControls turns about). */
  update(dt: number, grown: boolean): void;
}

/**
 * `target` is OrbitControls' target. `onAxis` hears where the orbit's axis
 * stands each frame (the fit measures round it); `onSettled` is called once,
 * when the glide is done.
 */
export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  engine: TreeEngine,
  onAxis: (x: number, z: number) => void,
  onSettled: () => void,
): CameraRig {
  let phase: CameraPhase = 0;
  let distance = 9;
  let glideT = 0;
  let fromPolar = 0;
  let fromRadius = 0;
  const sph = new THREE.Spherical();
  const offset = new THREE.Vector3();

  // The camera orbits the middle of the tree's footprint, not its trunk
  // (footprint.ts): the look-at point and the camera move sideways together,
  // so the view itself never turns.
  const centre = { x: 0, z: 0 };
  let speedX = 0, speedZ = 0;
  const followFootprint = (dt: number) => {
    if (!footprintCentre(engine, centre)) return;
    // A critically damped spring on each coordinate (as the zoom's, in
    // viewFit.ts): the sideways speed never steps, whatever the tree does.
    const omega = 2 / (AXIS_TIME / TEMPO);
    const x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const ease = (from: number, to: number, speed: number): [number, number] => {
      const change = from - to;
      const push = (speed + omega * change) * dt;
      return [to + (change + push) * decay, (speed - omega * push) * decay];
    };
    const [nx, sx] = ease(target.x, centre.x, speedX);
    const [nz, sz] = ease(target.z, centre.z, speedZ);
    speedX = sx;
    speedZ = sz;
    camera.position.x += nx - target.x;
    camera.position.z += nz - target.z;
    target.x = nx;
    target.z = nz;
    onAxis(nx, nz);
  };

  const glide = (dt: number) => {
    glideT += dt;
    const u = Math.min(1, glideT / CINE_DUR);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * u); // easeInOutSine
    // The live azimuth: during the blend the turntable is already moving it.
    sph.setFromVector3(offset.copy(camera.position).sub(target));
    sph.set(fromRadius + (CINE_TARGET_RAD - fromRadius) * e, fromPolar + (CINE_TARGET_POL - fromPolar) * e, sph.theta);
    camera.position.copy(target).add(offset.setFromSpherical(sph));
    if (u >= 1) {
      phase = 2;
      onSettled();
    }
  };

  return {
    get phase() {
      return phase;
    },
    get glide() {
      return phase === 1 ? Math.min(1, glideT / CINE_DUR) : phase === 2 ? 1 : 0;
    },
    update(dt, grown) {
      followFootprint(dt);
      const height = engine.getMaxHeight();
      if (phase === 0 && grown) {
        sph.setFromVector3(offset.copy(camera.position).sub(target));
        fromPolar = sph.phi;
        fromRadius = sph.radius;
        phase = 1;
        glideT = 0;
      }
      if (phase === 1) {
        glide(dt);
      } else if (phase === 0) {
        distance += (growingDistance(height) - distance) * follow(0.62 * TEMPO, dt);
        offset.copy(camera.position).sub(target).normalize();
        camera.position.copy(target).addScaledVector(offset, distance);
      }
      target.y += (lookHeight(height) - target.y) * follow(0.7 * TEMPO, dt);
    },
  };
}

/** The camera as it will stand once settled over the grown tree `engine`:
 *  its final angle and distance, looking at the final look-at point over
 *  the middle of the footprint. A copy of `base` (its lens); the turn is
 *  left at the front, the fit is the same at any turn. */
export function settledCamera(base: THREE.PerspectiveCamera, engine: TreeEngine): { camera: THREE.PerspectiveCamera; axis: { x: number; z: number } } {
  const axis = { x: 0, z: 0 };
  footprintCentre(engine, axis);
  const look = new THREE.Vector3(axis.x, lookHeight(engine.getMaxHeight()), axis.z);
  const camera = base.clone();
  camera.clearViewOffset();
  camera.position.copy(look).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(CINE_TARGET_RAD, CINE_TARGET_POL, 0)));
  camera.lookAt(look);
  camera.updateMatrixWorld();
  return { camera, axis };
}
