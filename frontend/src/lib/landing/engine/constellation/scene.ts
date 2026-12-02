/*
 * The constellation: a course's concepts as points in space, for the landing
 * page's scroll act. A hundred points that start as strangers scattered
 * through the frame, gather into three courses as lines join them, take
 * their mastery colours, and then hold still to be turned by hand. It is the
 * page's earlier node scene (the same four screens, the same colours, a ring
 * round each named concept and its name beside it), redrawn in the hero's
 * own material: three.js points and hairlines, with real depth. It draws the
 * sample semester the live graph below it draws (lib/landing/sampleCourse).
 *
 * The page drives it with two numbers: how far the stage has entered the
 * window, and how far through the pinned scroll the reader is. A sideways
 * drag turns it. Everything else (the slow turn, the lean toward the
 * pointer, the bob) is ambient. Under reduced motion, or in a test build, it
 * is one still frame.
 */
import * as THREE from 'three';
import { XTIER } from '@/lib/landing/course';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { IS_TEST_MODE } from '@/lib/testMode';

/** Where each course gathers, world units, left to right. */
const CENTRES: [number, number, number][] = [[-3.7, 0.45, 0.2], [0.1, -0.55, 0.9], [3.75, 0.6, -0.5]];
/** Unnamed concepts round each course: with the named ones, about a hundred. */
const EXTRAS_PER_COURSE = 26;
/** Concepts that carry their name (and a ring) once the colours are in. */
const NAMED = new Set(['Recursion', 'Sorting', 'Hashing', 'Graphs', 'Vectors', 'Eigenvalues', 'Probability', 'Sampling']);

/** How much wider than its disc a named concept's sprite is, for its ring. */
const RING_SPREAD = 1.9;
const NEUTRAL = '#A6AA9F';
const LINK = '#8F9488';
const FOV = 38;
const CAMERA_Z = 12.5;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

interface Star {
  home: THREE.Vector3;
  from: THREE.Vector3;
  size: number;
  color: string;
  seed: number;
  course: number;
  label?: string;
  hub?: boolean;
}

/** The same layout on every load: a small seeded generator. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The landing's own mastery colours, as its node scene has always had them. */
const TIER_COLOR: Record<string, string> = XTIER;

function build() {
  const rand = seeded(11);
  const stars: Star[] = [];
  const links: { a: number; b: number; strength: number }[] = [];
  const indexOf = new Map<string, number>();
  const onShell = (centre: [number, number, number], near: number, far: number) => {
    const u = rand() * 2 - 1, phi = rand() * Math.PI * 2, r = near + rand() * (far - near);
    const flat = Math.sqrt(1 - u * u);
    return new THREE.Vector3(centre[0] + r * flat * Math.cos(phi), centre[1] + r * u * 0.82, centre[2] + r * flat * Math.sin(phi) * 0.75);
  };
  const scattered = () => new THREE.Vector3((rand() * 2 - 1) * 7.4, (rand() * 2 - 1) * 3.7, (rand() * 2 - 1) * 3.2);
  const tiers = ['mastered', 'mastered', 'mastered', 'learning', 'learning', 'struggling', 'unexplored'];

  const courses = [...new Set(SAMPLE_GRAPH.nodes.map((n) => n.course_id))];
  courses.forEach((courseId, c) => {
    const centre = CENTRES[c % CENTRES.length];
    const members: number[] = [];
    for (const node of SAMPLE_GRAPH.nodes.filter((n) => n.course_id === courseId)) {
      indexOf.set(node.id, stars.length);
      if (node.is_subject_root) {
        stars.push({ home: new THREE.Vector3(...centre), from: scattered(), size: 0.36, color: node.color, seed: rand(), course: c, hub: true, label: node.name.split(' - ')[0] });
        continue;
      }
      members.push(stars.length);
      stars.push({
        home: onShell(centre, 1.1, 2.0), from: scattered(), size: 0.15 + node.mastery_score * 0.1,
        color: TIER_COLOR[node.mastery_tier], seed: rand(), course: c, label: NAMED.has(node.name) ? node.name : undefined,
      });
    }
    for (let i = 0; i < EXTRAS_PER_COURSE; i++) {
      const at = stars.length;
      stars.push({ home: onShell(centre, 1.5, 3.1), from: scattered(), size: 0.06 + rand() * 0.06, color: TIER_COLOR[tiers[Math.floor(rand() * tiers.length)]], seed: rand(), course: c });
      // Each joins the nearest concept of its course, some a second one.
      const byDistance = [...members].sort((p, q) => stars[p].home.distanceTo(stars[at].home) - stars[q].home.distanceTo(stars[at].home));
      links.push({ a: at, b: byDistance[0], strength: 0.42 });
      if (rand() < 0.3) links.push({ a: at, b: byDistance[1], strength: 0.3 });
      members.push(at);
    }
  });
  for (const edge of SAMPLE_GRAPH.edges) {
    const a = indexOf.get(edge.source), b = indexOf.get(edge.target);
    if (a === undefined || b === undefined) continue;
    links.push({ a, b, strength: edge.relationship_type === 'prerequisite' ? 0.8 : 0.34 });
  }
  return { stars, links };
}

