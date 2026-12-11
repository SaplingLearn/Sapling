/*
 * Ported verbatim from github.com/cjxsez/3d_procedural_tree
 * (src/app/components/tree-engine.ts). random() is the engine's own stream
 * (rng.ts): an engine given a seeded stream grows the same tree from the
 * same steps; without one it draws the page's own random numbers (the
 * testMode seam: a seeded sequence in Playwright builds).
 */
import * as THREE from 'three';
import { pageRandom, random, withRandom, type Random } from './rng';
import { terrainNoise, terrainNormalAt } from './terrain';
import { makeFlower, makeFruit, makeLeaf } from './foliage';
import {
  DEFAULT_GROWTH_PARAMS,
  type Branch, type FoliageMode, type GrowthMode, type GrowthParams,
  type Leaf, type LeafShape, type Segment,
} from './types';

// Box-Muller normal distribution
function normalRandom(mean: number, stdDev: number): number {
  const u1 = random();
  const u2 = random();
  const z = Math.sqrt(-2 * Math.log(Math.max(u1, 1e-10))) * Math.cos(2 * Math.PI * u2);
  return mean + z * stdDev;
}

// Reusable vectors
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

export class TreeEngine {
  branches: Branch[] = [];
  leaves: Leaf[] = [];
  time: number = 0;
  thicknessRate: number = 0.012;
  leafDensity: number = 0.5;
  foliageMode: FoliageMode = 'leaves';
  leafShape: LeafShape = 'oval';   // shape variant for leaf mode
  growthParams: GrowthParams = { ...DEFAULT_GROWTH_PARAMS };
  naturalness: number = 0.5; // 0 = uniform branching, 1 = high variance
  splitLevel: number = 0.65;  // fixed — no longer user-controlled; good natural branching
  maxDepth: number = 6;
  growthMode: GrowthMode = 'grow';
  bloomLevel: number = 0;  // 0–1: controls how many flowers appear at branch extremities
  /** Hard cap on total segments across all branches */
  maxTotalSegments: number = 1600;  // was 1200 — compensates for smaller stepSize
  private nextBranchId: number = 0;
  private leafSpawnAccum: number = 0;
  private trunkOrigin = new THREE.Vector3();
  private trunkNormal = new THREE.Vector3();
  private autoSplitAccum: number = 0;

  /** Current total segment count across all branches */
  get totalSegmentCount(): number {
    let n = 0;
    for (const b of this.branches) n += b.segments.length;
    return n;
  }

  /** 0–1 fill ratio toward the cap */
  get sizeFill(): number {
    return Math.min(1, this.totalSegmentCount / this.maxTotalSegments);
  }

  /** The stream this engine's random choices are drawn from. */
  private readonly rng: Random;

  constructor(rng?: Random) {
    this.rng = rng ?? pageRandom;
    withRandom(this.rng, () => this.initTrunk());
  }

  private randomMaxSegs(depth: number): number {
    // Much shorter segments before decision point → earlier splits
    const baseMean = depth === 0 ? 5 : Math.max(2, 4 - depth);
    const stdDev = 0.4 + this.naturalness * 1.2;
    return Math.max(2, Math.round(normalRandom(baseMean, stdDev)));
  }

  private initTrunk() {
    const spawnX = 0;
    const spawnZ = 0;
    const terrainY = terrainNoise(spawnX, spawnZ);
    const normal = terrainNormalAt(spawnX, spawnZ);
    this.trunkOrigin.set(spawnX, terrainY, spawnZ);
    this.trunkNormal.copy(normal);

    const branch: Branch = {
      segments: [{
        position: new THREE.Vector3(spawnX, terrainY, spawnZ),
        radius: 0.09, baseRadius: 0.09, initialRadius: 0.09,
        age: 0, direction: normal.clone(), segIndex: 0,
        branchBaseRadius: 0.09, creationTime: 0,
      }],
      direction: normal.clone(),
      speed: 0.35 + random() * 0.2,
      wobble: 0.15 + random() * 0.15,
      active: true, baseRadius: 0.09, pointsPerRing: 10,
      noiseOffset: new THREE.Vector3(random() * 1000, random() * 1000, random() * 1000),
      growAccum: 0, id: this.nextBranchId++,
      parentBranchId: null, parentSegIdx: 0, spawnType: 'trunk',
      splitSign: 0, twistAngle: 0, spreadRandom: 0,
      depth: 0, maxSegments: this.randomMaxSegs(0),
      kind: 'main',
      presence: 1,
    };
    this.branches.push(branch);
  }

