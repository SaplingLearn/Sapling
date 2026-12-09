/**
 * The closing's map: a field of unnamed points and the links between near
 * ones, drawn the way the page's semester map (the constellation act)
 * draws its points (flat blobs, thin straight links, a few bigger hubs),
 * mostly in the greens of things known, round the heading and the button.
 * No course names: the owner found the named course clusters that stood
 * here "irrelevant" (2026-12-09). Pure data and geometry: nothing here
 * touches the DOM.
 *
 * Each point's look (size, colour) is fixed; where the points sit is the
 * layout's (scatter): they fill whatever room the words, the button's row
 * and the squirrel leave, spread evenly, the same on every load. Each
 * links to its one or two nearest neighbours, never across the words. On
 * a wide window the nearest point right of the button links into it, and
 * the map grows out of the button: that link first, then every point and
 * link in order of its distance from the button.
 */
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { XTIER } from '@/lib/landing/course';

export interface MapPoint {
  /** Also the blob's seed, so its outline is the same on every render. */
  id: string;
  /** Radius, px. */
  r: number;
  fill: string;
}

/** A seeded random in [0, 1) (mulberry32), so the map is the same on every load. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The colours, by weight: mostly the greens of what is known. */
const COLOURS: [string, number][] = [
  [XTIER.mastered, 0.24],
  [MASTERY_PALETTE.mastered, 0.26],
  [XTIER.learning, 0.18],
  [MASTERY_PALETTE.unexplored, 0.16],
  [MASTERY_PALETTE.learning, 0.1],
  [MASTERY_PALETTE.struggling, 0.06],
];

function colourFor(r: number): string {
  let left = r;
  for (const [fill, weight] of COLOURS) {
    left -= weight;
    if (left < 0) return fill;
  }
  return COLOURS[0][0];
}

/** Every point the map may show, in the order the layout places them. One
 *  in twelve is a hub (a bigger green blob), about a fifth are middling,
 *  the rest small. */
export const POINTS: MapPoint[] = (() => {
  const random = seeded(0xc105e);
  return Array.from({ length: 72 }, (_, i) => {
    const hub = i % 12 === 5;
    const size = random();
    const r = hub ? 9 + 3 * size : size < 0.22 ? 5 + 2 * random() : 2.5 + 2 * random();
    return { id: `cta-point-${i}`, r, fill: hub ? XTIER.mastered : colourFor(random()) };
  });
})();

/** Most links the map draws. */
export const LINK_MAX = 110;

/** The wide layout from this width (the link into the button's side). */
export const WIDE_FROM = 960;

export interface Placed {
  x: number;
  y: number;
  r: number;
}

/** A box in the section to keep clear (the words, the button's row). */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Layout {
  wide: boolean;
  /** Per point, its place, or null where there is no room for it. */
  points: (Placed | null)[];
  /** Links as point index pairs, the one nearer the button first. */
  links: [number, number][];
  /** The point linked into the button's side, if one is. */
  bridge: number | null;
  /** When each point arrives, as a share of the progress. */
  at: number[];
  /** The button's centre and half size, in the section's box. */
  button: { x: number; y: number; hw: number; hh: number };
}

