/*
 * Ported verbatim from github.com/cjxsez/3d_procedural_tree
 * (src/app/components/tree-engine.ts). random() is the testMode
 * `random()` seam: the same values in production, a seeded sequence in
 * Playwright builds, so the hero renders the same tree every run.
 */
import * as THREE from 'three';
import { random } from '@/lib/testMode';
import type { Leaf, LeafShape, Segment } from './types';

export function makeLeaf(branchId: number, segIdx: number, seg: Segment, shape: LeafShape): Leaf {
  const up = seg.direction.clone().normalize();
  const arbitrary = Math.abs(up.y) > 0.9
    ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const perp1 = new THREE.Vector3().crossVectors(up, arbitrary).normalize();
  const perp2 = new THREE.Vector3().crossVectors(up, perp1).normalize();

  const twist = random() * Math.PI * 2;
  const outDir = perp1.clone().multiplyScalar(Math.cos(twist))
    .add(perp2.clone().multiplyScalar(Math.sin(twist))).normalize();
  const sideDir = new THREE.Vector3().crossVectors(up, outDir).normalize();

  const r = seg.radius;
  const allPoints: THREE.Vector3[] = [];

  const petioleSteps = 3 + Math.floor(random() * 3);
  const petioleLen = 0.02 + random() * 0.03;

  for (let i = 0; i <= petioleSteps; i++) {
    const t = i / petioleSteps;
    const dist = r + t * petioleLen;
    const droopY = -t * t * 0.003;
    const liftY  = t * 0.002;
    allPoints.push(new THREE.Vector3(
      outDir.x * dist + up.x * (droopY + liftY),
      outDir.y * dist + up.y * (droopY + liftY),
      outDir.z * dist + up.z * (droopY + liftY),
    ));
  }
  const petioleCount = allPoints.length;

  const bladeOriginDist = r + petioleLen;
  const bOx = outDir.x * bladeOriginDist;
  const bOy = outDir.y * bladeOriginDist;
  const bOz = outDir.z * bladeOriginDist;

  if (shape === 'palmate') {
    // ── Palmate / maple: 5 lobes fanning from the base ──────────────────
    const lobeBaseLen = 0.048 + random() * 0.032;
    const lobeSpread  = 0.58; // ~33° between adjacent lobes
    for (let l = 0; l < 5; l++) {
      const lobeAngle   = (l - 2) * lobeSpread;
      const dist2Center = Math.abs(l - 2);
      const lobeLen  = lobeBaseLen * (1.0 - dist2Center * 0.22);
      const lobeWidth = lobeLen * 0.38;
      // Rotate outDir by lobeAngle around up-axis
      const lobeDir = new THREE.Vector3(
        outDir.x * Math.cos(lobeAngle) + sideDir.x * Math.sin(lobeAngle),
        outDir.y * Math.cos(lobeAngle) + sideDir.y * Math.sin(lobeAngle),
        outDir.z * Math.cos(lobeAngle) + sideDir.z * Math.sin(lobeAngle),
      ).normalize();
      const lobeSide = new THREE.Vector3().crossVectors(up, lobeDir).normalize();
      const lobePts = 6 + Math.floor(random() * 3);
      for (let i = 0; i < lobePts; i++) {
        const a = (i / lobePts) * Math.PI * 2;
        const along = (lobeLen * 0.5) + Math.cos(a) * (lobeLen * 0.5);
        const across = Math.sin(a) * (lobeWidth * 0.5);
        allPoints.push(new THREE.Vector3(
          bOx + lobeDir.x * along + lobeSide.x * across,
          bOy + lobeDir.y * along + lobeSide.y * across,
          bOz + lobeDir.z * along + lobeSide.z * across,
        ));
      }
      for (let i = 0; i < 3; i++) {
        const along = random() * lobeLen;
        const across = (random() - 0.5) * lobeWidth * 0.6;
        allPoints.push(new THREE.Vector3(
          bOx + lobeDir.x * along + lobeSide.x * across,
          bOy + lobeDir.y * along + lobeSide.y * across,
          bOz + lobeDir.z * along + lobeSide.z * across,
        ));
      }
    }
    // Central midrib
    for (let i = 0; i < 3; i++) {
      const t2 = i / 2;
      allPoints.push(new THREE.Vector3(
        bOx + outDir.x * t2 * lobeBaseLen * 0.45,
        bOy + outDir.y * t2 * lobeBaseLen * 0.45,
        bOz + outDir.z * t2 * lobeBaseLen * 0.45,
      ));
    }
  } else {
    // ── Ellipse-based shapes: oval / needle / round / elongated ──────────
    let leafLen: number, leafWidth: number;
    if (shape === 'needle') {
      leafLen   = 0.10 + random() * 0.07;
      leafWidth = leafLen * 0.09;
    } else if (shape === 'round') {
      leafLen   = 0.055 + random() * 0.03;
      leafWidth = leafLen * (0.88 + random() * 0.10);
    } else if (shape === 'elongated') {
      leafLen   = 0.075 + random() * 0.055;
      leafWidth = leafLen * 0.18;
    } else {
      // 'oval' — default
      leafLen   = 0.04 + random() * 0.04;
      leafWidth = leafLen * (0.45 + random() * 0.3);
    }

    const addBlade = (along: number, across: number, thick: number) => {
      allPoints.push(new THREE.Vector3(
        bOx + outDir.x * along + sideDir.x * across + up.x * thick,
        bOy + outDir.y * along + sideDir.y * across + up.y * thick,
        bOz + outDir.z * along + sideDir.z * across + up.z * thick,
      ));
    };

    const perimeterPts = shape === 'needle' ? 6
      : (shape === 'round' ? 18 : 12) + Math.floor(random() * 4);
    for (let i = 0; i < perimeterPts; i++) {
      const t = i / perimeterPts;
      const angle = t * Math.PI * 2;
      const along = (leafLen * 0.5) + Math.cos(angle) * (leafLen * 0.5);
      const across = Math.sin(angle) * (leafWidth * 0.5);
      addBlade(along, across, (random() - 0.5) * 0.004);
    }
    const fillPts = shape === 'needle' ? 2 : 6 + Math.floor(random() * 4);
    for (let i = 0; i < fillPts; i++) {
      const angle = random() * Math.PI * 2;
      const rFrac = Math.sqrt(random());
      const along = (leafLen * 0.5) + Math.cos(angle) * (leafLen * 0.5) * rFrac;
      const across = Math.sin(angle) * (leafWidth * 0.5) * rFrac;
      addBlade(along, across, (random() - 0.5) * 0.003);
    }
    for (let i = 0; i < 3; i++) addBlade((i + 1) / 4 * leafLen, 0, 0);
    addBlade(0, 0, 0);
    addBlade(leafLen, 0, 0);
  }

  return {
    position: seg.position.clone(),
    points: allPoints,
    petioleCount,
    centerCount: 0,
    scale: 0,
    targetScale: 1,
    age: 0,
    branchId,
    segIdx,
    clusterIdx: 0,
  };
}