  private noise3(x: number, y: number, z: number): number {
    const a = Math.sin(x * 1.27 + y * 3.43) * 0.5 + 0.5;
    const b = Math.sin(y * 2.17 + z * 1.79) * 0.5 + 0.5;
    const c = Math.sin(z * 3.11 + x * 0.97) * 0.5 + 0.5;
    return (a + b + c) / 3.0 * 2.0 - 1.0;
  }

  private replaySegment(
    prevPos: THREE.Vector3, prevDir: THREE.Vector3,
    seg: Segment, branch: Branch, gp: GrowthParams,
  ) {
    const noiseScale = 0.4;
    const timeScale = 0.3;
    const si = seg.segIndex;
    const nx = this.noise3(branch.noiseOffset.x + si * 0.15, seg.creationTime * timeScale, branch.noiseOffset.z);
    const nz = this.noise3(branch.noiseOffset.y, seg.creationTime * timeScale, branch.noiseOffset.z + si * 0.15);
    const wobbleScale = 0.1 + gp.wobble * 1.4;
    _v1.set(nx * branch.wobble * noiseScale * wobbleScale, 0, nz * branch.wobble * noiseScale * wobbleScale);
    seg.direction.copy(prevDir).add(_v1);
    // INVERTED: high gravity = drooping, low gravity = upright
    const minY = 0.80 - gp.gravity * 0.75;
    seg.direction.y = Math.max(seg.direction.y, minY);
    seg.direction.normalize();
    seg.position.copy(prevPos).addScaledVector(seg.direction, gp.stepSize);
  }

  private computeChildRoot(branch: Branch, branchMap: Map<number, Branch>, gp: GrowthParams) {
    const parent = branchMap.get(branch.parentBranchId!);
    if (!parent) return;                          // parent not in map yet — skip safely
    const parentSeg = parent.segments[branch.parentSegIdx];
    if (!parentSeg) return;
    const parentDir = parentSeg.direction;
    const parentPos = parentSeg.position;
    const parentRadius = parentSeg.baseRadius;
    const arbitrary = Math.abs(parentDir.y) > 0.9 ? _v1.set(1, 0, 0) : _v1.set(0, 1, 0);
    const axis = _v2.crossVectors(parentDir, arbitrary).normalize();
    axis.applyAxisAngle(parentDir, branch.twistAngle);
    const rootSeg = branch.segments[0];

    if (branch.spawnType === 'split') {
      const baseSpread = 0.15 + gp.branchAngle * 0.7;
      const spreadAngle = baseSpread + branch.spreadRandom;
      rootSeg.direction.copy(parentDir).applyAxisAngle(axis, branch.splitSign * spreadAngle);
      // INVERTED gravity
      rootSeg.direction.y = Math.max(rootSeg.direction.y, 0.50 - gp.gravity * 0.45);
      rootSeg.direction.normalize();
      const childRadius = parentRadius * 0.55;
      _v3.copy(axis).multiplyScalar(branch.splitSign * (parentRadius - childRadius) * 0.8);
      rootSeg.position.copy(parentPos).add(_v3);
    } else {
      const lateralAngle = 0.5 + gp.branchAngle * 0.8 + branch.spreadRandom;
      rootSeg.direction.copy(parentDir).applyAxisAngle(axis, lateralAngle);
      // INVERTED gravity
      rootSeg.direction.y = Math.max(rootSeg.direction.y, 0.35 - gp.gravity * 0.35);
      rootSeg.direction.normalize();
      _v3.copy(axis).multiplyScalar(parentRadius);
      rootSeg.position.copy(parentPos).add(_v3);
    }
    branch.direction.copy(rootSeg.direction);
  }

  private recalculateAll(rate: number) {
    const gp = this.growthParams;
    // Increased multipliers: more aggressive taper from base to tips
    const taperHeight = 0.04 + gp.taper * 0.10;  // was 0.01 + 0.06
    const taperSeg    = 0.005 + gp.taper * 0.014; // was 0.001 + 0.005

    // Only update radii — no retroactive position replay
    for (const branch of this.branches) {
      for (const seg of branch.segments) {
        const ht = Math.max(0.015, 1.0 - seg.position.y * taperHeight); // floor was 0.08
        const st = Math.max(0.015, 1.0 - seg.segIndex * taperSeg);      // floor was 0.08
        seg.initialRadius = seg.branchBaseRadius * ht * st;
        const fillT = 1 - Math.exp(-seg.age * 0.8);
        const filled = seg.initialRadius * (0.3 + 0.7 * fillT);
        const logSpeed = 3.0;
        const continuousGrowth = rate * Math.log(1 + seg.age * logSpeed);
        // Taper the growth contribution too: base thickens, tips stay thin
        const taperFactor = Math.max(0.04, ht * st);
        const taperedGrowth = continuousGrowth * taperFactor;
        seg.baseRadius = seg.initialRadius + taperedGrowth;
        seg.radius     = filled           + taperedGrowth;
      }
    }
  }

