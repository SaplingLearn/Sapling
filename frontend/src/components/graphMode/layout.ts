/**
 * Where Graph Mode puts each node: the house course layout
 * (`lib/graph/radialLayout.ts::planRadial`), read once as fixed positions.
 * Graph Mode is a map to read and point at, so nothing drifts; the home
 * screen's living graph keeps its own simulation and its own zoom.
 */
import type { GraphEdge, GraphNode } from "@/lib/data";
import { courseLinks, planBounds, planRadial, splitEdges } from "@/lib/graph/radialLayout";
import { radiusFor } from "@/lib/graph/nodeStyle";

export type Pt = { x: number; y: number };
export type Placed = {
  pos: Map<string, Pt>;
  radius: Map<string, number>;
  /** The lines to draw: concept links, then each course root's spokes. */
  links: GraphEdge[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

/** The plan's own canvas; the view fits whatever it produces. */
const PLAN_W = 1440;
const PLAN_H = 900;

export function placeGraph(nodes: GraphNode[], edges: GraphEdge[]): Placed {
  const { concept } = splitEdges(nodes, edges);
  const plan = planRadial(nodes, concept, PLAN_W, PLAN_H);
  const pos = new Map<string, Pt>();
  const radius = new Map<string, number>();
  for (const n of nodes) {
    radius.set(n.id, radiusFor(n.mastery_score, !!n.is_subject_root));
    const centre = plan.centers.get(n.id);
    if (centre) {
      pos.set(n.id, centre);
      continue;
    }
    const o = plan.orbit.get(n.id);
    const c = (o?.rootId && plan.centers.get(o.rootId)) || plan.middle;
    pos.set(n.id, { x: c.x + Math.cos(o?.angle ?? 0) * (o?.radius ?? 80), y: c.y + Math.sin(o?.angle ?? 0) * (o?.radius ?? 80) });
  }
  const bounds = planBounds(plan, PLAN_W, PLAN_H) ?? { minX: 0, minY: 0, maxX: PLAN_W, maxY: PLAN_H };
  return { pos, radius, bounds, links: [...concept, ...courseLinks(plan)] };
}

export type View = { x: number; y: number; s: number };

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 2.5;
export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/** The view that shows the whole map in a `w`×`h` window with room for the panels. */
export function fitView(b: Placed["bounds"], w: number, h: number, pad = 120): View {
  const s = clampScale(Math.min((w - 2 * pad) / Math.max(1, b.maxX - b.minX), (h - 2 * pad) / Math.max(1, b.maxY - b.minY)));
  return { s, x: w / 2 - ((b.minX + b.maxX) / 2) * s, y: h / 2 - ((b.minY + b.maxY) / 2) * s };
}

/** Zoom by `f` keeping the screen point `at` where it is. */
export function zoomAt(v: View, f: number, at: Pt): View {
  const s = clampScale(v.s * f);
  const k = s / v.s;
  return { s, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k };
}

/** Centre the world point `p` in the window, at scale `s`. */
export function centreOn(p: Pt, w: number, h: number, s: number): View {
  return { s, x: w / 2 - p.x * s, y: h / 2 - p.y * s };
}

/** A tile's centre offset from its concept along the down-right diagonal, in screen px, so it rests on the rim. */
export function tileOffset(screenRadius: number): number {
  return (screenRadius + 11.5) * 0.7071;
}
