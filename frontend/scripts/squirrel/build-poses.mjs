#!/usr/bin/env node
/**
 * Builds the landing squirrel's drawing (src/components/landing-v5/squirrel/
 * drawing.ts and poses/*.ts) from the designer's export folder
 * (sapling-squirrel-final, made by its poses.py):
 *
 *   node scripts/squirrel/build-poses.mjs <export folder>
 *
 * Each exported SVG is one pose: a stack of flat shapes, one per colour
 * layer (tail, fur, belly, head, inner ears, muzzle, eyes, eye shine, nose,
 * tooth, sprout, and a pose's props). This keeps every layer, its outline
 * redrawn as smooth curves (see "smooth outlines"), and names the layers
 * the squirrel moves: its tail, its body fur, its eyes and their shine, and
 * its sprout.
 *
 * The arms are part of the body's fur in the export, so an arm cannot move
 * on its own. For the poses that move an arm (wave, cheer, point) this adds
 * each arm as its own shape, rebuilt from poses.py's measurements (a
 * capsule of radius 7 swung from the shoulder), and a cut: the fur is
 * masked where the arm was, except over the body, so the arm can swing
 * from its shoulder and leave nothing behind.
 *
 * The export's drawing units are poses.py's reference units times 10,
 * offset by the pose's bounds; every pose shares one origin (the tail sets
 * the bounds), measured from the standing pose's eyes:
 *   x = (ref + 1.8) * 10, y = (ref - 129.6) * 10.
 *
 * Every pose is then moved up or down so that its lowest point (its feet,
 * or its tail when that is lower) is on GROUND, the standing body's bottom
 * edge: the cheer's feet hang 48 units under its body, and a lying or
 * peeking pose sits higher in the export. A page can then stand any pose
 * on the same line.
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/squirrel/build-poses.mjs <sapling-squirrel-final folder>');
  process.exit(1);
}
const OUT = new URL('../../src/components/landing-v5/squirrel/', import.meta.url);
const POSES = ['stand', 'wave', 'cheer', 'acorn', 'point', 'read', 'peek', 'sleep', 'think', 'sad', 'leap', 'lean'];

const EYE = '#4a2b11';
const SHINE = '#fffdf0';
const SPROUT = '#416207';
const FUR = '#dc8b3c';

// ---- geometry

const parse = (d) =>
  d
    .split(/(?=M)/)
    .map((sub) => {
      const n = (sub.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      const pts = [];
      for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]]);
      return pts;
    })
    .filter((p) => p.length > 2);

// ---- smooth outlines
//
// The export's outlines are polylines, a point every unit or so. Each ring
// becomes cubic Bezier curves fitted to its points (Schneider, "An
// Algorithm for Automatically Fitting Digitized Curves", Graphics Gems,
// 1990), within FIT_ERROR units, joined with matching tangents so the
// outline has no facets; only a true corner (where the outline turns more
// than CORNER radians over a few units) stays a corner.

const FIT_ERROR = 0.2;
const CORNER = 0.7;
/** Points either side of a point when measuring a turn or a tangent. */
const REACH = 3;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (a) => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};

function bezierAt(b, t) {
  const s = 1 - t;
  return add(add(mul(b[0], s * s * s), mul(b[1], 3 * s * s * t)), add(mul(b[2], 3 * s * t * t), mul(b[3], t * t * t)));
}

/** Least-squares control points for fixed end tangents (t1 out of the
 *  start, t2 back into the end). */
function generate(pts, u, t1, t2) {
  const p0 = pts[0];
  const p3 = pts[pts.length - 1];
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  pts.forEach((p, i) => {
    const t = u[i];
    const s = 1 - t;
    const a1 = mul(t1, 3 * s * s * t);
    const a2 = mul(t2, 3 * s * t * t);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const rest = sub(p, add(mul(p0, s * s * s + 3 * s * s * t), mul(p3, 3 * s * t * t + t * t * t)));
    x0 += dot(a1, rest);
    x1 += dot(a2, rest);
  });
  const det = c00 * c11 - c01 * c01;
  let l1 = det ? (x0 * c11 - x1 * c01) / det : 0;
  let l2 = det ? (c00 * x1 - c01 * x0) / det : 0;
  const span = dist(p0, p3);
  if (l1 < span * 1e-3 || l2 < span * 1e-3) l1 = l2 = span / 3;
  return [p0, add(p0, mul(t1, l1)), add(p3, mul(t2, l2)), p3];
}

