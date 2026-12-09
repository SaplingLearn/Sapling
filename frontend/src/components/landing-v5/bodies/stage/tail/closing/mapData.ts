/**
 * The closing's map: the old CTA's two course clusters (PY 205, HI 210), as
 * the page's graph draws a course (a labelled course node, flat blob
 * concepts in the mastery colours, straight links), and where they sit
 * round the button. Pure data and geometry: nothing here touches the DOM.
 *
 * Wide (from WIDE_FROM px): HI 210 beside the button, its nearest concept
 * linked into the button's side (the bridge); PY 205 low on the left, below
 * and outside the squirrel that stands beside the button pointing at it
 * (StageClosing), with no bridge, since its line would run through the
 * squirrel. Narrow: PY 205 in the band above the headline, HI 210 in the
 * band under the button, no bridges. Unlinked motes fill the room left.
 *
 * The timeline is one progress, 0..1 (useClosingMap): the clusters drift in
 * from the edges, their links draw outward from each course node, each
 * concept grows and takes its colours as its link reaches it, the bridges
 * reach the button.
 */
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { DRAG_CLUSTERS } from '@/lib/landing/dragClusters';

export type Tier = 'struggling' | 'learning' | 'mastered';
type LabelSide = 'above' | 'below' | 'left' | 'right';

export interface MapNode {
  /** Also the blob's seed, so its outline is the same on every render. */
  id: string;
  label: string;
  hub?: boolean;
  /** Radius at rest, px at the full scale. */
  r: number;
  /** Wide: px outward from the button's near side, and down from its middle. */
  wide: [number, number];
  /** Narrow: px from the cluster's corner (PY 205 the section's top left,
   *  HI 210 its bottom right, x measured inward). */
  narrow: [number, number];
  labelWide: LabelSide;
  labelNarrow: LabelSide;
  /** The colours a concept takes as it grows, in order. */
  tiers?: Tier[];
}

export interface MapCluster {
  code: string;
  colour: string;
  /** Left of the button (-1) or right (1); narrow: top (-1) or bottom (1). */
  side: -1 | 1;
  nodes: MapNode[];
  /** Links as node index pairs, drawn from the first to the second, in order. */
  edges: [number, number][];
  /** The node that links into the button (wide only), if one does. */
  bridge?: number;
}

const colourOf = (code: string, fallback: string) => DRAG_CLUSTERS.find((c) => c.code === code)?.color ?? fallback;

export const CLUSTERS: MapCluster[] = [
  {
    code: 'PY 205',
    colour: colourOf('PY 205', 'hsl(28 52% 42%)'),
    side: -1,
    nodes: [
      { id: 'cta-py205', label: 'General Physics', hub: true, r: 15, wide: [430, 150], narrow: [80, 64], labelWide: 'above', labelNarrow: 'above' },
      { id: 'cta-kinematics', label: 'Kinematics', r: 10, wide: [500, 250], narrow: [106, 116], labelWide: 'below', labelNarrow: 'below', tiers: ['learning', 'mastered'] },
      { id: 'cta-momentum', label: 'Momentum', r: 11, wide: [280, 214], narrow: [196, 52], labelWide: 'below', labelNarrow: 'above', tiers: ['learning', 'mastered'] },
      { id: 'cta-torque', label: 'Torque', r: 8, wide: [372, 290], narrow: [236, 108], labelWide: 'below', labelNarrow: 'below', tiers: ['struggling', 'learning'] },
    ],
    edges: [[0, 1], [0, 2], [1, 3]],
  },
  {
    code: 'HI 210',
    colour: colourOf('HI 210', 'hsl(0 38% 46%)'),
    side: 1,
    nodes: [
      { id: 'cta-hi210', label: 'American History', hub: true, r: 15, wide: [356, 72], narrow: [88, 64], labelWide: 'below', labelNarrow: 'below' },
      { id: 'cta-reconstruction', label: 'Reconstruction', r: 9, wide: [306, -70], narrow: [150, 110], labelWide: 'above', labelNarrow: 'above', tiers: ['struggling', 'learning'] },
      { id: 'cta-reform', label: 'Reform acts', r: 10, wide: [178, 16], narrow: [236, 66], labelWide: 'below', labelNarrow: 'below', tiers: ['learning', 'mastered'] },
    ],
    edges: [[0, 1], [1, 2]],
    bridge: 2,
  },
];

/** Unlinked points, as the act's unnamed fillers: each one's look is fixed
 *  (radius and colour); where they sit, and how many show, is the
 *  layout's (scatter), so they fill whatever room the words leave. */
export const MOTES: { id: string; r: number; tier: Tier | 'unexplored' }[] = Array.from({ length: 34 }, (_, i) => ({
  id: `cta-mote-${i}`,
  r: 2.5 + ((i * 7) % 5) * 0.8,
  tier: (['unexplored', 'mastered', 'unexplored', 'learning', 'unexplored', 'struggling', 'mastered', 'unexplored', 'learning'] as const)[i % 9],
}));

export const FILL = MASTERY_PALETTE;

/** The wide layout from this width (the clusters need the button's sides). */
export const WIDE_FROM = 960;
/** The widest reach of a cluster from the button, label included, px. */
const REACH = 540;

export interface Placed {
  x: number;
  y: number;
  r: number;
}

