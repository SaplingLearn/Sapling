/*
 * The grow-driven ground flora around the tree: bloom flowers, extra herbs,
 * wild microflowers in five colours and the stem plants near the trunk.
 * Ported from github.com/cjxsez/3d_procedural_tree
 * (src/app/components/tree-scene.tsx); every number is that file's. Each pool
 * is generated once with all of its randomness baked in, so rebuilding a
 * geometry at a new count never moves a plant.
 */
import * as THREE from 'three';
import { random } from '@/lib/testMode';
import { spokeSort } from './groundData';
import { terrainNoise } from './terrain';
import type { FoliageMode } from './types';

export type MakeMaterial = (color: string, size: number, opacity: number, depthWrite?: boolean) => THREE.PointsMaterial;

interface GFlower { x: number; z: number; petals: number; r: number; offsets: number[] }
interface GHerb { x: number; z: number; dx: number; dz: number; h: number }
interface WildFlower { x: number; z: number; r: number; offsets: number[] }
interface GStemPlant {
  x: number; z: number;
  type: 0 | 1 | 2 | 3 | 4;  // 0=fern, 1=grass fan, 2=bush dome, 3=rosette, 4=daisy
  maxH: number;
  leanX: number; leanZ: number;
  hasTop: boolean;
  rand: number;  // per-plant random seed 0-1
}

const GF_POOL = 300;
const GH_POOL = 400;
/** The meadow's colours are Sapling's (owner, 2026-12-06), where the
 *  original's were a pastel mix with pink, lavender and sky blue. The herbs
 *  and the plants' stems are --sap-300. The wild flowers are cream and
 *  apricot (the original's), with --ld-pale, amber (the floating dots'
 *  #D97706) and --ld-coral; the tall plants' caps are the apricot. */
export const HERB_COLOR = '#a1bc83';
const CAP_COLOR = '#f8d498';
const WILD_COLORS = ['#f5e8b8', '#B1D28B', '#D97706', '#E27A63', '#f8d498'];
const GW_PER = 200;                  // 200 per color × 5 = 1000 total
const GW_POOL = GW_PER * WILD_COLORS.length;
const GS_POOL = 700;

function petalOffsets(petals: number): number[] {
  const offsets: number[] = [];
  for (let p = 0; p < petals; p++) {
    const pa = (p / petals) * Math.PI * 2 + (random() - 0.5) * 0.3;
    offsets.push(Math.cos(pa), Math.sin(pa));
  }
  return offsets;
}

function makeFlowerPool(): GFlower[] {
  const pool: GFlower[] = [];
  for (let i = 0; i < GF_POOL; i++) {
    const a = random() * Math.PI * 2;
    const radius = Math.pow(random(), 2.5) * 10;
    const petals = 4 + Math.floor(random() * 5);
    const r = 0.022 + random() * 0.048;
    const offsets = petalOffsets(petals);
    pool.push({ x: Math.cos(a) * radius, z: Math.sin(a) * radius, petals, r, offsets });
  }
  // Spoke-sort: flowers always encircle the tree at any count prefix
  return spokeSort(pool);
}

function makeHerbPool(): GHerb[] {
  const pool: GHerb[] = [];
  for (let i = 0; i < GH_POOL; i++) {
    const a = random() * Math.PI * 2;
    const radius = Math.pow(random(), 2.0) * 10;
    pool.push({
      x: Math.cos(a) * radius, z: Math.sin(a) * radius,
      dx: (random() - 0.5) * 0.06, dz: (random() - 0.5) * 0.06,
      h: 0.04 + random() * 0.055,
    });
  }
  // spokeSort ensures herbs grow outward uniformly in all directions from the trunk
  return spokeSort(pool);
}

function makeWildPools(): WildFlower[][] {
  const pools: WildFlower[][] = WILD_COLORS.map(() => []);
  for (let i = 0; i < GW_POOL; i++) {
    const a = random() * Math.PI * 2;
    const radius = Math.pow(random(), 2.5) * 10;
    const r = 0.01 + random() * 0.016;
    const petals = 5 + Math.floor(random() * 6);
    const offsets = petalOffsets(petals);
    pools[i % WILD_COLORS.length].push({ x: Math.cos(a) * radius, z: Math.sin(a) * radius, r, offsets });
  }
  return pools.map(pool => spokeSort(pool));
}