function worst(pts, b, u) {
  let far = 0;
  let at = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(bezierAt(b, u[i]), pts[i]);
    if (d > far) {
      far = d;
      at = i;
    }
  }
  return [far, at];
}

/** One Newton-Raphson step toward each point's nearest t on the curve. */
function reparameterize(pts, b, u) {
  const d1 = [mul(sub(b[1], b[0]), 3), mul(sub(b[2], b[1]), 3), mul(sub(b[3], b[2]), 3)];
  const d2 = [mul(sub(d1[1], d1[0]), 2), mul(sub(d1[2], d1[1]), 2)];
  const q1 = (t) => add(add(mul(d1[0], (1 - t) ** 2), mul(d1[1], 2 * (1 - t) * t)), mul(d1[2], t * t));
  const q2 = (t) => add(mul(d2[0], 1 - t), mul(d2[1], t));
  return u.map((t, i) => {
    const off = sub(bezierAt(b, t), pts[i]);
    const v1 = q1(t);
    const den = dot(v1, v1) + dot(off, q2(t));
    return den ? Math.min(1, Math.max(0, t - dot(off, v1) / den)) : t;
  });
}

function chords(pts) {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

/** Cubic curves through `pts` (an open run), leaving along t1 and
 *  arriving against t2. */
function fit(pts, t1, t2, out) {
  if (pts.length === 2) {
    const third = dist(pts[0], pts[1]) / 3;
    out.push([pts[0], add(pts[0], mul(t1, third)), add(pts[1], mul(t2, third)), pts[1]]);
    return;
  }
  let u = chords(pts);
  let b = generate(pts, u, t1, t2);
  let [err, at] = worst(pts, b, u);
  if (err <= FIT_ERROR) return void out.push(b);
  if (err <= FIT_ERROR * 4) {
    for (let k = 0; k < 20; k++) {
      u = reparameterize(pts, b, u);
      b = generate(pts, u, t1, t2);
      [err, at] = worst(pts, b, u);
      if (err <= FIT_ERROR) return void out.push(b);
    }
  }
  at = Math.min(pts.length - 2, Math.max(1, at));
  const mid = unit(sub(pts[Math.max(0, at - REACH)], pts[Math.min(pts.length - 1, at + REACH)]));
  fit(pts.slice(0, at + 1), t1, mid, out);
  fit(pts.slice(at), mul(mid, -1), t2, out);
}

/** The ring with every side longer than STEP split evenly, so a long
 *  straight side (the export draws one with its two ends) holds the curve
 *  to it. */
const STEP = 1;
function densify(ring) {
  const out = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const parts = Math.max(1, Math.ceil(dist(a, b) / STEP));
    for (let k = 0; k < parts; k++) out.push(add(a, mul(sub(b, a), k / parts)));
  });
  return out;
}

/** A closed ring as cubic curves, starting at a corner if it has one. */
function smoothRing(input) {
  let ring = input;
  while (ring.length > 3 && dist(ring[0], ring[ring.length - 1]) < 1e-6) ring = ring.slice(0, -1);
  ring = densify(ring);
  const n = ring.length;
  const p = (i) => ring[((i % n) + n) % n];
  const turn = (i) => Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(p(i), p(i - REACH))), unit(sub(p(i + REACH), p(i)))))));
  // Corners: a sharp turn, the sharpest of its neighbours.
  const turns = ring.map((_, i) => turn(i));
  const corners = turns
    .map((t, i) => i)
    .filter((i) => turns[i] > CORNER && [1, 2, 3].every((k) => turns[i] >= turns[(i + k) % n] && turns[i] > turns[(i - k + n) % n]));
  const curves = [];
  if (!corners.length) {
    // No corner: one run around, its seam on a shared tangent.
    const t = unit(sub(p(REACH), p(-REACH)));
    fit([...ring, ring[0]], t, mul(t, -1), curves);
    return curves;
  }
  corners.forEach((c, k) => {
    const next = corners[(k + 1) % corners.length];
    const len = ((next - c + n) % n) || n;
    const run = Array.from({ length: len + 1 }, (_, i) => p(c + i));
    const reach = Math.min(REACH, len);
    fit(run, unit(sub(run[reach], run[0])), unit(sub(run[len - reach], run[len])), curves);
  });
  return curves;
}

/** Whole tenths of a unit. */
const tenths = (v) => Math.round(v * 10);

