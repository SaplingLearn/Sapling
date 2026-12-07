/**
 * The lines drawn on the map, as SVG path data in world units: the links
 * (one path per course and kind), a hovered concept's neighbourhood, and the
 * route, trace, what-if and bridge lines (build spec M19, M20, M26–M29).
 * Pure geometry, ported from the prototype's `renderVals`.
 */
import { CX, CY, linkScale, type Pt } from "./camera";
import type { Scene } from "./scene";

export type Link = { source: string; target: string; anchor: boolean };

const seg = (a: Pt, b: Pt) => `M${a.x.toFixed(1)},${a.y.toFixed(1)}L${b.x.toFixed(1)},${b.y.toFixed(1)}`;
const line = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");

export type CourseLinks = { courseId: string; anchor: boolean; d: string };

/** One path per course and kind (spokes, concept links). */
export function linkPaths(links: Link[], pos: ReadonlyMap<string, Pt>, courseOf: (id: string) => string): CourseLinks[] {
  const paths = new Map<string, CourseLinks>();
  for (const l of links) {
    const a = pos.get(l.source);
    const b = pos.get(l.target);
    if (!a || !b) continue;
    const courseId = courseOf(l.source);
    const key = `${l.anchor ? "a" : "e"}:${courseId}`;
    const cur = paths.get(key) ?? { courseId, anchor: l.anchor, d: "" };
    cur.d += seg(a, b);
    paths.set(key, cur);
  }
  return [...paths.values()];
}

/** Link widths, world units (M20): thinning to hairlines at far zoom. */
export function linkWidths(s: number, lean: number): { anchor: number; edge: number } {
  const k = linkScale(s);
  return { anchor: (1.8 + (0.9 / s - 1.8) * lean) * k, edge: (4.16 + (1.2 / s - 4.16) * lean) * k };
}

/** Link opacities (M20). `dim` is `scene.linkDim`. */
export function linkOpacity(mastery: boolean, lean: number, dim: number): { anchor: number; edge: number } {
  return { anchor: (mastery ? 0.14 : 0.22) * (1 + lean * 0.9) * dim, edge: (mastery ? 0.2 : 0.32) * (1 + lean * 0.7) * dim };
}

/** The hovered concept's links down to what it needs and up to what it unlocks (M19). */
export function hoverPaths(links: Link[], pos: ReadonlyMap<string, Pt>, hover: NonNullable<Scene["hover"]>): { up: string; down: string } {
  let up = "";
  let down = "";
  for (const l of links) {
    if (l.anchor) continue;
    const a = pos.get(l.source);
    const b = pos.get(l.target);
    if (!a || !b) continue;
    if (hover.up.has(l.source) && (l.target === hover.id || hover.up.has(l.target))) up += seg(a, b);
    if (hover.down.has(l.target) && (l.source === hover.id || hover.down.has(l.source))) down += seg(a, b);
  }
  return { up, down };
}

/** Every link touching one concept, for the 4.6px focus line. */
export function ownPaths(links: Link[], pos: ReadonlyMap<string, Pt>, id: string): string {
  let d = "";
  for (const l of links) {
    if (l.source !== id && l.target !== id) continue;
    const a = pos.get(l.source);
    const b = pos.get(l.target);
    if (a && b) d += seg(a, b);
  }
  return d;
}

/** A line through concepts in order (a route, a trace). */
export function chainPath(ids: readonly string[], pos: ReadonlyMap<string, Pt>): string {
  return line(ids.map((id) => pos.get(id)).filter((p): p is Pt => !!p));
}

/** The links out of each pretend-mastered concept (M29). */
export function whatIfPath(links: Link[], pos: ReadonlyMap<string, Pt>, picked: ReadonlySet<string>): string {
  let d = "";
  for (const l of links) {
    if (l.anchor || !picked.has(l.source)) continue;
    const a = pos.get(l.source);
    const b = pos.get(l.target);
    if (a && b) d += seg(a, b);
  }
  return d;
}

export type Arc = {
  /** The curve, cut short of both concepts. */
  d: string;
  /** The arrowhead at the concept to learn. */
  head: string;
  /** Where the "same idea" pill sits, world units. */
  mid: Pt;
};

/**
 * A bridge's arc (M26): from the concept known (`from`) to the one to learn
 * (`to`), bowing away from the map's centre, its control point 20% of the
 * length off the midpoint. `s` is the zoom, for the parts sized on screen.
 */
export function bridgeArc(from: Pt, to: Pt, fromR: number, toR: number, s: number): Arc {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const k = 0.2 * len;
  const nx = -dy / len;
  const ny = dx / len;
  let cx = mx + nx * k;
  let cy = my + ny * k;
  if (Math.hypot(cx - CX, cy - CY) < Math.hypot(mx - nx * k - CX, my - ny * k - CY)) {
    cx = mx - nx * k;
    cy = my - ny * k;
  }
  const cut = (p: Pt, r: number): Pt => {
    const vx = cx - p.x;
    const vy = cy - p.y;
    const l = Math.hypot(vx, vy) || 1;
    return { x: p.x + (vx / l) * r, y: p.y + (vy / l) * r };
  };
  const s0 = cut(from, fromR + 4 / s);
  const e0 = cut(to, toR + 5 / s);
  let ux = e0.x - cx;
  let uy = e0.y - cy;
  const ul = Math.hypot(ux, uy) || 1;
  const h = 11 / s;
  ux /= ul;
  uy /= ul;
  const f = (n: number) => n.toFixed(1);
  return {
    d: `M${f(s0.x)},${f(s0.y)}Q${f(cx)},${f(cy)} ${f(e0.x)},${f(e0.y)}`,
    head: `M${f(e0.x)},${f(e0.y)}L${f(e0.x - ux * h - uy * h * 0.55)},${f(e0.y - uy * h + ux * h * 0.55)}L${f(e0.x - ux * h + uy * h * 0.55)},${f(e0.y - uy * h - ux * h * 0.55)}Z`,
    mid: { x: 0.25 * from.x + 0.5 * cx + 0.25 * to.x, y: 0.25 * from.y + 0.5 * cy + 0.25 * to.y },
  };
}