function makeStemPool(): GStemPlant[] {
  const pool: GStemPlant[] = [];
  for (let i = 0; i < GS_POOL; i++) {
    const a = random() * Math.PI * 2;
    const u = random();
    // 65% near base (r<2.5), 35% wider scatter
    const radius = u < 0.65
      ? 0.10 + Math.pow(random(), 1.8) * 2.4
      : 1.5 + Math.pow(random(), 1.5) * 5.5;
    const type = Math.floor(random() * 5) as 0 | 1 | 2 | 3 | 4;
    pool.push({
      x: Math.cos(a) * radius, z: Math.sin(a) * radius,
      type,
      maxH: 0.06 + random() * 0.22,
      leanX: (random() - 0.5) * 0.025,
      leanZ: (random() - 0.5) * 0.025,
      hasTop: random() > 0.35,
      rand: random(),
    });
  }
  // spokeSort ensures stem plants encircle trunk from all angles as count grows
  return spokeSort(pool);
}

function buildGFlowerPts(pool: GFlower[], count: number): { petals: Float32Array; centers: Float32Array } {
  const pp: number[] = [], cp: number[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const f = pool[i];
    const y = terrainNoise(f.x, f.z);
    cp.push(f.x, y + 0.022, f.z);
    for (let p = 0; p < f.petals; p++) {
      const ox = f.offsets[p * 2], oz = f.offsets[p * 2 + 1];
      pp.push(f.x + ox * f.r,        y + 0.018, f.z + oz * f.r);
      pp.push(f.x + ox * f.r * 0.5,  y + 0.019, f.z + oz * f.r * 0.5);
    }
  }
  return { petals: new Float32Array(pp), centers: new Float32Array(cp) };
}

function buildGHerbPts(pool: GHerb[], count: number): Float32Array {
  const pts: number[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const h = pool[i];
    const y = terrainNoise(h.x, h.z);
    pts.push(h.x, y + 0.01, h.z);
    pts.push(h.x + h.dx, y + h.h, h.z + h.dz);
  }
  return new Float32Array(pts);
}

function buildWildSubPts(pool: WildFlower[], count: number): Float32Array {
  const pts: number[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const f = pool[i];
    const y = terrainNoise(f.x, f.z);
    pts.push(f.x, y + 0.015, f.z);
    for (let p = 0; p < f.offsets.length / 2; p++) {
      const ox = f.offsets[p * 2], oz = f.offsets[p * 2 + 1];
      pts.push(f.x + ox * f.r,       y + 0.018, f.z + oz * f.r);
      pts.push(f.x + ox * f.r * 0.5, y + 0.019, f.z + oz * f.r * 0.5);
    }
  }
  return new Float32Array(pts);
}

