import type { GraphNode } from "@/lib/data";
import type { GraphMasteryEvent } from "@/lib/types";

export type ProgressRange = "week" | "yesterday";
export type ConceptChange = GraphMasteryEvent & { node: GraphNode };

export function recentConceptChanges(
  changes: readonly GraphMasteryEvent[],
  nodes: readonly GraphNode[],
  range: ProgressRange,
  now: Date,
): ConceptChange[] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const start = new Date(year, month, day - (range === "week" ? 6 : 1)).getTime();
  const end = range === "week" ? now.getTime() + 1 : new Date(year, month, day).getTime();
  const concepts = new Map(nodes.filter(node => !node.is_subject_root).map(node => [node.id, node]));
  const latest = new Map<string, ConceptChange>();

  for (const change of changes) {
    const node = concepts.get(change.node_id);
    const time = Date.parse(change.created_at);
    if (!node || !Number.isFinite(change.delta) || change.delta === 0 || !(time >= start && time < end)) continue;
    const previous = latest.get(node.id);
    if (!previous || time > Date.parse(previous.created_at)) latest.set(node.id, { ...change, node });
  }
  return [...latest.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export function masteryChangeLabel(delta: number): string {
  const points = Math.abs(delta * 100);
  const amount = points < 1 ? "less than 1 point" : `${Math.round(points)} ${Math.round(points) === 1 ? "point" : "points"}`;
  return `Mastery ${delta > 0 ? "increased" : "decreased"} by ${amount}`;
}
