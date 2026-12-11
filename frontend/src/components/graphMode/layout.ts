/**
 * Where Graph Mode puts each node: the house course layout
 * (`lib/graph/radialLayout.ts::planRadial`), read once as fixed positions in
 * the prototype's world (a 1440×900 stage whose centre, (720, 450), sits at
 * the window's centre). It is planned for the 55% opening zoom, so the map
 * fills what that view shows.
 *
 * The world is the same at every window size (build spec "Screen sizes"): a
 * bigger window shows more of the map round it, never a bigger map.
 */
import type { GraphEdge, GraphNode } from "@/lib/data";
import { courseLinks, planBounds, planRadial, splitEdges } from "@/lib/graph/radialLayout";
import { OPEN_ZOOM, STAGE_H, STAGE_W, type Bounds, type Pt } from "@/lib/graphMode/camera";

export type Placed = {
  pos: Map<string, Pt>;
  /** Concept-to-concept links, then each course root's spokes. */
  links: { source: string; target: string; anchor: boolean }[];
  /** What panning is held inside and the minimap draws. */
  bounds: Bounds;
};

/** The minimap's thumbnail, in px: the bounds keep its shape. */
export const MINIMAP = { w: 216, h: 148 } as const;
/** Room round the outermost marks, in world units. */
const PAD = 150;

/** The plan's box, padded and widened to the minimap's shape. */
function boundsOf(box: { minX: number; minY: number; maxX: number; maxY: number } | null): Bounds {
  const b = box ?? { minX: 0, minY: 0, maxX: STAGE_W, maxY: STAGE_H };
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  let w = b.maxX - b.minX + 2 * PAD;
  let h = b.maxY - b.minY + 2 * PAD;
  const shape = MINIMAP.w / MINIMAP.h;
  if (w / h < shape) w = h * shape;
  else h = w / shape;
  return { x0: cx - w / 2, y0: cy - h / 2, w, h };
}

export function placeGraph(nodes: GraphNode[], edges: GraphEdge[]): Placed {
  const { concept } = splitEdges(nodes, edges);
  const plan = planRadial(nodes, concept, STAGE_W, STAGE_H, OPEN_ZOOM);
  const pos = new Map<string, Pt>();
  for (const n of nodes) {
    const centre = plan.centers.get(n.id);
    if (centre) {
      pos.set(n.id, centre);
      continue;
    }
    const o = plan.orbit.get(n.id);
    const c = (o?.rootId && plan.centers.get(o.rootId)) || plan.middle;
    pos.set(n.id, { x: c.x + Math.cos(o?.angle ?? 0) * (o?.radius ?? 80), y: c.y + Math.sin(o?.angle ?? 0) * (o?.radius ?? 80) });
  }
  return {
    pos,
    bounds: boundsOf(planBounds(plan, STAGE_W, STAGE_H)),
    links: [
      ...concept.map((e) => ({ source: e.source, target: e.target, anchor: false })),
      ...courseLinks(plan).map((e) => ({ source: e.source, target: e.target, anchor: true })),
    ],
  };
}
