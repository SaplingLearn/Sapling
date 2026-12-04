/*
 * The constellation's shaders (scene.ts): its points (each a disc, a named
 * concept's with room for a ring) and its hairlines.
 *
 * Both share the hand-off (scene.ts `handOff`, the landing's stage body):
 * once projected, a vertex is taken to the window's pixels, moved by one
 * uniform fit (uFit: scale, then offset, so the whole picture shrinks and
 * travels as one image), carried with its course (its hub, aHub, onto the
 * hub's seat, aHubSeat, by uGroup: each course moves as one piece) and slid
 * onto its own seat in the frame's real graph (aSeat, by uFlat, each point
 * a little after another by its seed), its disc
 * taking the real node's size and outline (aBlobA, aBlobP) and, where the
 * real graph rings it, the real ring (aSeatRing); points without a seat (the unnamed fillers) fade with
 * uFiller. Seats are the real graph's as drawn once landed; uSeatMap
 * (scale, offset) sets them where that picture stands now, at the card's
 * size. The named lines leave the scene for the hand-off's own layer
 * (uLines: scene.ts links). With the hand-off at rest (uFit 1,0,0; uGroup,
 * uFlat, uLines 0; uFiller 1; uBob 1) every vertex lands where it always
 * did, and each sprite is drawn as it always was.
 */

import { HUB_CLEAR, STAGGER } from './handOff';

/** How much wider than its disc a named concept's sprite is, for its ring. */
export const RING_SPREAD = 1.9;

