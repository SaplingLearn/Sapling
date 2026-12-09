/**
 * The closing's map: the old CTA's two course clusters (PY 205, HI 210), as
 * the page's graph draws a course (a labelled course node, flat blob
 * concepts in the mastery colours, straight links), and where they sit
 * round the button. Pure data and geometry: nothing here touches the DOM.
 *
 * Wide (from WIDE_FROM px): HI 210 beside the button, its nearest concept
 * linked into the button's side (the bridge); PY 205 low on the left, under
 * the squirrel that stands beside the button pointing at it (StageClosing),
 * with no bridge, since its line would run through the squirrel. Narrow:
 * PY 205 in the band above the headline, HI 210 in the band under the
 * button, no bridges.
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
      { id: 'cta-py205', label: 'General Physics', hub: true, r: 15, wide: [340, 92], narrow: [80, 64], labelWide: 'above', labelNarrow: 'above' },
      { id: 'cta-kinematics', label: 'Kinematics', r: 10, wide: [410, 196], narrow: [106, 116], labelWide: 'left', labelNarrow: 'below', tiers: ['learning', 'mastered'] },
      { id: 'cta-momentum', label: 'Momentum', r: 11, wide: [176, 150], narrow: [196, 52], labelWide: 'below', labelNarrow: 'above', tiers: ['learning', 'mastered'] },
      { id: 'cta-torque', label: 'Torque', r: 8, wide: [278, 240], narrow: [236, 108], labelWide: 'below', labelNarrow: 'below', tiers: ['struggling', 'learning'] },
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

/** Unlinked points, as the act's unnamed fillers: fractions of the section
 *  (wide; narrow keeps the two in the clear bands). */
export const MOTES: { id: string; at: [number, number]; r: number; tier: Tier | 'unexplored'; narrow: boolean }[] = [
  { id: 'cta-mote-a', at: [0.07, 0.2], r: 4, tier: 'unexplored', narrow: false },
  { id: 'cta-mote-b', at: [0.9, 0.24], r: 3.5, tier: 'mastered', narrow: true },
  { id: 'cta-mote-c', at: [0.93, 0.88], r: 4.5, tier: 'unexplored', narrow: false },
  { id: 'cta-mote-d', at: [0.15, 0.86], r: 3, tier: 'mastered', narrow: true },
];

export const FILL = MASTERY_PALETTE;

/** The wide layout from this width (the clusters need the button's sides). */
export const WIDE_FROM = 960;
/** The widest reach of a cluster from the button, label included, px. */
const REACH = 500;

export interface Placed {
  x: number;
  y: number;
  r: number;
}

export interface Layout {
  wide: boolean;
  /** Node places, per cluster, per node. */
  nodes: Placed[][];
  motes: (Placed | null)[];
  /** The button's centre and half size, in the section's box. */
  button: { x: number; y: number; hw: number; hh: number };
}

/**
 * Where everything sits in a section `w` x `h` whose button is centred at
 * (bx, by) with half size (hw, hh); `gutter` is the page's side gutter and
 * `wide` whether the window is WIDE_FROM or wider (the labels' sides follow
 * the same media query).
 */
export function layoutMap(w: number, h: number, button: Layout['button'], gutter: number, wide: boolean): Layout {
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
  const motes = MOTES.map((m) => (wide || m.narrow ? { x: m.at[0] * w, y: m.at[1] * h, r: m.r } : null));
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