/** Numbers in tenths, written short (".5", "-1.2") and run together where
 *  a path still reads them apart ("1.5-2.5.5" is 1.5, -2.5, .5). */
function numbers(list) {
  let out = '';
  let dotted = false;
  for (const t of list) {
    const v = String(t / 10).replace(/^(-?)0\./, '$1.');
    const tight = out === '' || v[0] === '-' || (v[0] === '.' && dotted);
    out += (tight ? '' : ' ') + v;
    dotted = v.includes('.');
  }
  return out;
}

/** A layer's rings as one path: an absolute start, then relative curves.
 *  Every point is rounded to a tenth before the steps between them are
 *  taken, so no rounding adds up along the ring. */
function pathOf(rings) {
  return rings
    .map((ring) => {
      const curves = smoothRing(ring);
      let [x, y] = curves[0][0].map(tenths);
      const start = numbers([x, y]);
      const steps = [];
      for (const b of curves) {
        const [c1, c2, e] = b.slice(1).map((q) => q.map(tenths));
        steps.push(c1[0] - x, c1[1] - y, c2[0] - x, c2[1] - y, e[0] - x, e[1] - y);
        [x, y] = e;
      }
      return `M${start}c${numbers(steps)}z`;
    })
    .join('');
}

const boxOf = (rings) =>
  rings.flat().reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]).map(Math.round);

/** How near the ground line an outline counts as standing on it, units. */
const FOOT = 6;

// ---- the tail's curl
//
// The export's tail is one flat shape. One line gives it the look of a
// curled tail: a spiral, CURL turns, round the middle of the tail's
// roundest part (the centre of the largest circle inside it), from near
// that middle out to CURL_REACH of that circle's radius, ending on the side
// that faces the tail's base so the line seems to come up from it. It
// winds the way the tail curls: toward the body. Drawn as one tapered
// shape, thin at its inner end, in CURL_FILL.

const CURL_FILL = '#a5612a';
/** Turns, the inner and outer radius as shares of the circle's, and the
 *  line's width at its inner and outer end, units. */
const CURL = { turns: 1.25, inner: 0.14, outer: 0.7, thin: 9, thick: 24 };

/** Even-odd: whether `pt` is inside `ring`. */
function insideRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The centre and radius of the largest circle inside `ring`, on a `step`
 *  grid. */
function roundest(ring, step = 4) {
  const box = boxOf([ring]);
  const edge = ring.filter((_, i) => i % 3 === 0);
  let best = { centre: [0, 0], radius: 0 };
  for (let y = box[1]; y <= box[3]; y += step) {
    for (let x = box[0]; x <= box[2]; x += step) {
      if (!insideRing([x, y], ring)) continue;
      let near = Infinity;
      for (const e of edge) near = Math.min(near, (e[0] - x) ** 2 + (e[1] - y) ** 2);
      if (near > best.radius ** 2) best = { centre: [x, y], radius: Math.sqrt(near) };
    }
  }
  return best;
}

/** The curl for a tail whose outline is `rings` on a body whose middle is
 *  at `bodyX`: one closed ring, its two sides and round ends. */
function tailCurl(rings, bodyX) {
  const ring = rings.reduce((big, r) => (r.length > big.length ? r : big));
  const { centre, radius } = roundest(ring);
  // The base: where the tail meets the ground under the body.
  const base = ring.reduce((low, q) => (q[1] > low[1] || (q[1] === low[1] && Math.abs(q[0] - bodyX) < Math.abs(low[0] - bodyX)) ? q : low));
  const end = Math.atan2(base[1] - centre[1], base[0] - centre[0]);
  // Inward along the tail's curl: clockwise on screen (y down) when the
  // body is to the right of the curl.
  const sense = bodyX >= centre[0] ? 1 : -1;
  const steps = 160;
  const spine = Array.from({ length: steps + 1 }, (_, k) => {
    const t = k / steps; // 0 at the outer end, 1 at the inner
    const a = end + sense * t * CURL.turns * 2 * Math.PI;
    const r = radius * (CURL.outer + (CURL.inner - CURL.outer) * t);
    return { at: [centre[0] + r * Math.cos(a), centre[1] + r * Math.sin(a)], w: (CURL.thick + (CURL.thin - CURL.thick) * t) / 2 };
  });
  const normal = (k) => {
    const a = spine[Math.max(0, k - 1)].at;
    const b = spine[Math.min(steps, k + 1)].at;
    const t = unit(sub(b, a));
    return [-t[1], t[0]];
  };
  const left = spine.map((s, k) => add(s.at, mul(normal(k), s.w)));
  const right = spine.map((s, k) => sub(s.at, mul(normal(k), s.w)));
  // Round ends: half circles from one side to the other.
  const cap = (k, from) => {
    const s = spine[k];
    const n = normal(k);
    const a0 = Math.atan2(from * n[1], from * n[0]);
    return Array.from({ length: 13 }, (_, j) => {
      const a = a0 + (Math.PI * j) / 12 * (k === 0 ? -1 : 1) * from;
      return [s.at[0] + s.w * Math.cos(a), s.at[1] + s.w * Math.sin(a)];
    }).slice(1, -1);
  };
  return [[...left, ...cap(steps, 1), ...right.reverse(), ...cap(0, -1)]];
}