export interface Layout {
  wide: boolean;
  /** Node places, per cluster, per node. */
  nodes: Placed[][];
  /** Per mote, its place, or null where there is no room for it. */
  motes: (Placed | null)[];
  /** The button's centre and half size, in the section's box. */
  button: { x: number; y: number; hw: number; hh: number };
}

/** A box in the section to keep clear (the words, the button's row). */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A seeded random in [0, 1) (mulberry32), so the scatter is the same on
 *  every load. */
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

/** Where a node's name sits, roughly (13 px type, 15 px on a course node):
 *  kept clear of the motes. */
function nameBox(n: MapNode, at: Placed, side: LabelSide): Rect {
  const w = n.label.length * (n.hub ? 8.6 : 7.2) + 8;
  const g = at.r + 8;
  if (side === 'above') return { x0: at.x - w / 2, y0: at.y - g - 22, x1: at.x + w / 2, y1: at.y };
  if (side === 'below') return { x0: at.x - w / 2, y0: at.y, x1: at.x + w / 2, y1: at.y + g + 22 };
  if (side === 'left') return { x0: at.x - g - w, y0: at.y - 12, x1: at.x, y1: at.y + 12 };
  return { x0: at.x, y0: at.y - 12, x1: at.x + g + w, y1: at.y + 12 };
}

/**
 * The motes, spread over the room left in a `w` x `h` section: never in
 * `clear` (with a margin) or on a node or its name, and no two nearer than
 * the share of room each one has, so they spread evenly. One mote for about
 * every 30,000 px² (26,000 narrow), at most MOTES.length.
 */
function scatter(w: number, h: number, clear: Rect[], nodes: Placed[], wide: boolean): (Placed | null)[] {
  const random = seeded(0x5a9712);
  const count = Math.min(MOTES.length, Math.round((w * h) / (wide ? 30000 : 26000)));
  const apart = Math.sqrt((w * h) / (count * 2.4));
  const out: Placed[] = [];
  for (let k = 0; k < count * 80 && out.length < count; k++) {
    const x = 18 + random() * (w - 36);
    const y = 28 + random() * (h - 56);
    if (clear.some((r) => x > r.x0 - 24 && x < r.x1 + 24 && y > r.y0 - 24 && y < r.y1 + 24)) continue;
    if (nodes.some((n) => Math.hypot(n.x - x, n.y - y) < n.r + 40)) continue;
    if (out.some((m) => Math.hypot(m.x - x, m.y - y) < apart)) continue;
    out.push({ x, y, r: MOTES[out.length].r });
  }
  return MOTES.map((_, i) => out[i] ?? null);
}

/**
 * Where everything sits in a section `w` x `h` whose button is centred at
 * (bx, by) with half size (hw, hh); `gutter` is the page's side gutter,
 * `wide` whether the window is WIDE_FROM or wider (the labels' sides follow
 * the same media query) and `clear` the boxes the motes keep off.
 */
export function layoutMap(w: number, h: number, button: Layout['button'], gutter: number, wide: boolean, clear: Rect[] = []): Layout {
  const { x: bx, y: by, hw } = button;
  const s = wide ? Math.min(1, w / 1440, (bx - hw - gutter) / REACH) : Math.min(1, w / 390);
  const rs = Math.max(0.8, s);
  const nodes = CLUSTERS.map((c) => c.nodes.map((n) => {
    if (wide) return { x: bx + c.side * (hw + n.wide[0] * s), y: by + n.wide[1] * s, r: n.r * rs };
    // Narrow: from the cluster's corner, x inward (past the phone's 22 px
    // gutter by the page's own).
    const inset = Math.max(0, gutter - 22) + n.narrow[0] * s;
    const x = c.side < 0 ? inset : w - inset;
    const y = c.side < 0 ? n.narrow[1] : h - n.narrow[1];
    return { x, y, r: n.r * 0.85 };
  }));
  const names = CLUSTERS.flatMap((c, ci) => c.nodes.map((n, ni) => nameBox(n, nodes[ci][ni], wide ? n.labelWide : n.labelNarrow)));
  const motes = scatter(w, h, [...clear, ...names], nodes.flat(), wide);
  return { wide, nodes, motes, button };
}

/** The timeline's moments, as shares of the one progress. */
export const ARRIVE: [number, number] = [0, 0.3];
const EDGE_START = 0.16;
const EDGE_STEP = 0.12;
const EDGE_SPAN = 0.17;
export const BRIDGE: [number, number] = [0.6, 0.82];
/** How long one colour takes to come in. */
export const TIER_SPAN = 0.08;

/** When each link draws: [start, end] per cluster, per edge. */
export const EDGE_AT: [number, number][][] = CLUSTERS.map((c) =>
  c.edges.map((_, i) => [EDGE_START + i * EDGE_STEP, EDGE_START + i * EDGE_STEP + EDGE_SPAN]),
);

/** When each of a concept's colours starts: the first as its link lands,
 *  the next ones after the cluster's last link, before the bridge. */
export const TIER_AT: number[][][] = CLUSTERS.map((c, ci) =>
  c.nodes.map((n, ni) => {
    if (!n.tiers) return [];
    const into = c.edges.findIndex(([, to]) => to === ni);
    const first = into >= 0 ? EDGE_AT[ci][into][1] - 0.02 : ARRIVE[1];
    return n.tiers.map((_, k) => (k === 0 ? first : Math.max(first + 0.1, BRIDGE[0] - 0.08 + 0.06 * (k - 1))));
  }),
);

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Smoothstep of `v` over [a, b]. */
export const ramp = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