  private syncLeafPositions() {
    const branchMap = new Map<number, Branch>();
    for (const b of this.branches) branchMap.set(b.id, b);
    for (const leaf of this.leaves) {
      const branch = branchMap.get(leaf.branchId);
      if (!branch) continue;
      const seg = branch.segments[leaf.segIdx];
      if (seg) leaf.position.copy(seg.position);
    }
  }

  /** Auto-branching: check if active branches have reached their segment limit */
  private autoSplit() {
    // At the cap: just extend existing budgets — no new branches
    if (this.totalSegmentCount >= this.maxTotalSegments) {
      for (const branch of this.branches) {
        if (!branch.active) continue;
        if (branch.segments.length < branch.maxSegments) continue;
        if (branch.depth >= this.maxDepth) { branch.active = false; continue; }
        branch.maxSegments += this.randomMaxSegs(branch.depth);
      }
      return;
    }

    const toSplit: Branch[] = [];
    const toLateral: Branch[] = [];

    for (const branch of this.branches) {
      if (!branch.active) continue;
      if (branch.segments.length < branch.maxSegments) continue;
      if (branch.depth >= this.maxDepth) {
        branch.active = false;
        continue;
      }

      // effectiveSplit: how often ANYTHING happens (lateral or split)
      // High floor so branches always branch quickly regardless of splitLevel
      const effectiveSplit = 0.65 + this.splitLevel * 0.30; // 65–95%
      if (random() > effectiveSplit) {
        // Extend but only briefly — 2–3 extra segs max
        branch.maxSegments += Math.max(2, Math.round(this.randomMaxSegs(branch.depth) * 0.5));
        continue;
      }

      // splitProb: low splitLevel → laterals; high → Y-forks
      const splitProb = Math.pow(this.splitLevel, 1.5);
      if (random() < splitProb) {
        toSplit.push(branch);
      } else {
        toLateral.push(branch);
      }
    }

    for (const branch of toSplit) this.splitBranch(branch);
    for (const branch of toLateral) this.lateralFromBranch(branch);
  }

  /**
   * update() — mode-based growth:
   *  - grow: elongate segments, autoSplit fires using current splitLevel
   *  - wobble/split/bloom: parameter adjustments done externally; only time advances
   *  Always: thicken, recalculate radii, sync leaves
   */
  update(dt: number, thicknessRate: number, breathEnergy: number = 0) {
    withRandom(this.rng, () => this.advance(dt, thicknessRate, breathEnergy));
  }

  private advance(dt: number, thicknessRate: number, breathEnergy: number) {
    const mode = this.growthMode;
    const rate = thicknessRate;

    this.time += dt;
    // No passive aging — seg.age is controlled exclusively by grow/shrink.
    // This lets it return cleanly to 0 (small initial radius) on full de-grow.

    if (breathEnergy > 0) {
      switch (mode) {
        case 'grow':
          this.applyGrowth(breathEnergy);
          break;
        case 'bloom':
          this.applyBloomGrowth(breathEnergy);
          break;
      }
    }

    const lerpFactor = 1 - Math.exp(-dt * 45);
    this.retroactiveReplay(lerpFactor);

    this.recalculateAll(rate);
    this.syncLeafPositions();

    // Per-frame orphaned leaf purge — catches any leaf whose branch was removed
    // between shrink() calls and this update tick.
    {
      const liveIds = new Set(this.branches.map(b => b.id));
      this.leaves = this.leaves.filter(l => liveIds.has(l.branchId));
    }

    this.updateLeaves(dt);
  }

  /** GROW: grow main branches with curvature + natural thickness increase */
  private applyGrowth(energy: number) {
    // Grow segments (elongation) — respect size cap
    for (const branch of this.branches) {
      if (!branch.active || branch.kind !== 'main') continue;
      branch.growAccum += energy * branch.speed;
      const growInterval = 0.25;
      while (branch.growAccum >= growInterval) {
        if (this.totalSegmentCount >= this.maxTotalSegments) {
          branch.growAccum = 0; // drain pending accumulation
          break;
        }
        branch.growAccum -= growInterval;
        this.growBranch(branch);
      }
    }
    this.autoSplit();

    // Gentle thickening via age only — branchBaseRadius stays fixed at birth value
    // so at age=0 the radius is always branchBaseRadius*taper*0.3 (small initial).
    for (const branch of this.branches) {
      for (const seg of branch.segments) {
        seg.age += energy * 0.18;
      }
    }
  }

  /** BLOOM: spawn lots of bloom branches at tips, much more exaggerated */