// ---- the arms (poses.py's measurements, in reference units)

const S = ([x, y]) => [(x + 1.8) * 10, (y - 129.6) * 10];
const AXIS = 63.7;
const mirror = ([x, y]) => [2 * AXIS - x, y];
const ARM_R = 7;
const BODY = { x0: 40, y0: 190, x1: 87.8, y1: 250, r: 9 };

const fix = (v) => Math.round(v * 10) / 10;
/** A reference point in drawing units, moved down by `dy`. */
const at = (p, dy) => {
  const [x, y] = S(p);
  return [x, y + dy];
};
function capsule(p0, p1, r, dy) {
  const [a, b] = [at(p0, dy), at(p1, dy)];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const n = [-u[1] * r * 10, u[0] * r * 10];
  const R = fix(r * 10);
  const p = (q, s) => `${fix(q[0] + s * n[0])} ${fix(q[1] + s * n[1])}`;
  return `M${p(a, 1)}L${p(b, 1)}A${R} ${R} 0 0 0 ${p(b, -1)}L${p(a, -1)}A${R} ${R} 0 0 0 ${p(a, 1)}Z`;
}
function armOut(angle, reach, shoulder = [82.5, 213]) {
  const a = (angle * Math.PI) / 180;
  return [shoulder, [shoulder[0] + reach * Math.cos(a), shoulder[1] - reach * Math.sin(a)]];
}
function arm(side, [shoulder, tip], dy) {
  const [s, t] = side === 'left' ? [mirror(shoulder), mirror(tip)] : [shoulder, tip];
  return { side, d: capsule(s, t, ARM_R, dy), cut: capsule(s, t, ARM_R + 2.8, dy), pivot: at(s, dy).map(fix) };
}
/** The body's block (kept when an arm is cut out of the fur). */
function bodyPath(dy) {
  const [bx0, by0] = at([BODY.x0, BODY.y0], dy).map(fix);
  const [bx1, by1] = at([BODY.x1, BODY.y1], dy).map(fix);
  return `M${bx0 + 90} ${by0}H${bx1 - 90}A90 90 0 0 1 ${bx1} ${by0 + 90}V${by1}H${bx0}V${by0 + 90}A90 90 0 0 1 ${bx0 + 90} ${by0}Z`;
}
/** Where every pose stands: the standing body's bottom edge. */
const GROUND = Math.round(S([0, BODY.y1])[1]);

const ARMS = {
  wave: [['right', armOut(44, 25.5)]],
  cheer: [['left', armOut(47, 26)], ['right', armOut(47, 26)]],
  point: [['right', armOut(14, 22, [82.5, 217])]],
};

/** The middle of the standing body, across: the curl winds toward it. */
const MIDDLE_X = Math.round(S([(BODY.x0 + BODY.x1) / 2, 0])[0]);

// ---- the poses

