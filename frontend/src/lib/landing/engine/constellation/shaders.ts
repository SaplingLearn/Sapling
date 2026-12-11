/*
 * The constellation's shaders (scene.ts): its points and its hairlines.
 * Each point is a flat blob: the graph's hand-drawn outline (lib/graph/
 * blobShape, each point's own, aBlobA, aBlobP) filled with its one colour,
 * no shading. No rings in the act.
 *
 * Both share the hand-off (scene.ts `handOff`, the landing's stage body):
 * once projected, a vertex is taken to the window's pixels and moved there
 * in a straight line onto its seat in the frame's real graph (aSeat, by
 * uFlat; a named concept's x leading its y by aLead, handOff.ts LEAD_X),
 * becoming the real node's mark, its size and
 * outline (aBlobA, aBlobP: points.ts writes the real one's) and, where the
 * real graph rings it, the real ring (aSeatRing). A point with no
 * seat (an unnamed filler) goes with its course's hub (aHub onto aHubSeat)
 * and fades as the picture flattens, the farthest first (uFillers). The
 * named lines leave the scene for the hand-off's own layer (uLines:
 * scene.ts links). With the hand-off at rest (uFlat, uFillers, uLines 0;
 * uBob the act's) every vertex lands where it always did, and each sprite
 * is drawn as it always was.
 */

/** How much wider than its disc a point's sprite is: room for the
 *  outline's bulges (lib/graph/blobShape wobbleFor: 13% at most). */
const SPRITE_ROOM = 1.25;
/** Where a point's outline reaches at its widest, as a multiple of its
 *  disc (scenePage: a name stands just past it). */
export const RIM_REACH = 1.13;

/** The act's points stand this near and far (depth, scene units): the
 *  fillers' fade runs from the far end to the near one. */
const NEAR = 9.5;
const FAR = 15.5;

const SHARED = /* glsl */ `
  uniform float uGather;
  uniform float uTime;
  uniform float uBob;
  uniform vec2 uView;
  uniform float uFlat;
  uniform float uFillers;
  float ease(float t) { return t * t * (3.0 - 2.0 * t); }
  float ramp(float value, float offset, float span) { return ease(clamp((value - offset) / span, 0.0, 1.0)); }
  // From a stranger's place to its place in the course, with a slow bob.
  vec3 placed(vec3 from, vec3 home, float seed) {
    vec3 p = mix(from, home, ramp(uGather, seed * 0.35, 0.65));
    p.y += sin(uTime * 0.5 + seed * 40.0) * 0.05 * uBob;
    return p;
  }
  float haze(float depth) { return 1.0 - smoothstep(14.0, 22.0, depth); }
  // Clip space to the window's pixels.
  vec2 toPx(vec4 clip) { return vec2(clip.x / clip.w + 1.0, 1.0 - clip.y / clip.w) * 0.5 * uView; }
  // How far a point of this lead is on its way, each axis (handOff.ts paceOf).
  vec2 paced(float lead) { return vec2(1.0 - pow(1.0 - uFlat, lead), uFlat); }
  // The hand-off, in the window's pixels (seat.z < 0: no seat): a point
  // with a seat straight onto it; one without, carried with its hub.
  vec4 handed(vec4 clip, vec3 seat, vec3 hub, vec3 hubSeat, float lead) {
    vec2 px = toPx(clip);
    vec2 hubPx = toPx(projectionMatrix * modelViewMatrix * vec4(hub, 1.0));
    vec2 carried = px + (hubSeat.xy - hubPx) * uFlat * step(0.0, hubSeat.z);
    px = mix(carried, mix(px, seat.xy, paced(lead)), step(0.0, seat.z));
    clip.xy = vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0) * clip.w;
    return clip;
  }
  // How much of a point without a seat is left: each fades over half of
  // uFillers, the farthest first, so the depth reads while it lasts.
  float kept(float depth) {
    float far = clamp((depth - ${NEAR.toFixed(1)}) / ${(FAR - NEAR).toFixed(1)}, 0.0, 1.0);
    return 1.0 - ramp(uFillers, (1.0 - far) * 0.5, 0.5);
  }
`;

