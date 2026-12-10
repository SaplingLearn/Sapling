/*
 * The floating dots around the tree: the coloured points and hairline links
 * the landing hero had before the tree (landing-v5/Hero.tsx on main up to
 * 1a652907: same palette, same sizes, same slow bob and breathing), placed
 * in the tree's own 3D world instead of on a flat layer behind it.
 *
 * Being in the world is the point. A flat layer stays put while the camera
 * turns, glides and pulls back, and reads as a sticker; these are part of
 * what the camera looks at, so every camera move carries them.
 *
 * They fill the empty space only. Each dot fades out, on screen, as it nears
 * a zone the caller wants kept clear (the tree, the page's copy), so it is
 * gone before it reaches one and comes back on the far side. It also fades
 * close to the camera (where it would be a blur) and far behind the tree.
 */
import * as THREE from 'three';
import { random } from '@/lib/testMode';

// Literals because they feed WebGL, where CSS var() doesn't resolve. Anchored
// on the olive brand (#445D22 = --brand-forest, #7B9E51 = --ld-mid, #B1D28B =
// --ld-pale) with amber as the warm complement and warm greys for the quiet
// points. Weights are the old hero's.
const PALETTE = [
  { c: '#445D22', w: 0.24 }, { c: '#7B9E51', w: 0.24 },
  { c: '#D97706', w: 0.20 }, { c: '#B1D28B', w: 0.15 },
  { c: '#A39E8F', w: 0.10 }, { c: '#D6D1C4', w: 0.07 },
];
const LINK_COLOR = '#A39E8F';

const COUNT = 980;
/** Where they float, world units: a wide disc round the trunk (it has to
 *  reach the far edge of a wide window whose tree stands off-centre), from
 *  just over the ground to well above the crown — everywhere but the
 *  cylinder the tree itself grows in. Above that cylinder they are welcome:
 *  it is where the page's wordmark stands, and it would look bare without. */
const REACH = 10.5;
const HEIGHT_FROM = 1.3;
const HEIGHT_TO = 7.6;
const TREE_RADIUS = 2.8;
const TREE_TOP = 4.7;
/** A dot's diameter, world units: 2 to 10 CSS px at the tree's distance on a
 *  laptop screen, as on the old layer. */
const SIZE_FROM = 0.011;
const SIZE_TO = 0.054;
/** Dots nearer than this are linked, most faintly at this distance. */
const LINK_REACH = 1.05;
const LINK_ALPHA = 0.2;
/** How many zones the shaders can keep clear. */
export const MAX_ZONES = 4;

/** A zone to keep clear, as fractions of the view: its centre and its
 *  half-width and half-height (0,0 is the view's top left). */
export interface ClearZone { cx: number; cy: number; rx: number; ry: number }

// Shared by both shaders: 1 away from every zone, 0 inside one, easing over
// a narrow band just outside its edge (a wide one leaves a bare halo round
// the tree). The zones are ovals in clip space, a little squared.
const KEEP_CLEAR = /* glsl */ `
  uniform vec4 uZones[${MAX_ZONES}];
  float keepClear(vec4 clip) {
    vec2 at = clip.xy / clip.w;
    float a = 1.0;
    for (int i = 0; i < ${MAX_ZONES}; i++) {
      vec4 z = uZones[i];
      if (z.z > 0.0) {
        vec2 q = abs(at - z.xy) / z.zw;
        a *= smoothstep(1.0, 1.16, pow(pow(q.x, 2.6) + pow(q.y, 2.6), 1.0 / 2.6));
      }
    }
    return a;
  }
  // Gone close to the camera, and gone far behind the tree.
  float depthFade(float depth) {
    return smoothstep(1.6, 4.2, depth) * (1.0 - smoothstep(11.0, 18.0, depth));
  }
`;

const DOT_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aSeed;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixels;
  varying vec3 vColor;
  varying float vAlpha;
  ${KEEP_CLEAR}
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.4 + aSeed) * 0.08;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float depth = -mv.z;
    // Half perspective: a near dot is larger, but not the blob full
    // perspective would make it.
    float breathe = 0.92 + 0.08 * sin(uTime * 0.6 + aSeed);
    gl_PointSize = max(1.5, aSize * breathe * uPixels / mix(8.0, max(depth, 0.5), 0.5));
    vColor = aColor;
    vAlpha = keepClear(gl_Position) * depthFade(depth);
  }
`;

const DOT_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = vAlpha * (1.0 - smoothstep(0.42, 0.5, d));
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

const LINK_VERTEX = /* glsl */ `
  attribute float aAlpha;
  attribute float aSeed;
  uniform float uTime;
  varying float vAlpha;
  ${KEEP_CLEAR}
  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.4 + aSeed) * 0.08;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vAlpha = aAlpha * keepClear(gl_Position) * depthFade(-mv.z);
  }
