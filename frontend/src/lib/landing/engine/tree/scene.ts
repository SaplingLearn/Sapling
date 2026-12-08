/*
 * The landing hero's background: the 3D procedural tree from
 * github.com/cjxsez/3d_procedural_tree, as its App renders it — the Olive
 * species, growing on its own, then blooming, then a cinematic glide into a
 * slow turntable the visitor can drag. Ported from that repo's
 * src/app/components/tree-scene.tsx and App.tsx; the numbers are theirs.
 *
 * What differs, and why:
 * - The scene has no background of its own. The renderer is transparent and
 *   the fog fades to the landing page's ground colour, so the hero keeps the
 *   page's colours around the tree.
 * - Vertical wheel and vertical swipes scroll the page (the original swallowed
 *   every wheel event and every touch). A horizontal wheel or drag still
 *   orbits the tree.
 * - No sound, and none of the original's hand-tracking or hold-to-grow
 *   controls: on the original page nothing drives those without input, so
 *   what is left is exactly what plays on its own.
 * - Growth waits for start(): the page calls it once its intro overlay
 *   clears, so the visitor sees the tree from its first segment.
 * - The picture is fitted into the room the page leaves it (frame,
 *   viewFit.ts), so the copy never sits over the tree. The 3D framing is
 *   unchanged; only the window onto it moves and scales, and the points are
 *   sized with it, so a smaller picture is the same picture.
 * - The curl (the wobble ramp) runs through the end of the growth rather
 *   than after the bloom, so the tree is never larger than it ends; see
 *   autoGrow. The finished tree is the same.
 * - The dots the hero had before the tree float in the tree's world, in the
 *   space the tree and the page's copy leave empty (floatingDots.ts).
 * - The loop stops while the hero is off screen.
 * - `prefers-reduced-motion` and Playwright builds (IS_TEST_MODE) get one
 *   still frame of the finished tree: the growth is simulated off screen at
 *   the original's own maximum step, then drawn once from the final framing.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { IS_TEST_MODE } from '@/lib/testMode';
import { TreeEngine } from './engine';
import { createFloatingDots, MAX_ZONES, type ClearZone } from './floatingDots';
import { HERB_COLOR, createGroundFlora, type MakeMaterial } from './groundFlora';
import { generateHerbPoints, generateTerrainFlowers, generateTerrainPoints } from './groundData';
import { OLIVE, TREE_SETTINGS } from './species';
import { footprintCentre } from './footprint';
import { createViewFit, growthClock, type TreeFrame } from './viewFit';

/** The landing page's ground (#F2F4F0, the hero's own fade colour). */
const FOG_COLOR = '#F2F4F0';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// Shared pace for every auto-driven ramp (grow → bloom → wobble).
const BASE_GROW = 10;
/** How much faster than the original the opening runs: the growth, the
 *  camera following the tree, and the glide into the turntable (the leaves
 *  have a tempo of their own, below). Asked for by the owner (the original took about thirteen
 *  seconds to reach the turntable; this takes about nine: 1.3 read as too
 *  slow, 1.6 and then 1.45 as too fast). The turntable has its own pace
 *  (CINE_SPIN_SECS). */
const TEMPO = 1.4;
const PARAM_PACE = 0.45 * TEMPO;
/** The leaves come out nearer the original's pace than the rest does: at the
 *  full tempo they read as popping in all at once (owner). */
const LEAF_TEMPO = 1.15;
const BLOOM_PACE = 0.45 * LEAF_TEMPO;
/** Where the wobble ramp ends (a control position, 0–1), and the point on
 *  the growth clock where it starts; it ends with the growth. At that point
 *  the straight tree is about as large as the curled one will be. */
const WOBBLE_END = 0.8;
const CURL_FROM = 0.7;

// Cinematic camera move on growth completion.
const CINE_DUR        = 3.0 / TEMPO;
const CINE_TARGET_POL = THREE.MathUtils.degToRad(80);
const CINE_TARGET_RAD = 8;
/** Seconds for one full turn of the settled turntable. The original's 30
 *  read as too fast once the tree had grown (owner, 2026-12-06). */