export const STAR_VERTEX = /* glsl */ `
  attribute vec3 aFrom;
  attribute vec3 aColor;
  // Size, seed, colour wave, ring (points.ts packs them).
  attribute vec4 aStar;
  attribute vec3 aSeat;
  attribute vec3 aHub;
  attribute vec3 aHubSeat;
  attribute vec3 aSeatRing;
  attribute float aLead;
  attribute vec3 aBlobA;
  attribute vec3 aBlobP;
  uniform float uAppear;
  uniform float uColor;
  uniform float uPixels;
  uniform float uDpr;
  uniform vec3 uNeutral;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSprite;
  varying float vDisc;
  varying float vSoft;
  varying vec4 vRing;
  varying vec3 vBlobA;
  varying vec3 vBlobP;
  ${SHARED}
  void main() {
    float aSize = aStar.x;
    float aSeed = aStar.y;
    float aWave = aStar.z;
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = handed(projectionMatrix * mv, aSeat, aHub, aHubSeat, aLead);
    float depth = -mv.z;
    float shown = ramp(uAppear, aSeed * 0.6, 0.4);
    float gathered = ramp(uGather, aSeed * 0.35, 0.65);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    float own = step(0.0, aSeat.z);
    float seated = own * uFlat;
    vColor = mix(uNeutral, aColor, coloured);
    // A stranger is a small point; it comes up to its size as it finds its
    // course. Its sprite is larger than its disc: the outline's room. All
    // in device px.
    float spread = ${SPRITE_ROOM.toFixed(2)};
    float grown = (0.5 + 0.5 * shown) * mix(0.5, 1.0, gathered);
    float act = max(2.0, aSize * grown * spread * uPixels / depth);
    // Seated, its disc is the real node's, and its ring the real ring
    // (or none, where the real graph draws none); the sprite has room for
    // the hand-drawn outline.
    float k = uDpr;
    float seatR = max(0.0, aSeat.z) * k;
    float hasRing = step(0.0, aSeatRing.x);
    float ringR = max(0.0, aSeatRing.x) * k;
    float ringHalf = max(0.0, aSeatRing.y) * k;
    float seatSprite = max(2.0 * seatR * max(spread, 1.2) + 2.0 * uDpr, hasRing * 2.0 * (ringR + ringHalf + 2.0 * uDpr));
    vSprite = max(2.0, mix(act, seatSprite, seated));
    gl_PointSize = vSprite;
    vDisc = mix(act * 0.5 / spread, seatR, seated);
    vSoft = mix(act * 0.035, uDpr, seated);
    // The ring (centre, half width, soft edge px, opacity): only the real
    // graph's, coming in as the point takes its seat.
    vec4 seatRing = vec4(ringR, max(0.0, ringHalf - 0.5 * uDpr), uDpr, hasRing * aSeatRing.z);
    vRing = vec4(seatRing.xyz, seatRing.w * seated);
    // Its outline: its own, or (seated) the real mark's.
    vBlobA = aBlobA;
    vBlobP = aBlobP;
    float seen = shown * haze(depth) * mix(0.62, 1.0, coloured);
    vAlpha = mix(seen, 1.0, seated) * mix(kept(depth), 1.0, own);
  }
`;

export const STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSprite;
  varying float vDisc;
  varying float vSoft;
  varying vec4 vRing;
  varying vec3 vBlobA;
  varying vec3 vBlobP;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float len = length(c);
    float d = len * vSprite;
    // The outline (lib/graph/blobShape rimFactor; y down, as SVG's).
    float th = atan(c.y, c.x);
    float rim = 1.0 + vBlobA.x * sin(2.0 * th + vBlobP.x) + vBlobA.y * sin(3.0 * th + vBlobP.y) + vBlobA.z * sin(4.0 * th + vBlobP.z);
    float edge = max(vDisc * rim, 0.001);
    float disc = 1.0 - smoothstep(edge - vSoft, edge, d);
    float inner = vRing.x - vRing.y;
    float outer = vRing.x + vRing.y;
    float ring = vRing.w * smoothstep(inner - vRing.z, inner, d) * (1.0 - smoothstep(outer, outer + vRing.z, d));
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
  attribute vec3 aHub;
  attribute vec3 aHubSeat;
  attribute float aLead;
  attribute float aFiller;
  uniform float uLinks;
  uniform float uLines;
  uniform float uColor;
  uniform vec3 uNeutral;
  varying vec3 vColor;
  varying float vAlpha;
  ${SHARED}
  void main() {
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = handed(projectionMatrix * mv, aSeat, aHub, aHubSeat, aLead);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    vColor = mix(uNeutral, aColor, coloured * 0.8);
    // A filler's line goes with the fillers; a named line, to the
    // hand-off's own layer.
    float left = mix(1.0 - uLines, kept(-mv.z), aFiller);
    vAlpha = aStrength * ramp(uLinks, aOrder * 0.7, 0.3) * haze(-mv.z) * mix(0.7, 1.0, coloured) * left;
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
