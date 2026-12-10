/*
 * The middle of the tree's footprint: where its outline, seen from above, is
 * centred. The trees lean (the trunk stands a median 0.5 units, and up to a
 * whole unit, from the middle of what grows on it), so a camera that orbits
 * the trunk swings the crown from one side of the picture to the other as
 * the tree turns. The scene orbits this point instead: the crown turns in
 * place, and the circle it sweeps is the smallest one that holds it (about
 * a fifth smaller than the one round the trunk), so the same room shows a
 * larger tree.
 *
 * It is the least-squares meeting point of the footprint's mid-lines in
 * eight directions: within a few percent of the smallest enclosing circle's
 * centre, and, unlike that, it moves smoothly while the tree grows.
 */
import type { TreeEngine } from './engine';

const DIRECTIONS = 8;
const AXES = Array.from({ length: DIRECTIONS }, (_, k) => {
  const a = (Math.PI * k) / DIRECTIONS;
  return [Math.cos(a), Math.sin(a)] as const;
});
const lo = new Float64Array(DIRECTIONS);
const hi = new Float64Array(DIRECTIONS);

/** Writes the centre into `out` (world x and z); false before there is a tree. */
export function footprintCentre(engine: TreeEngine, out: { x: number; z: number }): boolean {
  if (!engine.branches[0]?.segments[0]) return false;
  lo.fill(Infinity);
  hi.fill(-Infinity);
  const add = (x: number, z: number) => {
    for (let k = 0; k < DIRECTIONS; k++) {
      const d = x * AXES[k][0] + z * AXES[k][1];
      if (d < lo[k]) lo[k] = d;
      if (d > hi[k]) hi[k] = d;
    }
  };
  for (const branch of engine.branches) for (const seg of branch.segments) add(seg.position.x, seg.position.z);
  for (const leaf of engine.leaves) add(leaf.position.x, leaf.position.z);
  let x = 0, z = 0;
  for (let k = 0; k < DIRECTIONS; k++) {
    const mid = (lo[k] + hi[k]) / 2;
    x += mid * AXES[k][0];
    z += mid * AXES[k][1];
  }
  // Evenly spaced directions over a half-turn: the sum of their outer
  // products is (DIRECTIONS / 2) times the identity.
  out.x = (2 * x) / DIRECTIONS;
  out.z = (2 * z) / DIRECTIONS;
  return true;
}
