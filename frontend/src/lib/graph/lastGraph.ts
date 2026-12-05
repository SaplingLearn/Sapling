/**
 * The last graph the dashboard drew, kept in this module for the length of
 * the page's life (docs/design/graph-mode-handoff.md §2, "Data during the
 * switch").
 *
 * Graph Mode reads the same three endpoints the dashboard has just read, so
 * crossing over would otherwise show an empty screen for a whole round trip.
 * Reading this cache lets the map draw the nodes the dashboard already holds
 * while its own load is in flight.
 *
 * It is a plain module variable, not localStorage: it is a paint-sooner hint
 * for one navigation, never a source of truth, and it must not survive a
 * reload and draw a graph the server has since changed.
 *
 * The courses are left out deliberately: the nodes already carry the colour
 * and course id the map draws with, and the one thing a course list adds —
 * the calendar's exam lens — waits for the real load anyway.
 */
import type { GraphEdge, GraphNode } from "@/lib/data";

export type LastGraph = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** The term it was read for; "" is All semesters. */
  semester: string;
};

let last: LastGraph | null = null;

/** Called by the dashboard each time a load lands. */
export function rememberGraph(graph: LastGraph): void {
  last = graph;
}

/**
 * The remembered graph, but only when it was read for the same term — a map
 * drawn for the wrong semester is worse than a moment of nothing. Returns
 * `null` when nothing has been read yet (Graph Mode opened directly).
 */
export function lastGraph(semester: string): LastGraph | null {
  if (!last || last.semester !== semester) return null;
  return last;
}

/** Tests only: forget what was read, so cases cannot leak into each other. */
export function clearLastGraph(): void {
  last = null;
}