/** One stem plant's points, drawn by its type, into `sp`. */
function pushStemPlant(sp: number[], s: GStemPlant, baseY: number, h: number, fill: number) {
  if (s.type === 0) {
    // Fern: vertical spine + lateral frond pairs
    const segs = Math.max(2, Math.round(4 * fill));
    for (let seg = 0; seg <= segs; seg++) {
      const t = seg / segs;
      const sx = s.x + s.leanX * t, sy = baseY + t * h, sz = s.z + s.leanZ * t;
      sp.push(sx, sy, sz);
      if (seg > 0 && seg < segs) {
        const fl = (1 - t) * h * 0.38;
        const px = -s.leanZ * 6 + 0.001, pz = s.leanX * 6;
        const pn = Math.sqrt(px * px + pz * pz) || 1;
        sp.push(sx + (px / pn) * fl, sy - fl * 0.08, sz + (pz / pn) * fl);
        sp.push(sx - (px / pn) * fl, sy - fl * 0.08, sz - (pz / pn) * fl);
        // extra midpoint per frond for more bulk
        sp.push(sx + (px / pn) * fl * 0.5, sy, sz + (pz / pn) * fl * 0.5);
        sp.push(sx - (px / pn) * fl * 0.5, sy, sz - (pz / pn) * fl * 0.5);
      }
    }
  } else if (s.type === 1) {
    // Grass fan: 5-8 arcing blades from same base
    const bladeCount = 5 + Math.floor(s.rand * 4);
    for (let b = 0; b < bladeCount; b++) {
      const angle = (b / bladeCount) * Math.PI * 2 + s.rand;
      const lean = 0.28 + s.rand * 0.45;
      const bPoints = 3 + Math.round(fill * 3);
      for (let p = 0; p <= bPoints; p++) {
        const t = p / bPoints;
        const curve = t * t;
        sp.push(
          s.x + Math.cos(angle) * curve * lean * h,
          baseY + t * h * (1 - curve * 0.35),
          s.z + Math.sin(angle) * curve * lean * h,
        );
      }
    }
  } else if (s.type === 2) {
    // Bush dome: ellipsoidal cluster of points (Fibonacci sphere)
    const dotCount = Math.round(10 + fill * 18);
    const rx = h * 0.62, ry = h * 0.55, rz = h * 0.62;
    for (let d = 0; d < dotCount; d++) {
      const phi   = Math.acos(1 - 2 * (d + 0.5) / dotCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * d;
      sp.push(
        s.x + rx * Math.sin(phi) * Math.cos(theta),
        baseY + h * 0.35 + ry * (Math.cos(phi) * 0.5 + 0.5),
        s.z + rz * Math.sin(phi) * Math.sin(theta),
      );
    }
  } else if (s.type === 3) {
    // Flat rosette: horizontal oval leaf at ground level + central stem
    const petalCount = 6 + Math.floor(s.rand * 5);
    const lr = h * 0.55;
    for (let p = 0; p < petalCount; p++) {
      const angle = (p / petalCount) * Math.PI * 2;
      for (let dot = 0; dot < 4; dot++) {
        const t = (dot + 0.5) / 4;
        sp.push(
          s.x + Math.cos(angle) * lr * t,
          baseY + 0.01 + dot * 0.007,
          s.z + Math.sin(angle) * lr * t,
        );
      }
    }
    // Central stem
    const stemSegs = Math.round(fill * 3);
    for (let seg = 0; seg <= stemSegs; seg++) {
      sp.push(s.x, baseY + (seg / Math.max(1, stemSegs)) * h * 0.55, s.z);
    }
  } else {
    // Daisy: flat ring of petals + upright stem
    const petalCount = 5 + Math.floor(s.rand * 5);
    const pr = h * 0.34;
    for (let p = 0; p < petalCount; p++) {
      const angle = (p / petalCount) * Math.PI * 2 + s.rand * 0.4;
      sp.push(s.x + Math.cos(angle) * pr,       baseY + 0.015, s.z + Math.sin(angle) * pr);
      sp.push(s.x + Math.cos(angle) * pr * 0.6, baseY + 0.013, s.z + Math.sin(angle) * pr * 0.6);
      sp.push(s.x + Math.cos(angle) * pr * 0.3, baseY + 0.011, s.z + Math.sin(angle) * pr * 0.3);
    }
    // Stem
    const stemSegs = 2 + Math.round(fill * 3);
    for (let seg = 0; seg <= stemSegs; seg++) {
      const t = seg / stemSegs;
      sp.push(s.x + s.leanX * t, baseY + t * h, s.z + s.leanZ * t);
    }
  }
}

function buildGStemPts(pool: GStemPlant[], count: number, fill: number): { stems: Float32Array; tops: Float32Array } {
  if (fill <= 0 || count <= 0) return { stems: new Float32Array(0), tops: new Float32Array(0) };
  const sp: number[] = [], tp: number[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const s = pool[i];
    const baseY = terrainNoise(s.x, s.z);
    const h = s.maxH * fill;
    pushStemPlant(sp, s, baseY, h, fill);

    // Flower cap at tip (types 0, 1, 4)
    if (s.hasTop && fill > 0.10 && s.type !== 2 && s.type !== 3) {
      const topY = baseY + h;
      const r = 0.018 * Math.min(1, fill * 2.2);
      tp.push(s.x, topY + 0.007, s.z);
      const petals = 4 + Math.floor(s.rand * 4);
      for (let p = 0; p < petals; p++) {
        const ang = (p / petals) * Math.PI * 2;
        tp.push(s.x + Math.cos(ang) * r, topY + 0.004, s.z + Math.sin(ang) * r);
        tp.push(s.x + Math.cos(ang) * r * 0.5, topY + 0.006, s.z + Math.sin(ang) * r * 0.5);
      }
    }
  }
  return { stems: new Float32Array(sp), tops: new Float32Array(tp) };
}

function setPositions(g: THREE.BufferGeometry, pts: Float32Array) {
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  if (pts.length) g.computeBoundingSphere();
}

function emptyGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  return g;
}

export interface GroundFlora {
  update(dt: number, bloom: number, grow: number, foliageMode: FoliageMode): void;
  dispose(): void;
}