const CINE_SPIN_SECS  = 60;
const CINE_SPIN_SPEED = 60 / CINE_SPIN_SECS;
const IDLE_SPIN_SPEED = 0.4;
const CINE_SPIN_RAMP  = 3.5 / TEMPO;
const CINE_SPIN_BLEND = 0.55;

/** How far the floating dots keep from the tree and from the page's copy, as
 *  fractions of the view, and how far below the trunk's foot the tree's
 *  clear zone runs (over the plants round it). */
const TREE_CLEARANCE = 0.022;
const TREE_SKIRT = 0.03;
const COPY_CLEARANCE = 0.006;

/** How closely the orbit's axis follows the middle of the growing tree's
 *  footprint, seconds (at the original's pace): slow enough that the picture
 *  never steps sideways when a branch sets out, quick enough to have arrived
 *  when the tree has. */
const AXIS_TIME = 0.6;

/** The largest frame step the original allows (its dt clamp). */
const MAX_DT = 0.1;
/** Simulated seconds the still frame may take to finish growing. */
const STILL_SIM_LIMIT_S = 240;

export interface TreeScene {
  /** Starts the growth. Until then the scene shows bare ground, so a tree
   *  mounted behind the intro overlay still grows from nothing in view. */
  start(): void;
  /** Fits the tree into this room of the container; null = original framing. */
  frame(frame: TreeFrame | null): void;
  dispose(): void;
}

function createCircleTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    // Solid white disc: fragments outside it have alpha 0 and are discarded by
    // the materials' alphaTest, so no square shows around a point.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// Applies height-scaled oscillation + camera-inertia displacement to a point
// array. Returns a new Float32Array so the engine's data is never mutated.
function applySway(src: Float32Array, t: number, inertiaX: number, inertiaZ: number, scale = 1.0): Float32Array {
  if (src.length === 0) return src;
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    // Height factor — nothing below y=0.3, grows linearly above
    const hf = Math.max(0, y - 0.3) * 0.014 * scale;
    const sx = Math.sin(t * 0.72 + y * 2.4 + x * 0.85) * hf;
    const sy = Math.cos(t * 1.15 + x * 1.2  + z * 0.8)  * hf * 0.22; // subtle vertical bob
    const sz = Math.cos(t * 0.88 + y * 1.9  + z * 0.65) * hf;
    // Inertia: higher points trail more when camera moves
    const iy = Math.max(0, y) * 0.07;
    out[i]     = x + sx + inertiaX * iy;
    out[i + 1] = y + sy;
    out[i + 2] = z + sz + inertiaZ * iy;
  }
  return out;
}

function setPositions(g: THREE.BufferGeometry, pts: Float32Array) {
  g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  if (pts.length) g.computeBoundingSphere();
}

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    // No WebGL (old device, blocked context): the hero keeps its plain ground.
    return null;
  }
}

export interface TreeSceneOptions {
  /** The colour behind the tree, which its distance fades to. The landing
   *  page's ground when left out. */
  fog?: string;
}