  private applyBloomGrowth(energy: number) {
    // Bloom mode: accumulate bloom level — controls flower count/extension at tips
    this.bloomLevel = Math.min(1, this.bloomLevel + energy * 0.06);
  }

  private growBranch(branch: Branch) {
    const lastSeg = branch.segments[branch.segments.length - 1];
    const gp = this.growthParams;
    const segIdx = branch.segments.length;
    const noiseScale = 0.4;
    const timeScale = 0.3;
    const nx = this.noise3(branch.noiseOffset.x + segIdx * 0.15, this.time * timeScale, branch.noiseOffset.z);
    const nz = this.noise3(branch.noiseOffset.y, this.time * timeScale, branch.noiseOffset.z + segIdx * 0.15);
    const wobbleScale = 0.1 + gp.wobble * 3.5;
    const wander = new THREE.Vector3(nx * branch.wobble * noiseScale * wobbleScale, 0, nz * branch.wobble * noiseScale * wobbleScale);
    const newDir = lastSeg.direction.clone().add(wander);
    // INVERTED: high gravity = drooping, low gravity = upright
    const gravityMinY = 0.95 - gp.gravity * 1.05;
    newDir.y = Math.max(newDir.y, gravityMinY);
    newDir.normalize();
    branch.direction.copy(newDir);
    const newPos = lastSeg.position.clone().addScaledVector(newDir, gp.stepSize);
    const taperHeight  = 0.04 + gp.taper * 0.10;  // kept in sync with recalculateAll
    const taperSeg     = 0.005 + gp.taper * 0.014;
    const heightTaper  = Math.max(0.015, 1.0 - newPos.y * taperHeight);
    const segTaper     = Math.max(0.015, 1.0 - segIdx * taperSeg);
    const newBaseRadius = branch.baseRadius * heightTaper * segTaper;
    branch.segments.push({
      position: newPos, radius: newBaseRadius * 0.3,
      baseRadius: newBaseRadius, initialRadius: newBaseRadius,
      age: 0, direction: newDir.clone(), segIndex: segIdx,
      branchBaseRadius: branch.baseRadius, creationTime: this.time,
    });
  }

  private splitBranch(branch: Branch) {
    const gp = this.growthParams;
    branch.active = false;
    const lastSegIdx = branch.segments.length - 1;
    const lastSeg = branch.segments[lastSegIdx];
    const parentRadius = lastSeg.baseRadius;
    const twist = random() * Math.PI * 2;
    const spreadRandom = random() * 0.2;
    const childDepth = branch.depth + 1;

    for (let i = 0; i < 2; i++) {
      const sign = i === 0 ? 1 : -1;
      const arbitrary = Math.abs(branch.direction.y) > 0.9
        ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const rotAxis = new THREE.Vector3().crossVectors(branch.direction, arbitrary).normalize();
      rotAxis.applyAxisAngle(branch.direction, twist);
      const baseSpread = 0.15 + gp.branchAngle * 0.7;
      const spreadAngle = baseSpread + spreadRandom;
      const newDir = branch.direction.clone().applyAxisAngle(rotAxis, sign * spreadAngle);
      // INVERTED gravity
      newDir.y = Math.max(newDir.y, 0.50 - gp.gravity * 0.45);
      newDir.normalize();
      const childRadius = parentRadius * 0.55;
      const spawnOffset = rotAxis.clone().multiplyScalar(sign * (parentRadius - childRadius) * 0.8);
      const spawnPos = lastSeg.position.clone().add(spawnOffset);
      this.branches.push({
        segments: [{
          position: spawnPos, radius: childRadius * 0.3,
          baseRadius: childRadius, initialRadius: childRadius,
          age: 0, direction: newDir.clone(), segIndex: 0,
          branchBaseRadius: childRadius, creationTime: this.time,
        }],
        direction: newDir, speed: 0.25 + random() * 0.3,
        wobble: 0.1 + random() * 0.4, active: true,
        baseRadius: childRadius,
        pointsPerRing: Math.max(4, Math.floor(branch.pointsPerRing * 0.85)),
        noiseOffset: new THREE.Vector3(random() * 1000, random() * 1000, random() * 1000),
        growAccum: 0, id: this.nextBranchId++,
        parentBranchId: branch.id, parentSegIdx: lastSegIdx,
        spawnType: 'split', splitSign: sign,
        twistAngle: twist, spreadRandom,
        depth: childDepth, maxSegments: this.randomMaxSegs(childDepth),
        kind: 'main',
        presence: 1,
      });
    }
  }