`;

const LINK_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.004) discard;
    gl_FragColor = vec4(uColor, vAlpha);
  }
`;

/** A hex colour as the three numbers the screen shows. The shaders here
 *  write straight to the canvas, so they are handed the palette as it is
 *  (THREE.Color would convert it to linear light, and it would come out
 *  dark and red-shifted). */
function screenRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function pickColor(): [number, number, number] {
  const r = random();
  let s = 0;
  for (const p of PALETTE) {
    s += p.w;
    if (r <= s) return screenRgb(p.c);
  }
  return screenRgb(PALETTE[0].c);
}

export interface FloatingDots {
  /** `time` in seconds; `pixels`: device pixels a world unit covers at unit
   *  depth; `zones`: what to keep clear this frame (at most MAX_ZONES). */
  update(time: number, pixels: number, zones: readonly ClearZone[]): void;
  dispose(): void;
}

export function createFloatingDots(scene: THREE.Scene): FloatingDots {
  const position = new Float32Array(COUNT * 3);
  const color = new Float32Array(COUNT * 3);
  const size = new Float32Array(COUNT);
  const seed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    // Even over the disc's area, so the far side is as full as the near;
    // drawn again if it lands in the tree's cylinder.
    let r = 0, y = 0;
    do {
      r = Math.sqrt(random()) * REACH;
      y = HEIGHT_FROM + random() * (HEIGHT_TO - HEIGHT_FROM);
    } while (r < TREE_RADIUS && y < TREE_TOP);
    const a = random() * Math.PI * 2;
    position.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    color.set(pickColor(), i * 3);
    size[i] = SIZE_FROM + random() * (SIZE_TO - SIZE_FROM);
    seed[i] = random() * 100;
  }

  // The links never change: both ends are fixed in the world.
  const linkPosition: number[] = [];
  const linkAlpha: number[] = [];
  const linkSeed: number[] = [];
  for (let i = 0; i < COUNT; i++) {
    for (let j = i + 1; j < COUNT; j++) {
      const dx = position[i * 3] - position[j * 3];
      const dy = position[i * 3 + 1] - position[j * 3 + 1];
      const dz = position[i * 3 + 2] - position[j * 3 + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d >= LINK_REACH) continue;
      const alpha = (1 - d / LINK_REACH) * LINK_ALPHA;
      for (const k of [i, j]) {
        linkPosition.push(position[k * 3], position[k * 3 + 1], position[k * 3 + 2]);
        linkAlpha.push(alpha);
        linkSeed.push(seed[k]);
      }
    }
  }

  const zones = Array.from({ length: MAX_ZONES }, () => new THREE.Vector4());
  const shared = { uTime: { value: 0 }, uZones: { value: zones } };

  const dotGeom = new THREE.BufferGeometry();
  dotGeom.setAttribute('position', new THREE.BufferAttribute(position, 3));
  dotGeom.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
  dotGeom.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  dotGeom.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const dotMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uPixels: { value: 1 } },
    vertexShader: DOT_VERTEX,
    fragmentShader: DOT_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const dots = new THREE.Points(dotGeom, dotMat);

  const linkGeom = new THREE.BufferGeometry();
  linkGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(linkPosition), 3));
  linkGeom.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(linkAlpha), 1));
  linkGeom.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(linkSeed), 1));
  const linkMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uColor: { value: new THREE.Vector3(...screenRgb(LINK_COLOR)) } },
    vertexShader: LINK_VERTEX,
    fragmentShader: LINK_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const links = new THREE.LineSegments(linkGeom, linkMat);

  // Behind the tree in the draw order, and never culled: they ring the camera.
  links.renderOrder = -2;
  dots.renderOrder = -1;
  links.frustumCulled = false;
  dots.frustumCulled = false;
  scene.add(links);
  scene.add(dots);

  return {
    update(time, pixels, clear) {
      shared.uTime.value = time;
      dotMat.uniforms.uPixels.value = pixels;
      for (let i = 0; i < MAX_ZONES; i++) {
        const z = clear[i];
        // Fractions of the view to clip space: x right, y up, both -1..1.
        if (z) zones[i].set(z.cx * 2 - 1, 1 - z.cy * 2, z.rx * 2, z.ry * 2);
        else zones[i].set(0, 0, 0, 0);
      }
    },
    dispose() {
      scene.remove(dots);
      scene.remove(links);
      dotGeom.dispose();
      linkGeom.dispose();
      dotMat.dispose();
      linkMat.dispose();
    },
  };
}