const { stars: STARS, links: LINKS } = build();

/** The stars that carry a name, in the order the page renders their labels. */
export const CONSTELLATION_LABELS = STARS.filter((s) => s.label).map((s) => ({ text: s.label as string, hub: Boolean(s.hub) }));

/** A hex colour as the three numbers the screen shows (these shaders write
 *  straight to the canvas; see tree/floatingDots.ts). */
function screenRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const SHARED = /* glsl */ `
  uniform float uGather;
  uniform float uTime;
  float ease(float t) { return t * t * (3.0 - 2.0 * t); }
  float ramp(float value, float offset, float span) { return ease(clamp((value - offset) / span, 0.0, 1.0)); }
  // From a stranger's place to its place in the course, with a slow bob.
  vec3 placed(vec3 from, vec3 home, float seed) {
    vec3 p = mix(from, home, ramp(uGather, seed * 0.35, 0.65));
    p.y += sin(uTime * 0.5 + seed * 40.0) * 0.05;
    return p;
  }
  float haze(float depth) { return 1.0 - smoothstep(14.0, 22.0, depth); }
`;

const STAR_VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  attribute float aWave;
  attribute float aRing;
  uniform float uAppear;
  uniform float uColor;
  uniform float uPixels;
  uniform vec3 uNeutral;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRinged;
  varying float vRing;
  ${SHARED}
  void main() {
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = projectionMatrix * mv;
    float depth = -mv.z;
    float shown = ramp(uAppear, aSeed * 0.6, 0.4);
    float gathered = ramp(uGather, aSeed * 0.35, 0.65);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    vColor = mix(uNeutral, aColor, coloured);
    // A named concept's sprite is larger than its disc: the ring's room.
    vRinged = aRing;
    vRing = aRing * coloured;
    // A stranger is a small point; it comes up to its size as it finds its
    // course.
    float grown = (0.5 + 0.5 * shown) * mix(0.5, 1.0, gathered);
    gl_PointSize = max(2.0, aSize * grown * (1.0 + aRing * ${(RING_SPREAD - 1).toFixed(2)}) * uPixels / depth);
    vAlpha = shown * haze(depth) * mix(0.62, 1.0, coloured);
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRinged;
  varying float vRing;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    // The disc fills the sprite, or its middle where a ring will stand.
    float edge = mix(0.5, ${(0.5 / RING_SPREAD).toFixed(4)}, step(0.5, vRinged));
    float disc = 1.0 - smoothstep(edge - 0.035, edge, d);
    float ring = vRing * 0.45 * smoothstep(0.43, 0.455, d) * (1.0 - smoothstep(0.475, 0.5, d));
    float a = vAlpha * max(disc, ring);
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

const LINK_VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aColor;
  attribute float aSeed;
  attribute float aOrder;
  attribute float aStrength;
  attribute float aWave;
  uniform float uLinks;
  uniform float uColor;
  uniform vec3 uNeutral;
  varying vec3 vColor;
  varying float vAlpha;
  ${SHARED}
  void main() {
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = projectionMatrix * mv;
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    vColor = mix(uNeutral, aColor, coloured * 0.8);
    vAlpha = aStrength * ramp(uLinks, aOrder * 0.7, 0.3) * haze(-mv.z) * mix(0.7, 1.0, coloured);
  }
`;

const LINK_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.004) discard;
    gl_FragColor = vec4(vColor, vAlpha);
  }
`;

export interface Constellation {
  /** `enter`: how far the stage has come into the window, 0..1. `through`:
   *  how far through the pinned scroll the reader is, 0..1. */
  set(enter: number, through: number): void;
  dispose(): void;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
}

/**
 * Mounts the constellation into `container` (which it fills). `labels` are
 * the page's own elements for CONSTELLATION_LABELS, in that order: the scene
 * only moves them and sets how visible they are.
 */
export function mountConstellation(container: HTMLElement, labels: readonly (HTMLElement | null)[]): Constellation {
  const renderer = createRenderer();
  if (!renderer) return { set() {}, dispose() {} };
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.style.display = 'block';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.set(0, 0, CAMERA_Z);
  // `rig` fits the picture to the window (a tall window stands the three
  // courses one above another); `turn` is the slow motion inside it.
  const rig = new THREE.Group();
  const turn = new THREE.Group();
  rig.add(turn);
  scene.add(rig);

  const count = STARS.length;
  const spread = STARS.reduce((m, s) => Math.max(m, Math.abs(s.home.x)), 1);
  const wave = (s: Star) => (s.home.x / spread + 1) / 2;
  const fill = (width: number, read: (s: Star) => number[]) => {
    const out = new Float32Array(count * width);
    STARS.forEach((s, i) => out.set(read(s), i * width));
    return out;
  };
  const starGeom = new THREE.BufferGeometry();
  starGeom.setAttribute('position', new THREE.BufferAttribute(fill(3, (s) => s.home.toArray()), 3));
  starGeom.setAttribute('aFrom', new THREE.BufferAttribute(fill(3, (s) => s.from.toArray()), 3));
  starGeom.setAttribute('aColor', new THREE.BufferAttribute(fill(3, (s) => screenRgb(s.color)), 3));
  starGeom.setAttribute('aSize', new THREE.BufferAttribute(fill(1, (s) => [s.size]), 1));
  starGeom.setAttribute('aSeed', new THREE.BufferAttribute(fill(1, (s) => [s.seed]), 1));
  starGeom.setAttribute('aWave', new THREE.BufferAttribute(fill(1, (s) => [wave(s)]), 1));
  starGeom.setAttribute('aRing', new THREE.BufferAttribute(fill(1, (s) => [s.label ? 1 : 0]), 1));

  const ends = LINKS.flatMap((l) => [STARS[l.a], STARS[l.b]]);
  const perEnd = (width: number, read: (s: Star, link: number) => number[]) => {
    const out = new Float32Array(ends.length * width);
    ends.forEach((s, i) => out.set(read(s, i >> 1), i * width));
    return out;
  };
  const order = seeded(5);
  const linkOrder = LINKS.map(() => order());
  const linkGeom = new THREE.BufferGeometry();
  linkGeom.setAttribute('position', new THREE.BufferAttribute(perEnd(3, (s) => s.home.toArray()), 3));
  linkGeom.setAttribute('aFrom', new THREE.BufferAttribute(perEnd(3, (s) => s.from.toArray()), 3));
  linkGeom.setAttribute('aColor', new THREE.BufferAttribute(perEnd(3, (s) => screenRgb(s.color)), 3));
  linkGeom.setAttribute('aSeed', new THREE.BufferAttribute(perEnd(1, (s) => [s.seed]), 1));
  linkGeom.setAttribute('aWave', new THREE.BufferAttribute(perEnd(1, (s) => [wave(s)]), 1));
  linkGeom.setAttribute('aOrder', new THREE.BufferAttribute(perEnd(1, (_, l) => [linkOrder[l]]), 1));
  linkGeom.setAttribute('aStrength', new THREE.BufferAttribute(perEnd(1, (_, l) => [LINKS[l].strength]), 1));

  const shared = { uGather: { value: 0 }, uTime: { value: 0 }, uColor: { value: 0 } };
  const starMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uAppear: { value: 0 }, uPixels: { value: 1 }, uNeutral: { value: new THREE.Vector3(...screenRgb(NEUTRAL)) } },
    vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, transparent: true, depthWrite: false,
  });
  const linkMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uLinks: { value: 0 }, uNeutral: { value: new THREE.Vector3(...screenRgb(LINK)) } },
    vertexShader: LINK_VERTEX, fragmentShader: LINK_FRAGMENT, transparent: true, depthWrite: false,
  });
  const lines = new THREE.LineSegments(linkGeom, linkMat);
  const points = new THREE.Points(starGeom, starMat);
  lines.frustumCulled = false;
  points.frustumCulled = false;
  turn.add(lines);
  turn.add(points);

  const named = STARS.filter((s) => s.label);
  const reduceMotion = window.matchMedia(REDUCED_MOTION_QUERY);
  const still = () => IS_TEST_MODE || reduceMotion.matches;

  let width = 1, height = 1;
  let wantEnter = 0, wantThrough = 0;
  let enter = 0, through = 0;
  let pointerX = 0, pointerY = 0, leanX = 0, leanY = 0;
  // A sideways drag turns the picture; it keeps the turn it was given.
  let yaw = 0, pitch = 0, dragging = false, dragX = 0, dragY = 0;
  let pixelsPerUnit = 1;
  let time = 0;
  let visible = true;
  let raf = 0;
  let last = performance.now();
  const at = new THREE.Vector3();

  const draw = () => {
    shared.uTime.value = time;
    starMat.uniforms.uAppear.value = smooth(0.15, 1, enter);
    shared.uGather.value = smooth(0.14, 0.38, through);
    linkMat.uniforms.uLinks.value = smooth(0.2, 0.46, through);
    shared.uColor.value = smooth(0.46, 0.7, through);
    turn.rotation.y = Math.sin(time * 0.12) * 0.2 + leanX * 0.16 + (through - 0.5) * 0.5 + yaw;
    turn.rotation.x = 0.05 + leanY * 0.07 + pitch;
    rig.updateMatrixWorld(true);
    renderer.render(scene, camera);

    // The names: the course codes come in with the lines, the concepts'
    // with the colours. Each stands just right of its point's ring.
    const hubs = smooth(0.3, 0.44, through);
    const concepts = smooth(0.6, 0.74, through);
    named.forEach((star, i) => {
      const el = labels[i];
      if (!el) return;
      at.copy(star.home).applyMatrix4(turn.matrixWorld);
      const depth = camera.position.z - at.z;
      at.project(camera);
      const shown = (star.hub ? hubs : concepts) * (1 - smooth(14, 20, depth));
      const reach = (star.size * RING_SPREAD * pixelsPerUnit) / depth / 2 + 7;
      el.style.opacity = shown.toFixed(3);
      el.style.transform = `translate(${((at.x + 1) / 2 * width + reach).toFixed(1)}px, ${((1 - at.y) / 2 * height).toFixed(1)}px) translateY(-50%)`;
    });
  };

  const fit = () => {
    width = container.clientWidth || 1;
    height = container.clientHeight || 1;
    renderer.setSize(width, height);
    const aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const upright = aspect < 0.95;
    rig.rotation.z = upright ? Math.PI / 2 : 0;
    rig.scale.setScalar(upright ? 0.44 : Math.min(1, Math.max(0.62, aspect / 1.7)));
    // The picture stands in the upper part of the frame: the captions have
    // the foot of it.
    rig.position.y = upright ? 1.2 : 0.75;
    pixelsPerUnit = (height / (2 * Math.tan((FOV * Math.PI) / 360))) * rig.scale.x;
    starMat.uniforms.uPixels.value = pixelsPerUnit * renderer.getPixelRatio();
  };

  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    time += dt;
    // Ease toward where the scroll and the pointer are, so neither jerks it.
    const k = 1 - Math.exp(-dt * 7);
    enter += (wantEnter - enter) * k;
    through += (wantThrough - through) * k;
    leanX += (pointerX - leanX) * (1 - Math.exp(-dt * 2.5));
    leanY += (pointerY - leanY) * (1 - Math.exp(-dt * 2.5));
    draw();
  };

  const run = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    if (still()) {
      enter = wantEnter;
      through = wantThrough;
      draw();
      return;
    }
    if (!visible) return;
    last = performance.now();
    frame();
  };

  const onPointer = (e: PointerEvent) => {
    pointerX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerY = (e.clientY / window.innerHeight) * 2 - 1;
    if (!dragging) return;
    yaw += (e.clientX - dragX) * 0.005;
    pitch = Math.max(-0.5, Math.min(0.5, pitch + (e.clientY - dragY) * 0.003));
    dragX = e.clientX;
    dragY = e.clientY;
    if (still()) draw();
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  // The canvas takes sideways drags; a vertical swipe still scrolls the page.
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';
  const onDown = (e: PointerEvent) => {
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
    canvas.style.cursor = 'grabbing';
  };
  const onUp = () => {
    dragging = false;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  io.observe(container);
  const ro = new ResizeObserver(() => {
    fit();
    if (still()) draw();
  });
  ro.observe(container);
  reduceMotion.addEventListener('change', run);
  fit();
  run();

  return {
    set(nextEnter, nextThrough) {
      wantEnter = clamp01(nextEnter);
      wantThrough = clamp01(nextThrough);
      if (still()) run();
    },
    dispose() {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      reduceMotion.removeEventListener('change', run);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerdown', onDown);
      starGeom.dispose();
      linkGeom.dispose();
      starMat.dispose();
      linkMat.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
