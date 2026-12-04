/**
 * Where the workspace's graph sits in its lane, as pure arithmetic on what
 * the graph drew (graphView measures it): the canvas the graph is drawn on,
 * where that canvas slides in a lane too small for a course, and which
 * marks to leave out at the lane's edges.
 *
 * The graph zooms to a course at 1.05x or more (KnowledgeGraph's own floor,
 * so its labels are never faded), and a course of the sample semester is
 * about 470 x 320 px of graph at that zoom. A lane that holds it (a wide
 * window) draws the graph in the lane, inset. A smaller one (a phone, a
 * tablet, the narrowest desktop) draws it on a canvas of at least
 * MIN_CANVAS and slides the canvas to frame the course: its box centred,
 * then moved only as far as it takes to keep the chosen concept and its
 * label inside the lane, never past the canvas's own edges.
 *
 * Nothing is sliced at the lane's edge: a label of the framed course that
 * the edge (or the zoom buttons) would cut is left out, and a node of
 * another course that is not wholly in the lane is left out altogether.
 */

export interface Box {
  w: number;
  h: number;
}

export interface Canvas extends Box {
  /** Where the canvas sits in the lane (px, from its top left). */
  x: number;
  y: number;
  /** The lane holds a course: no sliding. */
  roomy: boolean;
}

/** A box in px: left, top, right, bottom. */
export interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** One node as drawn, in the canvas's own coordinates. */
export interface DrawnNode {
  id: string;
  /** Its mark (the blob), without the hover target or the highlight ring. */
  mark: Rect | null;
  /** Its label (a concept's name, a hub's course code). */
  label: Rect | null;
}

export interface Offset {
  x: number;
  y: number;
}

/** What to leave out: labels of the framed course, whole nodes of others. */
export interface Trim {
  labels: ReadonlySet<string>;
  nodes: ReadonlySet<string>;
}

/** The graph's inset in a roomy lane; it draws into it (PlayGraph's BLEED). */
const INSET = 16;
/** The least canvas a course fits at the graph's least course zoom, labels
 *  and all (the largest, CS 112, is 466 x 300 px planned, at 1.05x). */
export const MIN_CANVAS: Box = { w: 540, h: 420 };
/** Room kept round the chosen concept, and round anything shown, at the
 *  lane's edge (px). */
const EDGE = 8;

export function canvasFor(lane: Box): Canvas {
  const w = lane.w - 2 * INSET;
  const h = lane.h - 2 * INSET;
  if (w >= MIN_CANVAS.w && h >= MIN_CANVAS.h) return { w, h, x: INSET, y: INSET, roomy: true };
  const cw = Math.max(lane.w, MIN_CANVAS.w);
  const ch = Math.max(lane.h, MIN_CANVAS.h);
  return { w: cw, h: ch, x: (lane.w - cw) / 2, y: (lane.h - ch) / 2, roomy: false };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  return { l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) };
}

const whole = (n: DrawnNode) => union(n.mark, n.label);
const shift = (r: Rect, o: Offset): Rect => ({ l: r.l + o.x, t: r.t + o.y, r: r.r + o.x, b: r.b + o.y });
const inside = (r: Rect, lane: Box) => r.l >= EDGE && r.t >= EDGE && r.r <= lane.w - EDGE && r.b <= lane.h - EDGE;
const meets = (a: Rect, b: Rect | null) => Boolean(b) && a.l < b!.r && a.r > b!.l && a.t < b!.b && a.b > b!.t;

/**
 * Where the canvas should sit (its offset in the lane) so the course of
 * `course` is framed: its box centred, then moved just enough to keep node
 * `targetId` with its label inside the lane, within the canvas's edges.
 */
export function framePan(nodes: readonly DrawnNode[], targetId: string, course: ReadonlySet<string>, lane: Box, canvas: Canvas): Offset {
  const box = nodes.filter((n) => course.has(n.id)).reduce<Rect | null>((acc, n) => union(acc, whole(n)), null);
  const target = nodes.find((n) => n.id === targetId);
  const keep = target ? whole(target) : null;
  let x = box ? lane.w / 2 - (box.l + box.r) / 2 : canvas.x;
  let y = box ? lane.h / 2 - (box.t + box.b) / 2 : canvas.y;
  if (keep) {
    x = clamp(x, EDGE - keep.l, lane.w - EDGE - keep.r);
    y = clamp(y, EDGE - keep.t, lane.h - EDGE - keep.b);
  }
  return { x: clamp(x, lane.w - canvas.w, 0), y: clamp(y, lane.h - canvas.h, 0) };
}

/**
 * With the canvas at `at` in the lane: the framed course's labels that the
 * lane's edge or `blocked` (the zoom buttons) would cut, and the nodes of
 * other courses not wholly inside the lane or under `blocked`. A `course`
 * of null frames the whole semester: only labels are left out then.
 */
export function trimFor(nodes: readonly DrawnNode[], at: Offset, lane: Box, course: ReadonlySet<string> | null, blocked: Rect | null): Trim {
  const labels = new Set<string>();
  const others = new Set<string>();
  for (const n of nodes) {
    if (!course || course.has(n.id)) {
      const label = n.label && shift(n.label, at);
      if (label && (!inside(label, lane) || meets(label, blocked))) labels.add(n.id);
      continue;
    }
    const drawn = whole(n);
    const r = drawn && shift(drawn, at);
    if (r && (!inside(r, lane) || meets(r, blocked))) others.add(n.id);
  }
  return { labels, nodes: others };
}
