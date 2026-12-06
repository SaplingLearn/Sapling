import type { GraphEdge, GraphNode } from "@/lib/data";

const DIRECTED: ReadonlySet<string> = new Set(["prerequisite", "builds_on", "part_of"]);

export function isDirected(e: Pick<GraphEdge, "relationship_type">): boolean {
  return DIRECTED.has(e.relationship_type ?? "");
}

/**
 * Node radius by importance (Obsidian sizes notes by their links): how many
 * concepts sit downstream of this one through prerequisite / builds_on /
 * part_of edges, so foundations read big. With no directed edges at all it
 * falls back to plain link count; with no edges every concept is the base size.
 */
export function importanceRadii(
  nodes: GraphNode[],
  conceptEdges: GraphEdge[],
  { base = 9, extra = 14 }: { base?: number; extra?: number } = {},
): Map<string, number> {
  const ids = nodes.filter((n) => !n.is_subject_root).map((n) => n.id);
  const known = new Set(ids);
  const edges = conceptEdges.filter((e) => known.has(e.source) && known.has(e.target));
  const directed = edges.filter(isDirected);
  const score = new Map(ids.map((id) => [id, 0]));
  if (directed.length) {
    const out = new Map<string, string[]>();
    for (const e of directed) {
      if (!out.has(e.source)) out.set(e.source, []);
      out.get(e.source)!.push(e.target);
    }
    for (const id of ids) {
      const seen = new Set<string>();
      const stack = [...(out.get(id) || [])];
      while (stack.length) {
        const next = stack.pop()!;
        if (seen.has(next) || next === id) continue;
        seen.add(next);
        stack.push(...(out.get(next) || []));
      }
      score.set(id, seen.size);
    }
  } else {
    for (const e of edges) {
      score.set(e.source, (score.get(e.source) ?? 0) + 1);
      score.set(e.target, (score.get(e.target) ?? 0) + 1);
    }
  }
  const max = Math.max(0, ...score.values());
  return new Map(ids.map((id) => [id, max ? base + extra * Math.sqrt((score.get(id) ?? 0) / max) : base + 2]));
}