  private lateralFromBranch(branch: Branch) {
    const gp = this.growthParams;
    const lastSegIdx = branch.segments.length - 1;
    const lastSeg = branch.segments[lastSegIdx];
    const parentRadius = lastSeg.baseRadius;
    const twist = random() * Math.PI * 2;
    const spreadRandom = random() * 0.3;
    const childDepth = branch.depth + 1;

    const arbitrary = Math.abs(branch.direction.y) > 0.9
      ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const sideAxis = new THREE.Vector3().crossVectors(branch.direction, arbitrary).normalize();
    sideAxis.applyAxisAngle(branch.direction, twist);
    const lateralAngle = 0.5 + gp.branchAngle * 0.8 + spreadRandom;
    const newDir = branch.direction.clone().applyAxisAngle(sideAxis, lateralAngle);
    // INVERTED gravity
    newDir.y = Math.max(newDir.y, 0.35 - gp.gravity * 0.35);
    newDir.normalize();
    const childRadius = parentRadius * 0.4;
    const spawnPos = lastSeg.position.clone().addScaledVector(sideAxis, parentRadius);

    // Parent continues growing (reset its max segs)
    branch.maxSegments = branch.segments.length + this.randomMaxSegs(branch.depth);

    this.branches.push({
      segments: [{
        position: spawnPos, radius: childRadius * 0.3,
        baseRadius: childRadius, initialRadius: childRadius,
        age: 0, direction: newDir.clone(), segIndex: 0,
        branchBaseRadius: childRadius, creationTime: this.time,
      }],
      direction: newDir, speed: 0.2 + random() * 0.25,
      wobble: 0.15 + random() * 0.35, active: true,
      baseRadius: childRadius,
      pointsPerRing: Math.max(4, Math.floor(branch.pointsPerRing * 0.7)),
      noiseOffset: new THREE.Vector3(random() * 1000, random() * 1000, random() * 1000),
      growAccum: 0, id: this.nextBranchId++,
      parentBranchId: branch.id, parentSegIdx: lastSegIdx,
      spawnType: 'lateral', splitSign: 1,
      twistAngle: twist, spreadRandom,
      depth: childDepth, maxSegments: this.randomMaxSegs(childDepth),
      kind: 'main',
      presence: 1,
    });
  }

