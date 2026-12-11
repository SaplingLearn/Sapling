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
 * - The tree grows on a fixed step from a seed of its own (growth.ts), and
 *   the same tree is grown ahead, unseen, before it starts: the zoom knows
 *   the framing it will end on, so it pulls back once, smoothly, and lands
 *   there, the same way on every visit and at any frame rate. The camera's
 *   own moves are cameraRig.ts's.
 * - The curl (the wobble ramp) runs through the end of the growth rather
 *   than after the bloom, so the tree is never larger than it ends; see
 *   autoGrow. The finished tree is the same.
 * - The dots the hero had before the tree float in the tree's world, in the
 *   space the tree and the page's copy leave empty (floatingDots.ts).
 * - The loop stops while the hero is off screen.
 * - The page plays the hero out in place before it scrolls away (`depart`,
 *   departure.ts): the tree moves to the middle of the window, then grows
 *   backwards into the ground (rewind.ts), the meadow's plants after it,
 *   and the bare ground fades into the page.
 * - `prefers-reduced-motion` and Playwright builds (IS_TEST_MODE) get one
 *   still frame of the finished tree: the growth is simulated off screen at
 *   the original's own maximum step, then drawn once from the final framing.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { IS_TEST_MODE } from '@/lib/testMode';
import { CINE_TARGET_POL, START_POSITION, START_TARGET, createCameraRig } from './cameraRig';
import { createFloatingDots, MAX_ZONES, type ClearZone } from './floatingDots';
import { HERB_COLOR, createGroundFlora, type MakeMaterial } from './groundFlora';
import { generateHerbPoints, generateTerrainFlowers, generateTerrainPoints } from './groundData';
import { TEMPO, createGrowth } from './growth';
import { growPlan } from './plan';
import { newSeed } from './rng';
import { OLIVE, TREE_SETTINGS } from './species';
import { createViewFit, type TreeFrame } from './viewFit';
import { centredView, departureAt } from './departure';
import { rewind } from './rewind';

/** The landing page's ground (#F2F4F0, the hero's own fade colour). */
const FOG_COLOR = '#F2F4F0';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
/** Milliseconds of the tree grown ahead per turn of the page's main thread. */
const AHEAD_TURN_MS = 8;

// The turntable after the glide (the glide itself: cameraRig.ts).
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


/** How closely the running scene follows the scroll, seconds (an
 *  exponential's time constant): a few frames, enough to smooth the
 *  scroll's whole-pixel steps, too few to feel behind. */