/** Fruit cluster: dense sphere (flowerCenterColor) + calyx leaves (leafColor) */
export function makeFruit(branchId: number, segIdx: number, seg: Segment, sizeMult: number): Leaf {
  const up = seg.direction.clone().normalize();
  const arbitrary = Math.abs(up.y) > 0.9
    ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const perp1 = new THREE.Vector3().crossVectors(up, arbitrary).normalize();
  const perp2 = new THREE.Vector3().crossVectors(up, perp1).normalize();

  const twist  = random() * Math.PI * 2;
  const outDir = perp1.clone().multiplyScalar(Math.cos(twist))
    .add(perp2.clone().multiplyScalar(Math.sin(twist))).normalize();

  const r = seg.radius;
  const allPoints: THREE.Vector3[] = [];

  // Fruit stalk (petiole)
  const stemClear  = Math.max(seg.baseRadius, r) * 1.6;
  const petioleLen = 0.018 + random() * 0.022;
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const d = r + stemClear + t * petioleLen;
    allPoints.push(new THREE.Vector3(outDir.x * d, outDir.y * d, outDir.z * d));
  }
  const petioleCount = allPoints.length;

  // Fruit body — dense sphere (centerCount → flowerCenterColor)
  const fruitDist = r + stemClear + petioleLen;
  const fOx = outDir.x * fruitDist;
  const fOy = outDir.y * fruitDist;
  const fOz = outDir.z * fruitDist;
  const fruitR = (0.016 + random() * 0.012) * Math.min(sizeMult, 1.6);
  const fruitPts = 18 + Math.floor(random() * 8);
  for (let i = 0; i < fruitPts; i++) {
    const theta = random() * Math.PI * 2;
    const phi   = Math.acos(2 * random() - 1);
    const rr    = fruitR * (0.65 + random() * 0.35);
    allPoints.push(new THREE.Vector3(
      fOx + Math.sin(phi) * Math.cos(theta) * rr,
      fOy + Math.sin(phi) * Math.sin(theta) * rr,
      fOz + Math.cos(phi) * rr,
    ));
  }
  const centerCount = fruitPts;

  // Calyx — small leaf points around base (leafColor = green)
  const calyxPts = 5 + Math.floor(random() * 3);
  for (let i = 0; i < calyxPts; i++) {
    const a  = (i / calyxPts) * Math.PI * 2;
    const cr = fruitR * (0.7 + random() * 0.5);
    allPoints.push(new THREE.Vector3(
      fOx + perp1.x * Math.cos(a) * cr + perp2.x * Math.sin(a) * cr,
      fOy + perp1.y * Math.cos(a) * cr + perp2.y * Math.sin(a) * cr,
      fOz + perp1.z * Math.cos(a) * cr + perp2.z * Math.sin(a) * cr,
    ));
  }

  return {
    position: seg.position.clone(),
    points: allPoints,
    petioleCount,
    centerCount,
    scale: 0,
    targetScale: 1,
    age: 0,
    branchId,
    segIdx,
    clusterIdx: 0,
  };
}

