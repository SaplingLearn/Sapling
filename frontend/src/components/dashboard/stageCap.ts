// The dashboard graph's cap (lib/conceptCap.ts, owner 2026-12-11): a course
// with more than CONCEPTS_SHOWN concepts draws that many, per course, so the
// all-courses stage never floods. Which ones: the open concept and its direct
// neighbours always, then the ones not yet Proficient before the Proficient
// ones, each in the graph's own (course) order. Edges to a hidden concept go
// with it; a course's root node always stays. A search reads the whole graph
// (useStageConcepts), so a hidden concept is still found, and opening it
// keeps it drawn.
import type { GraphEdge, GraphNode } from "@/lib/data";
import { capConcepts, CONCEPTS_SHOWN, leastReadyFirst } from "@/lib/conceptCap";
import { carriesSkill, levelFor } from "@/lib/levels";

/** An edge end's id: a string, or the node d3 swapped in for it. */
export const endId = (end: unknown): string =>
  typeof end === "string" ? end : (end as { id?: string } | null)?.id ?? "";

/** Whether a concept is Proficient: the ladder's top band on a skill graph, else the map's top tier. */
export function isReady(n: GraphNode): boolean {
  return carriesSkill(n) ? levelFor(n.skill) === "profic" : n.mastery_tier === "mastered";
}

/** The ids drawn whatever the cap: `keepId` and its direct neighbours. */
export function keptAround(keepId: string | null, edges: readonly GraphEdge[]): string[] {
  if (!keepId) return [];
  const out = new Set([keepId]);
  for (const e of edges) {
    const s = endId(e.source), t = endId(e.target);
    if (s === keepId) out.add(t);
    if (t === keepId) out.add(s);
  }
  return [...out];
}

export type CappedStage = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Concepts in all (roots aside). */
  total: number;
  /** Concepts drawn (roots aside). */
  shown: number;
  /** Whether any course is over the cap (else the note says nothing). */
  capable: boolean;
};

export function capStageGraph(
  nodes: readonly GraphNode[], edges: readonly GraphEdge[],
  { expanded = false, keepId = null, limit = CONCEPTS_SHOWN }: { expanded?: boolean; keepId?: string | null; limit?: number } = {},
): CappedStage {
  const byCourse = new Map<string, GraphNode[]>();
  for (const n of nodes) {
    if (n.is_subject_root) continue;
    const list = byCourse.get(n.course_id) ?? [];
    list.push(n);
    byCourse.set(n.course_id, list);
  }
  const keep = keptAround(keepId, edges);
  const drawn = new Set<string>();
  let total = 0;
  let capable = false;
  for (const list of byCourse.values()) {
    total += list.length;
    capable ||= list.length > limit;
    const capped = capConcepts(leastReadyFirst(list, isReady), (n) => n.id, { expanded, limit, keep });
    for (const n of capped.shown) drawn.add(n.id);
  }
  const kept = nodes.filter((n) => n.is_subject_root || drawn.has(n.id));
  const ids = new Set(kept.map((n) => n.id));
  return {
    nodes: kept.length === nodes.length ? [...nodes] : kept,
    edges: edges.filter((e) => ids.has(endId(e.source)) && ids.has(endId(e.target))),
    total, shown: drawn.size, capable,
  };
}