  private updateLeaves(dt: number) {
    if (this.leafDensity <= 0) {
      for (const leaf of this.leaves) leaf.targetScale = 0;
      this.leaves = this.leaves.filter(leaf => {
        leaf.age += dt;
        leaf.scale = THREE.MathUtils.lerp(leaf.scale, leaf.targetScale, dt * 3.0);
        return leaf.scale > 0.01;
      });
      return;
    }

    const branchMap = new Map<number, Branch>();
    for (const b of this.branches) branchMap.set(b.id, b);

    // Global bloom params
    // maxTipSegs=0 at bloomLevel=0 means NO foliage at all (bloom=0 → 0 leaves)
    // blEff: power curve so low-end bloom is much more gradual.
    // bl=0.05→blEff=0.011  bl=0.1→0.032  bl=0.3→0.164  bl=0.7→0.586  bl=1→1.0
    const bl    = this.bloomLevel;
    const blEff = Math.pow(bl, 1.5);

    // Spawn interval: denser at high bloom
    const baseInterval = Math.max(1, Math.round(
      (3 - this.leafDensity * 2) * (1 - blEff * 0.92)
    ));

    // Height-based bloom: compute max tip-Y across all branches so we can normalize
    let maxBranchY = 0.01;
    for (const b of this.branches) {
      if (b.segments.length > 0) {
        const tipY = b.segments[b.segments.length - 1].position.y;
        if (tipY > maxBranchY) maxBranchY = tipY;
      }
    }

    // Per-branch tipSegCount: PROPORTIONAL to that branch's own length × blEff × heightFactor.
    // This is the key to symmetric increase/decrease:
    //   - bloom ↑ → frac grows → more segments from tip become visible (smooth in)
    //   - bloom ↓ → frac shrinks → segments from base toward tip fade out (smooth out)
    // No global maxTipSegs constant that exceeds branch length and makes tc=totalSegs at any bloom.
    const branchTipCount = (branch: Branch): number => {
      if (blEff <= 0) return 0;
      const totalSegs = branch.segments.length;
      if (totalSegs < 2) return 0;
      const tipY = branch.segments[totalSegs - 1].position.y;
      const heightRatio = Math.max(0, tipY / maxBranchY);
      // pow(3): concentrates bloom in top canopy; bottom 40% of height gets <6%
      const heightFactor = Math.pow(heightRatio, 3);
      if (heightFactor < 0.005) return 0;
      // frac: at blEff=1 + top branch → 1.0 (all segs show). At blEff=0.3 → ~0.27.
      // ×1.8 so full coverage arrives around bloom=0.75 for top branches rather than bloom=1.
      const frac = Math.min(1, blEff * heightFactor * 1.8);
      return Math.round(totalSegs * frac);
    };

    const childMap = new Map<number, number[]>();
    for (const b of this.branches) {
      if (b.parentBranchId !== null) {
        const list = childMap.get(b.parentBranchId) || [];
        list.push(b.id);
        childMap.set(b.parentBranchId, list);
      }
    }

    const hasActiveDescendant = (branchId: number): boolean => {
      const branch = branchMap.get(branchId);
      if (!branch) return false;
      if (branch.active) return true;
      const children = childMap.get(branchId);
      // Terminal inactive branch: stopped at maxDepth with no children (not shrunk away).
      // Treat as "alive" so its leaves stay visible — they'll be removed when the branch
      // is explicitly deleted by _removeBranchSubtree during shrink.
      if (!children || children.length === 0) return branch.segments.length > 1;
      return children.some(cid => hasActiveDescendant(cid));
    };

    for (const leaf of this.leaves) {
      leaf.age += dt;
      const branch = branchMap.get(leaf.branchId);
      if (!branch) {
        leaf.targetScale = 0;
      } else {
        const tc = branchTipCount(branch);
        if (tc === 0) {
          // bloom=0: hide all foliage
          leaf.targetScale = 0;
        } else {
          const totalSegs = branch.segments.length;
          const tipStart = Math.max(0, totalSegs - tc);
          if (branch.active || hasActiveDescendant(leaf.branchId)) {
            leaf.targetScale = leaf.segIdx < tipStart ? 0 : 1;
          } else {
            leaf.targetScale = 0;
          }
        }
      }
      leaf.scale = THREE.MathUtils.lerp(leaf.scale, leaf.targetScale, dt * 3.0);
    }

    this.leaves = this.leaves.filter(l => !(l.targetScale === 0 && l.scale < 0.01));

    // ── Throttled spawn: every 0.15 s ────────────────────────────────────────
    this.leafSpawnAccum += dt;
    if (this.leafSpawnAccum < 0.15) return;
    this.leafSpawnAccum = 0;

    const existingLeafKeys = new Set<string>();
    for (const leaf of this.leaves) existingLeafKeys.add(`${leaf.branchId}:${leaf.segIdx}:${leaf.clusterIdx}`);

    // Bloom cluster: blEff (power curve) keeps low-end density gradual.
    // At bl=0.1 (blEff=0.032) cluster stays at 1; density visibly picks up mid-range.
    const bloomCluster  = this.foliageMode === 'flowers' ? 1 + Math.floor(blEff * 6) : 1;
    // Larger petals at high bloom (up to 2.5× at bloomLevel=1)
    const bloomSizeMult = 1 + blEff * 1.5;

    for (const branch of this.branches) {
      // ── Trunk (depth=0): allow bloom at the upper tip ────────────────────────
      // The height guard (segY / maxBranchY < 0.55) and branchTipCount's heightFactor
      // already ensure only the very top of the trunk gets flowers. Skip only if bloom is very low.
      if (branch.depth === 0 && blEff < 0.15) continue;

      // At low bloom: only active branches and inactive-terminal branches spawn foliage.
      // At high bloom (>0.5): open it up to ALL inactive branches — non-terminal
      // branches have many more segment positions, and without them the spawn map
      // fills up on the short terminal tips and nothing new appears past ~70%.
      const children = childMap.get(branch.id);
      const isTerminalInactive = !branch.active &&
        (!children || children.length === 0) &&
        branch.segments.length > 1;
      const isHighBloomInactive = !branch.active &&
        this.bloomLevel > 0.5 &&
        branch.segments.length > 1;
      // Trunk tip exception: allow bloom at trunk top once blEff is meaningful
      const isTrunkTipBloom = branch.depth === 0 && blEff >= 0.15;
      if (!branch.active && !isTerminalInactive && !isHighBloomInactive && !isTrunkTipBloom) continue;
      const totalSegs = branch.segments.length;
      if (totalSegs < 4) continue;
      const tc = branchTipCount(branch);
      if (tc === 0) continue; // bloom=0: no spawn
      const tipStart = Math.max(2, totalSegs - tc);
      for (let si = tipStart; si < totalSegs; si += baseInterval) {
        // ── Per-segment height guard ──────────────────────────────────────────
        // branchTipCount checks only the tip Y. For long branches the counted-back
        // range can include segments well below the visual canopy floor. Skip any
        // segment whose own Y falls in the lower 55% of the tree.
        const segY = branch.segments[si].position.y;
        // Trunk uses a higher threshold so bloom only appears near the very top
        const heightFloor = branch.depth === 0 ? 0.72 : 0.55;
        if (segY / maxBranchY < heightFloor) continue;

        for (let ci = 0; ci < bloomCluster; ci++) {
          const key = `${branch.id}:${si}:${ci}`;
          if (existingLeafKeys.has(key)) continue;
          // Fully random twist per (si, ci) — not deterministic per cluster index.
          // If we used (ci / bloomCluster)*2π, all flowers at every segment would face
          // the same evenly-spaced angles, producing a perfect line along the branch.
          const twistSeed = random() * Math.PI * 2;
          if (this.foliageMode === 'flowers') {
            this.leaves.push(makeFlower(branch.id, si, branch.segments[si], ci, twistSeed, bloomSizeMult, this.bloomLevel));
          } else if (this.foliageMode === 'fruits') {
            this.leaves.push(makeFruit(branch.id, si, branch.segments[si], bloomSizeMult));
          } else {
            this.leaves.push(makeLeaf(branch.id, si, branch.segments[si], this.leafShape));
          }
        }
      }
    }
  }