const poses = {};
for (const name of POSES) {
  const svg = fs.readFileSync(path.join(dir, 'svg', `sapling-squirrel-${name}.svg`), 'utf8');
  const found = [...svg.matchAll(/<path fill="([^"]*)"(?: fill-opacity="([^"]*)")?[^>]*? d="([^"]*)"/g)].map((m) => ({ fill: m[1], rings: parse(m[3]) }));
  // Onto the ground: the lowest of the tail (the first layer) and the fur.
  const lowest = Math.max(...[found[0], found.find((l) => l.fill === FUR)].map((l) => boxOf(l.rings)[3]));
  const dy = GROUND - lowest;
  const layers = found.map((l) => ({ fill: l.fill, rings: l.rings.map((r) => r.map(([x, y]) => [x, y + dy])) }));
  let furSeen = false;
  const parts = layers.map((l, i) => {
    if (i === 0) {
      const curl = { fill: CURL_FILL, d: pathOf(tailCurl(l.rings, MIDDLE_X)) };
      return { fill: l.fill, d: pathOf(l.rings), part: 'tail', box: boxOf(l.rings), detail: [curl] };
    }
    let part;
    if (i === 0) part = 'tail';
    else if (l.fill === FUR && !furSeen) {
      part = 'fur';
      furSeen = true;
    } else if (l.fill === EYE) part = 'eye';
    else if (l.fill === SHINE && layers[i - 1]?.fill === EYE) part = 'shine';
    else if (l.fill === SPROUT && i === layers.length - 1) part = 'sprout';
    return { fill: l.fill, d: pathOf(l.rings), ...(part ? { part } : {}), box: boxOf(l.rings) };
  });
  // Where it touches the ground: the span of every outline within FOOT of
  // the line (the tail's base and the feet), so its shadow sits under
  // what stands, not under an arm held out to the side.
  const touching = layers.flatMap((l) => l.rings.flat()).filter(([, y]) => y >= GROUND - FOOT).map(([x]) => x);
  const ground = [Math.floor(Math.min(...touching)), Math.ceil(Math.max(...touching))];
  poses[name] = { parts, ground, ...(ARMS[name] ? { arms: ARMS[name].map(([side, bone]) => arm(side, bone, dy)), keep: bodyPath(dy) } : {}) };
}

const HEAD = '/* Generated by scripts/squirrel/build-poses.mjs from the designer\'s export (sapling-squirrel-final): do not edit by hand. */';
const CONST = (name) => name.toUpperCase();

// The drawing's types and its ground: what every pose file and the
// component share.
const drawing = `${HEAD}

/**
 * The squirrel's drawing. Each pose (poses/<name>.ts, one file each so a
 * page bundles only the poses it shows) is its layers back to front, in
 * drawing units (about 1,000 wide); the fills are the drawing's own
 * colours, like an image's. Each layer has its box [x0, y0, x1, y1], and a
 * layer the squirrel moves has a \`part\`; the tail's curl (one spiral line
 * on it) is its \`detail\`, drawn over it and moved with it. Every pose stands on GROUND. A pose that moves
 * an arm has \`arms\`: each arm's shape, the cut that takes it out of the
 * fur, and its shoulder; and \`keep\`, the body's block, which no cut takes.
 * \`ground\` is the span [x0, x1] where it touches the ground (its shadow's).
 */
export type Part = 'tail' | 'fur' | 'eye' | 'shine' | 'sprout';
export interface Layer { fill: string; d: string; part?: Part; box: [number, number, number, number]; detail?: { fill: string; d: string }[] }
export interface Arm { side: 'left' | 'right'; d: string; cut: string; pivot: [number, number] }
export interface Pose { parts: Layer[]; ground: [number, number]; arms?: Arm[]; keep?: string }
export type PoseName = ${POSES.map((p) => `'${p}'`).join(' | ')};

/** Where every pose stands: its lowest point is on this line. */
export const GROUND = ${GROUND};

/** The middle of a standing squirrel's body, across. */
export const MIDDLE = ${MIDDLE_X};
`;
const files = [['drawing.ts', drawing]];
for (const name of POSES) {
  files.push([`poses/${name}.ts`, `${HEAD}\nimport type { Pose } from '../drawing';\n\nexport const ${CONST(name)}: Pose = ${JSON.stringify(poses[name])};\n`]);
}
files.push([
  'poses/index.ts',
  `${HEAD}\n// Every pose, for the tests; a page imports the poses it shows from their own files.\nimport type { Pose, PoseName } from '../drawing';\n${POSES.map((n) => `import { ${CONST(n)} } from './${n}';`).join('\n')}\n\nexport const ALL_POSES: Record<PoseName, Pose> = { ${POSES.map((n) => `${n}: ${CONST(n)}`).join(', ')} };\n`,
]);
fs.mkdirSync(new URL('poses/', OUT), { recursive: true });
for (const [file, text] of files) fs.writeFileSync(new URL(file, OUT), text);
const sizes = POSES.map((n) => `${n} ${(JSON.stringify(poses[n]).length / 1024).toFixed(1)}k`);
console.log(`wrote ${files.length} files under ${OUT.pathname}: ${sizes.join(', ')}`);
