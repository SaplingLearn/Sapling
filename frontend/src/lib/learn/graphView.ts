/**
 * What the loop screen reads off the knowledge graph: the course's slice of it,
 * the concept names the panels label with, the deep link's concept, and the
 * skill each concept in today's plan shows. Pure.
 */

import type { LoopLearnerState, LoopPanelConcept, LoopPlanConcept } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";

export interface LoopGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** One concept's skill as the session panel shows it (`chat/ChatSlots`'s shape). */
export interface ConceptSkill {
  nodeId: string;
  name: string;
  score: number | null;
}

/** Node id → concept name: the course's own nodes, with the plan's names on top
 *  (a plan concept the graph has not got yet still has a label). */
export function conceptNamesOf(
  nodes: readonly GraphNode[],
  courseId: string | null,
  plans: readonly (readonly { node_id: string; concept_name?: string | null }[])[],
): Map<string, string> {
  const names = new Map<string, string>();
  for (const n of nodes) if (n.course_id === courseId) names.set(n.id, n.name);
  for (const plan of plans) {
    for (const c of plan) if (c.concept_name) names.set(c.node_id, c.concept_name);
  }
  return names;
}

/** The same with the loop's two plan shapes, the way the screen holds them. */
export function loopConceptNames(
  nodes: readonly GraphNode[],
  courseId: string | null,
  plan: LoopPlanConcept[] | null,
  approved: { concepts: LoopPanelConcept[] } | null,
): Map<string, string> {
  return conceptNamesOf(nodes, courseId, [plan ?? [], approved?.concepts ?? []]);
}

/** The course's own subgraph: its nodes, and only the edges between them. */
export function railGraphOf(graph: LoopGraph, courseId: string | null): LoopGraph {
  const nodes = graph.nodes.filter((n) => n.course_id === courseId);
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, edges: graph.edges.filter((e) => ids.has(e.source as string) && ids.has(e.target as string)) };
}

/** The deep link's ?suggest= / ?topic= concept, matched by name (legacy parity). */
export function linkedNodeIdOf(nodes: readonly GraphNode[], suggest: string, topic: string): string | null {
  const want = (suggest || topic).toLowerCase();
  return want ? nodes.find((n) => n.name.toLowerCase() === want)?.id ?? null : null;
}

/** The concepts the panel shows skills for: today's plan, else the one on screen. */
export function skillConceptIds(plan: readonly { node_id: string }[] | null, mapNodeId: string | null): string[] {
  if (plan && plan.length > 0) return plan.map((c) => c.node_id);
  return mapNodeId ? [mapNodeId] : [];
}

/**
 * Skill per concept in today's plan (else the concept being taught): the
 * session's latest estimate when it has one, else the graph's.
 *
 * Measured only — the loop's estimate once this session observed the concept,
 * else the map's mastery. The plan's p_known for an untested concept is the
 * prior, not a measurement: it reads "Not started". A concept with no name is
 * left out: never a stand-in name.
 */
export function conceptSkills(
  ids: readonly string[],
  learnerState: Record<string, LoopLearnerState>,
  nodes: readonly GraphNode[],
  names: Map<string, string>,
): ConceptSkill[] {
  return ids.flatMap((id) => {
    const name = names.get(id), live = learnerState[id]?.p_known;
    if (!name) return [];
    const node = nodes.find((n) => n.id === id);
    return [{ nodeId: id, name, score: live ?? (node && node.mastery_tier !== "unexplored" ? node.mastery_score : null) }];
  });
}

/** The map's concept: the plan's cursor, else the turn's focus. */
export const hasMapNodes = (nodes: readonly GraphNode[]): boolean => nodes.some((n) => !n.is_subject_root);

/** The dashboard's graph, opened on the concept the session is on (#950: the
 *  Tree page and `hide_tree` are gone). */
export const treeHrefOf = (nodeId: string | null): string =>
  nodeId ? `/dashboard?node=${encodeURIComponent(nodeId)}` : "/dashboard";