  /**
   * Retroactively replay all segment positions using the CURRENT wobble setting.
   * Runs every frame, lerping smoothly so the tree reshapes gradually.
   */
  private retroactiveReplay(lerpFactor: number) {
    const gp = this.growthParams;
    const branchMap = new Map<number, Branch>();
    for (const b of this.branches) branchMap.set(b.id, b);

    // Topological order: parents before children
    const sorted = this.branches.slice().sort((a, b) => a.depth - b.depth);
    const tDir = new THREE.Vector3();
    const tPos = new THREE.Vector3();

    for (const branch of sorted) {
      if (branch.segments.length === 0) continue;

      // Reconnect child root to moving parent segment
      if (branch.parentBranchId !== null) {
        this.computeChildRoot(branch, branchMap, gp);
      }

      let prevPos = branch.segments[0].position;
      let prevDir = branch.segments[0].direction;

      for (let i = 1; i < branch.segments.length; i++) {
        const seg = branch.segments[i];
        const si = seg.segIndex;
        const noiseScale = 0.4;
        const timeScale = 0.3;
        const nx = this.noise3(
          branch.noiseOffset.x + si * 0.15,
          seg.creationTime * timeScale,
          branch.noiseOffset.z
        );
        const nz = this.noise3(
          branch.noiseOffset.y,
          seg.creationTime * timeScale,
          branch.noiseOffset.z + si * 0.15
        );
        const wobbleScale = 0.1 + gp.wobble * 1.4;

        // Target direction: wobble curvature
        tDir.copy(prevDir).add(
          _v1.set(
            nx * branch.wobble * noiseScale * wobbleScale,
            0,
            nz * branch.wobble * noiseScale * wobbleScale
          )
        );

        // Gravity: bias Y continuously — INVERTED: high gravity = drooping
        const gravBias = -(gp.gravity - 0.5) * 0.20;
        tDir.y += gravBias;
        // INVERTED: low gravity = upright (minY high), high gravity = droop (minY can be negative)
        const minY = 0.75 - gp.gravity * 0.80;
        tDir.y = Math.max(tDir.y, minY);
        tDir.normalize();

        // Target position
        tPos.copy(prevPos).addScaledVector(tDir, gp.stepSize);

        // Smooth lerp toward target
        seg.direction.lerp(tDir, lerpFactor).normalize();
        seg.position.lerp(tPos, lerpFactor);

        prevPos = seg.position;
        prevDir = seg.direction;
      }
    }
  }