/** Mounts the tree into `container` (which it fills). It grows on start(). */
export function mountTreeScene(container: HTMLElement, options: TreeSceneOptions = {}): TreeScene {
  const renderer = createRenderer();
  if (!renderer) return { start() {}, frame() {}, dispose() {} };

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(options.fog ?? FOG_COLOR, 8, 18);

  const w = container.clientWidth, h = container.clientHeight;
  const camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.01, 200);
  camera.position.set(0, 3.5, 10);

  // The container's size, kept here so the loop never reads layout.
  let vw = w, vh = h;

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  renderer.sortObjects = true;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 5, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.minDistance = 2;
  controls.maxDistance = 22;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.4;
  controls.enableZoom = false;
  controls.enableRotate = true;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.82;
  controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
  controls.update();
  // OrbitControls claims every touch (touch-action: none). On a page that
  // scrolls, a vertical swipe must scroll it; a sideways drag still orbits.
  renderer.domElement.style.touchAction = 'pan-y';

  const circleTex = createCircleTexture();
  const t = TREE_SETTINGS;

  const engine = new TreeEngine();
  engine.leafDensity  = t.leafDensity;
  engine.growthParams = { ...t.growthParams };
  engine.naturalness  = t.naturalness;
  engine.splitLevel   = OLIVE.defaultSplit;
  engine.foliageMode  = OLIVE.foliageMode;
  engine.leafShape    = OLIVE.leafShape;
  engine.growthMode   = 'grow';
  const fit = createViewFit(camera, engine, TEMPO);

  const ranges = { wobble: OLIVE.wobbleRange, bloom: OLIVE.bloomRange };
  // Control positions 0–1 within the species' ranges.
  const paramT = {
    wobble: (engine.growthParams.wobble - ranges.wobble[0]) / (ranges.wobble[1] - ranges.wobble[0]),
    bloom: 0,
  };
  const wobbleStart = paramT.wobble;

  // Perspective-attenuated (world-space size, shrinks with distance)
  const mkMat: MakeMaterial = (color, size, opacity, depthWrite = false) =>
    new THREE.PointsMaterial({
      color: new THREE.Color(color), size, map: circleTex,
      transparent: true, opacity, depthWrite, alphaTest: 0.5, depthTest: true,
      sizeAttenuation: true, blending: THREE.NormalBlending,
    });
  // Fixed screen-space size (pixels) — same size at any camera distance
  const mkMatFlat: MakeMaterial = (color, sizePx, opacity, depthWrite = false) =>
    new THREE.PointsMaterial({
      color: new THREE.Color(color), size: sizePx, map: circleTex,
      transparent: true, opacity, depthWrite, alphaTest: 0.5, depthTest: true,
      sizeAttenuation: false, blending: THREE.NormalBlending,
    });

  const ps = t.pointSize;
  // Trunk and branches write depth; foliage layers blend on top.
  const stemMat    = mkMat(OLIVE.stemColor, ps,       t.stemOpacity, true);
  const petioleMat = mkMat(OLIVE.stemColor, ps * 0.8, t.stemOpacity, true);
  const leafMat    = mkMat(OLIVE.leafColor, ps * 1.3, t.leafOpacity, false);
  const centerMat  = mkMat(OLIVE.flowerCenterColor, ps * 1.1, t.leafOpacity, false);
  const terrainMat = mkMatFlat(OLIVE.terrainGrassColor, 3.0, t.terrainOpacity, true);
  const herbMat    = mkMatFlat(HERB_COLOR, 2.5, 0.45, true);
  const tFlowerMat  = mkMatFlat(OLIVE.terrainFlowerColors[0], 2.0, 1, false);
  const tFlowerMat2 = mkMatFlat(OLIVE.terrainFlowerColors[1], 1.8, 1, false);
  const materials = [stemMat, petioleMat, leafMat, centerMat, terrainMat, herbMat, tFlowerMat, tFlowerMat2];

  const geoms: THREE.BufferGeometry[] = [];
  const addPoints = (mat: THREE.PointsMaterial, order: number, pts?: Float32Array) => {
    const g = new THREE.BufferGeometry();
    if (pts) g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    const p = new THREE.Points(g, mat);
    p.renderOrder = order;
    scene.add(p);
    geoms.push(g);
    return g;
  };
  const stemGeom    = addPoints(stemMat, 10);
  const petioleGeom = addPoints(petioleMat, 11);
  const leafGeom    = addPoints(leafMat, 20);
  const centerGeom  = addPoints(centerMat, 21);
  addPoints(terrainMat, 0, generateTerrainPoints(t.terrainDensity));
  addPoints(herbMat, 1, generateHerbPoints());
  addPoints(tFlowerMat, 2, generateTerrainFlowers());
  addPoints(tFlowerMat2, 3, generateTerrainFlowers());

  const flora = createGroundFlora(scene, mkMat, mkMatFlat, ps, {
    leaf: OLIVE.leafColor, flowerCenter: OLIVE.flowerCenterColor,
  });

  let smoothedCamDist = 9;
  let cinePhase = 0;   // 0 = growing, 1 = gliding to the final angle, 2 = settled
  let cineT = 0;
  let spinRamp = 0;
  let cineStartPol = 0;
  let cineStartRad = 0;

  // Particle sway state: only the azimuth's change drives the leaves.
  let swayTime = 0;
  let inertiaX = 0;
  let inertiaZ = 0;
  let prevCamAngle = Math.atan2(camera.position.x, camera.position.z);

  const spin = (dt: number) => {
    const glideU = cinePhase === 1 ? Math.min(1, cineT / CINE_DUR) : 0;
    const blending = cinePhase === 1 && glideU > CINE_SPIN_BLEND;
    if (cinePhase === 1 && !blending) {
      controls.autoRotate = false;
    } else if (cinePhase === 2 || blending) {
      controls.autoRotate = true;
      spinRamp = Math.min(1, spinRamp + dt / CINE_SPIN_RAMP);
      // smootherstep: the spin picks up with no acceleration step
      const u = spinRamp;
      controls.autoRotateSpeed = CINE_SPIN_SPEED * (u * u * u * (u * (6 * u - 15) + 10));
    } else {
      controls.autoRotate = true;
      controls.autoRotateSpeed += (IDLE_SPIN_SPEED - controls.autoRotateSpeed) * Math.min(1, 2 * dt);
    }
  };

  const trackInertia = (dt: number) => {
    swayTime += dt;
    const curAngle = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    let dAngle = curAngle - prevCamAngle;
    if (dAngle >  Math.PI) dAngle -= 2 * Math.PI;
    if (dAngle < -Math.PI) dAngle += 2 * Math.PI;
    prevCamAngle = curAngle;
    const angVel = dAngle / Math.max(dt, 0.001);
    inertiaX = inertiaX * 0.82 + (-Math.sin(curAngle)) * angVel * 0.03;
    inertiaZ = inertiaZ * 0.82 + ( Math.cos(curAngle)) * angVel * 0.03;
  };

  // Auto-grow: drive grow to 100%; bloom starts at 50%; then a little wobble.
  const autoGrow = (dt: number): number => {
    let energy = 0;
    if (engine.sizeFill < 1.0) energy += PARAM_PACE * dt * BASE_GROW * t.growSpeed;
    if (engine.sizeFill >= 0.5 && paramT.bloom < 1.0) {
      paramT.bloom = Math.min(1, paramT.bloom + BLOOM_PACE * dt);
      engine.bloomLevel = Math.max(0, Math.min(ranges.bloom[1], paramT.bloom * ranges.bloom[1]));
    }
    // The curl (the wobble ramp). The original runs it last, once the tree
    // has grown and bloomed — which leaves the tree straight, and about half
    // again as large as it ends, for two seconds before it curls. In a frame
    // with a fixed room that forces the camera far out and then back in. So
    // here the same ramp, to the same value, runs through the last stretch
    // of the growth instead: the tree only ever grows toward its final size.
    const curl = Math.min(1, Math.max(0, (growthClock(engine.sizeFill) - CURL_FROM) / (1 - CURL_FROM)));
    const wobble = wobbleStart + (WOBBLE_END - wobbleStart) * curl;
    if (wobble > paramT.wobble) {
      paramT.wobble = wobble;
      engine.growthParams.wobble = ranges.wobble[0] + paramT.wobble * (ranges.wobble[1] - ranges.wobble[0]);
    }
    return energy;
  };

  const frameCamera = (dt: number) => {
    const treeHeight = engine.getMaxHeight();
    const currentMaxDist = Math.min(5 + Math.max(0, treeHeight - 0.5) * 0.55, 13);
    const targetY = treeHeight > 0.5 ? treeHeight * 0.65 + 0.8 : 1.2;

    if (cinePhase === 0 && engine.sizeFill >= 1.0 && paramT.bloom >= 0.98) {
      const sph0 = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      cineStartPol = sph0.phi;
      cineStartRad = sph0.radius;
      cinePhase = 1;
      cineT = 0;
    }

    if (cinePhase === 1) {
      cineT += dt;
      const u = Math.min(1, cineT / CINE_DUR);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * u);   // easeInOutSine
      const pol = cineStartPol + (CINE_TARGET_POL - cineStartPol) * e;
      const rad = cineStartRad + (CINE_TARGET_RAD - cineStartRad) * e;
      // The live azimuth: during the blend the turntable is already moving it.
      const curTheta = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)).theta;
      camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(rad, pol, curTheta)));
      smoothedCamDist = rad;
      if (u >= 1) {
        cinePhase = 2;
        smoothedCamDist = CINE_TARGET_RAD;
        // Turntable is live: pin the elevation so a drag only orbits sideways.
        controls.minPolarAngle = CINE_TARGET_POL;
        controls.maxPolarAngle = CINE_TARGET_POL;
      }
    } else if (cinePhase === 0) {
      smoothedCamDist += (currentMaxDist - smoothedCamDist) * dt * 0.62 * TEMPO;
      smoothedCamDist = Math.min(smoothedCamDist, 13);
      const camDir = camera.position.clone().sub(controls.target).normalize();
      camera.position.copy(controls.target).addScaledVector(camDir, smoothedCamDist);
    }
    controls.target.y += (targetY - controls.target.y) * Math.min(1, dt * 0.7 * TEMPO);
  };

  /** The tree is finished: grown, curled and in full leaf (the three ramps
   *  have run out). */
  const finished = () => engine.sizeFill >= 1 && paramT.wobble >= WOBBLE_END && paramT.bloom >= 1;

  // The camera orbits the middle of the tree's footprint, not its trunk
  // (footprint.ts): the look-at point and the camera move sideways together,
  // so the view itself never turns.
  const centre = { x: 0, z: 0 };
  let axisSpeedX = 0, axisSpeedZ = 0;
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
    const [nx, sx] = ease(controls.target.x, centre.x, axisSpeedX);
    const [nz, sz] = ease(controls.target.z, centre.z, axisSpeedZ);
    axisSpeedX = sx;
    axisSpeedZ = sz;
    camera.position.x += nx - controls.target.x;
    camera.position.z += nz - controls.target.z;
    controls.target.x = nx;
    controls.target.z = nz;
    fit.setAxis(nx, nz);
  };

  /** One frame of the original's loop, minus the GPU upload and draw. */
  const step = (dt: number) => {
    spin(dt);
    trackInertia(dt);
    engine.update(dt, OLIVE.defaultThickness, autoGrow(dt));
    flora.update(dt, engine.bloomLevel, engine.sizeFill, engine.foliageMode);
    followFootprint(dt);
    frameCamera(dt);
    controls.update(dt);
    fit.update(vw, vh, dt, finished());
  };

  // Point sizes follow the fit (its `dots`): three.js sizes points from the
  // canvas, not from the view offset, so without this a smaller picture keeps
  // full-size dots and reads denser than the original. They follow the scale
  // the grown tree is drawn at, not the zoom: the close view of the sapling
  // would otherwise draw its trunk as a stack of big discs that shrink as the
  // camera pulls back.
  const sized: Array<[THREE.PointsMaterial, number]> = [];
  scene.traverse(o => {
    if (o instanceof THREE.Points && o.material instanceof THREE.PointsMaterial) sized.push([o.material, o.material.size]);
  });

  // The floating dots, and what they keep clear of: the tree (padded, with a
  // skirt for the plants at its foot) and the page's copy.
  const dots = createFloatingDots(scene);
  let copyBoxes: NonNullable<TreeFrame['clear']> = [];
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const clearZones = (): ClearZone[] => {
    const zones: ClearZone[] = [];
    const tree = fit.tree;
    if (tree) {
      zones.push({
        cx: tree.cx,
        cy: tree.cy + TREE_SKIRT / 2,
        rx: tree.rx + TREE_CLEARANCE,
        ry: tree.ry + TREE_CLEARANCE + TREE_SKIRT / 2,
      });
    }
    for (const b of copyBoxes) {
      zones.push({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: b.w / 2 + COPY_CLEARANCE, ry: b.h / 2 + COPY_CLEARANCE });
    }
    return zones.slice(0, MAX_ZONES);
  };
  let drawnScale = 1;
  const sizePoints = () => {
    if (Math.abs(fit.dots - drawnScale) < 0.004) return;
    drawnScale = fit.dots;
    for (const [mat, base] of sized) mat.size = base * drawnScale;
  };

  const draw = () => {
    sizePoints();
    dots.update(swayTime, (vh * renderer.getPixelRatio() * fit.scale) / (2 * tanHalf), clearZones());
    setPositions(stemGeom, engine.getStemPoints());
    setPositions(petioleGeom, applySway(engine.getLeafPetiolePoints(), swayTime, inertiaX * 0.5, inertiaZ * 0.5, 0.7));
    setPositions(leafGeom, applySway(engine.getLeafBladePoints(), swayTime, inertiaX, inertiaZ, 1.0));
    setPositions(centerGeom, applySway(engine.getFlowerCenterPoints(), swayTime, inertiaX, inertiaZ, 1.0));
    renderer.render(scene, camera);
  };

  // Horizontal wheel orbits the tree; vertical wheel is left to the page.
  const handleWheel = (e: WheelEvent) => {
    if (!(Math.abs(e.deltaX) > Math.abs(e.deltaY) * 2.5 && Math.abs(e.deltaX) > 10)) return;
    e.preventDefault();
    const offset = camera.position.clone().sub(controls.target);
    offset.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -e.deltaX * 0.004));
    camera.position.copy(controls.target).add(offset);
  };
  container.addEventListener('wheel', handleWheel, { passive: false });

  const reduceMotion = window.matchMedia(REDUCED_MOTION_QUERY);
  const still = () => IS_TEST_MODE || reduceMotion.matches;
  let visible = true;
  let started = false;
  let animId = 0;
  let lastTime = performance.now();

  const animate = () => {
    animId = requestAnimationFrame(animate);
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, MAX_DT);
    lastTime = now;
    step(dt);
    draw();
  };

  // The still frame: grow, bloom and settle off screen, then draw once.
  let stillDone = false;
  const renderStill = () => {
    if (!stillDone) {
      for (let s = 0; s < STILL_SIM_LIMIT_S / MAX_DT && !(cinePhase === 2 && paramT.wobble >= WOBBLE_END); s++) step(MAX_DT);
      stillDone = true;
    }
    fit.update(vw, vh, null, finished());
    draw();
  };

  const run = () => {
    cancelAnimationFrame(animId);
    animId = 0;
    if (still()) { renderStill(); return; }
    if (!started) { fit.update(vw, vh, null, finished()); draw(); return; }
    if (!visible) return;
    lastTime = performance.now();
    animate();
  };

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  io.observe(container);
  reduceMotion.addEventListener('change', run);

  const ro = new ResizeObserver(() => {
    const rw = container.clientWidth, rh = container.clientHeight;
    if (!rw || !rh) return;
    vw = rw; vh = rh;
    renderer.setSize(rw, rh);
    // A running zoom keeps its place and its speed across a resize (a zero
    // step: only the limit is re-applied); a still picture is re-fitted.
    fit.update(vw, vh, still() || !started ? null : 0, finished());
    if (still() || !started) draw();
  });
  ro.observe(container);

  run();

  return {
    frame(frame) {
      fit.setFrame(frame);
      copyBoxes = frame?.clear ?? [];
      if (still() || !started) {
        fit.update(vw, vh, null, finished());
        draw();
      }
    },
    start() {
      if (started) return;
      started = true;
      run();
    },
    dispose() {
      cancelAnimationFrame(animId);
      io.disconnect();
      ro.disconnect();
      reduceMotion.removeEventListener('change', run);
      container.removeEventListener('wheel', handleWheel);
      controls.dispose();
      flora.dispose();
      dots.dispose();
      circleTex.dispose();
      materials.forEach(m => m.dispose());
      geoms.forEach(g => g.dispose());
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