const SCROLL_EASE = 0.09;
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
  /** How far through the hero's pinned scroll the page is (departure.ts):
   *  0 is the hero as it stands. */
  depart(p: number): void;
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
  if (!renderer) return { start() {}, frame() {}, depart() {}, dispose() {} };

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(options.fog ?? FOG_COLOR, 8, 18);

  const w = container.clientWidth, h = container.clientHeight;
  const camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.01, 200);
  camera.position.copy(START_POSITION);

  // The container's size, kept here so the loop never reads layout.
  let vw = w, vh = h;

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  renderer.sortObjects = true;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(START_TARGET);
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

  // The visitor's tree, and the same tree grown ahead (plan.ts).
  const seed = newSeed();
  const growth = createGrowth(seed);
  const engine = growth.engine;
  const fit = createViewFit(camera, engine, TEMPO);
  const rig = createCameraRig(camera, controls.target, engine, (x, z) => fit.setAxis(x, z), () => {
    // Turntable is live: pin the elevation so a drag only orbits sideways.
    controls.minPolarAngle = CINE_TARGET_POL;
    controls.maxPolarAngle = CINE_TARGET_POL;
  });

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

  // The departure (departure.ts): where the page's scroll has it (`aimed`),
  // and where the running scene shows it (`shown`), a few frames behind.
  // The scroll arrives in whole pixels, one to three a frame, and now and
  // then a frame late; followed exactly, every such step jolted the camera.
  let aimed = 0;
  let shown = 0;
  let dep = departureAt(0);
  const showDeparture = (p: number) => {
    shown = p;
    dep = departureAt(p);
  };
  const followScroll = (dt: number) => {
    if (shown === aimed) return;
    const gap = aimed - shown;
    showDeparture(Math.abs(gap) < 1e-4 ? aimed : shown + gap * (1 - Math.exp(-dt / SCROLL_EASE)));
  };
  /** The fit, then the departure's move to the middle and its closing in. */
  const fitView = (dt: number | null) => {
    fit.update(vw, vh, dt, growth.time);
    // Towards where the grown tree stands, never the tree as it is this
    // frame: a growing tree's outline jumps as branches set out and swings
    // as it turns, and a pan that followed it shook.
    const home = fit.home, view = camera.view;
    if (!home || !view?.enabled || dep.centre === 0) return;
    const next = centredView(view, vw, vh, home.cx, home.cy, dep.centre);
    camera.setViewOffset(next.fullWidth, next.fullHeight, next.offsetX, next.offsetY, vw, vh);
    camera.updateProjectionMatrix();
  };

  let spinRamp = 0;

  // Particle sway state: only the azimuth's change drives the leaves.
  let swayTime = 0;
  let inertiaX = 0;
  let inertiaZ = 0;
  let prevCamAngle = Math.atan2(camera.position.x, camera.position.z);

  const spin = (dt: number) => {
    const blending = rig.phase === 1 && rig.glide > CINE_SPIN_BLEND;
    if (rig.phase === 1 && !blending) {
      controls.autoRotate = false;
    } else if (rig.phase === 2 || blending) {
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

  /** One frame of the original's loop, minus the GPU upload and draw. */
  const step = (dt: number) => {
    followScroll(dt);
    spin(dt);
    trackInertia(dt);
    // The growth waits while the reader has the tree ungrowing (they may
    // scroll on long before it is grown): one tree, standing still, goes
    // back into the ground, and grows on from there if they scroll back.
    if (dep.rewind === 0) growth.advance(dt);
    // The meadow's plants grow with the tree, and go back into the ground
    // after it (departure.ts).
    const fill = engine.sizeFill * (1 - dep.meadow);
    flora.update(dt, engine.bloomLevel, fill, engine.foliageMode);
    rig.update(dt, growth.grown);
    controls.update(dt);
    fitView(dt);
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
    // The tree's zone moves to the middle with it and closes down onto its
    // foot as it ungrows, so the dots drift into the space it leaves.
    const whole = 1 - dep.rewind;
    if (tree && whole > 0) {
      zones.push({
        cx: tree.cx + (0.5 - tree.cx) * dep.centre,
        cy: tree.cy + (0.5 - tree.cy) * dep.centre + tree.ry * (1 - whole) + (TREE_SKIRT / 2) * whole,
        rx: (tree.rx + TREE_CLEARANCE) * whole,
        ry: (tree.ry + TREE_CLEARANCE + TREE_SKIRT / 2) * whole,
      });
    }
    // The copy's boxes let the dots in as the copy fades.
    const copyLeft = 1 - dep.copy;
    if (copyLeft > 0) {
      for (const b of copyBoxes) {
        zones.push({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: (b.w / 2 + COPY_CLEARANCE) * copyLeft, ry: (b.h / 2 + COPY_CLEARANCE) * copyLeft });
      }
    }
    return zones.slice(0, MAX_ZONES);
  };
  let drawnScale = 1;
  const sizePoints = () => {
    if (Math.abs(fit.dots - drawnScale) < 0.004) return;
    drawnScale = fit.dots;
    for (const [mat, base] of sized) mat.size = base * drawnScale;
  };

  // The ground (every point layer but the tree's, the meadow's plants
  // included: they have gone back into it by then) fades into the page at
  // the end of the departure. A point's disc keeps its edge: the alpha test
  // drops with the opacity, never to 0 (which would rebuild the shader).
  const treeMats = new Set<THREE.Material>([stemMat, petioleMat, leafMat, centerMat]);
  const ground: Array<{ mat: THREE.PointsMaterial; base: number; obj: THREE.Points }> = [];
  scene.traverse(o => {
    if (o instanceof THREE.Points && o.material instanceof THREE.PointsMaterial && !treeMats.has(o.material)) {
      ground.push({ mat: o.material, base: o.material.opacity, obj: o });
    }
  });
  let fadedAt = -1;
  const fadeGround = () => {
    if (dep.ground === fadedAt) return;
    fadedAt = dep.ground;
    const left = 1 - dep.ground;
    for (const { mat, base, obj } of ground) {
      mat.opacity = base * left;
      mat.alphaTest = 0.5 * Math.max(left, 0.002);
      obj.visible = left > 0.002;
    }
  };

  const draw = () => {
    sizePoints();
    fadeGround();
    dots.update(swayTime, (vh * renderer.getPixelRatio() * fit.scale) / (2 * tanHalf), clearZones());
    // The tree, or, as it ungrows, the tree as it was earlier in its growth
    // (rewind.ts).
    const { branches, leaves } = dep.rewind > 0
      ? rewind(engine, 1 - dep.rewind, OLIVE.defaultThickness)
      : engine;
    setPositions(stemGeom, engine.getStemPoints(branches));
    setPositions(petioleGeom, applySway(engine.getLeafPetiolePoints(branches, leaves), swayTime, inertiaX * 0.5, inertiaZ * 0.5, 0.7));
    setPositions(leafGeom, applySway(engine.getLeafBladePoints(branches, leaves), swayTime, inertiaX, inertiaZ, 1.0));
    setPositions(centerGeom, applySway(engine.getFlowerCenterPoints(branches, leaves), swayTime, inertiaX, inertiaZ, 1.0));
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
      for (let s = 0; s < STILL_SIM_LIMIT_S / MAX_DT && !(rig.phase === 2 && growth.finished); s++) step(MAX_DT);
      stillDone = true;
    }
    fitView(null);
    draw();
  };
  /** A still picture of the scene as it stands (before the growth starts). */
  const drawStill = () => {
    fitView(null);
    draw();
  };

  // Nothing is drawn until the tree grown ahead has told the fit the zoom's
  // move (about a tenth of a second of work, under the page's intro), done
  // in turns of AHEAD_TURN_MS so the page never stalls.
  let planned = false;
  let aheadTimer = 0;
  const ahead = growPlan(seed, camera);
  const growAheadSlice = () => {
    aheadTimer = 0;
    const until = performance.now() + AHEAD_TURN_MS;
    for (;;) {
      const next = ahead.next();
      if (next.done) {
        fit.setPlan(next.value);
        planned = true;
        run();
        return;
      }
      if (performance.now() >= until) break;
    }
    aheadTimer = window.setTimeout(growAheadSlice, 0);
  };

  const run = () => {
    cancelAnimationFrame(animId);
    animId = 0;
    if (!planned) return;
    if (still()) { renderStill(); return; }
    if (!started) { drawStill(); return; }
    if (!visible) return;
    lastTime = performance.now();
    // Back on screen: from where the scroll is now, not where it was.
    showDeparture(aimed);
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
    if (!planned) return;
    fitView(still() || !started ? null : 0);
    if (still() || !started) draw();
  });
  ro.observe(container);

  growAheadSlice();

  return {
    frame(frame) {
      fit.setFrame(frame);
      copyBoxes = frame?.clear ?? [];
      if (planned && (still() || !started)) drawStill();
    },
    depart(p) {
      if (p === aimed) return;
      aimed = p;
      // A running scene follows it frame by frame; a still picture is drawn
      // again where it is.
      if (animId) return;
      showDeparture(p);
      if (planned && (still() || !started)) {
        if (still()) renderStill(); else drawStill();
      }
    },
    start() {
      if (started) return;
      started = true;
      run();
    },
    dispose() {
      cancelAnimationFrame(animId);
      clearTimeout(aheadTimer);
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