  // The point builders draw the engine's own tree, or the one passed in (the
  // same tree earlier in its growth: rewind.ts).
  getStemPoints(branches: readonly Branch[] = this.branches): Float32Array {
    const allPoints: number[] = [];
    const _up    = new THREE.Vector3();
    const _perp1 = new THREE.Vector3();
    const _perp2 = new THREE.Vector3();
    const _ref   = new THREE.Vector3();
    const _midPos = new THREE.Vector3();
    const _midDir = new THREE.Vector3();

    // Inner helper: push one full ring + optional center point
    const pushRing = (
      px: number, py: number, pz: number,
      r: number,
      dx: number, dy: number, dz: number,
    ) => {
      _up.set(dx, dy, dz).normalize();
      if (Math.abs(_up.x) < 0.9) { _ref.set(1, 0, 0); } else { _ref.set(0, 0, 1); }
      _perp1.crossVectors(_up, _ref).normalize();
      _perp2.crossVectors(_up, _perp1).normalize();
      const ringCount = Math.max(8, Math.round(r * 200));
      for (let i = 0; i < ringCount; i++) {
        const angle = (i / ringCount) * Math.PI * 2;
        const cosA = Math.cos(angle) * r;
        const sinA = Math.sin(angle) * r;
        allPoints.push(
          px + cosA * _perp1.x + sinA * _perp2.x,
          py + cosA * _perp1.y + sinA * _perp2.y,
          pz + cosA * _perp1.z + sinA * _perp2.z,
        );
      }
      if (r > 0.04) allPoints.push(px, py, pz);
    };

    for (const branch of branches) {
      const pres = branch.presence;
      if (pres < 0.01) continue;
      const segs = branch.segments;

      for (let si = 0; si < segs.length; si++) {
        const seg = segs[si];
        const r = seg.radius * pres;
        if (r < 0.005) continue;

        // ── Main ring at the segment's own position ──────────────────────
        pushRing(
          seg.position.x, seg.position.y, seg.position.z,
          r,
          seg.direction.x, seg.direction.y, seg.direction.z,
        );

        // ── One interpolated mid-ring between this segment and the next ──
        // Doubles the visual ring density along every branch so trunks and
        // ramifications look dense and well-defined without changing the
        // underlying growth structure.
        if (si < segs.length - 1) {
          const next  = segs[si + 1];
          const rNext = next.radius * pres;
          _midPos.lerpVectors(seg.position, next.position, 0.5);
          _midDir.lerpVectors(seg.direction, next.direction, 0.5);
          const rMid = (r + rNext) * 0.5;
          if (rMid >= 0.005) {
            pushRing(
              _midPos.x, _midPos.y, _midPos.z,
              rMid,
              _midDir.x, _midDir.y, _midDir.z,
            );
          }
        }
      }
    }
    return new Float32Array(allPoints);
  }

  getLeafPetiolePoints(branches: readonly Branch[] = this.branches, leaves: readonly Leaf[] = this.leaves): Float32Array {
    const allPoints: number[] = [];
    const presMap = new Map<number, number>();
    for (const b of branches) presMap.set(b.id, b.presence);

    for (const leaf of leaves) {
      const pres = presMap.get(leaf.branchId) ?? 0;  // 0 = branch gone → skip render
      const s = leaf.scale * pres;
      if (s < 0.01) continue;
      const fx = leaf.position.x, fy = leaf.position.y, fz = leaf.position.z;
      for (let i = 0; i < leaf.petioleCount; i++) {
        const p = leaf.points[i];
        allPoints.push(fx + p.x * s, fy + p.y * s, fz + p.z * s);
      }
    }
    return new Float32Array(allPoints);
  }

  getLeafBladePoints(branches: readonly Branch[] = this.branches, leaves: readonly Leaf[] = this.leaves): Float32Array {
    const allPoints: number[] = [];
    const presMap = new Map<number, number>();
    for (const b of branches) presMap.set(b.id, b.presence);

    for (const leaf of leaves) {
      const pres = presMap.get(leaf.branchId) ?? 0;  // 0 = branch gone → skip render
      const s = leaf.scale * pres;
      if (s < 0.01) continue;
      const fx = leaf.position.x, fy = leaf.position.y, fz = leaf.position.z;
      const start = leaf.petioleCount + leaf.centerCount;
      for (let i = start; i < leaf.points.length; i++) {
        const p = leaf.points[i];
        allPoints.push(fx + p.x * s, fy + p.y * s, fz + p.z * s);
      }
    }
    return new Float32Array(allPoints);
  }

  getFlowerCenterPoints(branches: readonly Branch[] = this.branches, leaves: readonly Leaf[] = this.leaves): Float32Array {
    const allPoints: number[] = [];
    const presMap = new Map<number, number>();
    for (const b of branches) presMap.set(b.id, b.presence);

    for (const leaf of leaves) {
      const pres = presMap.get(leaf.branchId) ?? 0;  // 0 = branch gone → skip render
      const s = leaf.scale * pres;
      if (s < 0.01 || leaf.centerCount === 0) continue;
      const fx = leaf.position.x, fy = leaf.position.y, fz = leaf.position.z;
      for (let i = leaf.petioleCount; i < leaf.petioleCount + leaf.centerCount; i++) {
        const p = leaf.points[i];
        allPoints.push(fx + p.x * s, fy + p.y * s, fz + p.z * s);
      }
    }
    return new Float32Array(allPoints);
  }

  /** Get the maximum Y coordinate across all segments (for dynamic camera zoom) */
  getMaxHeight(): number {
    let maxY = 0;
    for (const branch of this.branches) {
      for (const seg of branch.segments) {
        if (seg.position.y > maxY) maxY = seg.position.y;
      }
    }
    return maxY;
  }
}