export function makeFlower(branchId: number, segIdx: number, seg: Segment, clusterIdx: number, twistSeed: number, sizeMult: number, bloomLevel: number): Leaf {
  const up = seg.direction.clone().normalize();
  const arbitrary = Math.abs(up.y) > 0.9
    ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const perp1 = new THREE.Vector3().crossVectors(up, arbitrary).normalize();
  const perp2 = new THREE.Vector3().crossVectors(up, perp1).normalize();

  // twistSeed is now fully random per flower (passed from spawn loop).
  // Add a small extra jitter so cluster members at the same si differ slightly.
  const twist = twistSeed + random() * Math.PI * 0.3;
  const outDir = perp1.clone().multiplyScalar(Math.cos(twist))
    .add(perp2.clone().multiplyScalar(Math.sin(twist))).normalize();

  // Random upward tilt: flowers don't all face purely horizontal — they tilt
  // slightly up or down, breaking the "row of badges along a stick" look.
  const tiltAngle = (random() - 0.3) * 0.6; // bias slightly upward
  const tiltAxis = new THREE.Vector3().crossVectors(outDir, up).normalize();
  const tiltedOut = outDir.clone().applyAxisAngle(tiltAxis, tiltAngle).normalize();

  // Small random radial offset on the anchor position so flowers at adjacent
  // segments don't all sit exactly on the branch centerline.
  const radialJitter = (random() - 0.5) * seg.radius * 1.2;
  const jitterDir = perp1.clone()
    .multiplyScalar(Math.cos(twist + Math.PI * 0.5))
    .add(perp2.clone().multiplyScalar(Math.sin(twist + Math.PI * 0.5)));
  const spawnPos = seg.position.clone()
    .addScaledVector(jitterDir, radialJitter)
    .addScaledVector(up, (random() - 0.5) * 0.01);

  const r = seg.radius;
  const allPoints: THREE.Vector3[] = [];

  // Short petiole — follows tiltedOut direction instead of flat outDir
  // stemClearance + petioleLen both grow with bloomLevel:
  //   bloom=0 → clearance=1.5×, petiole=0.04–0.08
  //   bloom=1 → clearance=4.0×, petiole=0.14–0.18
  const bl = bloomLevel;
  const stemClearance = Math.max(seg.baseRadius, r) * (1.5 + bl * 2.5);
  const petioleSteps = 2;
  const petioleLen = (0.04 + bl * 0.10) + random() * 0.04;
  for (let i = 0; i <= petioleSteps; i++) {
    const t = i / petioleSteps;
    const dist = r + stemClearance + t * petioleLen;
    allPoints.push(new THREE.Vector3(
      tiltedOut.x * dist, tiltedOut.y * dist, tiltedOut.z * dist,
    ));
  }
  const petioleCount = allPoints.length;

  // Flower center = first blade points (will be colored differently)
  const flowerOriginDist = r + stemClearance + petioleLen;
  const fOx = tiltedOut.x * flowerOriginDist;
  const fOy = tiltedOut.y * flowerOriginDist;
  const fOz = tiltedOut.z * flowerOriginDist;

  const addPt = (dx: number, dy: number, dz: number) => {
    allPoints.push(new THREE.Vector3(fOx + dx, fOy + dy, fOz + dz));
  };

  // Center cluster (5-8 points) — these get flowerCenterColor
  const centerPts = 5 + Math.floor(random() * 4);
  const centerRadius = (0.006 + random() * 0.004) * sizeMult;
  for (let i = 0; i < centerPts; i++) {
    const a = random() * Math.PI * 2;
    const rr = Math.sqrt(random()) * centerRadius;
    const thick = (random() - 0.5) * 0.003;
    addPt(
      perp1.x * Math.cos(a) * rr + perp2.x * Math.sin(a) * rr + up.x * thick,
      perp1.y * Math.cos(a) * rr + perp2.y * Math.sin(a) * rr + up.y * thick,
      perp1.z * Math.cos(a) * rr + perp2.z * Math.sin(a) * rr + up.z * thick,
    );
  }
  const centerCount = centerPts;

  // Petals: count and size both grow with bloomLevel
  //   bloom=0 → 4–6 petals, normal size
  //   bloom=1 → 8–12 petals, up to 1.8× longer
  const petalCount = 4 + Math.floor(random() * 3) + Math.floor(bl * 5);
  const petalLen = (0.02 + bl * 0.016) + random() * 0.025;
  const petalWidth = petalLen * (0.5 + random() * 0.3);
  const petalTwist = random() * Math.PI * 2;

  // Build a local frame perpendicular to tiltedOut for petal layout
  const pFrameX = new THREE.Vector3().crossVectors(tiltedOut, up).normalize();
  const pFrameY = new THREE.Vector3().crossVectors(tiltedOut, pFrameX).normalize();

  for (let p = 0; p < petalCount; p++) {
    const petalAngle = petalTwist + (p / petalCount) * Math.PI * 2;
    const pDir = pFrameX.clone().multiplyScalar(Math.cos(petalAngle))
      .add(pFrameY.clone().multiplyScalar(Math.sin(petalAngle))).normalize();
    const pSide = new THREE.Vector3().crossVectors(tiltedOut, pDir).normalize();

    // Petal outline
    const petalPts = 8 + Math.floor(random() * 3);
    for (let i = 0; i < petalPts; i++) {
      const t = i / petalPts;
      const angle = t * Math.PI * 2;
      const along = (petalLen * 0.5) + Math.cos(angle) * (petalLen * 0.5);
      const across = Math.sin(angle) * (petalWidth * 0.4);
      const thick = (random() - 0.5) * 0.003;
      addPt(
        pDir.x * along + pSide.x * across + tiltedOut.x * thick,
        pDir.y * along + pSide.y * across + tiltedOut.y * thick,
        pDir.z * along + pSide.z * across + tiltedOut.z * thick,
      );
    }
    // Fill interior
    for (let i = 0; i < 3; i++) {
      const along = random() * petalLen;
      const across = (random() - 0.5) * petalWidth * 0.3;
      addPt(
        pDir.x * along + pSide.x * across,
        pDir.y * along + pSide.y * across,
        pDir.z * along + pSide.z * across,
      );
    }
  }

  return {
    position: spawnPos,  // uses jittered anchor, not seg.position
    points: allPoints,
    petioleCount,
    centerCount,
    scale: 0,
    targetScale: 1,
    age: 0,
    branchId,
    segIdx,
    clusterIdx,
  };
}