const SHARED = /* glsl */ `
  uniform float uGather;
  uniform float uTime;
  uniform float uBob;
  uniform vec2 uView;
  uniform vec3 uFit;
  uniform float uFlat;
  uniform float uGroup;
  uniform float uFiller;
  uniform vec3 uSeatMap;
  // How far the hubs reach now, px: their disc, or the act's ring round it
  // while it is still drawn (scenePage hubReach).
  uniform float uHubReach;
  float ease(float t) { return t * t * (3.0 - 2.0 * t); }
  float ramp(float value, float offset, float span) { return ease(clamp((value - offset) / span, 0.0, 1.0)); }
  // From a stranger's place to its place in the course, with a slow bob.
  vec3 placed(vec3 from, vec3 home, float seed) {
    vec3 p = mix(from, home, ramp(uGather, seed * 0.35, 0.65));
    p.y += sin(uTime * 0.5 + seed * 40.0) * 0.05 * uBob;
    return p;
  }
  float haze(float depth) { return 1.0 - smoothstep(14.0, 22.0, depth); }
  // Clip space to the window's pixels, fitted.
  vec2 fitted(vec4 clip) {
    return vec2(clip.x / clip.w + 1.0, 1.0 - clip.y / clip.w) * 0.5 * uView * uFit.x + uFit.yz;
  }
  // The hand-off, in the window's pixels: the picture's fit, the course
  // carried onto its hub's seat, then the slide onto the point's own seat
  // (z < 0: no seat), seats where the real picture stands now.
  vec2 seated(vec3 seat) { return seat.xy * uSeatMap.x + uSeatMap.yz; }
  // The course turns round its hub as it goes (turn: angle, scale onto
  // the real graph's; handOff.ts carried).
  // The slide onto the seat bows out round the hub where the straight
  // slide would pass over it (handOff.ts bowAt): a and b from the hub.
  vec2 bow(vec2 a, vec2 b, float clear, float f) {
    vec2 ab = b - a;
    float len = length(ab);
    if (len < 1.0 || f <= 0.0 || f >= 1.0) return vec2(0.0);
    float t = clamp(-dot(a, ab) / (len * len), 0.2, 0.8);
    vec2 c = a + ab * t;
    float d = length(c);
    if (d >= clear) return vec2(0.0);
    vec2 n = vec2(-ab.y, ab.x) / len;
    if (n.x + n.y < 0.0) n = -n;
    if (d >= clear * 0.5) n = c / d;
    float lacks = max(0.0, clear - dot(a + ab * f, n));
    return n * lacks * ease(min(1.0, f / 0.1)) * ease(min(1.0, (1.0 - f) / 0.1));
  }
  // How far this point has slid onto its seat (handOff.ts slidOf, by its
  // seed); a hub (its seat its hub's) takes its seat's size with its
  // course's carry (uGroup).
  float slid(float seed) { return ease(clamp((uFlat - ${STAGGER.toFixed(2)} * seed) / ${(1 - STAGGER).toFixed(2)}, 0.0, 1.0)); }
  float slidAt(vec3 seat, vec3 hubSeat, float seed) { return mix(uGroup, slid(seed), step(0.5, distance(seat.xy, hubSeat.xy))); }
  vec4 handed(vec4 clip, vec3 seat, vec3 hub, vec3 hubSeat, vec2 turn, float seed) {
    vec2 px = fitted(clip);
    vec2 hubPx = fitted(projectionMatrix * modelViewMatrix * vec4(hub, 1.0));
    float hasHub = step(0.0, hubSeat.z);
    float g = hasHub * uGroup;
    float a = turn.x * g;
    vec2 d = mat2(cos(a), sin(a), -sin(a), cos(a)) * (px - hubPx) * mix(1.0, turn.y * uSeatMap.x / uFit.x, g);
    // A point with a seat of its own (not the hub) kept clear of the hub
    // as the course draws in round it.
    float clear = max(hubSeat.z, uHubReach) + ${HUB_CLEAR.toFixed(1)};
    float own = step(0.0, seat.z) * step(0.5, distance(seat.xy, hubSeat.xy));
    d *= mix(1.0, max(1.0, clear / max(length(d), 1.0)), ease(min(1.0, g * 4.0)) * own);
    px = mix(hubPx, seated(hubSeat), g) + d;
    // A hub is where its course's carry has it: no slide of its own.
    float f = own * slid(seed);
    vec2 off = hasHub * step(0.0, seat.z) * bow(d, seated(seat) - seated(hubSeat), clear, f);
    px = mix(px, seated(seat), f) + off;
    clip.xy = vec2(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0) * clip.w;
    return clip;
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
  attribute vec2 aTurn;
  attribute float aFiller;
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
    float aRing = aStar.w;
    vec4 mv = modelViewMatrix * vec4(placed(aFrom, position, aSeed), 1.0);
    gl_Position = handed(projectionMatrix * mv, aSeat, aHub, aHubSeat, aTurn, aSeed);
    float depth = -mv.z;
    float shown = ramp(uAppear, aSeed * 0.6, 0.4);
    float gathered = ramp(uGather, aSeed * 0.35, 0.65);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    float seated = step(0.0, aSeat.z) * slidAt(aSeat, aHubSeat, aSeed);
    vColor = mix(uNeutral, aColor, coloured);
    // A stranger is a small point; it comes up to its size as it finds its
    // course. A named concept's sprite is larger than its disc: the ring's
    // room. All in device px.
    float spread = 1.0 + aRing * ${(RING_SPREAD - 1).toFixed(2)};
    float grown = (0.5 + 0.5 * shown) * mix(0.5, 1.0, gathered);
    float act = max(2.0, aSize * grown * spread * uPixels / depth * uFit.x);
    // Seated, its disc is the real node's, and its ring the real ring
    // (or none, where the real graph draws none), at their landed sizes
    // (never larger on the way: the picture's spacing shrinks, not them);
    // the sprite has room for the hand-drawn outline.
    float k = uDpr * min(uSeatMap.x, 1.0);
    float seatR = max(0.0, aSeat.z) * k;
    float hasRing = step(0.0, aSeatRing.x);
    float ringR = max(0.0, aSeatRing.x) * k;
    float ringHalf = max(0.0, aSeatRing.y) * k;
    float seatSprite = max(2.0 * seatR * max(spread, 1.2) + 2.0 * uDpr, hasRing * 2.0 * (ringR + ringHalf + 2.0 * uDpr));
    vSprite = max(2.0, mix(act, seatSprite, seated));
    gl_PointSize = vSprite;
    vDisc = mix(act * 0.5 / spread, seatR, seated);
    vSoft = mix(act * 0.035, uDpr, seated);
    // The ring: centre, half width, soft edge (px) and opacity.
    vec4 actRing = vec4(act * 0.465, act * 0.01, act * 0.025, 0.45 * aRing * coloured);
    vec4 seatRing = vec4(ringR, max(0.0, ringHalf - 0.5 * uDpr), uDpr, hasRing * aSeatRing.z);
    vRing = mix(actRing, seatRing, seated);
    // Seated, its outline the real mark's hand-drawn one.
    vBlobA = aBlobA * seated;
    vBlobP = aBlobP;
    float seen = shown * haze(depth) * mix(0.62, 1.0, coloured);
    vAlpha = mix(seen, 1.0, seated) * mix(1.0, uFiller, aFiller);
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
    float d = length(c) * vSprite;
    // The outline (lib/graph/blobShape rimFactor; y down, as SVG's).
    float th = atan(c.y, c.x);
    float rim = 1.0 + vBlobA.x * sin(2.0 * th + vBlobP.x) + vBlobA.y * sin(3.0 * th + vBlobP.y) + vBlobA.z * sin(4.0 * th + vBlobP.z);
    float disc = 1.0 - smoothstep(vDisc * rim - vSoft, vDisc * rim, d);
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
  attribute vec2 aTurn;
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
    gl_Position = handed(projectionMatrix * mv, aSeat, aHub, aHubSeat, aTurn, aSeed);
    float coloured = ramp(uColor, aWave * 0.55, 0.45);
    vColor = mix(uNeutral, aColor, coloured * 0.8);
    // A filler's line goes with the fillers; a named line, to the
    // hand-off's own layer.
    float kept = mix(1.0 - uLines, uFiller, aFiller);
    vAlpha = aStrength * ramp(uLinks, aOrder * 0.7, 0.3) * haze(-mv.z) * mix(0.7, 1.0, coloured) * kept;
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
