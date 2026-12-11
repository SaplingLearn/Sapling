/**
 * A graph drawn again exactly as it was last seen (build spec "The
 * transition"). Graph Mode's Exit morphs the nodes back to the places the
 * dashboard drew them at the click; the dashboard then mounts again, and a
 * graph that planned and framed itself afresh would jump under the morph
 * whenever the student had zoomed, panned or dragged first. So the hand-back
 * carries this frame and the dashboard's graph opens on it. No other visit
 * has one: every other graph plans and frames as it always has.
 */

/** A graph's own pan and zoom: its world group's `translate(tx, ty) scale(s)`. */
export type FrameView = { tx: number; ty: number; scale: number };

export type GraphFrame = {
  /** The svg's drawn size (its `width` and `height`): the places hold only at that size. */
  size: { width: number; height: number };
  view: FrameView;
  /** Each node's centre in the graph's own units (inside the pan and zoom). */
  places: ReadonlyMap<string, { x: number; y: number }>;
};

type Placeable = {
  id: string;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
};

const sameSize = (a: GraphFrame["size"], b: GraphFrame["size"]) =>
  Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;

/**
 * Put every node the frame has a place for there, at rest (a pinned node
 * stays pinned, at its place). Returns the ids placed: none when the graph is
 * drawn at another size, where the places no longer hold.
 */
export function placeFromFrame(nodes: Placeable[], frame: GraphFrame, size: GraphFrame["size"]): Set<string> {
  const placed = new Set<string>();
  if (!sameSize(frame.size, size)) return placed;
  for (const n of nodes) {
    const p = frame.places.get(n.id);
    if (!p) continue;
    n.x = p.x;
    n.y = p.y;
    n.vx = 0;
    n.vy = 0;
    if (n.fx != null || n.fy != null) {
      n.fx = p.x;
      n.fy = p.y;
    }
    placed.add(n.id);
  }
  return placed;
}

/**
 * The graph's first layout with nodes takes the frame, once: it places the
 * nodes (`placeFromFrame`), hands the frame and the ids it placed to
 * `reopen`, and says whether it did. Either way the frame is spent, so a later
 * re-measure or reload never reaches for it again.
 */
export function takeFrame(
  held: { current: GraphFrame | null | undefined },
  nodes: Placeable[],
  size: GraphFrame["size"],
  reopen: (frame: GraphFrame, placed: Set<string>) => void,
): boolean {
  const frame = nodes.length ? held.current : null;
  if (!frame) return false;
  held.current = null;
  const placed = placeFromFrame(nodes, frame, size);
  if (placed.size) reopen(frame, placed);
  return placed.size > 0;
}