/** Whether the segment a-b passes through `r` grown by `pad` (Liang-Barsky). */
function crosses(a: Placed, b: Placed, r: Rect, pad: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  let t0 = 0, t1 = 1;
  const sides: [number, number][] = [
    [-dx, a.x - (r.x0 - pad)],
    [dx, r.x1 + pad - a.x],
    [-dy, a.y - (r.y0 - pad)],
    [dy, r.y1 + pad - a.y],
  ];
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** The points spread over the room in a `w` x `h` section outside `clear`:
 *  one for about every 17,000 px² (14,000 narrow), no two nearer than the
 *  share of room each has. */
function scatter(w: number, h: number, clear: Rect[], wide: boolean): (Placed | null)[] {
  const random = seeded(0x5a9712);
  const count = Math.min(POINTS.length, Math.round((w * h) / (wide ? 17000 : 14000)));
  const apart = Math.sqrt((w * h) / (count * 2.2));
  const out: Placed[] = [];
  for (let k = 0; k < count * 90 && out.length < count; k++) {
    const { r } = POINTS[out.length];
    const x = 16 + r + random() * (w - 32 - 2 * r);
    const y = 24 + r + random() * (h - 48 - 2 * r);
    const pad = 22 + r;
    if (clear.some((c) => x > c.x0 - pad && x < c.x1 + pad && y > c.y0 - pad && y < c.y1 + pad)) continue;
    if (out.some((m) => Math.hypot(m.x - x, m.y - y) < Math.max(apart, m.r + r + 30))) continue;
    out.push({ x, y, r });
  }
  return POINTS.map((_, i) => out[i] ?? null);
}

/** Each point to its nearest neighbour, and every other one to its second
 *  too, within reach, never across `clear`, at most three links a point. */
function linksOf(points: (Placed | null)[], clear: Rect[], reach: number): [number, number][] {
  const placed = points.flatMap((p, i) => (p ? [{ i, p }] : []));
  const degree = new Map<number, number>();
  const seen = new Set<string>();
  const out: [number, number][] = [];
  const full = (i: number) => (degree.get(i) ?? 0) >= 3;
  for (const { i, p: a } of placed) {
    const near = placed
      .filter(({ i: j }) => j !== i)
      .map(({ i: j, p: b }) => ({ j, b, d: Math.hypot(b.x - a.x, b.y - a.y) }))
      .filter(({ d }) => d < reach)
      .sort((u, v) => u.d - v.d);
    let made = 0;
    for (const { j, b } of near) {
      if (made >= (i % 2 ? 2 : 1) || out.length >= LINK_MAX) break;
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (seen.has(key) || full(i) || full(j) || clear.some((c) => crosses(a, b, c, 8))) continue;
      seen.add(key);
      out.push([i, j]);
      degree.set(i, (degree.get(i) ?? 0) + 1);
      degree.set(j, (degree.get(j) ?? 0) + 1);
      made++;
    }
  }
  return out;
}

/**
 * Where everything sits in a section `w` x `h` whose button is centred at
 * (bx, by) with half size (hw, hh); `wide` is whether the window is
 * WIDE_FROM or wider and `clear` the boxes the map keeps off.
 */
export function layoutMap(w: number, h: number, button: Layout['button'], wide: boolean, clear: Rect[] = []): Layout {
  const points = scatter(w, h, clear, wide);
  const count = points.filter(Boolean).length || 1;
  const reach = Math.sqrt((w * h) / (count * 2.2)) * 1.9;
  const from = (p: Placed) => Math.hypot(p.x - button.x, p.y - button.y);
  const far = Math.max(1, ...points.map((p) => (p ? from(p) : 0)));
  const at = points.map((p) => (p ? 0.04 + 0.5 * (from(p) / far) : 1));
  const links = linksOf(points, clear, reach).map(([i, j]): [number, number] => (at[i] <= at[j] ? [i, j] : [j, i]));
  // The point nearest the button's right side, within reach, links into it.
  let bridge: number | null = null;
  if (wide) {
    let best = reach * 1.4;
    points.forEach((p, i) => {
      const d = p && p.x > button.x + button.hw + 20 ? from(p) : Infinity;
      if (d < best) [best, bridge] = [d, i];
    });
  }
  return { wide, points, links, bridge, at, button };
}

/** The timeline: each point grows in over POINT_SPAN of the progress from
 *  its `at`; a link draws over LINK_SPAN once its nearer end is in; the
 *  bridge first. */
export const POINT_SPAN = 0.16;
export const LINK_SPAN = 0.18;
export const BRIDGE: [number, number] = [0, 0.16];

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Smoothstep of `v` over [a, b]. */
export const ramp = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
