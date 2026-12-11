/*
 * Ground layer of the landing hero's tree: the terrain dots, grass, terrain
 * flowers and the grow-driven flora pools. Ported from
 * github.com/cjxsez/3d_procedural_tree (src/app/components/tree-scene.tsx);
 * the numbers are that file's. random() is the testMode `random()` seam.
 */
import { random } from '@/lib/testMode';
import { terrainNoise } from './terrain';

export function generateTerrainPoints(density: number): Float32Array {
  const tSize = 13;
  const pts: number[] = [];

  // Smooth density gradient: one unified pass with distance-based probability.
  // No hard radial cutoffs — density decays continuously from centre to edge.
  //   dist=0   → p=1.0  (always kept, max density)
  //   dist=4   → p≈0.72
  //   dist=8   → p≈0.28
  //   dist=13  → p≈0.05 (nearly invisible fringe)
  //
  // We sample a fine base grid and keep each point with probability p(dist).
  // A secondary boost layer near the trunk (r<3) ensures the ground close-up
  // is always well-covered independently of the density slider.

  const baseStep = 0.14 - density * 0.07; // 0.07–0.14 depending on slider
  const smoothstep = (edge0: number, edge1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };

  for (let x = -tSize; x <= tSize; x += baseStep) {
    for (let z = -tSize; z <= tSize; z += baseStep) {
      const jx = x + (random() - 0.5) * baseStep * 0.6;
      const jz = z + (random() - 0.5) * baseStep * 0.6;
      const dist = Math.sqrt(jx * jx + jz * jz);
      // Probability: 1 at centre → falls smoothly to ~0 at tSize
      const fade = 1 - smoothstep(0, tSize, dist);
      // Extra density bonus near the trunk (Gaussian bell, σ≈2.5)
      const near = Math.exp(-(dist * dist) / 6.25) * 0.6;
      const p = Math.min(1, fade + near);
      if (random() < p) {
        pts.push(jx, terrainNoise(jx, jz), jz);
      }
    }
  }

  return new Float32Array(pts);
}

export function generateHerbPoints(): Float32Array {
  const pts: number[] = [];
  const tSize = 13;
  const herbCount = 5500;                        // dense lush carpet
  for (let i = 0; i < herbCount; i++) {
    const cx = (random() - 0.5) * tSize * 2;
    const cz = (random() - 0.5) * tSize * 2;
    const baseY = terrainNoise(cx, cz);
    const blades = 3 + Math.floor(random() * 4);
    for (let b = 0; b < blades; b++) {
      const dx = (random() - 0.5) * 0.08;
      const dz = (random() - 0.5) * 0.08;
      const height = 0.03 + random() * 0.08;
      pts.push(cx + dx, baseY + 0.01, cz + dz);
      pts.push(cx + dx + (random() - 0.5) * 0.02, baseY + height, cz + dz + (random() - 0.5) * 0.02);
    }
  }
  return new Float32Array(pts);
}

export function generateTerrainFlowers(): Float32Array {
  const pts: number[] = [];
  const tSize = 9;                               // flowers closer to tree
  const flowerCount = 300;
  for (let i = 0; i < flowerCount; i++) {
    const cx = (random() - 0.5) * tSize * 2;
    const cz = (random() - 0.5) * tSize * 2;
    const baseY = terrainNoise(cx, cz);
    const stemH = 0.04 + random() * 0.06;
    pts.push(cx, baseY + stemH * 0.5, cz);
    const petals = 3 + Math.floor(random() * 3);
    for (let p = 0; p < petals; p++) {
      const a = (p / petals) * Math.PI * 2 + random() * 0.5;
      const r = 0.01 + random() * 0.015;
      pts.push(cx + Math.cos(a) * r, baseY + stemH + (random() - 0.5) * 0.005, cz + Math.sin(a) * r);
    }
  }
  return new Float32Array(pts);
}

// Spoke-sort: buckets items into N angular sectors sorted near→far, then
// interleaves. At any count prefix every angular direction is represented equally.
// This prevents the directional bias that a plain sort-by-noisy-key creates —
// the phase offsets in multi-octave noise produce systematically lower key values
// in some directions, so early items all cluster on one side of the trunk.
export function spokeSort<T extends { x: number; z: number }>(pool: T[], N = 8): T[] {
  const spokes: T[][] = Array.from({ length: N }, () => []);
  for (const f of pool) {
    const ang = Math.atan2(f.z, f.x);
    const bi  = Math.floor(((ang + Math.PI) / (2 * Math.PI)) * N) % N;
    spokes[bi].push(f);
  }
  for (const sp of spokes)
    sp.sort((a, b) => Math.sqrt(a.x * a.x + a.z * a.z) - Math.sqrt(b.x * b.x + b.z * b.z));
  const out: T[] = [];
  const maxLen = Math.max(...spokes.map(s => s.length));
  for (let i = 0; i < maxLen; i++)
    for (const sp of spokes)
      if (i < sp.length) out.push(sp[i]);
  return out;
}
