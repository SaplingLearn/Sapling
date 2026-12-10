/*
 * The tree growing backwards (owner, 2026-12-08: "make it ungrow as the
 * user scrolls"): the tree as it stood at an earlier moment of its own
 * growth, read off what the engine keeps of it, never changing the engine.
 *
 * Every segment knows when it grew (`creationTime`, on the engine's clock),
 * and every leaf how long it has been out (`age`), so the tree at any moment
 * of its growth is the grown tree with what came later left off:
 * - a branch ends at the last segment it had then, its tip drawn back
 *   smoothly between that segment and the next;
 * - a segment is as thick as it was then (its age then, run through the
 *   engine's own thickening, recalculateAll);
 * - a leaf stays out until the branch, drawing back, comes to the twig it
 *   hangs from, and folds back into it as it does. (Its own clock would
 *   fold every leaf before a single branch moved: the leaves came out late
 *   in the growth, all at once, and the tree would stand bare.)
 * Run from the grown tree back to nothing, that is its growth in reverse:
 * the crown draws in, its leaves folding as their twigs go, the branches
 * draw back into the trunk, and the trunk thins and sinks into the ground.
 */
import * as THREE from 'three';
import type { Branch, Leaf, Segment } from './types';

/** What the rewind reads of the engine. */
export interface GrownTree {
  readonly branches: readonly Branch[];
  readonly leaves: readonly Leaf[];
}

/** The tree at an earlier moment of its growth. */
export interface Rewound {
  branches: Branch[];
  leaves: Leaf[];
}

/** The growth's clock runs back slowly at first: the tree grows most of
 *  its segments, its whole crown, late, so an even run back would take the
 *  crown away in the first moments and spend the rest on the sapling. The
 *  moment shown is `left` to this power of the way through the growth. */
const CLOCK = 0.6;
/** A leaf folds over this share of the growth before its twig goes. */
const LEAF_FOLD = 0.08;
/** Below this a leaf is not drawn (the engine's own cut-off). */
const LEAF_MIN = 0.01;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** When the tree's last segment grew, on the engine's clock: the rewind
 *  runs back from there (segments thicken until then; the leaves, which
 *  came out later, fold with their twigs). */
export function grownAt(tree: GrownTree): number {
  let grown = 0;
  for (const b of tree.branches) {
    for (const s of b.segments) if (s.creationTime > grown) grown = s.creationTime;
  }
  return grown;
}

/** A segment's radius at `age`: the engine's thickening (recalculateAll). */
export function radiusAt(seg: Segment, age: number, rate: number): number {
  const taper = seg.initialRadius / seg.branchBaseRadius;
  const filled = seg.initialRadius * (0.3 + 0.7 * (1 - Math.exp(-age * 0.8)));
  return filled + rate * Math.log(1 + age * 3) * Math.max(0.04, taper);
}

/** One branch as it stood at `at`, or null if it had not grown yet. */
function branchAt(b: Branch, at: number, grown: number, rate: number): Branch | null {
  const segs = b.segments;
  if (!segs.length || segs[0].creationTime > at) return null;
  const out: Segment[] = [];
  let i = 0;
  for (; i < segs.length && segs[i].creationTime <= at; i++) {
    const s = segs[i];
    const span = grown - s.creationTime;
    const age = span > 0 ? s.age * clamp01((at - s.creationTime) / span) : s.age;
    out.push({ ...s, radius: radiusAt(s, age, rate) });
  }
  // The segment growing then: the tip, part of the way to it.
  if (i < segs.length) {
    const last = out[out.length - 1], next = segs[i];
    const f = clamp01((at - segs[i - 1].creationTime) / (next.creationTime - segs[i - 1].creationTime));
    if (f > 0.02) {
      out.push({
        ...next,
        position: new THREE.Vector3().lerpVectors(last.position, next.position, f),
        radius: THREE.MathUtils.lerp(last.radius, radiusAt(next, 0, rate), f),
      });
    }
  }
  return { ...b, segments: out };
}

/**
 * The tree `left` of the way through its growth (1: as it stands, 0: not
 * yet sprouted), for the engine's point builders. `rate` is the thickening
 * rate the tree was grown at.
 */
export function rewind(tree: GrownTree, left: number, rate: number): Rewound {
  if (left >= 1) return { branches: [...tree.branches], leaves: [...tree.leaves] };
  if (!(left > 0)) return { branches: [], leaves: [] };
  const grown = grownAt(tree);
  const at = Math.pow(left, CLOCK) * grown;

  const branches: Branch[] = [];
  for (const b of tree.branches) {
    const then = branchAt(b, at, grown, rate);
    if (then) branches.push(then);
  }
  const twigs = new Map<number, Branch>();
  for (const b of tree.branches) twigs.set(b.id, b);
  const fold = LEAF_FOLD * grown;
  const leaves: Leaf[] = [];
  for (const l of tree.leaves) {
    const twig = twigs.get(l.branchId)?.segments[l.segIdx];
    if (!twig) continue;
    const t = fold > 0 ? clamp01((at - twig.creationTime) / fold) : 1;
    const scale = l.scale * t * t * (3 - 2 * t);
    if (scale >= LEAF_MIN) leaves.push({ ...l, scale });
  }
  return { branches, leaves };
}
