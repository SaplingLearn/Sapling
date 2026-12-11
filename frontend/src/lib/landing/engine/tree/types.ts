/*
 * Ported verbatim from github.com/cjxsez/3d_procedural_tree
 * (src/app/components/tree-engine.ts). Math.random() is the testMode
 * `random()` seam: the same values in production, a seeded sequence in
 * Playwright builds, so the hero renders the same tree every run.
 */
import type * as THREE from 'three';

export interface Segment {
  position: THREE.Vector3;
  radius: number;
  baseRadius: number;
  initialRadius: number;
  age: number;
  direction: THREE.Vector3;
  segIndex: number;
  branchBaseRadius: number;
  creationTime: number;
}

export interface Branch {
  segments: Segment[];
  direction: THREE.Vector3;
  speed: number;
  wobble: number;
  active: boolean;
  baseRadius: number;
  pointsPerRing: number;
  noiseOffset: THREE.Vector3;
  growAccum: number;
  id: number;
  parentBranchId: number | null;
  parentSegIdx: number;
  spawnType: 'trunk' | 'split' | 'lateral';
  splitSign: number;
  twistAngle: number;
  spreadRandom: number;
  depth: number;
  maxSegments: number;
  kind: 'main';
  /** 0–1 smooth visibility driven by splitLevel retroactively */
  presence: number;
}

export type FoliageMode = 'leaves' | 'flowers' | 'fruits';

export type LeafShape = 'oval' | 'needle' | 'palmate' | 'round' | 'elongated';

export type GrowthMode = 'grow' | 'wobble' | 'gravity' | 'angle' | 'bloom';

export interface GrowthParams {
  wobble: number;
  gravity: number;
  branchAngle: number;
  taper: number;
  stepSize: number;
}

export const DEFAULT_GROWTH_PARAMS: GrowthParams = {
  wobble: 0.5,
  gravity: 0.5,
  branchAngle: 0.5,
  taper: 0.5,
  stepSize: 0.09,   // was 0.12 — shorter steps → denser, better-defined branches
};

/** One leaf, flower or fruit: points in a local frame around `position`.
 *  Point order: petiole first, then the flower centre, then the blade. */
export interface Leaf {
  position: THREE.Vector3;
  points: THREE.Vector3[];
  petioleCount: number;
  centerCount: number;
  scale: number;
  targetScale: number;
  age: number;
  branchId: number;
  segIdx: number;
  clusterIdx: number;
}
