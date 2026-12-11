/**
 * The last graph the dashboard drew, kept in this module for the length of
 * the page's life (docs/design/graph-mode-spec.html, "The transition").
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
import type { Box, GraphView, LinkHold, Size } from "@/lib/graphMode/transition";
import type { GraphFrame } from "./graphFrame";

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
  handed = null;
}

/**
 * What the dashboard records at the click on its Graph Mode button, for the
 * morph (build spec "The transition"): where the student was, and the graph
 * exactly as it was drawn at that moment. Read off the page by
 * `lib/graphMode/handoff.ts`; nothing here changes how the dashboard draws.
 */
export type HandOff = {
  /** `performance.now()` at the click. */
  at: number;
  /** The window then: a resize since means the places no longer hold. */
  window: Size;
  semester: string;
  /** The open concept, the search and the colour mode. */
  node: string | null;
  q: string;
  colorMode: string;
  /** A detached copy of the dashboard's drawing. */
  drawing: SVGSVGElement;
  /** Where the drawing, the stage behind it and the shell's rounded panel sat
   *  in the window (the panel clips the stage's corners). */
  svg: Box;
  stage: Box;
  panel: (Box & { radius: string }) | null;
  /** The drawing's own pan and zoom. */
  view: GraphView;
  /** Each node's centre in the window and its drawn radius, in px. */
  nodes: Map<string, { x: number; y: number; r: number }>;
  /** Each drawn link (in the drawing's order) as it hangs between its nodes. */
  links: (LinkHold | null)[];
  /** The dashboard graph's own pan, zoom and node places, so Exit can hand it
   *  back to the dashboard exactly as it was drawn (`./graphFrame`). */
  frame: GraphFrame;
};

let handed: HandOff | null = null;

export function rememberHandOff(h: HandOff | null): void {
  handed = h;
}

/** The hand-off of this visit to Graph Mode, or null (opened from a link). */
export function handOff(): HandOff | null {
  return handed;
}
