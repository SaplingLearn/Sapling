/**
 * The sample semester as the 'stage' body's graph draws it (components/
 * landing-v5/bodies/stage/StageGraph), in three views:
 *
 *   semester       every course, as the act leaves the map; the camera can
 *                  then ease onto MA 242 (the app's zoom-to-course).
 *   course         MA 242 alone, framed to fill the frame: a phone's map,
 *                  as the kit's GraphFrame frames one course.
 *   neighbourhood  the quiz home's own fragment of the graph (components/
 *                  quiz/home/LiveNeighbourhood, lib/graph/neighbourhood
 *                  `siblingsFor`): Eigenvalues and its real neighbours,
 *                  close up, with one concept further out on each side
 *                  (SECOND_HOP: Matrices behind Determinants, Orthogonality
 *                  beside Vector spaces), so the change sits in a full
 *                  frame. Grow, so Map and Grow are never the same picture:
 *                  no hub, no Vectors, Eigenvalues at its centre.
 *
 * Hubs keep their course colour, as the act and the legible graph paint them.
 */
import type { GraphEdge, GraphNode } from '@/lib/data';
import { siblingsFor } from '@/lib/graph/neighbourhood';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID, withThreadMastery } from '@/lib/landing/thread';

export type GraphView = 'semester' | 'course' | 'neighbourhood';

/** Neighbours in the fragment: Eigenvalues has three real ones. */
const NEIGHBOURS = 3;
/** One concept further out on each side of the fragment, each a real
 *  neighbour of one of Eigenvalues' neighbours (a test holds them to it). */
export const SECOND_HOP = [`${THREAD_COURSE_ID}:Matrices`, `${THREAD_COURSE_ID}:Orthogonality`] as const;

export interface StageGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

function within(nodes: readonly GraphNode[], ids: ReadonlySet<string>): StageGraphData {
  return {
    nodes: nodes.filter((n) => ids.has(n.id)),
    edges: SAMPLE_GRAPH.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
  };
}

/** The nodes and edges of `view`, the thread concept at `mastery`. */
export function stageGraph(view: GraphView, mastery: number): StageGraphData {
  const all = withThreadMastery(SAMPLE_GRAPH.nodes, mastery);
  if (view === 'semester') return { nodes: all, edges: [...SAMPLE_GRAPH.edges] };
  if (view === 'course') return within(all, new Set(all.filter((n) => n.course_id === THREAD_COURSE_ID).map((n) => n.id)));
  const near = siblingsFor(THREAD_CONCEPT_ID, all, [...SAMPLE_GRAPH.edges], NEIGHBOURS);
  return within(all, new Set([THREAD_CONCEPT_ID, ...near.map((n) => n.id), ...SECOND_HOP]));
}
