/*
 * The constellation's shaders (scene.ts): its points (each a disc, a named
 * concept's with room for a ring) and its hairlines.
 *
 * Both share the hand-off (scene.ts `handOff`, the landing's stage body):
 * once projected, a vertex is taken to the window's pixels, moved by one
 * uniform fit (uFit: scale, then offset, so the whole picture shrinks and
 * travels as one image) and slid onto its seat in the frame's real graph
 * (aSeat, by uFlat); points without a seat (the unnamed fillers) fade with
 * uFiller. With the hand-off at rest (uFit 1,0,0; uFlat 0; uFiller 1;
 * uBob 1) every vertex lands where it always did.
 */

/** How much wider than its disc a named concept's sprite is, for its ring. */
export const RING_SPREAD = 1.9;

const SHARED = /* glsl */ `
  uniform float uGather;
  uniform float uTime;
  uniform float uBob;
  uniform vec2 uView;
  uniform vec3 uFit;
  uniform float uFlat;
  uniform float uFiller;
  float ease(float t) { return t * t * (3.0 - 2.0 * t); }
  float ramp(float value, float offset, float span) { return ease(clamp((value - offset) / span, 0.0, 1.0)); }
  // From a stranger's place to its place in the course, with a slow bob.
  vec3 placed(vec3 from, vec3 home, float seed) {
    vec3 p = mix(from, home, ramp(uGather, seed * 0.35, 0.65));
    p.y += sin(uTime * 0.5 + seed * 40.0) * 0.05 * uBob;
    return p;
  }
  float haze(float depth) { return 1.0 - smoothstep(14.0, 22.0, depth); }
  // The hand-off, in the window's pixels: the picture's fit, then the slide
  // onto the seat (aSeat.z < 0: no seat).
  vec4 handed(vec4 clip, vec3 seat) {
    vec2 px = vec2(clip.x / clip.w + 1.0, 1.0 - clip.y / clip.w) * 0.5 * uView;
    px = px * uFit.x + uFit.yz;
    px = mix(px, seat.xy, step(0.0, seat.z) * uFlat);
    clip.xy = vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0) * clip.w;
    return clip;
  }
`;

export const STAR_VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  attribute float aWave;
  attribute float aRing;
  attribute vec3 aSeat;
  attribute float aFiller;
  uniform float uAppear;
  uniform float uColor;
  uniform float uPixels;
  uniform float uDpr;
  uniform vec3 uNeutral;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vRinged;
  varying float vRing;
  ${SHARED}
  void main() {
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = handed(projectionMatrix * mv, aSeat);
    float depth = -mv.z;
    float shown = ramp(uAppear, aSeed * 0.6, 0.4);
    float gathered = ramp(uGather, aSeed * 0.35, 0.65);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    float seated = step(0.0, aSeat.z) * uFlat;
    vColor = mix(uNeutral, aColor, coloured);
    // A named concept's sprite is larger than its disc: the ring's room.
    // The ring goes as the point takes its seat (the real graph has none).
    vRinged = aRing;
    vRing = aRing * coloured * (1.0 - uFlat);
    // A stranger is a small point; it comes up to its size as it finds its
    // course. Seated, its disc is the real node's.
    float spread = 1.0 + aRing * ${(RING_SPREAD - 1).toFixed(2)};
    float grown = (0.5 + 0.5 * shown) * mix(0.5, 1.0, gathered);
    float size = aSize * grown * spread * uPixels / depth * uFit.x;
    gl_PointSize = max(2.0, mix(size, aSeat.z * 2.0 * spread * uDpr, seated));
    vAlpha = shown * haze(depth) * mix(0.62, 1.0, coloured) * mix(1.0, uFiller, aFiller);
  }
`;

export const STAR_FRAGMENT = /* glsl */ `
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

export const LINK_VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aColor;
  attribute float aSeed;
  attribute float aOrder;
  attribute float aStrength;
  attribute float aWave;
  attribute vec3 aSeat;
  attribute float aFiller;
  uniform float uLinks;
  uniform float uColor;
  uniform vec3 uNeutral;
  varying vec3 vColor;
  varying float vAlpha;
  ${SHARED}
  void main() {
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = handed(projectionMatrix * mv, aSeat);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    vColor = mix(uNeutral, aColor, coloured * 0.8);
    vAlpha = aStrength * ramp(uLinks, aOrder * 0.7, 0.3) * haze(-mv.z) * mix(0.7, 1.0, coloured) * mix(1.0, uFiller, aFiller);
  }
`;

export const LINK_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.004) discard;
    gl_FragColor = vec4(vColor, vAlpha);
  }
`;