export function createGroundFlora(
  scene: THREE.Scene,
  mkMat: MakeMaterial,
  mkMatFlat: MakeMaterial,
  ps: number,
  colors: { leaf: string; flowerCenter: string },
): GroundFlora {
  const flowerPool = makeFlowerPool();
  const herbPool = makeHerbPool();
  const wildPools = makeWildPools();
  const stemPool = makeStemPool();

  const petalGeom = emptyGeometry();
  const centerGeom = emptyGeometry();
  const herbGeom = emptyGeometry();
  const petalMat  = mkMat(colors.leaf,         ps * 1.6, 0.82, false);
  const centerMat = mkMat(colors.flowerCenter, ps * 1.3, 0.90, false);
  const herbMat   = mkMatFlat(HERB_COLOR, 2.5, 0.48, true);

  const add = (g: THREE.BufferGeometry, m: THREE.PointsMaterial, order: number) => {
    const p = new THREE.Points(g, m);
    p.renderOrder = order;
    scene.add(p);
  };
  add(petalGeom, petalMat, 5);
  add(centerGeom, centerMat, 6);
  add(herbGeom, herbMat, 4);

  // Wild microflower pool — grow-driven, 5 colour sub-pools for variety
  const wildGeoms = WILD_COLORS.map(() => emptyGeometry());
  const wildMats = WILD_COLORS.map(c => mkMat(c, ps * 1.2, 0.82, false));
  wildGeoms.forEach((g, i) => add(g, wildMats[i], 7));

  // Vertical stem plants — concentrated near trunk base, grow-driven
  const stemGeom = emptyGeometry();
  const stemTopGeom = emptyGeometry();
  const stemMat    = mkMat(HERB_COLOR, ps * 1.15, 0.95, true);
  const stemTopMat = mkMat(CAP_COLOR, ps * 1.45, 0.90, false);  // bigger caps
  add(stemGeom, stemMat, 8);
  add(stemTopGeom, stemTopMat, 9);

  // Smooth float counts + throttled geometry rebuild
  let accum = 0;
  let smoothF = 0, smoothH = 0, smoothW = 0, smoothS = 0;
  let builtF = -1, builtH = -1, builtW = -1, builtS = -1, builtFill = -1;

  return {
    update(dt, curBloom, curGrow, foliageMode) {
      // Bloom flowers: only when foliageMode !== 'leaves', driven by bloom×grow combined
      const showBloomFlowers = foliageMode !== 'leaves';
      const bloomSignal = showBloomFlowers && curBloom > 0.06
        ? Math.pow(Math.max(0, (curBloom - 0.06) / 0.94), 1.1) * Math.pow(Math.max(0, curGrow), 0.4)
        : 0;
      const targetF = bloomSignal * GF_POOL;
      // Herbs and wild: always, purely grow-driven
      const targetH = Math.pow(Math.max(0, curGrow), 0.65) * GH_POOL;
      const targetW = Math.pow(Math.max(0, curGrow), 0.55) * GW_POOL;
      const targetS = Math.pow(Math.max(0, curGrow), 0.55) * GS_POOL;

      // Lerp smoothly: slower to appear (organic feel), faster to disappear
      smoothF += (targetF - smoothF) * (1 - Math.exp(-(targetF > smoothF ? 1.2 : 3.0) * dt));
      smoothH += (targetH - smoothH) * (1 - Math.exp(-(targetH > smoothH ? 1.8 : 3.5) * dt));
      smoothW += (targetW - smoothW) * (1 - Math.exp(-(targetW > smoothW ? 1.5 : 3.0) * dt));
      smoothS += (targetS - smoothS) * (1 - Math.exp(-(targetS > smoothS ? 1.5 : 3.0) * dt));

      // Rebuild geometry only when integer count changes; throttle min 50ms
      accum += dt;
      if (accum < 0.05) return;
      accum = 0;
      const fc = Math.round(smoothF), hc = Math.round(smoothH);
      const wc = Math.round(smoothW), sc = Math.round(smoothS);
      if (fc !== builtF) {
        builtF = fc;
        const { petals, centers } = buildGFlowerPts(flowerPool, fc);
        setPositions(petalGeom, petals);
        setPositions(centerGeom, centers);
      }
      if (hc !== builtH) {
        builtH = hc;
        setPositions(herbGeom, buildGHerbPts(herbPool, hc));
      }
      if (wc !== builtW) {
        builtW = wc;
        const perPool = Math.round(wc / WILD_COLORS.length);
        wildGeoms.forEach((g, i) => setPositions(g, buildWildSubPts(wildPools[i], perPool)));
      }
      // Stem rebuild: triggered by count change OR fill change (height rescales)
      if (sc !== builtS || Math.abs(curGrow - builtFill) > 0.02) {
        builtS = sc;
        builtFill = curGrow;
        const { stems, tops } = buildGStemPts(stemPool, sc, curGrow);
        setPositions(stemGeom, stems);
        setPositions(stemTopGeom, tops);
      }
    },
    dispose() {
      [petalMat, centerMat, herbMat, stemMat, stemTopMat, ...wildMats].forEach(m => m.dispose());
      [petalGeom, centerGeom, herbGeom, stemGeom, stemTopGeom, ...wildGeoms].forEach(g => g.dispose());
    },
  };
}
